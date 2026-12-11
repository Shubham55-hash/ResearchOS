import React, { useState, useRef, useEffect } from 'react';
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
  Plus, 
  ChevronDown,
  Network,
  Crosshair,
  List as ListIcon,
  Globe,
  BookOpen,
  Quote,
  AlertTriangle,
  Wrench,
  Bot
} from 'lucide-react';
import { ResearchNodeType } from '../../types/api';
import { useWorkspaceStore } from '../../store/workspaceStore';

interface CanvasToolbarProps {
  onAddNode: (type: ResearchNodeType) => void;
  onAutoLayout?: () => void;
  nodeCount: number;
  edgeCount: number;
  topicOptions?: Array<{ id: string; title: string }>;
}

const TOOLBAR_GROUPS = [
  {
    category: 'Sources',
    items: [
      { type: 'paper' as ResearchNodeType, label: 'Import paper', icon: <FileText className="h-3.5 w-3.5 text-teal-700" /> },
      { type: 'document' as ResearchNodeType, label: 'Document', icon: <FileText className="h-3.5 w-3.5 text-slate-700" /> },
      { type: 'webpage' as ResearchNodeType, label: 'Webpage', icon: <Globe className="h-3.5 w-3.5 text-sky-700" /> },
      { type: 'notebook' as ResearchNodeType, label: 'Notebook', icon: <BookOpen className="h-3.5 w-3.5 text-indigo-700" /> },
      { type: 'question' as ResearchNodeType, label: 'Question', icon: <HelpCircle className="h-3.5 w-3.5 text-sky-700" /> },
    ],
  },
  {
    category: 'Research',
    items: [
      { type: 'evidence' as ResearchNodeType, label: 'Evidence', icon: <Quote className="h-3.5 w-3.5 text-teal-700" /> },
      { type: 'hypothesis' as ResearchNodeType, label: 'Hypothesis', icon: <Lightbulb className="h-3.5 w-3.5 text-amber-700" /> },
      { type: 'note' as ResearchNodeType, label: 'Note', icon: <StickyNote className="h-3.5 w-3.5 text-amber-600" /> },
      { type: 'topic' as ResearchNodeType, label: 'Topic', icon: <Layers className="h-3.5 w-3.5 text-slate-700" /> },
      { type: 'agent_finding' as ResearchNodeType, label: 'Agent finding', icon: <Bot className="h-3.5 w-3.5 text-teal-700" /> },
    ],
  },
  {
    category: 'Experiments and data',
    items: [
      { type: 'dataset' as ResearchNodeType, label: 'Dataset', icon: <Database className="h-3.5 w-3.5 text-indigo-700" /> },
      { type: 'code' as ResearchNodeType, label: 'Code', icon: <Code2 className="h-3.5 w-3.5 text-violet-700" /> },
      { type: 'experiment' as ResearchNodeType, label: 'Forecast experiment', icon: <Cpu className="h-3.5 w-3.5 text-emerald-700" /> },
      { type: 'result' as ResearchNodeType, label: 'Result', icon: <CheckCircle className="h-3.5 w-3.5 text-teal-700" /> },
      { type: 'failure' as ResearchNodeType, label: 'Failure', icon: <AlertTriangle className="h-3.5 w-3.5 text-rose-600" /> },
      { type: 'fix' as ResearchNodeType, label: 'Fix', icon: <Wrench className="h-3.5 w-3.5 text-emerald-700" /> },
    ],
  },
];

