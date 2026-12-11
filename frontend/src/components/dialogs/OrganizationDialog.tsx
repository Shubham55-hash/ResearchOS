import React, { useState, useEffect, useCallback } from 'react';
import {
  Layers,
  Sparkles,
  Check,
  X,
  RefreshCw,
  GitBranch,
  AlertCircle,
  Tag
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { CanvasEdgeResponse, CanvasNodeResponse } from '../../types/api';

interface OrgSuggestion {
  id: string;
  kind: 'topic' | 'relationship';
  status: 'proposed' | 'accepted' | 'rejected';
  payload: {
    title?: string;
    explanation?: string;
    keywords?: string[];
    node_ids?: string[];
    confidence?: number;
    similarity?: number;
    source?: string;
    target?: string;
    relationship?: string;
  };
  created_at: string;
}

export const OrganizationDialog: React.FC = () => {
  const {
    isOrganizationDialogOpen,
    setOrganizationDialogOpen,
    activeWorkspaceId,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [suggestions, setSuggestions] = useState<OrgSuggestion[]>([]);
  const [graphNodes, setGraphNodes] = useState<CanvasNodeResponse[]>([]);
  const [graphEdges, setGraphEdges] = useState<CanvasEdgeResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'all' | 'topic' | 'relationship' | 'manage'>('all');
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicMembers, setTopicMembers] = useState<string[]>([]);
  const [topicCollapsed, setTopicCollapsed] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [savingTopic, setSavingTopic] = useState(false);

  const loadSuggestions = useCallback(async () => {
    if (!activeWorkspaceId) return;
    setLoading(true);
    setError(null);
    try {
      const [data, graph] = await Promise.all([
        apiClient.organization<OrgSuggestion[]>(activeWorkspaceId, '/suggestions', undefined, 'GET'),
        apiClient.getGraph(activeWorkspaceId),
      ]);
      setSuggestions(Array.isArray(data) ? data : []);
      setGraphNodes(graph.nodes || []);
      setGraphEdges(graph.edges || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load organization suggestions.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    if (isOrganizationDialogOpen && activeWorkspaceId) {
      loadSuggestions();
    }
  }, [isOrganizationDialogOpen, activeWorkspaceId, loadSuggestions]);

  const handleGenerate = async () => {
    if (!activeWorkspaceId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await apiClient.organization<{ created: number }>(activeWorkspaceId, '/suggestions', {}, 'POST');
      await loadSuggestions();
      addTimelineEvent({
        agent: 'Librarian Agent',
        action: `Generated ${res.created} automatic organization suggestion(s)`,
        status: 'completed',
        details: 'TF-IDF & keyword similarity clustering across workspace nodes.',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to generate organization suggestions.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDecide = async (id: string, decision: 'accept' | 'reject') => {
    if (!activeWorkspaceId) return;
    setDecidingId(id);
    setError(null);
    try {
      await apiClient.organization(activeWorkspaceId, `/suggestions/${id}/decide`, { decision }, 'POST');
      await loadSuggestions();
      triggerGraphRefresh();
      addTimelineEvent({
        agent: 'Researcher',
        action: `${decision === 'accept' ? 'Accepted' : 'Rejected'} organization suggestion`,
        status: decision === 'accept' ? 'completed' : 'warning',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to update suggestion.');
    } finally {
      setDecidingId(null);
    }
  };

  const filtered = suggestions.filter((s) => tab === 'all' || s.kind === tab);
  const topicNodes = graphNodes.filter((n) => n.node_type === 'topic' && n.status !== 'merged');
  const memberCandidates = graphNodes.filter((n) => n.node_type !== 'topic');

  const startEditTopic = (topic: CanvasNodeResponse) => {
    const contained = graphEdges
      .filter((e) => e.source === topic.id && e.label === 'contains')
      .map((e) => e.target);
    const metaIds = Array.isArray(topic.node_metadata?.node_ids) ? topic.node_metadata.node_ids : [];
    setEditingTopicId(topic.id);
    setTopicTitle(topic.title);
    setTopicMembers(Array.from(new Set([...contained, ...metaIds])));
    setTopicCollapsed(Boolean(topic.node_metadata?.collapsed));
    setMergeSourceId('');
  };

  const handleSaveTopic = async (topicId: string) => {
    if (!activeWorkspaceId || !topicTitle.trim()) return;
    setSavingTopic(true);
    setError(null);
    try {
      await apiClient.organization(
        activeWorkspaceId,
        `/topics/${topicId}`,
        { title: topicTitle.trim(), node_ids: topicMembers, collapsed: topicCollapsed },
        'PUT'
      );
      setEditingTopicId(null);
      await loadSuggestions();
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update topic.');
    } finally {
      setSavingTopic(false);
    }
  };

  const handleMergeTopic = async (targetTopicId: string) => {
    if (!activeWorkspaceId || !mergeSourceId || mergeSourceId === targetTopicId) return;
    setSavingTopic(true);
    setError(null);
    try {
      await apiClient.organization(
        activeWorkspaceId,
        `/topics/${targetTopicId}/merge`,
        { source_id: mergeSourceId },
        'POST'
      );
      setMergeSourceId('');
      setEditingTopicId(null);
      await loadSuggestions();
      triggerGraphRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to merge topics.');
    } finally {
      setSavingTopic(false);
    }
  };

  return (
    <Dialog
      isOpen={isOrganizationDialogOpen}
      onClose={() => setOrganizationDialogOpen(false)}
      title="Automatic Research Organization"
      description="TF-IDF topic clustering and semantic relationships — proposals require researcher approval"
      maxWidth="2xl"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'topic', 'relationship', 'manage'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                  tab === t
                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                    : 'text-slate-600 hover:bg-slate-100 border border-transparent'
                }`}
              >
                {t === 'all'
                  ? `All (${suggestions.length})`
                  : t === 'manage'
                  ? `Manage Topics (${topicNodes.length})`
                  : `${t}s`}
              </button>
            ))}
          </div>

          <Button
            variant="primary"
            size="sm"
            icon={<Sparkles className="h-3.5 w-3.5" />}
            loading={generating}
            onClick={handleGenerate}
          >
            Analyze &amp; Suggest
          </Button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="py-10 text-center text-xs text-slate-500">
            <RefreshCw className="h-5 w-5 animate-spin text-teal-600 mx-auto mb-2" />
            Loading organization suggestions...
          </div>
        ) : tab === 'manage' ? (
          <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
            {topicNodes.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 bg-slate-50/70 rounded-xl border border-slate-200/80">
                No topic clusters on the canvas yet. Accept a topic suggestion or add a Topic node.
              </div>
            ) : (
              topicNodes.map((topic) => {
                const isEditing = editingTopicId === topic.id;
                const otherTopics = topicNodes.filter((t) => t.id !== topic.id);
                const memberCount = graphEdges.filter((e) => e.source === topic.id && e.label === 'contains').length;
                return (
                  <div key={topic.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-slate-900">{topic.title}</div>
                        <div className="text-[11px] text-slate-500">
                          {memberCount} member item(s) &middot; {topic.node_metadata?.collapsed ? 'Collapsed' : 'Expanded'}
                        </div>
                      </div>
                      <Button
                        variant="outline"
                        size="xs"
                        onClick={() => (isEditing ? setEditingTopicId(null) : startEditTopic(topic))}
                      >
                        {isEditing ? 'Close' : 'Edit / Merge'}
                      </Button>
                    </div>

                    {isEditing && (
                      <div className="pt-2 border-t border-slate-100 space-y-3">
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-500 uppercase mb-1">Topic Title</label>
                          <input
                            type="text"
                            value={topicTitle}
                            onChange={(e) => setTopicTitle(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={topicCollapsed}
                            onChange={(e) => setTopicCollapsed(e.target.checked)}
                          />
                          <span>Collapse member nodes on canvas</span>
                        </label>
                        <div>
                          <div className="text-[10px] font-semibold text-slate-500 uppercase mb-1">Member Items</div>
                          <div className="max-h-32 overflow-y-auto space-y-1 border border-slate-200 rounded-lg p-2 bg-slate-50/50">
                            {memberCandidates.map((cand) => (
                              <label key={cand.id} className="flex items-center gap-2 text-[11px] cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={topicMembers.includes(cand.id)}
                                  onChange={(e) => {
                                    setTopicMembers((prev) =>
                                      e.target.checked ? [...prev, cand.id] : prev.filter((id) => id !== cand.id)
                                    );
                                  }}
                                />
                                <span className="truncate">{cand.title}</span>
                                <span className="text-[10px] text-slate-400 font-mono">({cand.node_type})</span>
                              </label>
                            ))}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Button variant="primary" size="xs" loading={savingTopic} onClick={() => handleSaveTopic(topic.id)}>
                            Save Topic Changes
                          </Button>
                          {otherTopics.length > 0 && (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={mergeSourceId}
                                onChange={(e) => setMergeSourceId(e.target.value)}
                                className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] bg-white"
                              >
                                <option value="">Merge another topic into this...</option>
                                {otherTopics.map((ot) => (
                                  <option key={ot.id} value={ot.id}>{ot.title}</option>
                                ))}
                              </select>
                              <Button
                                variant="outline"
                                size="xs"
                                disabled={!mergeSourceId || savingTopic}
                                onClick={() => handleMergeTopic(topic.id)}
                              >
                                Merge
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 bg-slate-50/70 rounded-xl border border-slate-200/80">
            <Layers className="h-6 w-6 text-slate-400 mx-auto mb-2" />
            <div className="font-semibold text-slate-700">No organization suggestions yet</div>
            <p className="mt-1 text-slate-400 max-w-sm mx-auto">
              Click &ldquo;Analyze &amp; Suggest&rdquo; to cluster related nodes into topics and detect potential relationships.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
            {filtered.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-xl border border-slate-200/90 bg-white hover:border-teal-200 transition-colors space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {s.kind === 'topic' ? (
                      <Layers className="h-4 w-4 text-sky-600 shrink-0" />
                    ) : (
                      <GitBranch className="h-4 w-4 text-teal-600 shrink-0" />
                    )}
                    <span className="text-xs font-semibold text-slate-900">
                      {s.kind === 'topic'
                        ? s.payload.title || 'Suggested Topic Cluster'
                        : `Relationship: ${s.payload.relationship || 'related_to'}`}
                    </span>
                    <Badge
                      variant={s.status === 'accepted' ? 'emerald' : s.status === 'rejected' ? 'rose' : 'amber'}
                      size="sm"
                      className="capitalize text-[10px]"
                    >
                      {s.status}
                    </Badge>
                  </div>

                  {(typeof s.payload.similarity === 'number' || typeof s.payload.confidence === 'number') && (
                    <span className="text-[10px] font-mono text-slate-400">
                      {Math.round(((s.payload.similarity ?? s.payload.confidence) || 0) * 100)}% match
                    </span>
                  )}
                </div>

                {s.payload.explanation && (
                  <p className="text-[11px] text-slate-600 leading-relaxed">{s.payload.explanation}</p>
                )}

                {s.payload.keywords && s.payload.keywords.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Tag className="h-3 w-3 text-slate-400 mr-0.5" />
                    {s.payload.keywords.slice(0, 6).map((kw) => (
                      <span
                        key={kw}
                        className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono"
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}

                {s.status === 'proposed' && (
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="xs"
                      icon={<X className="h-3 w-3 text-rose-600" />}
                      disabled={decidingId === s.id}
                      onClick={() => handleDecide(s.id, 'reject')}
                    >
                      Reject
                    </Button>
                    <Button
                      variant="primary"
                      size="xs"
                      icon={<Check className="h-3 w-3" />}
                      loading={decidingId === s.id}
                      onClick={() => handleDecide(s.id, 'accept')}
                    >
                      Accept &amp; Apply
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </Dialog>
  );
};
