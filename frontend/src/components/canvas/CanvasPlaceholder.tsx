import React, { useState } from 'react';
import { 
  FileText, 
  HelpCircle, 
  Cpu, 
  Database, 
  Plus, 
  ZoomIn, 
  ZoomOut, 
  RotateCcw,
  ArrowRight,
  BookOpen
} from 'lucide-react';
import { useWorkspaceStore, SelectedItem } from '../../store/workspaceStore';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

export const CanvasPlaceholder: React.FC = () => {
  const { 
    workspaces, 
    activeWorkspaceId, 
    searchQuery, 
    setSelectedItem, 
    selectedItem,
    setCreateDialogOpen 
  } = useWorkspaceStore();

  const [activeFilter, setActiveFilter] = useState<'all' | 'paper' | 'hypothesis' | 'experiment' | 'dataset'>('all');
  const [zoomLevel, setZoomLevel] = useState(100);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];

  // Sample nodes representing the workspace items
  const [nodes, setNodes] = useState<Array<SelectedItem & { category: string; coords: string }>>([
    {
      id: 'node-paper-1',
      type: 'paper',
      category: 'Literature Ingestion',
      title: 'Training Compute-Optimal Large Language Models',
      subtitle: 'Hoffmann et al. (DeepMind)',
      status: 'Verified',
      coords: 'X: 120, Y: 180',
      metadata: {
        ArXiv: '2203.15556',
        Year: 2022,
        Pages: 38,
        Format: 'PDF',
      },
      tags: ['Scaling Laws', 'Frontier LLMs', 'Optimal Compute'],
      description: 'Chinchilla formulation showing current LLMs are significantly undertrained relative to model size.',
    },
    {
      id: 'node-hypo-1',
      type: 'hypothesis',
      category: 'Research Hypothesis',
      title: 'Quantized CPU Inference Throughput Scaling',
      subtitle: 'Empirical Law H1',
      status: 'Active',
      coords: 'X: 420, Y: 180',
      metadata: {
        Confidence: '88%',
        Template: 'Local CPU Benchmarking',
        Target: 'Scikit-Learn / LightGBM',
      },
      tags: ['CPU Latency', 'Hypothesis H1', 'Inference'],
      description: 'Quantized INT8 inference on modern x86 CPU exhibits sublinear memory-bound scaling under fixed thread allocation.',
    },
    {
      id: 'node-exp-1',
      type: 'experiment',
      category: 'CPU Benchmark',
      title: 'Gradient Boosting CPU Latency Benchmark',
      subtitle: 'Template: scikit-learn-v1',
      status: 'Validated',
      coords: 'X: 720, Y: 240',
      metadata: {
        Threads: 8,
        Iterations: 100,
        Accuracy: '94.2%',
        MeanLatency: '18.4ms',
      },
      tags: ['Local Runner', 'Deterministic', 'CPU-Only'],
      description: 'Deterministic 5-fold cross-validation benchmarking throughput on laptop CPU threads without GPU dependency.',
    },
    {
      id: 'node-data-1',
      type: 'dataset',
      category: 'Open Benchmark Data',
      title: 'OpenML Heterogeneous Tabular Suite',
      subtitle: 'Benchmark Benchmark-v2',
      status: 'Cached',
      coords: 'X: 420, Y: 380',
      metadata: {
        Samples: 50000,
        Features: 34,
        Format: 'Parquet / SQLite',
      },
      tags: ['Open Access', 'Local Cache', 'Zero API'],
      description: 'Standardized tabular benchmark data pre-processed and cached in local workspace directory.',
    },
  ]);

  const handleAddSampleNode = () => {
    const newNode: SelectedItem & { category: string; coords: string } = {
      id: `node-hypo-${Date.now()}`,
      type: 'hypothesis',
      category: 'Empirical Hypothesis',
      title: `Formulated Hypothesis #${nodes.length + 1}`,
      subtitle: 'Interactive Node',
      status: 'Active',
      coords: `X: ${150 + (nodes.length * 40) % 500}, Y: ${200 + (nodes.length * 30) % 300}`,
      metadata: {
        Created: 'Just now',
        Workspace: activeWorkspace?.name || 'Default',
      },
      tags: ['New Formulation', 'Hypothesis'],
      description: 'Hypothesis node generated and ready for association with research papers and CPU experiment templates.',
    };
    setNodes([newNode, ...nodes]);
    setSelectedItem(newNode);
  };

  const filteredNodes = nodes.filter((node) => {
    const matchesFilter = activeFilter === 'all' || node.type === activeFilter;
    const matchesSearch = searchQuery.trim() === '' || 
      node.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.description?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      node.tags.some(t => t.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesFilter && matchesSearch;
  });

  // Empty state if active workspace is brand new or has 0 nodes
  const isEmptyWorkspace = activeWorkspace?.nodes_count === 0 && nodes.length === 0;

  return (
    <div className="flex-1 flex flex-col h-full bg-[#F8FAFC] relative overflow-hidden select-none">
      {/* Canvas Top Action Strip */}
      <div className="h-12 border-b border-slate-200/80 bg-white/60 backdrop-blur-xs px-6 flex items-center justify-between z-10">
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-slate-100/80 p-0.5 rounded-lg border border-slate-200/60 text-xs">
            {(['all', 'paper', 'hypothesis', 'experiment', 'dataset'] as const).map((filter) => (
              <button
                key={filter}
                onClick={() => setActiveFilter(filter)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors capitalize ${
                  activeFilter === filter
                    ? 'bg-white text-slate-800 shadow-2xs font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {filter === 'all' ? 'All Entities' : `${filter}s`}
              </button>
            ))}
          </div>

          <span className="text-slate-300">|</span>

          <span className="text-xs text-slate-500 font-medium">
            Showing {filteredNodes.length} of {nodes.length} nodes
          </span>
        </div>

        {/* Canvas Controls: Zoom, Reset, Add Node */}
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs text-slate-600 shadow-2xs">
            <button
              onClick={() => setZoomLevel(Math.max(50, zoomLevel - 10))}
              className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-slate-700 transition-colors"
              title="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono font-medium">{zoomLevel}%</span>
            <button
              onClick={() => setZoomLevel(Math.min(150, zoomLevel + 10))}
              className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-slate-700 transition-colors"
              title="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={() => setZoomLevel(100)}
              className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-slate-700 transition-colors border-l border-slate-100 ml-0.5"
              title="Reset viewport"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <Button
            variant="outline"
            size="xs"
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={handleAddSampleNode}
          >
            Add Hypothesis Node
          </Button>
        </div>
      </div>

      {/* Main Canvas Area */}
      <div 
        className="flex-1 relative overflow-auto p-8"
        style={{
          backgroundImage: 'radial-gradient(#CBD5E1 0.85px, transparent 0.85px)',
          backgroundSize: '20px 20px',
        }}
      >
        {isEmptyWorkspace ? (
          <div className="h-full flex items-center justify-center">
            <div className="bg-white/90 backdrop-blur-md border border-slate-200/90 rounded-2xl shadow-sm p-8 max-w-lg w-full text-center">
              <EmptyState
                icon={<BookOpen className="h-6 w-6 text-teal-600" />}
                title="Workspace Canvas is Empty"
                description={`Workspace "${activeWorkspace?.name}" has no research entities yet. Start by ingesting an open-access paper or formulating a research hypothesis.`}
                actionText="Add Initial Hypothesis"
                onAction={handleAddSampleNode}
                secondaryActionText="Switch Workspace"
                onSecondaryAction={() => setCreateDialogOpen(true)}
              />
            </div>
          </div>
        ) : (
          <div className="max-w-6xl mx-auto space-y-6">
            {/* Top Workspace Canvas Header Card */}
            <div className="bg-white/95 backdrop-blur-xs border border-slate-200/90 rounded-2xl p-5 shadow-2xs flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-teal-700 bg-teal-50 px-2 py-0.5 rounded-md border border-teal-200/60">
                    Active Canvas
                  </span>
                  <span className="text-xs text-slate-400 font-mono">React Flow Placeholder • Phase 0 Shell</span>
                </div>
                <h2 className="text-lg font-bold text-slate-900 tracking-tight mt-1">
                  {activeWorkspace?.name}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
                  {activeWorkspace?.description}
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400 font-mono text-[11px]">Click any card to inspect metadata</span>
              </div>
            </div>

            {/* Entity Nodes Grid / Interactive Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 gap-4">
              {filteredNodes.map((node) => {
                const isSelected = selectedItem?.id === node.id;
                return (
                  <div
                    key={node.id}
                    onClick={() => setSelectedItem(node)}
                    className={`bg-white rounded-xl border p-5 shadow-2xs cursor-pointer transition-all ${
                      isSelected
                        ? 'border-teal-500 ring-2 ring-teal-500/20 shadow-xs'
                        : 'border-slate-200/90 hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2">
                        <div className={`h-8 w-8 rounded-lg flex items-center justify-center ${
                          node.type === 'paper' ? 'bg-teal-50 text-teal-700' :
                          node.type === 'experiment' ? 'bg-amber-50 text-amber-700' :
                          node.type === 'dataset' ? 'bg-indigo-50 text-indigo-700' :
                          'bg-slate-100 text-slate-700'
                        }`}>
                          {node.type === 'paper' && <FileText className="h-4 w-4" />}
                          {node.type === 'experiment' && <Cpu className="h-4 w-4" />}
                          {node.type === 'dataset' && <Database className="h-4 w-4" />}
                          {node.type === 'hypothesis' && <HelpCircle className="h-4 w-4" />}
                        </div>
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            {node.category}
                          </div>
                          <div className="text-xs font-semibold text-slate-900 line-clamp-1">
                            {node.title}
                          </div>
                        </div>
                      </div>

                      <Badge
                        variant={
                          node.status === 'Verified' || node.status === 'Validated'
                            ? 'teal'
                            : node.status === 'Active'
                            ? 'indigo'
                            : 'slate'
                        }
                        size="sm"
                      >
                        {node.status}
                      </Badge>
                    </div>

                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed mb-3">
                      {node.description}
                    </p>

                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {node.tags.slice(0, 2).map((t) => (
                          <span key={t} className="px-1.5 py-0.5 rounded bg-slate-50 text-slate-600 border border-slate-100">
                            {t}
                          </span>
                        ))}
                      </div>
                      <span className="text-teal-700 font-medium flex items-center gap-0.5">
                        Inspect
                        <ArrowRight className="h-3 w-3" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredNodes.length === 0 && (
              <div className="p-8 text-center bg-white rounded-xl border border-slate-200">
                <p className="text-xs text-slate-500">
                  No entities match "{searchQuery}" under filter "{activeFilter}".
                </p>
                <button
                  onClick={() => setActiveFilter('all')}
                  className="mt-2 text-xs text-teal-600 font-medium hover:underline"
                >
                  Reset entity filter
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
