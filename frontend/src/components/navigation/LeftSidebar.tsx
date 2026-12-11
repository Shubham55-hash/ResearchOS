import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Network,
  BookOpen,
  Cpu,
  History,
  FileSpreadsheet,
  Users,
  BrainCircuit,
  Layers,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  Smartphone
} from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';

const SIDEBAR_STORAGE_KEY = 'researchos_sidebar_collapsed';

export const LeftSidebar: React.FC = () => {
  const {
    viewMode,
    setViewMode,
    setExperimentDialogOpen,
    setTimeMachineOpen,
    setExportDialogOpen,
    setAgentTeamDialogOpen,
    setIntelligenceDialogOpen,
    setOrganizationDialogOpen,
    setTrustScoreDialogOpen,
  } = useWorkspaceStore();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, String(collapsed));
    } catch {
      // ignore storage errors
    }
  }, [collapsed]);

  const primaryItems = [
    {
      id: 'overview',
      label: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4 shrink-0" />,
      active: viewMode === 'overview',
      onClick: () => setViewMode('overview'),
    },
    {
      id: 'canvas',
      label: 'Research Canvas',
      icon: <Network className="h-4 w-4 shrink-0" />,
      active: viewMode === 'graph' || viewMode === 'topic',
      onClick: () => setViewMode('graph'),
    },
    {
      id: 'sources',
      label: 'Sources',
      icon: <BookOpen className="h-4 w-4 shrink-0" />,
      active: viewMode === 'list',
      onClick: () => setViewMode('list'),
    },
    {
      id: 'experiments',
      label: 'Experiments',
      icon: <Cpu className="h-4 w-4 shrink-0" />,
      active: false,
      onClick: () => setExperimentDialogOpen(true),
    },
    {
      id: 'history',
      label: 'Research History',
      icon: <History className="h-4 w-4 shrink-0" />,
      active: false,
      onClick: () => setTimeMachineOpen(true),
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: <FileSpreadsheet className="h-4 w-4 shrink-0" />,
      active: false,
      onClick: () => setExportDialogOpen(true),
    },
  ];

  const secondaryItems = [
    {
      id: 'agents',
      label: 'Agent Team',
      icon: <Users className="h-4 w-4 shrink-0" />,
      onClick: () => setAgentTeamDialogOpen(true),
    },
    {
      id: 'intelligence',
      label: 'Intelligence',
      icon: <BrainCircuit className="h-4 w-4 shrink-0" />,
      onClick: () => setIntelligenceDialogOpen(true),
    },
    {
      id: 'organization',
      label: 'Auto-Organize',
      icon: <Layers className="h-4 w-4 shrink-0" />,
      onClick: () => setOrganizationDialogOpen(true),
    },
    {
      id: 'trust',
      label: 'Trust Score',
      icon: <ShieldCheck className="h-4 w-4 shrink-0" />,
      onClick: () => setTrustScoreDialogOpen(true),
    },
    {
      id: 'mobile',
      label: 'Mobile Monitor',
      icon: <Smartphone className="h-4 w-4 shrink-0" />,
      onClick: () => { window.location.href = '/mobile'; },
    },
  ];

  return (
    <aside
      aria-label="Workspace Navigation"
      className={`${
        collapsed ? 'w-14' : 'w-56'
      } shrink-0 bg-white border-r border-slate-200/90 flex flex-col justify-between transition-all duration-200 select-none z-20`}
    >
      <div className="p-2 space-y-4 overflow-y-auto">
        <div className="space-y-0.5">
          {!collapsed && (
            <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Workspace
            </div>
          )}
          {primaryItems.map((item) => (
            <button
              key={item.id}
              data-demo-id={`sidebar-${item.id}-btn`}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                item.active
                  ? 'bg-teal-50 text-teal-800 border border-teal-200/70'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
              } ${collapsed ? 'justify-center px-0' : ''}`}
            >
              <span className={item.active ? 'text-teal-700' : 'text-slate-500'}>{item.icon}</span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          ))}
        </div>

        <div className="pt-2 border-t border-slate-100 space-y-0.5">
          {!collapsed && (
            <div className="px-2.5 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
              Agents &amp; Tools
            </div>
          )}
          {secondaryItems.map((item) => (
            <button
              key={item.id}
              data-demo-id={`sidebar-${item.id}-btn`}
              onClick={item.onClick}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer ${
                collapsed ? 'justify-center px-0' : ''
              }`}
            >
              <span className="text-slate-500">{item.icon}</span>
              {!collapsed && <span className="truncate">{item.label}</span>}
            </button>
          ))}
        </div>
      </div>

      <div className="p-2 border-t border-slate-100">
        <button
          onClick={() => setCollapsed((prev) => !prev)}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="w-full flex items-center justify-center gap-2 px-2 py-1.5 rounded-xl text-xs text-slate-500 hover:bg-slate-50 hover:text-slate-800 transition-colors cursor-pointer"
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : (
            <>
              <ChevronLeft className="h-4 w-4" />
              <span>Collapse</span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
