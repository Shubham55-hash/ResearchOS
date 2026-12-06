import { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { Button } from '../ui/Button';
import { CanvasNodeResponse, GraphStateResponse } from '../../types/api';

const relationships = ['supports', 'contradicts', 'related to', 'derived from', 'uses dataset', 'implements method', 'answers question', 'tests hypothesis', 'produces result', 'reproduces', 'extends', 'cites', 'fixes'];

export function NodeAnnotations({ nodeId }: { nodeId: string }) {
  const { activeWorkspaceId, triggerGraphRefresh, setSelectedItem, setTimelineExpanded } = useWorkspaceStore();
  const [graph, setGraph] = useState<GraphStateResponse | null>(null);
  const [kind, setKind] = useState('notes');
  const [text, setText] = useState('');
  const [reference, setReference] = useState('');
  const [tags, setTags] = useState('');
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [relationship, setRelationship] = useState('related to');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (!activeWorkspaceId) return;
    const data = await apiClient.getGraph(activeWorkspaceId); setGraph(data);
    const node = data.nodes.find(n => n.id === nodeId);
    setTags((node?.node_metadata.tags || []).join(', ')); setSource(node?.source || '');
  };
  useEffect(() => { setGraph(null); setText(''); setReference(''); setTarget(''); void load().catch(() => setError('Could not load item details.')); }, [nodeId, activeWorkspaceId]);
  const perform = async (work: () => Promise<unknown>) => {
    setError(''); setBusy(true);
    try { await work(); await load(); triggerGraphRefresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(false); }
  };
  const node = graph?.nodes.find(n => n.id === nodeId);
  if (!node || !activeWorkspaceId) return error ? <p role="alert">{error}</p> : <p className="text-xs text-slate-500">Loading annotations…</p>;
  const inputClass = 'w-full border border-slate-200 rounded-lg p-2 text-xs';
  return <section className="space-y-3 border-t pt-4">
    {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
    <label className="block text-xs">Tags, separated by commas<input className={inputClass} value={tags} onChange={e => setTags(e.target.value)} /></label>
    <label className="block text-xs">Source URL or reference<input className={inputClass} value={source} onChange={e => setSource(e.target.value)} /></label>
    <Button size="xs" disabled={busy} onClick={() => perform(() => apiClient.updateNode(activeWorkspaceId, nodeId, { source, node_metadata: { ...node.node_metadata, tags: tags.split(',').map(s => s.trim()).filter(Boolean) } }))}>Save references</Button>
    {/^(https?):\/\//i.test(source) && <a className="block text-xs text-teal-800 underline" href={source} target="_blank" rel="noreferrer">View source</a>}
    <h4 className="text-sm font-medium">Notes and evidence</h4>
    {(['notes', 'highlights', 'comments'] as const).map(key => <div key={key}>{Array.isArray(node.node_metadata[key]) && node.node_metadata[key].map((entry: {id: string; text: string; reference?: string}) => <div key={entry.id} className="mb-2 rounded-lg bg-slate-50 p-3 text-xs"><span className="text-slate-500">{key}</span><p className="whitespace-pre-wrap">{entry.text}</p>{entry.reference && <p className="text-slate-500">{entry.reference}</p>}</div>)}</div>)}
    <select aria-label="Annotation type" className={inputClass} value={kind} onChange={e => setKind(e.target.value)}><option value="notes">Note</option><option value="highlights">Highlight</option><option value="comments">Comment</option></select>
    <textarea aria-label="Annotation text" className={inputClass} rows={3} value={text} onChange={e => setText(e.target.value)} />
    <input aria-label="Page or section reference" placeholder="Page or section (optional)" className={inputClass} value={reference} onChange={e => setReference(e.target.value)} />
    <Button size="xs" disabled={busy || !text.trim()} onClick={() => perform(async () => { await apiClient.organization<CanvasNodeResponse>(activeWorkspaceId, `/nodes/${nodeId}/annotations`, {kind, text, reference: reference || null}); setText(''); setReference(''); })}>Add annotation</Button>
    <h4 className="text-sm font-medium">Relationships</h4>
    {graph?.edges.filter(e => e.source === nodeId || e.target === nodeId).map(e => <p key={e.id} className="text-xs">{graph.nodes.find(n => n.id === e.source)?.title} → {e.label || 'related to'} → {graph.nodes.find(n => n.id === e.target)?.title}</p>)}
    <select aria-label="Relationship target" className={inputClass} value={target} onChange={e => setTarget(e.target.value)}><option value="">Connect to an item</option>{graph?.nodes.filter(n => n.id !== nodeId).map(n => <option key={n.id} value={n.id}>{n.title}</option>)}</select>
    <select aria-label="Relationship type" className={inputClass} value={relationship} onChange={e => setRelationship(e.target.value)}>{relationships.map(r => <option key={r}>{r}</option>)}</select>
    <Button size="xs" disabled={busy || !target} onClick={() => perform(() => apiClient.createEdge(activeWorkspaceId, {source: nodeId, target, label: relationship}))}>Connect</Button>
    <div className="flex flex-wrap gap-2 pt-2">
      <Button size="xs" variant="outline" disabled={busy} onClick={() => perform(() => apiClient.createNode(activeWorkspaceId, {node_type: node.node_type, title: `${node.title.slice(0,240)} (copy)`, summary: node.summary, source: node.source, node_metadata: {...node.node_metadata, run_id: undefined, copied_from: node.id}, position_x: node.position_x + 80, position_y: node.position_y + 80}))}>Duplicate</Button>
      <Button size="xs" variant="outline" disabled={busy} onClick={() => perform(async () => { await apiClient.submitAgentTask(activeWorkspaceId, {task_description: `Analyze ${node.title}`, task_input: { node_id: nodeId }}); setTimelineExpanded(true); })}>Request analysis</Button>
      <Button size="xs" variant="ghost" disabled={busy} onClick={() => { if (window.confirm('Delete this item and its connections?')) void perform(async () => { await apiClient.deleteNode(activeWorkspaceId, nodeId); setSelectedItem(null); }); }}>Delete item</Button>
    </div>
  </section>;
}
