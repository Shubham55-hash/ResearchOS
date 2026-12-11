import socket
import uuid
from pathlib import Path
from types import SimpleNamespace
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.database import SessionLocal
from app.models.workspace import Workspace
from app.models.canvas import CanvasNode, CanvasEdge
from app.models.paper import Paper
from app.models.experiment import ExperimentRun
from app.models.snapshot import WorkspaceSnapshot
from app.models.dataset import Dataset
from app.models.agent_task import AgentTask
from app.services.experiment_runner import LocalExperimentRunner
from app.services.experiment_worker import _build_regressor
from app.services.snapshot_service import SnapshotService
from app.services.public_fetch import public_target, fetch_public_url

client = TestClient(app)


@pytest.fixture
def workspace():
    result = client.post('/api/v1/workspaces', json={'name': 'Review regression'})
    assert result.status_code == 201
    identifier = result.json()['id']
    yield identifier
    client.delete(f'/api/v1/workspaces/{identifier}')


def test_async_claim_is_committed_before_worker_and_only_runs_once(workspace, monkeypatch):
    import app.services.experiment_runner as runner
    rid = 'exp-' + uuid.uuid4().hex
    with SessionLocal() as db:
        db.add(ExperimentRun(id=rid, workspace_id=workspace, name='Race test', status='approved'))
        db.commit()
    calls = []
    def execute(run, db, already_claimed=False):
        assert already_claimed
        assert run.status == 'running'
        calls.append(run.id)
        run.status = 'completed'
        db.commit()
    monkeypatch.setattr(LocalExperimentRunner, 'run_experiment', execute)
    class ImmediateThread:
        def __init__(self, target, **kwargs): self.target = target
        def start(self): self.target()
    monkeypatch.setattr(runner.threading, 'Thread', ImmediateThread)
    url = f'/api/v1/workspaces/{workspace}/experiments/{rid}/run-async'
    response = client.post(url)
    assert response.status_code == 200
    assert response.json()['status'] == 'completed'
    assert client.post(url).status_code in {400, 409}
    assert calls == [rid]


def test_failed_worker_dispatch_returns_to_approved(workspace, monkeypatch):
    rid = 'exp-' + uuid.uuid4().hex
    with SessionLocal() as db:
        db.add(ExperimentRun(id=rid, workspace_id=workspace, name='Dispatch test', status='approved'))
        db.commit()
    def fail(*args, **kwargs): raise RuntimeError('Cannot create thread')
    monkeypatch.setattr(LocalExperimentRunner, 'run_experiment_async', fail)
    assert client.post(f'/api/v1/workspaces/{workspace}/experiments/{rid}/run-async').status_code == 503
    with SessionLocal() as db:
        assert db.get(ExperimentRun, rid).status == 'approved'


def test_copied_checkpoint_restore_keeps_original_graph(workspace):
    root = f'/api/v1/workspaces/{workspace}'
    first = client.post(root+'/graph/nodes', json={'node_type': 'topic', 'title': 'Group'}).json()
    second = client.post(root+'/graph/nodes', json={'node_type': 'note', 'title': 'Evidence', 'parent_id': first['id'], 'node_metadata': {'derived_from': first['id']}}).json()
    client.post(root+'/graph/edges', json={'source':first['id'], 'target':second['id'], 'label':'contains'})
    client.post(root+'/snapshots', json={'title':'Before copying', 'event_type':'checkpoint'})
    copied = client.post(root+'/duplicate')
    assert copied.status_code == 201
    copy_id = copied.json()['id']
    copy_root = f'/api/v1/workspaces/{copy_id}'
    try:
        original = client.get(root+'/graph').json()
        snapshots = client.get(copy_root+'/snapshots').json()
        checkpoint = next(s for s in snapshots if s['title']=='Before copying')
        assert {n['id'] for n in checkpoint['snapshot_data']['nodes']}.isdisjoint({first['id'], second['id']})
        restored = client.post(copy_root+f'/snapshots/{checkpoint["id"]}/restore')
        assert restored.status_code == 200
        assert len(client.get(copy_root+'/graph').json()['nodes']) == 2
        assert client.get(root+'/graph').json() == original
    finally:
        client.delete(copy_root)


def test_restore_error_is_atomic(workspace):
    with SessionLocal() as db:
        nid = 'node-'+uuid.uuid4().hex
        db.add(CanvasNode(id=nid, workspace_id=workspace, node_type='note', title='Keep me'))
        sid = 'snap-'+uuid.uuid4().hex
        db.add(WorkspaceSnapshot(id=sid, workspace_id=workspace, event_type='checkpoint', title='Invalid', snapshot_data={'nodes':[{'id':'bad','title':'Invalid','position_x':'not-a-number'}], 'edges':[]}))
        db.commit()
        with pytest.raises(ValueError): SnapshotService.restore_snapshot(workspace,sid,db)
        assert db.get(CanvasNode,nid).title == 'Keep me'


