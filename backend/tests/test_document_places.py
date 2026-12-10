from contextlib import closing
import sqlite3

from fastapi.testclient import TestClient

from maha.api import create_app
from maha.india_reference import SCHEMA
from maha.ingestion import node
from maha.store import Store


def test_resolution_is_case_scoped_and_preserves_same_pair_decisions(tmp_path, monkeypatch):
    monkeypatch.delenv('NEO4J_URI', raising=False)
    store = Store(tmp_path / 'ledger')
    headers = {'Authorization': 'Bearer ' + store.create_user('reviewer', ['ONE', 'TWO', 'EMPTY'])}
    for case in ('ONE', 'TWO'):
        store.import_records('fixture.txt', case.encode(), 'fixture', True, case, [
            {'locator': {'line': 1}, 'facts': [node('Person', 'a', 'Example Name')]},
            {'locator': {'line': 2}, 'facts': [node('Person', 'b', 'Example Name')]},
        ])
    with TestClient(create_app(store)) as client:
        assert client.get('/api/candidates?case=EMPTY', headers=headers).json() == []
        assert client.get('/api/candidates?case=OTHER', headers=headers).status_code == 404
        one, = client.get('/api/candidates?case=ONE', headers=headers).json()
        two, = client.get('/api/candidates?case=TWO', headers=headers).json()
        assert one['id'] != two['id']
        assert len(one['left_sources']) == len(one['right_sources']) == 1
        body = {'state': 'accepted', 'reason': 'Example source review'}
        route = '/api/candidates/' + one['id']
        assert client.post(route + '?case=TWO', json=body, headers=headers).status_code == 404
        assert client.post(route + '?case=ONE', json=body, headers=headers).status_code == 200
        assert client.get('/api/candidates?case=TWO', headers=headers).json()[0]['state'] == 'pending'
        assert client.get('/api/candidates?case=ONE', headers=headers).json()[0]['state'] == 'accepted'
        assert len(client.get('/api/graph?case=ONE', headers=headers).json()['nodes']) == 1
        assert len(client.get('/api/graph?case=TWO', headers=headers).json()['nodes']) == 2


def test_source_backed_places_can_be_confirmed_and_unresolved(tmp_path, monkeypatch):
    monkeypatch.delenv('NEO4J_URI', raising=False)
    monkeypatch.delenv('MAHA_LOCAL_GEOCODER', raising=False)
    store = Store(tmp_path / 'ledger')
    headers = {'Authorization': 'Bearer ' + store.create_user('reviewer', ['PLACES', 'EMPTY'])}
    store.import_records('people.txt', b'fixture', 'fixture', True, 'PLACES', [
        {'locator': {'line': 1}, 'facts': [node('Person', 'local-person', 'Example Person')]},
    ])
    text = ('Example Person was seen at Kempegowda International Airport on 2001-05-17.\n'
            'Meeting occurred in Bengaluru, Karnataka on 2001-05-18 at 09:25 IST.\n'
            'Inspection occurred in Mysuru, Karnataka on 2001-05-18 at 09:55.\n'
            'Registered address: Unnamed Warehouse Annex.')
    with TestClient(create_app(store)) as client:
        result = client.post('/api/import/raw-text/PLACES', headers=headers,
                             json={'text': text, 'title': 'Example report', 'synthetic': True})
        assert result.status_code == 200
        rows = client.get('/api/places/PLACES', headers=headers).json()
        assert client.get('/api/places/EMPTY', headers=headers).json() == []
        presence = next(row for row in rows if row['place']['relation'] == 'reported_presence')
        city = next(row for row in rows if row['place']['subject'] == 'Meeting')
        unzoned = next(row for row in rows if row['place']['subject'] == 'Inspection')
        address = next(row for row in rows if row['place']['relation'] == 'address')
        assert all(row['review'] is None for row in rows)
        assert presence['event_time'] == '2001-05-17'
        assert city['place']['text'] == 'Bengaluru, Karnataka'
        assert city['event_time'] == '2001-05-18T03:55:00+00:00'
        assert city['time_basis'] == 'explicit_UTC'
        assert unzoned['event_time'] == '2001-05-18' and unzoned['time_basis'] == 'date_only'
        route = '/api/places/PLACES/' + presence['id']
        assert client.get('/api/places/EMPTY/' + presence['id'] + '/matches', headers=headers).status_code == 404
        candidate = client.get(route + '/matches', headers=headers).json()[0]
        assert candidate['geometry'] == 'point'
        city_route = '/api/places/PLACES/' + city['id']
        city_candidate = client.get(city_route + '/matches', headers=headers).json()[0]
        assert city_candidate['geometry'] == 'area'
        review = client.put(route, headers=headers, json={'status': 'confirmed', 'match_id': candidate['id'],
                                                         'person_id': 'local-person'})
        assert review.status_code == 200, review.text
        assert review.json()['person']['id'] == 'local-person'
        assert client.put(city_route, headers=headers, json={'status': 'confirmed', 'match_id': city_candidate['id']}).status_code == 200
        assert client.put('/api/places/PLACES/' + address['id'], headers=headers,
                          json={'status': 'unresolved'}).status_code == 200
        event, timed = client.get('/api/timeline?case=PLACES', headers=headers).json()
        assert event['kind'] == 'document_place' and event['event_time'] == '2001-05-17'
        assert timed['kind'] == 'document_place' and timed['event_time'] == city['event_time']
        assert client.get('/api/evidence/' + presence['id'], headers=headers).json()['passage'] in text
        graph = client.get('/api/graph?case=PLACES', headers=headers).json()
        assert not graph['edges']


