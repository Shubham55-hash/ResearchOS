import React, { useRef, useState, useEffect } from 'react';
import { 
  Search, 
  Plus, 
  PanelRightOpen, 
  PanelRightClose, 
  Sparkles, 
  Command, 
  FileUp, 
  Cpu, 
  FileText,
  HelpCircle,
  Lightbulb,
  Database,
  Code2,
  StickyNote,
  BarChart3,
  Layers,
  X,
  Smartphone
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { WorkspaceSelector } from './WorkspaceSelector';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { CanvasNodeResponse } from '../../types/api';

interface TopNavProps {
  onLaunchDemo?: () => void;
}

export const TopNav: React.FC<TopNavProps> = ({ onLaunchDemo }) => {
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  const { 
    searchQuery, 
    setSearchQuery, 
    activeWorkspaceId,
    isReplayMode,
    setCreateDialogOpen, 
    setPaperIngestDialogOpen,
    setExperimentDialogOpen,
    setFocusedNodeId,
    viewMode,
    setViewMode,
    setSelectedItem,
    isInspectorOpen, 
    toggleInspector,
    setMobileMonitorOpen,
  } = useWorkspaceStore();

  const [searchResults, setSearchResults] = useState<CanvasNodeResponse[]>([]);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchError, setSearchError] = useState(false);

  // Fetch and filter graph nodes for Global Search
  useEffect(() => {
    setSearchResults([]);
    setSearchError(false);
    if (!activeWorkspaceId || isReplayMode || !searchQuery.trim()) {
      setIsSearchOpen(false);
      return;
    }

    let current = true;
    const timer = setTimeout(async () => {
      try {
        const [graph, results] = await Promise.all([
          apiClient.getGraph(activeWorkspaceId),
          apiClient.organization<Array<{node_id: string}>>(activeWorkspaceId, `/search?q=${encodeURIComponent(searchQuery.trim())}`),
        ]);
        if (!current) return;
        const ids = new Set(results.map(result => result.node_id));
        const matches = graph.nodes.filter(n => ids.has(n.id));
        setSearchResults(matches);
        setIsSearchOpen(true);
      } catch (err: unknown) {
        console.error('Failed to search workspace nodes:', err);
        if (current) {
          setSearchError(true);
          setIsSearchOpen(true);
        }
      }
    }, 150);

    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [activeWorkspaceId, isReplayMode, searchQuery]);

  // Click outside search results to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Global Cmd+K / Ctrl+K keyboard shortcut listener to focus search
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        if (searchResults.length > 0) {
          setIsSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [searchResults.length]);

  const handleSearchShortcut = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setSearchQuery('');
      setIsSearchOpen(false);
      searchInputRef.current?.blur();
    } else if (e.key === 'Enter' && searchResults.length > 0) {
      handleSelectResult(searchResults[0]);
    }
  };

  const handleSelectResult = (node: CanvasNodeResponse) => {
    setFocusedNodeId(node.id);
    setViewMode('graph');
    setSearchQuery('');
    setIsSearchOpen(false);
    setSelectedItem({
      id: node.id,
      type: node.node_type,
      title: node.title,
      subtitle: node.source,
      status: node.status,
      metadata: node.node_metadata || {},
      tags: [node.node_type],
      description: node.summary,
    });
  };

  const getNodeIcon = (type: string) => {
    switch (type) {
      case 'paper':
        return <FileText className="w-3.5 h-3.5 text-teal-600" />;
      case 'question':
        return <HelpCircle className="w-3.5 h-3.5 text-sky-600" />;
      case 'hypothesis':
        return <Lightbulb className="w-3.5 h-3.5 text-amber-600" />;
      case 'dataset':
        return <Database className="w-3.5 h-3.5 text-indigo-600" />;
      case 'code':
        return <Code2 className="w-3.5 h-3.5 text-purple-600" />;
      case 'experiment':
        return <Cpu className="w-3.5 h-3.5 text-emerald-600" />;
      case 'result':
        return <BarChart3 className="w-3.5 h-3.5 text-teal-600" />;
      case 'note':
        return <StickyNote className="w-3.5 h-3.5 text-amber-600" />;
      case 'topic':
        return <Layers className="w-3.5 h-3.5 text-slate-600" />;
      default:
        return <FileText className="w-3.5 h-3.5 text-slate-600" />;
    }
  };

  return (
    <header className="relative z-40 shrink-0 border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5 lg:flex-nowrap">
        {/* Brand & Workspace Switcher */}
        <div className="flex max-w-full min-w-0 items-center gap-2">
          <div className="flex items-center gap-2 pr-2 border-r border-slate-200">
            <div className="h-7 w-7 rounded-xl bg-teal-600 flex items-center justify-center text-white shadow-2xs font-semibold text-xs">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
            <div className="hidden sm:block">
              <div className="text-xs font-bold text-slate-900 tracking-tight leading-none">
                Research<span className="text-teal-600">OS</span>
              </div>
            </div>
          </div>

          <WorkspaceSelector />

          {/* Quick Add Workspace button */}
          <button
            data-demo-id="new-workspace-btn"
            onClick={() => setCreateDialogOpen(true)}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-teal-50 hover:text-teal-800 transition-colors shrink-0"
            aria-label="New workspace"
            title="New workspace"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">New workspace</span>
          </button>
        </div>

        {/* Global Search Bar with Live Results Dropdown */}
        <div className="relative order-last w-full min-w-0 lg:order-none lg:mx-2 lg:max-w-md lg:flex-1" ref={searchContainerRef}>
          <div className="relative flex items-center">
            <Search className="absolute left-3 h-3.5 w-3.5 text-slate-400 pointer-events-none shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              aria-label="Search workspace"
              disabled={!activeWorkspaceId || isReplayMode}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => searchResults.length > 0 && setIsSearchOpen(true)}
              onKeyDown={handleSearchShortcut}
              placeholder="Search this workspace"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-50 focus:bg-white pl-8 sm:pl-9 pr-12 sm:pr-14 py-1.5 text-xs text-slate-800 placeholder-slate-400 transition-all focus:border-teal-500 focus:outline-hidden focus:ring-2 focus:ring-teal-500/20"
            />
            {searchQuery ? (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setIsSearchOpen(false);
                }}
                aria-label="Clear search"
                className="absolute right-3 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3 w-3" />
              </button>
            ) : (
              <div className="absolute right-2.5 flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white border border-slate-200 rounded shadow-2xs pointer-events-none">
                <Command className="h-2.5 w-2.5" />
                <span>K</span>
              </div>
            )}
          </div>

          {/* Search Results Dropdown */}
          {isSearchOpen && (
            <div className="absolute left-0 right-0 mt-2 bg-white rounded-2xl border border-slate-200/90 shadow-xl p-2 z-50 animate-fade-in max-h-80 overflow-y-auto">
              <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between border-b border-slate-100 pb-1.5 mb-1">
                <span>Matching Workspace Entities ({searchResults.length})</span>
                <span className="font-normal text-[10px] text-slate-400">Click to focus on canvas</span>
              </div>

              {searchError ? (
                <div role="alert" className="px-3 py-4 text-sm text-rose-700">Search is unavailable. Try again.</div>
              ) : searchResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  No matching papers, questions, hypotheses, or experiments found.
                </div>
              ) : (
                searchResults.map((node) => (
                  <button
                    key={node.id}
                    onClick={() => handleSelectResult(node)}
                    className="w-full text-left p-2 rounded-xl hover:bg-teal-50/60 transition-colors flex items-start gap-2.5 group cursor-pointer"
                  >
                    <div className="p-1 rounded bg-slate-50 border border-slate-200 group-hover:bg-white mt-0.5 shrink-0">
                      {getNodeIcon(node.node_type)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-slate-800 truncate group-hover:text-teal-900">
                          {node.title}
                        </span>
                        <Badge variant="teal" size="sm" className="text-[9px] uppercase font-mono shrink-0">
                          {node.node_type}
                        </Badge>
                      </div>
                      {node.summary && (
                        <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">
                          {node.summary}
                        </p>
                      )}
                      {node.source && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5 truncate">
                          {node.source}
                        </div>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Action Controls & Right Dock Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {onLaunchDemo && (
            <button
              onClick={onLaunchDemo}
              data-demo-id="launch-demo-btn"
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50/70 hover:bg-teal-100/70 text-xs font-semibold text-teal-800 transition-colors shrink-0 cursor-pointer"
              title="Launch Interactive Autonomous Demo"
            >
              <Sparkles className="h-3.5 w-3.5 text-teal-600" />
              <span>Launch Demo</span>
            </button>
          )}
          {viewMode !== 'overview' && <button
            data-demo-id="import-paper-btn"
            onClick={() => setPaperIngestDialogOpen(true)}
            disabled={!activeWorkspaceId || isReplayMode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 active:bg-teal-800 text-xs font-semibold text-white shadow-2xs transition-colors shrink-0 cursor-pointer"
            title="Upload open-access research PDF or URL"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Import paper</span>
          </button>}

          {viewMode !== 'overview' && <button
            onClick={() => setExperimentDialogOpen(true)}
            disabled={!activeWorkspaceId || isReplayMode}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200/90 text-xs font-medium text-slate-700 hover:text-teal-800 hover:bg-teal-50/60 active:bg-teal-100/60 transition-colors shadow-2xs shrink-0 cursor-pointer"
            title="Open CPU Experiment Runner"
          >
            <Cpu className="h-3.5 w-3.5 text-teal-600" />
            <span className="hidden sm:inline">Experiments</span>
          </button>}


          {activeWorkspaceId && (
            <button
              onClick={() => setMobileMonitorOpen(true)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200/90 text-xs font-medium text-slate-700 hover:text-teal-800 hover:bg-teal-50/60 transition-colors shadow-2xs shrink-0 cursor-pointer"
              title="Open Mobile Research Monitoring View"
            >
              <Smartphone className="h-3.5 w-3.5 text-teal-600" />
              <span className="hidden md:inline">Mobile</span>
            </button>
          )}

          {viewMode !== 'overview' && <button
            data-demo-id="inspector-toggle-btn"
            onClick={toggleInspector}
            disabled={!activeWorkspaceId}
            aria-expanded={isInspectorOpen}
            className={`p-2 rounded-xl border transition-colors cursor-pointer shadow-2xs ${
              isInspectorOpen 
                ? 'bg-teal-50 border-teal-200 text-teal-700' 
                : 'bg-white border-slate-200/90 text-slate-600 hover:bg-slate-50'
            }`}
            title={isInspectorOpen ? 'Hide contextual inspector' : 'Show contextual inspector'}
            aria-label="Toggle Inspector"
          >
            {isInspectorOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>}
        </div>
      </div>
    </header>
  );
};