export const CanvasToolbar: React.FC<CanvasToolbarProps> = ({ 
  onAddNode,
  onAutoLayout,
  nodeCount,
  edgeCount,
  topicOptions = [],
}) => {
  const { viewMode, setViewMode, selectedTopicId, setSelectedTopicId } = useWorkspaceStore();
  const [isAddMenuOpen, setIsAddMenuOpen] = useState(false);
  const addMenuRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) {
        setIsAddMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  return (
    <div className="relative z-20 flex flex-wrap items-center gap-2">
      {/* 1. Categorized Add Node Dropdown */}
      <div className="relative" ref={addMenuRef}>
        <button
          data-demo-id="add-node-btn"
          onClick={() => setIsAddMenuOpen(!isAddMenuOpen)}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white/95 hover:bg-slate-50 border border-slate-200/90 rounded-xl shadow-xs transition-colors cursor-pointer select-none"
          title="Add a research item to the canvas"
          aria-expanded={isAddMenuOpen}
        >
          <Plus className="h-3.5 w-3.5 text-teal-600" />
          <span>Add item</span>
          <ChevronDown className={`h-3 w-3 text-slate-400 transition-transform ${isAddMenuOpen ? 'rotate-180' : ''}`} />
        </button>

        {isAddMenuOpen && (
          <div className="absolute left-0 mt-2 w-72 bg-white border border-slate-200/90 rounded-2xl shadow-xl max-h-[50dvh] overflow-auto p-2 z-50 animate-fade-in divide-y divide-slate-100">
            {TOOLBAR_GROUPS.map((group) => (
              <div key={group.category} className="py-1.5 first:pt-0.5 last:pb-0.5">
                <div className="px-2 py-0.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                  {group.category}
                </div>
                <div className="space-y-0.5 mt-1">
                  {group.items.map((item) => (
                    <button
                      key={item.type}
                      onClick={() => {
                        onAddNode(item.type);
                        setIsAddMenuOpen(false);
                      }}
                      className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-teal-50/60 transition-colors group cursor-pointer text-left"
                    >
                      <div className="p-1 rounded-md bg-slate-50 border border-slate-100 group-hover:bg-white shrink-0">
                        {item.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-slate-800 group-hover:text-teal-900">
                          {item.label}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 2. Sleek Segmented View Mode Switcher */}
      <div className="flex items-center bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl p-0.5 shadow-xs">
        <button
          onClick={() => setViewMode('graph')}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
            viewMode === 'graph'
              ? 'bg-teal-50 text-teal-800 font-semibold border border-teal-200/80 shadow-2xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
          }`}
          aria-pressed={viewMode === 'graph'}
          title="Graph view"
        >
          <Network className="w-3.5 h-3.5 text-teal-600" />
          <span className="hidden sm:inline">Graph</span>
        </button>

        {topicOptions.length > 0 && <button
          onClick={() => {
            setViewMode('topic');
            if (!selectedTopicId && topicOptions.length > 0) {
              setSelectedTopicId(topicOptions[0].id);
            }
          }}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
            viewMode === 'topic'
              ? 'bg-teal-50 text-teal-800 font-semibold border border-teal-200/80 shadow-2xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
          }`}
          aria-pressed={viewMode === 'topic'}
          title="Focus on a topic"
        >
          <Crosshair className="w-3.5 h-3.5 text-sky-600" />
          <span className="hidden sm:inline">Topic Focus</span>
        </button>}

        <button
          onClick={() => setViewMode('list')}
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg transition-all cursor-pointer ${
            viewMode === 'list'
              ? 'bg-teal-50 text-teal-800 font-semibold border border-teal-200/80 shadow-2xs'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
          }`}
          aria-pressed={viewMode === 'list'}
          title="List and grid view"
        >
          <ListIcon className="w-3.5 h-3.5 text-indigo-600" />
          <span className="hidden sm:inline">List & Grid</span>
        </button>
      </div>

      {/* 3. Topic Cluster Selector Dropdown (when in Topic Mode) */}
      {viewMode === 'topic' && topicOptions.length > 0 && (
        <div className="flex items-center gap-1.5 bg-sky-50 border border-sky-200/90 rounded-xl px-2.5 py-1 text-xs text-sky-900 shadow-2xs">
          <span className="font-semibold text-[11px] text-sky-800">Cluster:</span>
          <select
            value={selectedTopicId || ''}
            onChange={(e) => setSelectedTopicId(e.target.value)}
            aria-label="Topic cluster"
            className="max-w-[10rem] bg-transparent text-xs text-sky-950 font-medium focus:outline-none cursor-pointer"
          >
            {topicOptions.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* 4. Explicit Auto Layout Button */}
      {onAutoLayout && viewMode !== 'list' && (
        <button
          data-demo-id="auto-layout-btn"
          onClick={onAutoLayout}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white/95 hover:bg-teal-50/70 hover:text-teal-800 border border-slate-200/90 rounded-xl shadow-2xs transition-colors cursor-pointer"
          title="Arrange nodes in hierarchical research flow"
        >
          <Network className="h-3.5 w-3.5 text-teal-600" />
          <span className="hidden sm:inline">Auto Layout</span>
        </button>
      )}

      {/* 5. Compact Entity Counter */}
      <div className="hidden md:flex items-center gap-1.5 bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl px-2.5 py-1 text-xs font-mono text-slate-500 shadow-2xs">
        <span><strong className="text-slate-800">{nodeCount}</strong> {nodeCount === 1 ? 'item' : 'items'}</span>
        <span className="text-slate-300">•</span>
        <span><strong className="text-slate-800">{edgeCount}</strong> {edgeCount === 1 ? 'link' : 'links'}</span>
      </div>
    </div>
  );
};