def test_postal_context_ranks_area_candidates_and_keeps_source_offsets(tmp_path, monkeypatch):
    monkeypatch.delenv('NEO4J_URI', raising=False)
    monkeypatch.delenv('MAHA_LOCAL_GEOCODER', raising=False)
    path = tmp_path / 'places.sqlite3'
    with closing(sqlite3.connect(path)) as db, db:
        db.executescript(SCHEMA)
        db.executemany('INSERT INTO places VALUES (?,?,?,?,?,?,?,?)', [
            ('indira nagar', 'Indira Nagar', 'Lucknow', 'Uttar Pradesh', '226016', 26.88, 80.99, 'postal'),
            ('indira nagar', 'Indira Nagar', 'Bengaluru', 'Karnataka', '560038', 12.98, 77.64, 'postal'),
            ('devipur', 'Devipur', 'Barabanki', 'Uttar Pradesh', '', None, None, 'village'),
        ])
    monkeypatch.setenv('MAHA_INDIA_REFERENCE', str(path))
    store = Store(tmp_path / 'ledger')
    headers = {'Authorization': 'Bearer ' + store.create_user('reviewer', ['CASE'])}
    text = ('Recovery location: Indira Nagar\r\nDistrict: Lucknow\r\nState: Uttar Pradesh\r\nPIN: 226016\r\n'
            'The officer travelled to Devipur.\r\nReference number: 560038.')
    with TestClient(create_app(store)) as client:
        assert client.post('/api/import/raw-text/CASE', headers=headers, json={'text': text}).status_code == 200
        rows = client.get('/api/places/CASE', headers=headers).json()
        assert {row['place']['text'] for row in rows} == {'Indira Nagar', 'Devipur'}
        locality = next(row for row in rows if row['place']['text'] == 'Indira Nagar')
        locator = locality['locator']
        assert text[locator['place_start']:locator['place_end']] == 'Indira Nagar'
        assert 'PIN: 226016' in locality['passage']
        assert locality['event_time'] is None
        route = '/api/places/CASE/' + locality['id']
        first = client.get(route + '/matches', headers=headers).json()[0]
        assert first['name'] == 'Indira Nagar, Lucknow, Uttar Pradesh, 226016'
        assert first['geometry'] == 'area'
        assert client.put(route, headers=headers, json={'status': 'confirmed', 'match_id': first['id']}).status_code == 200
        assert client.get('/api/timeline?case=CASE', headers=headers).json() == []
