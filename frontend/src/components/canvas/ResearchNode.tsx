import React, { memo, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import { 
  FileText, 
  HelpCircle, 
  Lightbulb, 
  Database, 
  Code2, 
  StickyNote, 
  Cpu, 
  CheckCircle, 
  Layers, 
  Trash2, 
  Edit3, 
  Check,
  ShieldCheck,
  Globe,
  BookOpen,
  Quote,
  AlertTriangle,
  Wrench,
  Bot
} from 'lucide-react';
import { ResearchNodeType } from '../../types/api';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';
import { nodeRunId, nodeSource, nodeStatusLabel } from './nodeDisplay';

export interface ResearchNodeData {
  id: string;
  node_type: ResearchNodeType;
  title: string;
  summary?: string;
  status: string;
  source?: string;
  parent_id?: string;
  node_metadata: Record<string, any>;
  onEdit?: (id: string, updates: { title?: string; summary?: string }) => void;
  onDelete?: (id: string) => void;
  [key: string]: any;
}

const TYPE_CONFIG: Record<
  string,
  { label: string; icon: React.ReactNode; color: string; bg: string; border: string; badgeBg: string }
> = {
  document: {
    label: 'Document',
    icon: <FileText className="h-3.5 w-3.5 text-slate-700" />,
    color: 'text-slate-700',
    bg: 'bg-slate-100',
    border: 'border-slate-200',
    badgeBg: 'bg-slate-100 text-slate-700',
  },
  webpage: {
    label: 'Webpage',
    icon: <Globe className="h-3.5 w-3.5 text-sky-700" />,
    color: 'text-sky-700',
    bg: 'bg-sky-50/70',
    border: 'border-sky-200',
    badgeBg: 'bg-sky-100/70 text-sky-800',
  },
  notebook: {
    label: 'Notebook',
    icon: <BookOpen className="h-3.5 w-3.5 text-indigo-700" />,
    color: 'text-indigo-700',
    bg: 'bg-indigo-50/70',
    border: 'border-indigo-200',
    badgeBg: 'bg-indigo-100/70 text-indigo-800',
  },
  evidence: {
    label: 'Evidence',
    icon: <Quote className="h-3.5 w-3.5 text-teal-700" />,
    color: 'text-teal-700',
    bg: 'bg-teal-50/70',
    border: 'border-teal-200',
    badgeBg: 'bg-teal-100/70 text-teal-800',
  },
  failure: {
    label: 'Failure',
    icon: <AlertTriangle className="h-3.5 w-3.5 text-rose-700" />,
    color: 'text-rose-700',
    bg: 'bg-rose-50/70',
    border: 'border-rose-200',
    badgeBg: 'bg-rose-100/80 text-rose-800',
  },
  fix: {
    label: 'Fix',
    icon: <Wrench className="h-3.5 w-3.5 text-emerald-700" />,
    color: 'text-emerald-700',
    bg: 'bg-emerald-50/70',
    border: 'border-emerald-200',
    badgeBg: 'bg-emerald-100/80 text-emerald-800',
  },
  agent_finding: {
    label: 'Agent Finding',
    icon: <Bot className="h-3.5 w-3.5 text-teal-700" />,
    color: 'text-teal-700',
    bg: 'bg-teal-50/60',
    border: 'border-teal-200',
    badgeBg: 'bg-teal-100/70 text-teal-800',
  },
  paper: {
    label: 'Paper',
    icon: <FileText className="h-3.5 w-3.5 text-teal-700" />,
    color: 'text-teal-700',
    bg: 'bg-teal-50/60',
    border: 'border-teal-200',
    badgeBg: 'bg-teal-100/70 text-teal-800',
  },
  question: {
    label: 'Question',
    icon: <HelpCircle className="h-3.5 w-3.5 text-sky-700" />,
    color: 'text-sky-700',
    bg: 'bg-sky-50/60',
    border: 'border-sky-200',
    badgeBg: 'bg-sky-100/70 text-sky-800',
  },
  hypothesis: {
    label: 'Hypothesis',
    icon: <Lightbulb className="h-3.5 w-3.5 text-amber-700" />,
    color: 'text-amber-700',
    bg: 'bg-amber-50/60',
    border: 'border-amber-200',
    badgeBg: 'bg-amber-100/70 text-amber-800',
  },
  dataset: {
    label: 'Dataset',
    icon: <Database className="h-3.5 w-3.5 text-indigo-700" />,
    color: 'text-indigo-700',
    bg: 'bg-indigo-50/60',
    border: 'border-indigo-200',
    badgeBg: 'bg-indigo-100/70 text-indigo-800',
  },
  code: {
    label: 'Code',
    icon: <Code2 className="h-3.5 w-3.5 text-violet-700" />,
    color: 'text-violet-700',
    bg: 'bg-violet-50/60',
    border: 'border-violet-200',
    badgeBg: 'bg-violet-100/70 text-violet-800',
  },
  note: {
    label: 'Note',
    icon: <StickyNote className="h-3.5 w-3.5 text-amber-600" />,
    color: 'text-amber-700',
    bg: 'bg-amber-50/40',
    border: 'border-amber-200',
    badgeBg: 'bg-amber-100/60 text-amber-800',
  },
  experiment: {
    label: 'Experiment',
    icon: <Cpu className="h-3.5 w-3.5 text-emerald-700" />,
    color: 'text-emerald-700',
    bg: 'bg-emerald-50/60',
    border: 'border-emerald-200',
    badgeBg: 'bg-emerald-100/70 text-emerald-800',
  },
  result: {
    label: 'Result',
    icon: <CheckCircle className="h-3.5 w-3.5 text-emerald-700" />,
    color: 'text-emerald-700',
    bg: 'bg-emerald-50/80',
    border: 'border-emerald-300',
    badgeBg: 'bg-emerald-100 text-emerald-900',
  },
  topic: {
    label: 'Topic Group',
    icon: <Layers className="h-3.5 w-3.5 text-slate-700" />,
    color: 'text-slate-700',
    bg: 'bg-slate-50/70',
    border: 'border-slate-300 border-dashed',
    badgeBg: 'bg-slate-200 text-slate-800',
  },
};

export const ResearchNode: React.FC<any> = memo(({ id, data, selected }) => {
  const {
    activeWorkspaceId,
    openPassport,
    setActiveExperimentRunId,
    setExperimentDialogOpen,
    setDocumentReaderNodeId,
    openIntelligenceTab,
    triggerGraphRefresh,
    setSelectedItem,
  } = useWorkspaceStore();
  const nodeType = (data.node_type || 'note') as ResearchNodeType;
  const config = TYPE_CONFIG[nodeType] || TYPE_CONFIG.note;

  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(data.title || '');
  const [summary, setSummary] = useState(data.summary || '');
  const [analyzingNode, setAnalyzingNode] = useState(false);

  const isTopic = nodeType === 'topic';
  const canEdit = !data.readOnly && Boolean(data.onEdit);
  const runId = nodeRunId(data.node_metadata);
  const source = nodeSource(nodeType, data.source);
  const status = nodeStatusLabel(data.status);
  const showRunAction = !data.readOnly && runId && (nodeType === 'experiment' || nodeType === 'result');
  const startEditing = () => {
    setTitle(data.title ?? '');
    setSummary(data.summary ?? '');
    setIsEditing(true);
  };
  const isProposal = Boolean(
    data.is_proposal ||
    String(data.id || '').startsWith('proposal-')
  );

  const handleSave = (e?: React.FormEvent) => {
    if (e) e.stopPropagation();
    if (!title.trim()) return;
    setIsEditing(false);
    if (data.onEdit) {
      data.onEdit(id, { title: title.trim(), summary });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape') {
      setIsEditing(false);
      setTitle(data.title);
      setSummary(data.summary);
    }
  };

  return (
    <div
      className={`relative rounded-xl bg-white border shadow-2xs transition-all duration-150 group ${
        isProposal
          ? 'w-76 p-3.5 border-dashed border-amber-300 ring-2 ring-amber-400/20 bg-amber-50/20'
          : isTopic
          ? 'w-80 min-h-36 border-dashed border-slate-300 bg-slate-50/40 p-4'
          : 'w-72 p-3.5'
      } ${
        selected
          ? 'ring-2 ring-teal-500/30 border-teal-500 shadow-xs'
          : isProposal
          ? 'hover:border-amber-400 hover:shadow-xs'
          : 'border-slate-200/90 hover:border-slate-300 hover:shadow-xs'
      }`}
    >
      {/* React Flow Connection Handles */}
      <Handle
        type="target"
        position={Position.Top}
        className="!w-2.5 !h-2.5 !bg-slate-400 hover:!bg-teal-600 !border-2 !border-white transition-colors"
      />
      <Handle
        type="source"
        position={Position.Bottom}
        className="!w-2.5 !h-2.5 !bg-teal-600 !border-2 !border-white transition-colors"
      />

      {/* Top Header Strip: Icon, Type Badge, Status, Quick Actions */}
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className={`p-1 rounded-md ${config.bg} ${config.color} shrink-0`}>
            {config.icon}
          </div>
          <span className={`text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded ${config.badgeBg}`}>
            {data.node_metadata?.document_category
              ? String(data.node_metadata.document_category).replace(/_/g, ' ')
              : config.label}
          </span>
          {status && (
            <span className="text-[10px] text-slate-500 font-medium px-1 rounded bg-slate-100">
              {status}
            </span>
          )}
        </div>

        {/* Hover Action Buttons */}
        <div className="nodrag flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
          {canEdit && <button
            onClick={(e) => {
              e.stopPropagation();
              if (isEditing) setIsEditing(false);
              else startEditing();
            }}
            className="p-1 text-slate-400 hover:text-teal-700 rounded hover:bg-slate-100 transition-colors"
            title="Edit Title & Summary"
          >
            <Edit3 className="h-3 w-3" />
          </button>}
          {data.onDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                if (isProposal || window.confirm(`Delete “${data.title}” and its connections?`)) data.onDelete(id);
              }}
              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100 transition-colors"
              title="Delete Node"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Content Area: Title & Summary */}
      {isEditing && canEdit ? (
        <div className="nodrag nopan space-y-1.5" onClick={(e) => e.stopPropagation()}>
          <input
            type="text"
            aria-label="Node title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full text-xs font-semibold text-slate-900 border border-teal-400 rounded px-1.5 py-0.5 focus:outline-hidden"
            autoFocus
          />
          <textarea
            rows={2}
            aria-label="Node summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            onKeyDown={handleKeyDown}
            className="w-full text-[11px] text-slate-600 border border-slate-200 rounded p-1 focus:outline-hidden resize-none"
            placeholder="Short summary..."
          />
          <div className="flex justify-end gap-1">
            <button
              onClick={handleSave}
              disabled={!title.trim()}
              className="flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium bg-teal-600 text-white rounded hover:bg-teal-700"
            >
              <Check className="h-2.5 w-2.5" /> Save
            </button>
          </div>
        </div>
      ) : (
        <div onDoubleClick={canEdit ? startEditing : undefined}>
          <h4 className="text-xs font-semibold text-slate-900 leading-snug line-clamp-2">
            {data.title || 'Untitled Node'}
          </h4>
          {data.summary && (
            <p className="mt-1 text-[11px] text-slate-600 leading-relaxed line-clamp-2">
              {data.summary}
            </p>
          )}
        </div>
      )}

      {/* Footer Strip: Source / Metadata Details or Proposal Approval Actions */}
      {isProposal ? (
        <div className="mt-3 pt-2 border-t border-amber-200/70 flex items-center justify-between text-xs" onClick={(e) => e.stopPropagation()}>
          <span className="text-[10px] text-amber-800 font-mono">
            Agent proposal
          </span>
          <div className="flex items-center gap-1">
            {data.onRejectProposal && (
              <button
                onClick={() => data.onRejectProposal(data.task_id || data.id.replace('proposal-', ''))}
                className="px-2 py-0.5 text-[10px] font-medium text-rose-700 bg-white hover:bg-rose-50 border border-rose-200 rounded transition-colors"
                title="Reject proposal"
              >
                Reject
              </button>
            )}
            {data.onApproveProposal && (
              <button
                onClick={() => data.onApproveProposal(data.task_id || data.id.replace('proposal-', ''))}
                className="px-2 py-0.5 text-[10px] font-medium text-white bg-teal-600 hover:bg-teal-700 rounded shadow-2xs transition-colors flex items-center gap-0.5"
                title="Approve and materialize to canvas"
              >
                <Check className="h-2.5 w-2.5" /> Approve
              </button>
            )}
            {(nodeType === 'paper' || nodeType === 'document' || nodeType === 'webpage') && (
              <>
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!activeWorkspaceId || analyzingNode) return;
                    setAnalyzingNode(true);
                    try {
                      const res = await apiClient.analyzeDocumentNode<{ node: any }>(activeWorkspaceId, id);
                      triggerGraphRefresh();
                      if (res?.node) {
                        setSelectedItem({
                          id: res.node.id,
                          type: res.node.node_type,
                          title: res.node.title,
                          subtitle: res.node.source,
                          status: res.node.status,
                          metadata: res.node.node_metadata || {},
                          tags: res.node.node_metadata?.tags || [],
                          description: res.node.summary,
                        });
                      }
                    } finally {
                      setAnalyzingNode(false);
                    }
                  }}
                  disabled={analyzingNode}
                  className="flex items-center gap-1 text-[10px] text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Analyze document & extract findings"
                >
                  <FileText className="h-2.5 w-2.5 text-teal-600" />
                  <span>{analyzingNode ? '...' : 'Analyze'}</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setDocumentReaderNodeId(id);
                  }}
                  className="flex items-center gap-1 text-[10px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Open Document Reader & Q&A"
                >
                  <BookOpen className="h-2.5 w-2.5 text-slate-600" />
                  <span>Read</span>
                </button>
              </>
            )}
            {nodeType === 'hypothesis' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setExperimentDialogOpen(true);
                }}
                className="flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                title="Design CPU experiment to test hypothesis"
              >
                <Cpu className="h-2.5 w-2.5 text-amber-600" />
                <span>Design exp</span>
              </button>
            )}
            {nodeType === 'failure' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openIntelligenceTab('memories');
                }}
                className="flex items-center gap-1 text-[10px] text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                title="Inspect failure memory & suggested fix"
              >
                <span>Suggest fix</span>
              </button>
            )}
          </div>
        </div>
      ) : (source || showRunAction) ? (
        <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-400 font-mono">
          {source && <span className="min-w-0 truncate" title={source}>{source}</span>}
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {showRunAction && runId && (
              (data.status === 'completed' || data.node_type === 'result') ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    openPassport(runId);
                  }}
                  className="flex items-center gap-1 text-[10px] text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Open Experiment Passport"
                >
                  <ShieldCheck className="h-2.5 w-2.5 text-teal-600" />
                  <span>Passport</span>
                </button>
              ) : (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveExperimentRunId(runId);
                    setExperimentDialogOpen(true);
                  }}
                  className="flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Open in Experiment Runner"
                >
                  <Cpu className="h-2.5 w-2.5 text-amber-600" />
                  <span>Open run</span>
                </button>
              )
            )}
            {(nodeType === 'paper' || nodeType === 'document' || nodeType === 'webpage') && (
              <>
                <button
                  onClick={async (e) => {
                    e.stopPropagation();
                    if (!activeWorkspaceId || analyzingNode) return;
                    setAnalyzingNode(true);
                    try {
                      const res = await apiClient.analyzeDocumentNode<{ node: any }>(activeWorkspaceId, id);
                      triggerGraphRefresh();
                      if (res?.node) {
                        setSelectedItem({
                          id: res.node.id,
                          type: res.node.node_type,
                          title: res.node.title,
                          subtitle: res.node.source,
                          status: res.node.status,
                          metadata: res.node.node_metadata || {},
                          tags: res.node.node_metadata?.tags || [],
                          description: res.node.summary,
                        });
                      }
                    } finally {
                      setAnalyzingNode(false);
                    }
                  }}
                  disabled={analyzingNode}
                  className="flex items-center gap-1 text-[10px] text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Analyze document & extract findings"
                >
                  <FileText className="h-2.5 w-2.5 text-teal-600" />
                  <span>{analyzingNode ? '...' : 'Analyze'}</span>
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setDocumentReaderNodeId(id);
                  }}
                  className="flex items-center gap-1 text-[10px] text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                  title="Open Document Reader & Q&A"
                >
                  <BookOpen className="h-2.5 w-2.5 text-slate-600" />
                  <span>Read</span>
                </button>
              </>
            )}
            {nodeType === 'hypothesis' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setExperimentDialogOpen(true);
                }}
                className="flex items-center gap-1 text-[10px] text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                title="Design CPU experiment to test hypothesis"
              >
                <Cpu className="h-2.5 w-2.5 text-amber-600" />
                <span>Design exp</span>
              </button>
            )}
            {nodeType === 'failure' && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  openIntelligenceTab('memories');
                }}
                className="flex items-center gap-1 text-[10px] text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/90 rounded px-1.5 py-0.5 font-sans font-medium transition-colors"
                title="Inspect failure memory & suggested fix"
              >
                <span>Suggest fix</span>
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
});
