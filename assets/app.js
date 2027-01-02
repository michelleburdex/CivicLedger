/* Civic Ledger Tulsa: a static site that reads its records from /data. */
const TZ = 'America/Chicago';
const PLACEHOLDER_DATE = '2024-01-01'; // the Base44 import's stand-in for "date not on file"
const D = {};
const app = document.getElementById('app');

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const money = (n) => '$' + Number(n).toLocaleString('en-US');

// Plain calendar dates are shown as written, never shifted by time zone.
function day(d, opts = { month: 'short', day: 'numeric', year: 'numeric' }) {
  if (!d) return '';
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}
const promisedOn = (d) => (!d || d === PLACEHOLDER_DATE) ? 'Date not on file' : 'Promised ' + day(d);
// Meeting times are real moments, shown in Tulsa time.
const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const officialById = (id) => D.officials.find((o) => o.id === id);
const name = (id) => officialById(id)?.full_name || 'Unknown official';
const actionsFor = (id) => D.actions.filter((a) => a.official_id === id || (a.official_ids || []).includes(id));
const promisesFor = (id) => D.promises.filter((p) => p.official_id === id);

function promiseStats(id) {
  const all = promisesFor(id);
  const documented = all.filter((p) => p.verification_status === 'Verified');
  const fulfilled = documented.filter((p) => p.status === 'Fulfilled').length;
  return { all: all.length, documented: documented.length, fulfilled };
}

const STATUS_TAG = { Fulfilled: 'ok', 'In Progress': 'info', 'Not Started': '', Diverged: 'bad', Broken: 'bad',
  Passed: 'ok', 'Signed into Law': 'ok', Allocated: 'ok', Completed: 'ok', Ongoing: 'info', Failed: 'bad', Vetoed: 'bad', Cancelled: 'bad' };
const tag = (t, cls = STATUS_TAG[t] ?? '') => t ? `<span class="tag ${cls}">${esc(t)}</span>` : '';
const vtag = (v) => v === 'Verified' ? tag('Verified source', 'ok') : tag('Needs verification', 'warn');

function photo(o, cls = 'photo') {
  if (o.photo_url) return `<img class="${cls}" src="${esc(o.photo_url)}" alt="${esc(o.full_name)}" loading="lazy">`;
  const initials = o.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('');
  return `<div class="${cls}" aria-hidden="true">${esc(initials)}</div>`;
}
const isCurrent = (o) => !/former/i.test(o.district);

