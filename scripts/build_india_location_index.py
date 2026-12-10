"""Build a replaceable offline reference index from public directory snapshots."""

import argparse
from contextlib import closing
import csv
import hashlib
import json
import sqlite3
from pathlib import Path
from tempfile import NamedTemporaryFile

from maha.india_reference import INDEX_PATH, PIN, SCHEMA, normalize


def coordinate(lat, lon):
    try:
        lat, lon = float(lat), float(lon)
    except (TypeError, ValueError):
        return None, None
    # Exclude blanks, zero placeholders and clearly out-of-country coordinates.
    return (lat, lon) if 6 <= lat <= 38 and 67 <= lon <= 98 else (None, None)


def post_rows(path):
    import re

    with path.open(encoding='utf-8-sig', newline='') as source:
        for row in csv.DictReader(source):
            name = re.sub(r'\s+(?:B\.?O\.?|S\.?O\.?|H\.?O\.?)(?:\s+\([^)]*\))?$', '', row['OfficeName'].strip(), flags=re.I)
            district, state = row['District'].title().strip(), row['StateName'].title().strip()
            pin = row['Pincode'].strip()
            if name and state and PIN.fullmatch(pin):
                yield (normalize(name), name, district, state, pin,
                       *coordinate(row.get('Latitude'), row.get('Longitude')), 'postal')


def village_rows(path):
    import pyarrow.parquet as pq

    fields = ['village_name', 'district_name', 'state_name']
    for batch in pq.ParquetFile(path).iter_batches(batch_size=8192, columns=fields):
        for row in batch.to_pylist():
            name = (row['village_name'] or '').strip()
            if name and row['district_name'] and row['state_name']:
                yield (normalize(name), name, row['district_name'] or '', row['state_name'] or '',
                       '', None, None, 'village')


def build(post, villages, output):
    output.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=output.parent, prefix='.india-reference-', delete=False) as temporary:
        staging = Path(temporary.name)
    try:
        with closing(sqlite3.connect(staging)) as db, db:
            db.executescript(SCHEMA)
            insert = 'INSERT OR IGNORE INTO places VALUES (?,?,?,?,?,?,?,?)'
            db.executemany(insert, post_rows(post))
            if villages:
                db.executemany(insert, village_rows(villages))
            counts = dict(db.execute('SELECT level, count(*) FROM places GROUP BY level'))
            if not counts.get('postal') or villages and not counts.get('village'):
                raise ValueError('No records read from a supplied directory')
            db.execute('ANALYZE')
        staging.replace(output)
    finally:
        staging.unlink(missing_ok=True)
    inputs = {}
    for source in filter(None, (post, villages)):
        with source.open('rb') as data:
            inputs[source.name] = hashlib.file_digest(data, 'sha256').hexdigest()
    return {'rows': counts, 'sha256': inputs}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--post', type=Path, required=True)
    parser.add_argument('--villages', type=Path)
    parser.add_argument('--output', type=Path, default=INDEX_PATH)
    args = parser.parse_args()
    print(json.dumps(build(args.post, args.villages, args.output), indent=2))
