"""Daily council meeting sync for Civic Ledger Tulsa.

Reads the City of Tulsa's public agenda feed and the City's TGOV recording
archive, then updates data/meetings.json. It adds new council and committee
meetings, attaches the current agenda packet, marks cancellations and links
recordings once the City posts them. It never deletes a record.

Run by .github/workflows/sync-meetings.yml every morning. Standard library only.
"""
import json, re, sys, urllib.request, html as htmllib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
MEETINGS = ROOT / 'data' / 'meetings.json'
STATUS = ROOT / 'data' / 'sync_status.json'
AGENDA_API = 'https://www.cityoftulsa.org/umbraco/surface/AgendasByBoard/GetAgendasByDate/'
DOC_BASE = 'https://www.cityoftulsa.org/apps/COTDisplayDocument/?DocumentType=Agenda&DocumentIdentifiers='
ARCHIVE_URL = 'https://tulsa-ok.granicus.com/ViewPublisher.php?view_id=4'
COUNCIL = 'Tulsa City Council'
TZ = ZoneInfo('America/Chicago')
DAYS_BACK, DAYS_FORWARD, RECORDING_LOOKBACK = 14, 60, 60
UA = {'user-agent': 'Civic Ledger Tulsa (civicledgertulsa.org)'}
MONTHS = {m: i for i, m in enumerate(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
                                     'September', 'October', 'November', 'December'], 1)}
STOP = {'council', 'meeting', 'meetings', 'tulsa', 'city', 'the', 'and', 'for', 'committee', 'session',
        'canceled', 'cancelled', 'regular'}


