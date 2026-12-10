from types import SimpleNamespace

import pytest

from maha import doctor, graph
from maha.store import Store


@pytest.mark.parametrize('synchronized,count', [(True, 0), (True, 10), (False, 10)])
def test_doctor_checks_projection_revision_not_node_count(tmp_path, monkeypatch, synchronized, count):
    store = Store(tmp_path / 'ledger')
    revision = store.graph_revision()
    queries = []
    closed = []

    class Session:
        def __enter__(self): return self
        def __exit__(self, *args): pass
        def run(self, query):
            queries.append(query)
            return SimpleNamespace(single=lambda: {'cnt': count})

    class Projection:
        driver = SimpleNamespace(session=Session)
        def revision(self): return revision if synchronized else ('another-ledger', revision[1])
        def close(self): closed.append(True)

    monkeypatch.setattr(graph, 'NeoGraph', Projection)
    monkeypatch.setattr(doctor, 'check_port', lambda *a, **k: True)
    monkeypatch.setattr(doctor, 'check_api_health', lambda *a, **k: {'status': 'ONLINE'})
    monkeypatch.setattr(doctor.shutil, 'which', lambda name: '/usr/bin/docker')
    monkeypatch.setattr(doctor.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=0))
    report = doctor.diagnose_system(str(store.root))
    assert report['checks']['neo4j']['status'] == ('PASS' if synchronized else 'WARN')
    assert all(':Maha:Entity' in query and ':MAHA' not in query for query in queries)
    assert closed == [True]


def test_doctor_does_not_treat_a_stale_docker_socket_as_ready(tmp_path, monkeypatch):
    monkeypatch.setattr(doctor, 'check_port', lambda *a, **k: False)
    monkeypatch.setattr(doctor, 'check_api_health', lambda *a, **k: {'status': 'ONLINE'})
    monkeypatch.setattr(doctor.shutil, 'which', lambda name: '/usr/bin/docker')
    monkeypatch.setattr(doctor.subprocess, 'run', lambda *a, **k: SimpleNamespace(returncode=1))
    report = doctor.diagnose_system(str(tmp_path / 'ledger'))
    assert report['checks']['docker']['status'] == 'WARN'
