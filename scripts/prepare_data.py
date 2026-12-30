"""One-time conversion of the Base44 export into the site's public data files.

Disputed promises and actions are left out of the public files, the same way
the Base44 site withheld them. Internal Base44 fields are dropped.
Usage: python3 scripts/prepare_data.py /path/to/export
"""
import json, sys, pathlib
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).resolve().parent.parent / 'data'
DROP = {'created_date', 'updated_date', 'created_by_id', 'is_sample'}
def load(n): return json.load(open(src / f'{n}.json'))
def clean(r): return {k: v for k, v in r.items() if k not in DROP and v not in (None, '', [])}
def dump(name, rows):
    json.dump(rows, open(out / f'{name}.json', 'w'), indent=1, ensure_ascii=False); print(name, len(rows))
dump('officials', sorted([clean(r) for r in load('Official')], key=lambda r: (r['office_type'], r['district'])))
dump('promises', [clean(r) for r in load('Promise') if r.get('verification_status') != 'Disputed'])
dump('actions', sorted([clean(r) for r in load('TrackRecord') if r.get('verification_status') != 'Disputed'], key=lambda r: r.get('date', ''), reverse=True))
dump('meetings', sorted([clean({k: v for k, v in r.items() if k not in ('recording_checked_on',)}) for r in load('Meeting')], key=lambda r: r['date']))
dump('committees', [clean(r) for r in load('Committee')])
dump('oversight', [clean(r) for r in load('OversightProject')])