def test_ridge_alpha_is_used_and_validation_preserves_it():
    assert [_build_regressor('ridge', {'alpha': v}).alpha for v in (1,3,6,10)] == [1,3,6,10]
    assert LocalExperimentRunner.validate_configuration({'model_type':'ridge','alpha':3})['alpha'] == 3
    with pytest.raises(ValueError): LocalExperimentRunner.validate_configuration({'alpha':float('nan')})


def test_incompatible_models_are_never_silently_substituted():
    from app.services.experiment_worker import _build_classifier
    with pytest.raises(ValueError): _build_classifier('ridge', {})
    with pytest.raises(ValueError): _build_regressor('logistic_regression', {})
    for template, model in [('classification', 'ridge'), ('regression', 'logistic_regression')]:
        with pytest.raises(ValueError):
            LocalExperimentRunner.validate_configuration({'model_type': model}, template_type=template)


def test_empty_rolling_windows_remove_all_rolling_features():
    import pandas as pd
    from app.services.experiment_worker import _build_electricity_features
    frame = pd.DataFrame({'demand_mw': range(80), 'temperature_c': [20]*80, 'hour_of_day': [1]*80, 'day_of_week': [1]*80, 'is_weekend': [0]*80})
    full = _build_electricity_features(frame, [1,24], [24], False, False)
    ablated = _build_electricity_features(frame, [1,24], [], False, False)
    assert full[1].shape[1] == ablated[1].shape[1] + 1
    assert not any('rolling' in name for name in ablated[4])
    assert (full[2] == ablated[2]).all()


def test_share_administration_requires_owner(workspace, monkeypatch):
    monkeypatch.setenv('RESEARCHOS_OWNER_TOKEN', 'owner-secret')
    root = f'/api/v1/workspaces/{workspace}/share'
    assert client.post(root+'/link').status_code == 401
    assert client.get(root+'/links').status_code == 401
    headers = {'Authorization': 'Bearer owner-secret'}
    token = client.post(root+'/link', headers=headers).json()['share_token']
    assert client.post(root+f'/links/{token}/revoke').status_code == 401
    assert client.get(f'/api/v1/workspaces/shared/{token}').status_code == 200
    assert client.post(root+f'/links/{token}/revoke', headers=headers).status_code == 200


def test_html_passport_seed_is_escaped(workspace):
    payload = '<img src=x onerror=alert(1)>'
    with SessionLocal() as db:
        db.add(ExperimentRun(id='exp-'+uuid.uuid4().hex, workspace_id=workspace, name='Imported', status='completed', passport={'random_seed':payload}))
        db.commit()
    report = client.get(f'/api/v1/workspaces/{workspace}/export/report.html')
    assert report.status_code == 200
    assert payload not in report.text
    assert '&lt;img' in report.text


def test_workspace_copy_preserves_registered_experiment_dataset(workspace, tmp_path):
    path = tmp_path/'uploaded.csv'
    path.write_text('feature,target\n1,2\n3,4\n')
    did = 'ds-'+uuid.uuid4().hex
    with SessionLocal() as db:
        db.add(Dataset(id=did, workspace_id=workspace, name='Uploaded', file_path=str(path), checksum='test'))
        db.add(ExperimentRun(id='exp-'+uuid.uuid4().hex, workspace_id=workspace, name='Uses upload', configuration={'dataset_id':did}, passport={'configuration':{'dataset_id':did}}))
        db.commit()
    copied = client.post(f'/api/v1/workspaces/{workspace}/duplicate').json()['id']
    try:
        with SessionLocal() as db:
            run = db.query(ExperimentRun).filter_by(workspace_id=copied).one()
            dataset = db.query(Dataset).filter_by(workspace_id=copied).one()
            assert dataset.id != did
            assert run.configuration['dataset_id'] == dataset.id
            assert run.passport['configuration']['dataset_id'] == dataset.id
            assert LocalExperimentRunner.validate_configuration(run.configuration, db=db, workspace_id=copied)['dataset_path'] == str(path.resolve())
    finally:
        client.delete(f'/api/v1/workspaces/{copied}')


