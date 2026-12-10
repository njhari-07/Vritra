"""Offline names and postal context from India Post and the LGD village roster."""

from contextlib import closing, contextmanager
from pathlib import Path
import os
import re
import sqlite3
import unicodedata

from .project_paths import PROJECT_ROOT
from .store import uid

INDEX_PATH = PROJECT_ROOT / 'data/private/india-location/reference.sqlite3'
PIN = re.compile(r'(?<!\w)[1-9]\d{5}(?!\w)')
AREA_WORD = re.compile(r'[^\W_]+')
SCHEMA = """
CREATE TABLE places (
    name_key TEXT, name TEXT, district TEXT, state TEXT, pin TEXT,
    lat REAL, lon REAL, level TEXT,
    PRIMARY KEY (name_key, district, state, pin, level)
) WITHOUT ROWID;
CREATE INDEX postal_pin ON places(pin) WHERE pin != '';
"""


def normalize(value):
    return ' '.join(AREA_WORD.findall(unicodedata.normalize('NFKC', value).casefold()))


@contextmanager
def reference():
    path = Path(os.getenv('MAHA_INDIA_REFERENCE', str(INDEX_PATH))).resolve()
    if not path.is_file():
        yield None
        return
    with closing(sqlite3.connect(path.as_uri() + '?mode=ro', uri=True)) as db:
        db.row_factory = sqlite3.Row
        yield db


def known_names(names):
    names = sorted(set(names))
    result = set()
    with reference() as db:
        if db is None:
            return result
        for i in range(0, len(names), 300):
            batch = names[i:i + 300]
            placeholders = ','.join('?' for _ in batch)
            result.update(row[0] for row in db.execute(
                f'SELECT DISTINCT name_key FROM places WHERE name_key IN ({placeholders})', batch))
    return result


def address_terms(query):
    words = query.split()
    return { ' '.join(words[i:i + size]) for i in range(len(words))
            for size in range(1, min(6, len(words) - i) + 1)
            if len(' '.join(words[i:i + size])) >= 4 }


def postal_matches(query):
    terms = sorted(address_terms(query))
    pins = PIN.findall(query)
    padded = f' {query} '
    with reference() as db:
        if db is None or not terms:
            return []
        placeholders = ','.join('?' for _ in terms)
        # Candidate retrieval only. A matching PIN confirms postal context, not a street address.
        found = list(db.execute(f"""
            SELECT * FROM places WHERE level='postal' AND lat IS NOT NULL
              AND name_key IN ({placeholders}) LIMIT 2000
        """, terms))
        for pin in pins:
            found.extend(db.execute("""
                SELECT * FROM places WHERE pin=? AND lat IS NOT NULL AND level='postal' LIMIT 300
            """, (pin,)))

    # Nearby state and district names help distinguish repeated post-office names.
    result = {}
    for row in found:
        name = row['name_key']
        name_match = name in terms
        state = normalize(row['state'])
        district = normalize(row['district'])
        state_match = bool(state) and f' {state} ' in padded
        district_match = bool(district) and f' {district} ' in padded
        pin_match = row['pin'] in pins
        if not name_match and not pin_match:
            continue
        if pins and not pin_match:
            continue
        state_key = (name, row['district'], row['state'], row['pin'])
        rank = 26 + (12 if name_match else 0) + (14 if pin_match else 0)
        rank += (5 if state_match else 0) + (6 if district_match else 0)
        if name_match:
            rank += min(6, len(name.split()))
        result[state_key] = (rank, {
            'id': 'postal:' + uid(*state_key),
            'name': ', '.join(dict.fromkeys(filter(None, [
                row['name'], row['district'], row['state'], row['pin'],
            ]))),
            'lat': row['lat'], 'lon': row['lon'], 'geometry': 'area',
            'level': 'postal', 'bounds': None, 'provider': 'India Post reference',
        })
    return sorted(result.values(), key=lambda item: (-item[0], item[1]['name']))[:12]
