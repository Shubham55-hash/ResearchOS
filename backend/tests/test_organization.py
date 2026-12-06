from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_organization_review_persistence_and_isolation():
    workspace = client.post('/api/v1/workspaces', json={'name': 'Organization test'}).json()['id']
    other = client.post('/api/v1/workspaces', json={'name': 'Other workspace'}).json()['id']
    root = f'/api/v1/workspaces/{workspace}'
    def add(title, kind='note'):
        response = client.post(root + '/graph/nodes', json={'node_type': kind, 'title': title, 'summary': 'Solar energy forecasting electricity demand prediction'})
        assert response.status_code == 201
        return response.json()['id']
    try:
        first = add('Solar energy electricity forecasting', 'webpage')
        second = add('Solar energy electricity demand', 'notebook')
        suggestions = client.get(root + '/organization/suggestions').json()
        assert {s['kind'] for s in suggestions} == {'topic', 'relationship'}
        assert client.get(root + '/graph').json()['edges'] == []
        topic = next(s for s in suggestions if s['kind'] == 'topic')
        related = next(s for s in suggestions if s['kind'] == 'relationship')
        assert client.post(f'/api/v1/workspaces/{other}/organization/suggestions/{topic["id"]}/decide', json={'decision': 'accept'}).status_code == 404
        assert client.post(root + f'/organization/suggestions/{topic["id"]}/decide', json={'decision': 'accept'}).status_code == 200
        assert client.post(root + f'/organization/suggestions/{topic["id"]}/decide', json={'decision': 'accept'}).status_code == 409
        assert client.post(root + f'/organization/suggestions/{related["id"]}/decide', json={'decision': 'reject'}).status_code == 200
        manual = client.post(root + '/graph/edges', json={'source': first, 'target': second, 'label': 'supports'}).json()['id']
        assert client.post(root + '/organization/suggestions').json()['created'] == 0
        graph = client.get(root + '/graph').json()
        assert manual in [e['id'] for e in graph['edges']]
        group = next(n for n in graph['nodes'] if n['node_type'] == 'topic')
        changed = client.put(root + f'/organization/topics/{group["id"]}', json={'title': 'Energy systems', 'node_ids': [first], 'collapsed': True})
        assert changed.status_code == 200
        assert changed.json()['node_metadata']['node_ids'] == [first]
        assert client.post(root + f'/organization/nodes/{first}/annotations', json={'kind': 'highlights', 'text': 'Rare photovoltaic evidence', 'reference': 'Page 7'}).status_code == 200
        hits = client.get(root + '/organization/search?q=photovoltaic').json()
        assert hits[0]['node_id'] == first
        assert client.get(f'/api/v1/workspaces/{other}/organization/search?q=photovoltaic').json() == []
        assert client.get(root + '/organization/search?q=Energy%20systems').json()
        saved = next(n for n in client.get(root + '/graph').json()['nodes'] if n['id'] == first)
        assert saved['node_metadata']['highlights'][0]['reference'] == 'Page 7'
    finally:
        client.delete(root)
        client.delete(f'/api/v1/workspaces/{other}')


def test_empty_text_and_annotation_validation():
    workspace = client.post('/api/v1/workspaces', json={'name': 'Empty text'}).json()['id']
    root = f'/api/v1/workspaces/{workspace}'
    try:
        assert client.post(root + '/graph/nodes', json={'node_type': 'note', 'title': '   '}).status_code == 422
        for title in ['the', 'and']:
            assert client.post(root + '/graph/nodes', json={'node_type': 'note', 'title': title}).status_code == 201
        assert client.post(root + '/organization/suggestions').json()['created'] == 0
    finally:
        client.delete(root)