def fetch(url, data=None, timeout=30):
    req = urllib.request.Request(url, data=data, headers={**UA, **({'content-type': 'application/json'} if data else {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode('utf-8', 'ignore')


def to_iso(date_str, time_str):
    """'12/16/2026', '5:00PM' in Tulsa time -> UTC ISO string."""
    mm, dd, yyyy = map(int, date_str.split('/'))
    m = re.match(r'(\d{1,2}):(\d{2})\s*(AM|PM)?', (time_str or '12:00AM').upper())
    hour = int(m.group(1)) % 12 + (12 if m.group(3) == 'PM' else 0)
    local = datetime(yyyy, mm, dd, hour, int(m.group(2)), tzinfo=TZ)
    return local.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%S.000Z')


def local_day(iso):
    return datetime.fromisoformat(iso.replace('Z', '+00:00')).astimezone(TZ).date().isoformat()


def words(s):
    s = re.sub(r'[^a-z ]+', ' ', htmllib.unescape(str(s or '')).lower())
    return {w for w in s.split() if len(w) > 3 and w not in STOP}


def norm(s):
    s = htmllib.unescape(str(s or '')).lower().replace('&', ' and ')
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def title_for(kind, body, canceled):
    if canceled:
        return f'{body if kind == "Committee" else COUNCIL} Canceled Meeting'
    return f'{body} Meeting' if kind == 'Committee' else f'{COUNCIL} {kind} Meeting'


def read_feed(errors):
    today = datetime.now(TZ).date()
    rows = []
    for i in range(-DAYS_BACK, DAYS_FORWARD + 1):
        d = today + timedelta(days=i)
        ds = d.strftime('%m/%d/%Y')
        try:
            text = fetch(AGENDA_API, json.dumps({'agendaDate': ds}).encode(), timeout=20)
            if text.strip().startswith('['):
                rows.extend(json.loads(text))
        except Exception as e:  # one bad date is not a failed run
            if len(errors) < 20:
                errors.append(f'City agenda feed could not be read for {ds}: {e}')
    council = [r for r in rows if r.get('Board_Nme') == COUNCIL and r.get('Meeting_Time') != '12:00AM' and r.get('Agenda_ID')]
    groups = {}
    for r in council:
        key = f"tulsa-council-{r['Meeting_Event_ID']}" if r.get('Meeting_Event_ID') else \
            f"tulsa-council-{re.sub(r'[^0-9]', '', r['Meeting_Date'] + r['Meeting_Time'])}-{norm(r.get('Sub_Committee_Nme') or COUNCIL).replace(' ', '-')}"
        groups.setdefault(key, []).append(r)
    sessions = []
    for key, rs in groups.items():
        rs.sort(key=lambda r: int(r['Agenda_ID']))
        cur = rs[-1]
        committee = (cur.get('Sub_Committee_Nme') or '').strip() or None
        feed_type = str(cur.get('Meeting_Type') or 'Regular')
        canceled = bool(re.search('cancel', feed_type, re.I))
        kind = 'Committee' if committee else 'Special' if re.search('special', feed_type, re.I) else 'Regular'
        agenda = str(cur['Agenda_ID'])
        sessions.append({'key': key, 'iso': to_iso(cur['Meeting_Date'], cur['Meeting_Time']), 'body': committee or COUNCIL,
                         'kind': kind, 'canceled': canceled, 'agenda_id': agenda, 'source_url': DOC_BASE + agenda,
                         'amended': len(rs) > 1})
    # The City labels both council sessions on a meeting day "Regular"; the earlier one is the pre-regular session.
    by_day = {}
    for s in sessions:
        if s['kind'] == 'Regular' and not s['canceled']:
            by_day.setdefault(local_day(s['iso']), []).append(s)
    for ss in by_day.values():
        if len(ss) > 1:
            min(ss, key=lambda s: s['iso'])['kind'] = 'Pre-Regular'
    for s in sessions:
        s['title'] = title_for(s['kind'], s['body'], s['canceled'])
    return sessions


def read_archive():
    page = fetch(ARCHIVE_URL)
    clips, upcoming = [], []
    split = page.find('Upcoming Events</h2>')
    archive_part = page if split < 0 else page[:split] + page[page.find('</table>', split):]
    for row in archive_part.split('<tr'):
        clip = re.search(r'MediaPlayer\.php\?view_id=\d+&(?:amp;)?clip_id=(\d+)', row)
        date = re.search(r'([A-Z][a-z]+)&nbsp;\s*(\d{1,2}),&nbsp;\s*(\d{4})', row)
        cell = re.search(r'<td[^>]*scope="row"[^>]*>([\s\S]*?)</td>', row)
        if not (clip and date and cell and date.group(1) in MONTHS):
            continue
        name = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', cell.group(1))).replace('Meeting,', '').strip()
        clips.append({'clip': clip.group(1), 'name': name,
                      'day': f"{date.group(3)}-{MONTHS[date.group(1)]:02d}-{int(date.group(2)):02d}"})
    if split >= 0:
        part = page[split:page.find('</table>', split)]
        for row in part.split('<tr')[2:]:
            cell = re.search(r'scope="row"[^>]*>([\s\S]*?)</td>', row)
            date = re.search(r'([A-Z][a-z]+)&nbsp;\s*(\d{1,2}),&nbsp;(\d{4})\s*-\s*(\d{1,2}):(\d{2})&nbsp;(AM|PM)', row)
            if not (cell and date and date.group(1) in MONTHS):
                continue
            name = re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', ' ', cell.group(1))).replace('Meeting,', '').strip()
            upcoming.append({'name': htmllib.unescape(name), 'date': f"{MONTHS[date.group(1)]:02d}/{int(date.group(2)):02d}/{date.group(3)}",
                             'time': f"{date.group(4)}:{date.group(5)}{date.group(6)}"})
    return clips, upcoming


def clip_url(clip):
    return f'https://tulsa-ok.granicus.com/MediaPlayer.php?view_id=4&clip_id={clip}'


def recording_kind(name):
    n = name.lower()
    return 'Committee' if 'committee' in n else 'Special' if 'special' in n else 'Regular' if 'regular' in n else 'Other'


def main():
    meetings = json.loads(MEETINGS.read_text())
    errors, created, updated, canceled_n, linked = [], 0, 0, 0, 0
    today = datetime.now(TZ).date().isoformat()
    by_key = {m.get('external_id'): m for m in meetings if m.get('external_id')}
    by_agenda = {str(m['agenda_id']): m for m in meetings if m.get('agenda_id')}
    by_slot = {(m['date'], norm(m.get('body'))): m for m in meetings}
    by_day_body = {}
    for m in meetings:
        by_day_body.setdefault((local_day(m['date']), norm(m.get('body'))), []).append(m)

    try:
        sessions = read_feed(errors)
    except Exception as e:
        sessions = []; errors.append(f'City agenda feed failed: {e}')
    try:
        clips, upcoming = read_archive()
    except Exception as e:
        clips, upcoming = [], []; errors.append(f'TGOV archive could not be read: {e}')

    for s in sessions:
        m = by_key.get(s['key']) or by_agenda.get(s['agenda_id']) or by_slot.get((s['iso'], norm(s['body'])))
        if not m:  # a placeholder made from the archive's upcoming list for the same day and body
            same = [x for x in by_day_body.get((local_day(s['iso']), norm(s['body'])), []) if not x.get('agenda_id')]
            m = same[0] if len(same) == 1 else None
        status = 'Canceled' if s['canceled'] else 'Scheduled'
        agenda_text = (f"Canceled session of the {s['body']}. Notice: {s['source_url']}" if s['canceled']
                       else f"{s['kind']} session of the {s['body']}. Full agenda: {s['source_url']}")
        fields = {'title': s['title'], 'date': s['iso'], 'body': s['body'], 'meeting_type': s['kind'], 'status': status,
                  'external_id': s['key'], 'agenda_id': s['agenda_id'], 'source_url': s['source_url'], 'agenda': agenda_text}
        if s['amended']:
            fields['agenda_amended'] = True
        if m:
            changed = {k: v for k, v in fields.items() if m.get(k) != v}
            if changed:
                if changed.get('status') == 'Canceled':
                    canceled_n += 1
                m.update(changed); m['last_verified'] = today; updated += 1
        else:
            new = {'id': s['key'], **fields, 'last_verified': today}
            meetings.append(new); by_key[s['key']] = new
            by_day_body.setdefault((local_day(s['iso']), norm(s['body'])), []).append(new)
            created += 1
            canceled_n += s['canceled']

    # Council meetings the City has scheduled but not yet posted an agenda for.
    for u in upcoming:
        # Only City Council sessions and council committees, which the archive names "Council ...".
        if not re.search(r'\bcouncil\b', u['name'], re.I):
            continue
        iso = to_iso(u['date'], u['time'])
        if 'committee' in u['name'].lower():
            body = re.sub(r'\s*(Regular|Special)?\s*Meeting$', '', re.sub(r'^(City\s+)?Council\s+', '', u['name'].strip()), flags=re.I)
            body = re.sub(r'\s*&\s*', ' And ', body).strip()
        else:
            body = COUNCIL
        if by_day_body.get((local_day(iso), norm(body))) or datetime.fromisoformat(iso.replace('Z', '+00:00')) < datetime.now(timezone.utc):
            continue
        kind = 'Committee' if body != COUNCIL else 'Special' if 'special' in u['name'].lower() else 'Regular'
        new = {'id': f"tgov-{re.sub(r'[^0-9]', '', u['date'] + u['time'])}-{norm(body).replace(' ', '-')}", 'title': title_for(kind, body, False).replace(' Meeting', ' Regular Meeting') if kind == 'Committee' else title_for(kind, body, False), 'date': iso,
               'body': body, 'meeting_type': kind, 'status': 'Scheduled',
               'agenda': 'Scheduled by the City. The agenda packet has not been posted yet; the sync will attach it when it appears.',
               'source_url': ARCHIVE_URL, 'last_verified': today}
        meetings.append(new); by_day_body.setdefault((local_day(iso), norm(body)), []).append(new); created += 1

    # Recordings: the City records regular, special and committee sessions, never the pre-regular session.
    cutoff = (datetime.now(timezone.utc) - timedelta(days=RECORDING_LOOKBACK)).isoformat()
    used = {m['recording_url'] for m in meetings if m.get('recording_url')}
    for m in meetings:
        if m.get('recording_url') or m.get('status') == 'Canceled' or m.get('meeting_type') == 'Pre-Regular' \
                or m.get('recording_unavailable') or m['date'] < cutoff[:10] or m['date'] > datetime.now(timezone.utc).isoformat():
            continue
        day_ = local_day(m['date'])
        cands = [c for c in clips if c['day'] == day_ and clip_url(c['clip']) not in used]
        kind = m.get('meeting_type')
        if kind == 'Committee':
            scored = [(len(words(c['name']) & words(m.get('body'))), c) for c in cands if recording_kind(c['name']) == 'Committee']
            best = max((n for n, _ in scored), default=0)
            cands = [c for n, c in scored if n and n == best]
        else:
            cands = [c for c in cands if recording_kind(c['name']) == kind]
        if len(cands) == 1:
            m['recording_url'] = clip_url(cands[0]['clip']); used.add(m['recording_url']); m['last_verified'] = today; linked += 1

    meetings.sort(key=lambda m: m['date'])
    MEETINGS.write_text(json.dumps(meetings, indent=1, ensure_ascii=False) + '\n')
    ok = bool(sessions or clips)
    STATUS.write_text(json.dumps({'ran_at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
                                  'result': 'ok' if ok and not errors else 'partial' if ok else 'error',
                                  'meetings_added': created, 'meetings_updated': updated, 'cancellations': canceled_n,
                                  'recordings_linked': linked, 'errors': errors[:20]}, indent=1) + '\n')
    print(f'added {created}, updated {updated}, canceled {canceled_n}, recordings {linked}, errors {len(errors)}')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