@pytest.mark.parametrize('ip', ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','::1','::ffff:127.0.0.1','0.0.0.0'])
def test_private_dns_destinations_are_blocked(ip, monkeypatch):
    monkeypatch.setattr(socket,'getaddrinfo',lambda *a, **k:[(socket.AF_INET,socket.SOCK_STREAM,6,'',(ip,80))])
    with pytest.raises(ValueError, match='Private'): public_target('http://example.com/')


def test_redirect_to_private_service_is_blocked_before_connection(monkeypatch):
    import app.services.public_fetch as fetcher
    def resolve(host,*a,**k):
        ip = '93.184.216.34' if host == 'public.example' else '127.0.0.1'
        return [(socket.AF_INET,socket.SOCK_STREAM,6,'',(ip,80))]
    connections = []
    monkeypatch.setattr(socket,'getaddrinfo',resolve)
    monkeypatch.setattr(socket,'create_connection',lambda address, **k: connections.append(address) or object())
    class Connection:
        def __init__(self,*a,**k): pass
        def request(self,*a,**k): pass
        def getresponse(self): return SimpleNamespace(status=302,getheader=lambda key:'http://internal.example/secret')
        def close(self): pass
    monkeypatch.setattr(fetcher.http.client,'HTTPConnection',Connection)
    with pytest.raises(ValueError, match='Private'): fetch_public_url('http://public.example')
    assert connections == [('93.184.216.34',80)]


def test_dataset_authorization_precedes_schema_read(workspace, tmp_path, monkeypatch):
    from app.services.dataset_service import DatasetService
    private = tmp_path/'private.csv'
    private.write_text('private_column,target\n1,2\n')
    reads=[]
    monkeypatch.setattr(DatasetService,'validate_compatibility',lambda **kwargs: reads.append(kwargs))
    with SessionLocal() as db:
        with pytest.raises(ValueError,match='registered workspace dataset'):
            LocalExperimentRunner.validate_configuration({'dataset_path':str(private)}, db=db, workspace_id=workspace, template_type='regression')
    assert reads == []


def test_original_pdf_needs_owner_session_and_managed_path(workspace, tmp_path, monkeypatch):
    from app.services.paper_analyst import UPLOAD_DIR
    pdf = Path(UPLOAD_DIR)/('review-'+uuid.uuid4().hex+'.pdf')
    pdf.write_bytes(b'%PDF-test')
    monkeypatch.setenv('RESEARCHOS_OWNER_TOKEN','test-owner-token')
    with SessionLocal() as db:
        paper=Paper(workspace_id=workspace,title='Original',local_pdf_path=str(pdf))
        db.add(paper); db.commit(); pid=paper.id
    url=f'/api/v1/workspaces/{workspace}/papers/{pid}/file'
    try:
        assert client.get(url).status_code == 401
        assert client.get(url,headers={'Authorization':'Bearer wrong'}).status_code == 401
        response=client.get(url,headers={'Authorization':'Bearer test-owner-token'})
        assert response.status_code == 200 and response.content == b'%PDF-test'
        with SessionLocal() as db:
            db.get(Paper,pid).local_pdf_path=str(tmp_path/'outside.pdf'); db.commit()
        (tmp_path/'outside.pdf').write_bytes(b'private')
        assert client.get(url,headers={'Authorization':'Bearer test-owner-token'}).status_code == 403
    finally:
        pdf.unlink()


def test_redirect_cannot_bypass_propose_permission(workspace):
    from app.services.agents.registry import initialize
    from app.services.agents.controller import agent_controller
    with SessionLocal() as db:
        agent=initialize(workspace,db)[0]
        agent.configuration={**agent.configuration,'allowed_tools':['read_workspace']}
        task=AgentTask(id='task-'+uuid.uuid4().hex, workspace_id=workspace,agent_name='Original',task_description='Review notes',status='proposed',task_input={},proposed_action={},evidence_explanation='',confidence_explanation='')
        db.add(task); db.commit()
        with pytest.raises(ValueError, match='not allowed'):
            agent_controller.redirect_task(task,agent.id,'Test',db)
        db.refresh(task)
        assert task.agent_name == 'Original' and task.proposed_action == {}


def test_local_pdf_session_requires_trusted_origin():
    with TestClient(app, base_url='http://127.0.0.1:8000', client=('127.0.0.1', 50000)) as local:
        assert local.post('/api/v1/session/local', headers={'Origin':'https://attacker.example'}).status_code == 403
        assert local.post('/api/v1/session/local').status_code == 403
        response = local.post('/api/v1/session/local', headers={'Origin':'http://127.0.0.1:5173'})
        assert response.status_code == 200
        assert 'HttpOnly' in response.headers['set-cookie']
    with TestClient(app, base_url='http://127.0.0.1:8000', client=('192.168.0.2', 50000)) as remote:
        assert remote.post('/api/v1/session/local', headers={'Origin':'http://127.0.0.1:5173'}).status_code == 403


def test_registered_dataset_paths_remain_workspace_scoped(workspace, tmp_path):
    path=tmp_path/'registered.csv'
    path.write_text('feature,target\n1,2\n3,4\n')
    did='ds-'+uuid.uuid4().hex
    with SessionLocal() as db:
        db.add(Dataset(id=did, workspace_id=workspace, name='Registered', file_path=str(path), checksum='test', version='test'))
        db.commit()
        normalized=LocalExperimentRunner.validate_configuration({'dataset_id':did}, db=db, workspace_id=workspace)
        assert Path(normalized['dataset_path']) == path.resolve()
        with pytest.raises(ValueError):
            LocalExperimentRunner.validate_configuration({'dataset_path':str(path)}, db=db, workspace_id='other')