function sourceLine(url, extra = '') {
  return `<div class="src">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Source: ${esc(host(url))}</a>` : '<span>No source on file</span>'}${extra}</div>`;
}

// ---------- pages ----------
function pageHome() {
  const now = Date.now();
  const council = D.meetings.filter((m) => m.body === 'Tulsa City Council' && m.meeting_type === 'Regular' && m.status !== 'Canceled');
  const past = council.filter((m) => new Date(m.date) < now);
  const latest = [...past].reverse().find((m) => m.recording_url) || past[past.length - 1];
  const next = council.find((m) => new Date(m.date) >= now);
  const officials = D.officials.filter(isCurrent);
  return `
  <section class="hero"><div class="wrap hero-grid">
    <div>
      <p class="kicker">Accountability tracker</p>
      <h1>Civic Ledger Tulsa</h1>
      <p class="lede">A record of what Tulsa's city councilors and other elected officials promised, how they voted, and where the money went, with every entry linked back to the city or state source so you can check it yourself.</p>
    </div>
    ${latest ? `<div class="meet-card">
      <p class="kicker">Latest council meeting</p>
      <h2>${esc(latest.title)}</h2>
      <p class="when">${when(latest.date)}</p>
      <div class="btns">
        ${latest.recording_url ? `<a class="btn solid" href="${esc(latest.recording_url)}" target="_blank" rel="noopener">Watch the recording</a>` : ''}
        ${latest.source_url ? `<a class="btn ghost" href="${esc(latest.source_url)}" target="_blank" rel="noopener">Meeting agenda</a>` : ''}
        <a class="btn ghost" href="https://tulsa-ok.granicus.com/ViewPublisher.php?view_id=4" target="_blank" rel="noopener">All recordings</a>
      </div>
      <p class="note">Recordings come from the City of Tulsa's TGOV archive.</p>
    </div>` : ''}
  </div></section>
  ${next ? `<div class="strip"><div class="wrap"><span class="kicker">Next council meeting</span><b>${when(next.date)}</b><span>${esc(next.meeting_type)} meeting</span>${next.source_url ? `<a href="${esc(next.source_url)}" target="_blank" rel="noopener">Agenda</a>` : ''}<a href="#/meetings" style="margin-left:auto">All meetings</a></div></div>` : ''}
  <section class="block"><div class="wrap">
    <h2 class="sec">Your officials</h2>
    <p class="secsub">Promise counts include only promises with a verified source. Everything else is listed on each profile, labeled, and left out of the count.</p>
    <div class="grid">${officials.map(officialCard).join('')}</div>
  </div></section>`;
}

function officialCard(o) {
  const s = promiseStats(o.id);
  const acts = actionsFor(o.id).length;
  return `<a class="card" href="#/official/${o.id}">
    <div class="person">${photo(o)}<div>
      <h3>${esc(o.full_name)}</h3>
      <p class="meta">${esc(o.office_type)} · ${esc(o.district)}</p>
      ${o.party ? `<p class="meta">${esc(o.party)}</p>` : ''}
    </div></div>
    <div class="stats">
      <span><b>${s.documented ? `${s.fulfilled}/${s.documented}` : '—'}</b>Documented promises kept</span>
      <span><b>${acts}</b>Actions on record</span>
    </div>
  </a>`;
}

function pageDirectory() {
  setTimeout(() => {
    const q = document.getElementById('q'), f = document.getElementById('office'), out = document.getElementById('dir');
    const run = () => {
      const t = q.value.trim().toLowerCase(), off = f.value;
      const list = D.officials.filter((o) => (!off || o.office_type === off) && (!t || `${o.full_name} ${o.district} ${o.title}`.toLowerCase().includes(t)));
      out.innerHTML = list.length ? list.map(officialCard).join('') : '<p class="empty">No officials match.</p>';
    };
    q.oninput = run; f.onchange = run; run();
  });
  const offices = [...new Set(D.officials.map((o) => o.office_type))];
  return `<section class="hero"><div class="wrap"><p class="kicker">Directory</p><h1>Elected officials</h1><p class="lede">Tulsa City Council members and the state legislators this pilot follows.</p></div></section>
  <section class="block"><div class="wrap">
    <div class="filters">
      <input id="q" type="search" placeholder="Search by name or district" aria-label="Search by name or district">
      <select id="office" aria-label="Office"><option value="">All offices</option>${offices.map((o) => `<option>${esc(o)}</option>`).join('')}</select>
    </div>
    <div class="grid" id="dir"></div>
  </div></section>`;
}

function promiseItem(p) {
  return `<div class="item">
    <div class="tags">${tag(p.category, 'info')}${tag(p.status)}${vtag(p.verification_status)}</div>
    <h3>${esc(p.title)}</h3>
    ${p.description ? `<p>${esc(p.description)}</p>` : ''}
    ${sourceLine(p.source_url, `<span>${promisedOn(p.date_promised)}</span>`)}
    ${p.verification_note ? `<p class="vnote">${esc(p.verification_note)}</p>` : ''}
  </div>`;
}

function actionRole(a, id) {
  const own = a.official_id === id;
  const bits = [];
  if (own && a.sponsorship && a.sponsorship !== 'Not a Sponsor') bits.push(a.sponsorship);
  if (a.vote_position && a.vote_position !== 'Not Recorded') bits.push('Voted ' + a.vote_position);
  if ((a.official_ids || []).length && a.vote_position === 'Not Recorded') bits.push('Collective council vote, individual votes not recorded');
  return bits.join(' · ');
}

function actionItem(a, id) {
  const role = id ? actionRole(a, id) : '';
  const others = [a.official_id, ...(a.official_ids || [])].filter((x, i, arr) => x && arr.indexOf(x) === i);
  return `<div class="item">
    <div class="tags">${tag(a.type, 'info')}${tag(a.outcome)}${vtag(a.verification_status)}</div>
    <h3>${esc(a.title)}</h3>
    ${a.amount_usd ? `<p><b>${money(a.amount_usd)}</b>${a.organization ? ` · ${esc(a.organization)}` : ''}${others.length > 1 ? ' · <span class="note">a council action, not one member\'s spending</span>' : ''}</p>` : ''}
    ${a.description ? `<p>${esc(a.description)}</p>` : ''}
    ${role ? `<p class="note">${esc(role)}</p>` : ''}
    ${!id ? `<p class="note">${others.map((x) => `<a href="#/official/${x}">${esc(name(x))}</a>`).join(', ')}</p>` : ''}
    ${sourceLine(a.source_url, `<span>${day(a.date)}</span>`)}
    ${a.verification_note ? `<p class="vnote">${esc(a.verification_note)}</p>` : ''}
  </div>`;
}

function pageOfficial(id, tab = 'promises') {
  const o = officialById(id);
  if (!o) return notFound();
  const s = promiseStats(id);
  const promises = promisesFor(id);
  const acts = actionsFor(id);
  const comms = D.committees.filter((c) => c.official_id === id);
  const projects = D.oversight.filter((p) => (p.author_ids || []).includes(id) || (p.positions || []).some((x) => x.official_id === id));
  const pct = s.documented ? Math.round((s.fulfilled / s.documented) * 100) : 0;
  const upcoming = D.meetings.filter((m) => new Date(m.date) >= Date.now() && m.status !== 'Canceled' && (o.office_type === 'City Council')).slice(0, 3);
  const tabs = [['promises', `Promises (${promises.length})`], ['record', `Record (${acts.length})`], ['committees', `Committees (${comms.length})`], ['oversight', `Oversight (${projects.length})`]];
  let body = '';
  if (tab === 'promises') body = promises.length ? promises.map(promiseItem).join('') : '<p class="empty">No campaign promises on file yet.</p>';
  if (tab === 'record') body = acts.length ? acts.map((a) => actionItem(a, id)).join('') : '<p class="empty">No votes or actions on file yet.</p>';
  if (tab === 'committees') body = comms.length ? comms.map((c) => `<div class="item"><div class="tags">${tag(c.role, 'info')}${tag(c.body)}</div><h3>${esc(c.committee_name)}</h3>${c.description ? `<p>${esc(c.description)}</p>` : ''}${sourceLine(c.source_url, c.last_verified ? `<span>Checked ${day(c.last_verified)}</span>` : '')}</div>`).join('') : '<p class="empty">No committee seats on file yet.</p>';
  if (tab === 'oversight') body = projects.length ? projects.map((p) => `<a class="item card" href="#/oversight" style="display:block"><div class="tags">${tag(p.category, 'info')}${tag(p.status)}</div><h3>${esc(p.title)}</h3><p>${esc(p.description || '')}</p></a>`).join('') : '<p class="empty">No oversight projects linked.</p>';
  return `<section class="hero"><div class="wrap"><p class="kicker">Civic Ledger Tulsa</p><h1>${esc(o.full_name)}</h1><p class="sub">${esc(o.office_type)} · ${esc(o.district)}${o.party ? ' · ' + esc(o.party) : ''}</p></div></section>
  <section class="block"><div class="wrap">
    <p><a href="#/directory">&larr; Back to directory</a></p>
    <div class="two">
      <div class="card"><div class="profile-top">${photo(o)}<div>
        <p style="margin:0;color:var(--navy);font-weight:600">${esc(o.title || '')}</p>
        ${o.campaign_year ? `<p class="kicker" style="margin:2px 0 10px">Campaign platform: ${esc(o.campaign_year)}</p>` : ''}
        <p>${esc(o.bio || '')}</p>
        ${sourceLine(o.website, o.last_verified ? `<span>Checked ${day(o.last_verified)}</span>` : '')}
      </div></div>
      <div style="margin-top:18px">
        <p class="kicker">Promise fulfillment</p>
        ${s.documented ? `<div class="bar"><span style="width:${pct}%;background:var(--green)"></span><span style="width:${100 - pct}%;background:var(--navy)"></span></div><p style="margin:0"><b>${s.fulfilled} of ${s.documented}</b> documented promises fulfilled</p>` : '<p style="margin:4px 0">No promises with a verified source yet.</p>'}
        <p class="note">Counts only promises with a verified source. ${s.all - s.documented} of ${s.all} recorded promises still await verification and are not counted. This measures documented promises, not overall job performance.</p>
      </div></div>
      <div class="card">
        <p class="kicker">Contact the office</p>
        <dl class="contact">
          ${o.email ? `<dt>Email</dt><dd><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></dd>` : ''}
          ${o.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(o.phone.replace(/[^0-9]/g, ''))}">${esc(o.phone)}</a></dd>` : ''}
          ${o.website ? `<dt>Official page</dt><dd><a href="${esc(o.website)}" target="_blank" rel="noopener">${esc(host(o.website))}</a></dd>` : ''}
          ${o.office_address ? `<dt>Office</dt><dd>${esc(o.office_address)}</dd>` : ''}
        </dl>
        ${upcoming.length ? `<p class="kicker" style="margin-top:20px">Upcoming meetings</p>${upcoming.map((m) => `<p style="margin:6px 0;font-size:14.5px"><b>${when(m.date)}</b><br>${esc(m.title)}</p>`).join('')}` : ''}
      </div>
    </div>
    <div class="tabs">${tabs.map(([k, l]) => `<a href="#/official/${id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div>
    ${body}
  </div></section>`;
}

function pageRecord() {
  setTimeout(() => {
    const q = document.getElementById('q'), f = document.getElementById('type'), out = document.getElementById('rec');
    const run = () => {
      const t = q.value.trim().toLowerCase(), ty = f.value;
      const list = D.actions.filter((a) => (!ty || a.type === ty) && (!t || `${a.title} ${a.description} ${a.organization || ''}`.toLowerCase().includes(t)));
      out.innerHTML = list.length ? list.map((a) => actionItem(a)).join('') : '<p class="empty">No records match.</p>';
    };
    q.oninput = run; f.onchange = run; run();
  });
  const types = [...new Set(D.actions.map((a) => a.type))];
  return `<section class="hero"><div class="wrap"><p class="kicker">The record</p><h1>Votes and actions</h1><p class="lede">Bills, council votes, funding and initiatives, newest first. A council vote is shared by every member who took part.</p></div></section>
  <section class="block"><div class="wrap">
    <div class="filters">
      <input id="q" type="search" placeholder="Search bills, votes and funding" aria-label="Search the record">
      <select id="type" aria-label="Type"><option value="">All types</option>${types.map((t) => `<option>${esc(t)}</option>`).join('')}</select>
    </div>
    <div id="rec"></div>
  </div></section>`;
}

function pageMeetings() {
  const now = Date.now();
  const up = D.meetings.filter((m) => new Date(m.date) >= now);
  const past = D.meetings.filter((m) => new Date(m.date) < now).reverse();
  const row = (m) => `<tr><td><b>${when(m.date)}</b></td><td>${esc(m.title)}${m.status === 'Canceled' ? ' ' + tag('Canceled', 'bad') : ''}<div class="note">${esc(m.body || '')}</div></td>
    <td class="hide-sm">${[m.source_url && `<a href="${esc(m.source_url)}" target="_blank" rel="noopener">Agenda</a>`, m.recording_url && `<a href="${esc(m.recording_url)}" target="_blank" rel="noopener">Recording</a>`].filter(Boolean).join(' · ') || (m.recording_unavailable ? '<span class="note">Not recorded by the City</span>' : '')}</td></tr>`;
  const table = (list) => list.length ? `<table class="list"><thead><tr><th>When</th><th>Meeting</th><th class="hide-sm">Links</th></tr></thead><tbody>${list.map(row).join('')}</tbody></table>` : '<p class="empty">None on file.</p>';
  return `<section class="hero"><div class="wrap"><p class="kicker">Show up. Speak up.</p><h1>Council meetings</h1><p class="lede">Tulsa City Council and committee meetings from the City's published agenda feed, with recordings from the TGOV archive.</p></div></section>
  <section class="block"><div class="wrap"><h2 class="sec">Coming up</h2><p class="secsub">Times are Tulsa time.${D.sync_status ? ` Last checked against the City's feed ${new Date(D.sync_status.ran_at).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : ''}</p>${table(up)}
  <h2 class="sec" style="margin-top:36px">Past meetings</h2><p class="secsub">Recordings are linked once the City posts them.</p>${table(past)}</div></section>`;
}

function pageOversight() {
  return `<section class="hero"><div class="wrap"><p class="kicker">Oversight projects</p><h1>Following a measure from start to finish</h1><p class="lede">Each project is traced through dated, sourced events.</p></div></section>
  <section class="block"><div class="wrap">${D.oversight.map((p) => `
    <div class="card" style="margin-bottom:24px">
      <div class="tags">${tag(p.category, 'info')}${tag(p.status)}</div>
      <h2 class="sec">${esc(p.title)}</h2>
      <p>${esc(p.description || '')}</p>
      <p class="note">Authors: ${(p.author_ids || []).map((x) => `<a href="#/official/${x}">${esc(name(x))}</a>`).join(', ')}</p>
      <h3 style="margin:24px 0 12px">Timeline</h3>
      <ul class="timeline">${(p.timeline || []).map((t) => `<li><b>${day(t.date)}</b><br>${esc(t.event)}${t.source_url ? `<br><a class="note" href="${esc(t.source_url)}" target="_blank" rel="noopener">Source: ${esc(host(t.source_url))}</a>` : ''}</li>`).join('')}</ul>
      ${(p.positions || []).length ? `<h3 style="margin:24px 0 4px">Stated positions before the vote</h3><p class="note" style="margin:0 0 12px">What each councilor said publicly while the measure was pending. The final vote is in the timeline above.</p>
      <table class="list"><thead><tr><th>Councilor</th><th>Position</th><th class="hide-sm">Note</th></tr></thead><tbody>${p.positions.map((x) => `<tr><td><a href="#/official/${x.official_id}">${esc(name(x.official_id))}</a></td><td>${esc(x.position)}</td><td class="hide-sm">${esc(x.note || '')}</td></tr>`).join('')}</tbody></table>` : ''}
    </div>`).join('')}</div></section>`;
}

function pageAbout() {
  return `<section class="hero"><div class="wrap"><p class="kicker">Civic Ledger Tulsa</p><h1>About Civic Ledger Tulsa</h1><p class="lede">An independent, source-linked record of what Tulsa-area elected officials promised and what they actually enacted.</p></div></section>
  <section class="block"><div class="wrap prose">
    <h2 class="sec">What this is</h2>
    <p>Civic Ledger Tulsa tracks the promises elected officials make on the campaign trail and compares them, side by side, with the legislative and community record they build once in office. For every official in the directory, including Tulsa City Council members, state representatives and state senators, the record shows the platform they ran on, the bills they filed, the votes they cast, the funding they directed and the committees they sit on. Each entry is tied to a source: an agenda packet, a bill page, a budget document, a campaign website or a press release.</p>
    <p>The record is built for voters, neighborhood associations, journalists, organizers and students who need to check a claim without reading through hundreds of pages of meeting minutes.</p>
    <p>Civic Ledger Tulsa is an independent, nonpartisan civic education and accountability resource. It is not owned, operated, sponsored or endorsed by the NAACP, the City of Tulsa, Tulsa County, the Oklahoma Legislature, any other government agency, or any candidate or campaign. The platform is in pilot testing. Coverage is incomplete, and records are still being checked against their sources. Disputed claims are withheld, records awaiting verification are labeled, and only documented promises count toward fulfillment rates.</p>
    <h2 class="sec" style="margin-top:28px">How the record is kept</h2>
    <p><b>Sourced, not asserted.</b> Each promise, bill, vote and funding record links to a source that supports it. Unverified entries are clearly labeled.</p>
    <p><b>Built for residents.</b> Plain language, no paywall and no account required.</p>
    <p><b>Shared votes stay shared.</b> When the whole council votes on a measure, the record says so. A council vote isn't credited to one member as a personal accomplishment.</p>
  </div></section>`;
}


function guideBlock(sec) {
  const cls = sec.tone === 'do' ? 'ok' : sec.tone === 'dont' ? 'bad' : '';
  return `<h2 class="sec" style="margin-top:28px">${esc(sec.heading)}</h2>
    ${(sec.body || []).map((p) => `<p>${esc(p)}</p>`).join('')}
    ${(sec.points || []).length ? `<ul class="points ${cls}">${sec.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}`;
}

function pageLearn(slug) {
  if (slug) {
    const g = D.guides.find((x) => x.slug === slug);
    if (!g) return notFound();
    return `<section class="hero"><div class="wrap"><p class="kicker">${esc(g.category)} · ${g.readMinutes} minute read</p><h1>${esc(g.title)}</h1><p class="lede">${esc(g.summary)}</p></div></section>
    <section class="block"><div class="wrap prose">
      <p><a href="#/learn">&larr; All guides</a></p>
      ${g.sections.map(guideBlock).join('')}
      <h2 class="sec" style="margin-top:28px">Sources</h2>
      <p>${g.sources.map((x) => `<a href="${esc(x.href)}" target="_blank" rel="noopener">${esc(x.label)}</a>`).join(' · ')}</p>
      <p class="note">The Tulsa City Charter and Oklahoma statutes set the exact powers of the council and the mayor. Where a guide and the charter text differ, the charter controls.</p>
    </div></section>`;
  }
  return `<section class="hero"><div class="wrap"><p class="kicker">Learn</p><h1>How Tulsa city government works</h1><p class="lede">Short guides to what a councilor can and can't do, how to reach one, and how an item becomes city policy.</p></div></section>
  <section class="block"><div class="wrap"><div class="grid">${D.guides.map((g) => `<a class="card" href="#/learn/${g.slug}">
    <p class="kicker" style="margin:0 0 6px">${esc(g.category)} · ${g.readMinutes} min</p>
    <h3 style="margin:0 0 8px;font-size:18px">${esc(g.title)}</h3>
    <p style="margin:0;color:var(--muted);font-size:14.5px">${esc(g.summary)}</p></a>`).join('')}</div></div></section>`;
}

// Corrections and contact go through Google Forms. Their links live in data/site.json.
function pageForm(kind) {
  const url = kind === 'submit' ? D.site?.submit_form_url : D.site?.contact_form_url;
  if (!url) return notFound();
  const copy = kind === 'submit'
    ? ['Submit a record', 'Send a correction, a campaign promise, a vote, a funding record or a meeting, with a link to the source that supports it. Every submission is checked against its source before anything changes on the site.']
    : ['Contact', 'Questions, press requests and accessibility problems. Corrections to a record are best sent through the submission form so the source travels with them.'];
  return `<section class="hero"><div class="wrap"><p class="kicker">Civic Ledger Tulsa</p><h1>${copy[0]}</h1><p class="lede">${copy[1]}</p></div></section>
  <section class="block"><div class="wrap prose"><p><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Open the form</a></p>
  <p class="note">The form opens in Google Forms. No account is needed to send it.</p></div></section>`;
}
function showFormLinks() {
  const nav = document.getElementById('nav');
  if (D.site?.submit_form_url && !nav.querySelector('[href="#/submit"]')) nav.insertAdjacentHTML('beforeend', '<a href="#/submit">Submit</a>');
  if (D.site?.contact_form_url && !nav.querySelector('[href="#/contact"]')) nav.insertAdjacentHTML('beforeend', '<a href="#/contact">Contact</a>');
}

const notFound = () => `<section class="block"><div class="wrap"><h1>Page not found</h1><p><a href="#/">Back to the tracker</a></p></div></section>`;

// ---------- router ----------
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [p, a, b] = parts;
  const html = !p ? pageHome() : p === 'directory' ? pageDirectory() : p === 'official' ? pageOfficial(a, b) : p === 'record' ? pageRecord()
    : p === 'meetings' ? pageMeetings() : p === 'oversight' ? pageOversight() : p === 'about' ? pageAbout() : p === 'learn' ? pageLearn(a) : p === 'submit' || p === 'contact' ? pageForm(p) : notFound();
  app.innerHTML = html;
  document.querySelectorAll('nav#nav a').forEach((n) => n.classList.toggle('on', n.getAttribute('href') === '#/' + (p || '') || (p === 'official' && n.getAttribute('href') === '#/directory') || (p === 'learn' && n.getAttribute('href') === '#/learn')));
  const o = p === 'official' && officialById(a);
  document.title = o ? `${o.full_name} | Civic Ledger Tulsa` : 'Civic Ledger Tulsa';
  document.getElementById('nav').classList.remove('open');
  if (!b) window.scrollTo(0, 0);
}
function toggleNav(btn) { const n = document.getElementById('nav'); n.classList.toggle('open'); btn.setAttribute('aria-expanded', n.classList.contains('open')); }

// Meetings and the sync status are read straight from the repository, so the daily sync shows up
// without waiting for the site to rebuild. The copy deployed with the site is the fallback.
const LIVE = 'https://raw.githubusercontent.com/michelleburdex/CivicLedger/main/data/';
const getJson = (k, live) => (live ? fetch(LIVE + k + '.json', { cache: 'no-cache' }).then((r) => { if (!r.ok) throw r; return r.json(); }) : Promise.reject())
  .catch(() => fetch(`data/${k}.json`, { cache: 'no-cache' }).then((r) => r.json()));
Promise.all([['officials'], ['promises'], ['actions'], ['meetings', 1], ['committees'], ['oversight'], ['guides'], ['sync_status', 1], ['site']].map(([k, live]) =>
  getJson(k, live).then((j) => { D[k] = j; }).catch(() => { D[k] = k === 'sync_status' ? null : []; })))
  .then(() => { showFormLinks(); window.addEventListener('hashchange', route); route(); })
  .catch(() => { app.innerHTML = '<p class="wrap loading">The record could not be loaded. Please refresh the page.</p>'; });
