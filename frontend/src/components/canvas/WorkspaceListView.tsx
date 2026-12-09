import React, { useState, useMemo } from 'react';
import {
  FileText,
  HelpCircle,
  Lightbulb,
  Database,
  Code2,
  StickyNote,
  Cpu,
  BarChart3,
  Bookmark,
  Eye,
  Crosshair,
  Search,
  Filter,
  ArrowUpDown,
  Play,
  ShieldCheck,
  Grid,
  List as ListIcon
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { CanvasNodeResponse } from '../../types/api';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { nodeRunId, nodeSource, nodeStatusLabel } from './nodeDisplay';

interface WorkspaceListViewProps {
  nodes: CanvasNodeResponse[];
  edges?: Array<{ id: string; source: string; target: string }>;
}

export const WorkspaceListView: React.FC<WorkspaceListViewProps> = ({ nodes, edges = [] }) => {
  const {
    setViewMode,
    setFocusedNodeId,
    setSelectedItem,
    setExperimentDialogOpen,
    setActiveExperimentRunId,
    openPassport,
  } = useWorkspaceStore();

  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [topicFilter, setTopicFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [displayLayout, setDisplayLayout] = useState<'grid' | 'table'>('grid');
  const [sortBy, setSortBy] = useState<'title' | 'type' | 'status' | 'date' | 'source' | 'importance'>('type');

  const getNodeTypeIcon = (type: string) => {
    switch (type) {
      case 'paper':
        return <FileText className="w-4 h-4 text-teal-600" />;
      case 'question':
        return <HelpCircle className="w-4 h-4 text-sky-600" />;
      case 'hypothesis':
        return <Lightbulb className="w-4 h-4 text-amber-600" />;
      case 'dataset':
        return <Database className="w-4 h-4 text-indigo-600" />;
      case 'code':
        return <Code2 className="w-4 h-4 text-purple-600" />;
      case 'note':
        return <StickyNote className="w-4 h-4 text-emerald-600" />;
      case 'experiment':
        return <Cpu className="w-4 h-4 text-emerald-600" />;
      case 'result':
        return <BarChart3 className="w-4 h-4 text-teal-600" />;
      case 'topic':
        return <Bookmark className="w-4 h-4 text-slate-600" />;
      default:
        return <FileText className="w-4 h-4 text-slate-600" />;
    }
  };

  // Node type counts
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = { all: nodes.length };
    nodes.forEach((n) => {
      counts[n.node_type] = (counts[n.node_type] || 0) + 1;
    });
    return counts;
  }, [nodes]);

  const topics = useMemo(() => nodes.filter((n) => n.node_type === 'topic'), [nodes]);

  const topicMemberIds = useMemo(() => {
    if (topicFilter === 'all') return null;
    const set = new Set<string>([topicFilter]);
    edges.forEach((e) => {
      if (e.source === topicFilter) set.add(e.target);
      if (e.target === topicFilter) set.add(e.source);
    });
    return set;
  }, [topicFilter, edges]);

  // Filtered and sorted nodes
  const filteredNodes = useMemo(() => {
    return nodes
      .filter((n) => {
        if (topicMemberIds && !topicMemberIds.has(n.id)) return false;
        if (typeFilter !== 'all' && n.node_type !== typeFilter) return false;
        if (!searchTerm.trim()) return true;
        const q = searchTerm.toLowerCase();
        return (
          n.title.toLowerCase().includes(q) ||
          (n.summary && n.summary.toLowerCase().includes(q)) ||
          n.node_type.toLowerCase().includes(q) ||
          (n.source && n.source.toLowerCase().includes(q)) || JSON.stringify(n.node_metadata).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (sortBy === 'date') return b.updated_at.localeCompare(a.updated_at);
        if (sortBy === 'source') return (a.source || '').localeCompare(b.source || '');
        if (sortBy === 'importance') return Number(b.node_metadata.importance || 0) - Number(a.node_metadata.importance || 0);
        if (sortBy === 'title') return a.title.localeCompare(b.title);
        if (sortBy === 'type') return a.node_type.localeCompare(b.node_type);
        return a.status.localeCompare(b.status);
      });
  }, [nodes, typeFilter, topicMemberIds, searchTerm, sortBy]);

  const handleFocusNode = (node: CanvasNodeResponse) => {
    setFocusedNodeId(node.id);
    setViewMode('graph');
  };

  const handleInspect = (node: CanvasNodeResponse) => {
    setSelectedItem({
      id: node.id,
      type: node.node_type,
      title: node.title,
    subtitle: nodeSource(node.node_type, node.source),
      status: node.status,
      metadata: node.node_metadata || {},
    tags: [],
      description: node.summary,
    });
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-[#F8FAFC] overflow-hidden select-text">
      {/* Top Filter and Controls Bar */}
      <div className="p-4 bg-white border-b border-slate-200/80 shadow-xs flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full">
          {[
            { id: 'all', label: 'All' },
            ...['webpage', 'notebook', 'evidence', 'failure', 'fix', 'agent_finding'].map(id => ({id, label: id.replace('_', ' ')})),
            { id: 'paper', label: 'Papers' },
            { id: 'question', label: 'Questions' },
            { id: 'hypothesis', label: 'Hypotheses' },
            { id: 'experiment', label: 'Experiments' },
            { id: 'result', label: 'Results' },
            { id: 'dataset', label: 'Datasets' },
            { id: 'code', label: 'Code' },
            { id: 'note', label: 'Notes' },
            { id: 'topic', label: 'Topics' },
          ].map((t) => {
            const count = typeCounts[t.id] || 0;
            if (t.id !== 'all' && count === 0) return null;
            return (
              <button
                key={t.id}
                onClick={() => setTypeFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all whitespace-nowrap flex items-center gap-1.5 ${
                  typeFilter === t.id
                    ? 'bg-teal-50 text-teal-800 border border-teal-200 shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{t.label}</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-slate-200/60 rounded-full font-mono text-slate-700">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          {topics.length > 0 && (
            <select
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
              title="Filter by Topic Cluster"
            >
              <option value="all">All Topics</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  Topic: {t.title}
                </option>
              ))}
            </select>
          )}
          {/* Quick Search */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter list..."
              className="text-xs pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:outline-teal-500 w-44"
            />
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg border border-slate-200 text-xs">
            <ArrowUpDown className="w-3 h-3 text-slate-500 ml-1" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-transparent text-xs text-slate-700 font-medium focus:outline-none pr-1"
            >
              <option value="type">Sort by Type</option>
              <option value="title">Sort by Title</option>
              <option value="status">Sort by Status</option>
              <option value="date">Recently edited</option>
              <option value="source">Sort by Source</option>
              <option value="importance">Sort by Importance</option>
            </select>
          </div>

          {/* Layout Toggle */}
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
            <button
              onClick={() => setDisplayLayout('grid')}
              className={`p-1.5 rounded-md text-xs transition-colors ${
                displayLayout === 'grid' ? 'bg-white text-teal-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Grid view"
            >
              <Grid className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setDisplayLayout('table')}
              className={`p-1.5 rounded-md text-xs transition-colors ${
                displayLayout === 'table' ? 'bg-white text-teal-700 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
              }`}
              title="Table view"
            >
              <ListIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-6">
        {filteredNodes.length === 0 ? (
          <div className="py-20 text-center border-2 border-dashed border-slate-200 rounded-2xl max-w-md mx-auto">
            <Filter className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <div className="text-sm font-semibold text-slate-700">No Matching Entities</div>
            <div className="text-xs text-slate-400 mt-1">
              No research nodes match your current type filter or search term.
            </div>
          </div>
        ) : displayLayout === 'grid' ? (
          /* Grid View Cards */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredNodes.map((n) => (
              <div
                key={n.id}
                className="flex min-w-0 flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs transition-all hover:border-teal-300 hover:shadow-xs sm:p-5"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <div className="p-1 rounded-md bg-slate-50 border border-slate-200/60">
                        {getNodeTypeIcon(n.node_type)}
                      </div>
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono">
                        {n.node_type}
                      </span>
                    </div>
                    {nodeStatusLabel(n.status) && (
                      <Badge variant="teal" size="sm" className="text-[10px]">{nodeStatusLabel(n.status)}</Badge>
                    )}
                  </div>

                  <h4 className="text-xs font-bold text-slate-900 leading-snug line-clamp-2 break-words">
                    {n.title}
                  </h4>

                  {n.summary && (
                    <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-3 break-words">
                      {n.summary}
                    </p>
                  )}

                  {nodeSource(n.node_type, n.source) && (
                    <div className="text-[10px] text-slate-400 font-mono truncate" title={n.source}>
                      {nodeSource(n.node_type, n.source)}
                    </div>
                  )}
                </div>

                {/* Card Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<Crosshair className="w-3 h-3 text-teal-600" />}
                    onClick={() => handleFocusNode(n)}
                    title="Center and highlight on React Flow canvas"
                  >
                    Focus Canvas
                  </Button>

                  <div className="ml-auto flex flex-wrap items-center gap-1.5">
                    {n.node_type === 'experiment' && n.status !== 'completed' && nodeRunId(n.node_metadata) && (
                      <Button
                        variant="outline"
                        size="xs"
                        icon={<Play className="w-3 h-3 text-teal-600" />}
                        onClick={() => {
                          const runId = nodeRunId(n.node_metadata);
                          if (!runId) return;
                          setActiveExperimentRunId(runId);
                          setExperimentDialogOpen(true);
                        }}
                      >
                        Open run
                      </Button>
                    )}

                    {(n.node_type === 'result' || n.node_type === 'experiment' && n.status === 'completed') && nodeRunId(n.node_metadata) && (
                      <Button
                        variant="outline"
                        size="xs"
                        icon={<ShieldCheck className="w-3 h-3 text-teal-600" />}
                        onClick={() => {
                          const runId = nodeRunId(n.node_metadata);
                          if (runId) openPassport(runId);
                        }}
                      >
                        Passport
                      </Button>
                    )}

                    <Button
                      variant="outline"
                      size="xs"
                      icon={<Eye className="w-3 h-3 text-slate-600" />}
                      onClick={() => handleInspect(n)}
                    >
                      Inspect
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          /* Table View Rows */
          <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
            <table className="w-full text-left text-xs divide-y divide-slate-200">
              <thead className="bg-slate-50/80 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <tr>
                  <th className="py-3 px-4">Entity / Title</th>
                  <th className="py-3 px-3">Type</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Source Reference</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredNodes.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-50/60 transition-colors">
                    <td className="py-3 px-4 max-w-md">
                      <div className="font-semibold text-slate-900 line-clamp-1">{n.title}</div>
                      {n.summary && (
                        <div className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{n.summary}</div>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-mono font-medium capitalize">
                        {getNodeTypeIcon(n.node_type)}
                        {n.node_type}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      {nodeStatusLabel(n.status) && (
                        <Badge variant="teal" size="sm" className="text-[10px]">{nodeStatusLabel(n.status)}</Badge>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[11px] font-mono text-slate-500 max-w-xs truncate">
                      {nodeSource(n.node_type, n.source) || '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="xs"
                          icon={<Crosshair className="w-3 h-3 text-teal-600" />}
                          onClick={() => handleFocusNode(n)}
                        >
                          Focus
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          icon={<Eye className="w-3 h-3" />}
                          onClick={() => handleInspect(n)}
                        >
                          Inspect
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
