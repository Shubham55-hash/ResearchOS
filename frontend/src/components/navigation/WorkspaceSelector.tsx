import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Plus, Check, FolderGit2, Trash2, Edit3, Package, Copy, Archive, ArchiveRestore } from 'lucide-react';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';

export const WorkspaceSelector: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [deleting, setDeleting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  
  const { 
    workspaces, 
    activeWorkspaceId, 
    setActiveWorkspace, 
    deleteWorkspace,
    duplicateWorkspace,
    archiveWorkspace,
    loadWorkspaces,
    setCreateDialogOpen,
    setRenameDialogOpen,
    setExportDialogOpen,
  } = useWorkspaceStore();

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative min-w-0" ref={dropdownRef} onKeyDown={(event) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        dropdownRef.current?.querySelector('button')?.focus();
      }
    }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex max-w-full items-center gap-2 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors text-left group"
        aria-expanded={isOpen}
      >
        <div className="h-6 w-6 rounded-lg bg-teal-50 border border-teal-200/60 flex items-center justify-center text-teal-700 shrink-0">
          <FolderGit2 className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 max-w-[180px] sm:max-w-[220px]">
          <div className="text-xs font-semibold text-slate-800 truncate leading-tight">
            {activeWorkspace ? activeWorkspace.name : 'Select Workspace'}
          </div>
          <div className="text-[10px] text-slate-400 truncate leading-tight mt-0.5">
            {activeWorkspace?.domain || 'Research Workspace'}
          </div>
        </div>
        <ChevronDown className={`h-3.5 w-3.5 text-slate-400 group-hover:text-slate-600 transition-transform shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="fixed left-3 right-3 mt-2 sm:absolute sm:left-0 sm:right-auto sm:w-80 rounded-2xl border border-slate-200/90 bg-white shadow-lg p-2 z-50 animate-fade-in">
          <div className="px-2.5 py-1.5 text-[10px] font-semibold text-slate-400 uppercase tracking-wider flex items-center justify-between">
            <span>Workspaces ({workspaces.length})</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const next = !showArchived;
                  setShowArchived(next);
                  await loadWorkspaces(next);
                }}
                className="text-[10px] font-medium text-slate-500 hover:text-teal-700 normal-case cursor-pointer"
              >
                {showArchived ? 'Hide archived' : 'Archived'}
              </button>
              {selectMode && (
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    workspaces.forEach((w) => {
                      if (w.id !== activeWorkspaceId) next[w.id] = true;
                    });
                    setSelectedIds(next);
                  }}
                  className="text-[10px] font-medium text-teal-700 hover:underline normal-case cursor-pointer"
                >
                  Select inactive
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setSelectMode((m) => !m);
                  setSelectedIds({});
                }}
                className="text-[10px] font-medium text-slate-600 hover:text-teal-700 normal-case cursor-pointer"
              >
                {selectMode ? 'Cancel' : 'Select'}
              </button>
            </div>
          </div>

          <div className="space-y-1 my-1 max-h-60 overflow-y-auto">
            {workspaces.map((ws) => {
              const isActive = ws.id === activeWorkspaceId;
              const isChecked = Boolean(selectedIds[ws.id]);
              return (
                <div
                  key={ws.id}
                  className={`flex items-center justify-between rounded-xl text-xs transition-colors ${
                    isActive ? 'bg-teal-50/70 border border-teal-200/60 text-teal-900' : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <button type="button" className="flex flex-1 items-start gap-2.5 min-w-0 p-2 text-left rounded-xl" aria-current={isActive}
                    onClick={() => {
                      if (selectMode) {
                        setSelectedIds((prev) => ({ ...prev, [ws.id]: !prev[ws.id] }));
                        return;
                      }
                      setActiveWorkspace(ws.id);
                      setIsOpen(false);
                    }}>
                    {selectMode ? (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => {}}
                        className="mt-1 shrink-0"
                      />
                    ) : (
                      <div className={`mt-0.5 h-4 w-4 rounded flex items-center justify-center shrink-0 ${
                        isActive ? 'text-teal-700' : 'text-slate-400'
                      }`}>
                        {isActive ? <Check className="h-3.5 w-3.5" /> : <div className="h-1.5 w-1.5 rounded-full bg-slate-300" />}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="font-medium truncate">{ws.name}</div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                        <span className="truncate">{ws.domain}</span>
                        <span>&middot;</span>
                        <span>{ws.nodes_count ?? 0} nodes</span>
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-0.5 pr-1">
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await duplicateWorkspace(ws.id);
                          setIsOpen(false);
                        } catch {
                          setDeleteError('Couldn’t duplicate the workspace.');
                        }
                      }}
                      className="p-1.5 text-slate-500 hover:text-teal-700 rounded hover:bg-white"
                      title="Duplicate workspace"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                    <button
                      onClick={async (e) => {
                        e.stopPropagation();
                        try {
                          await archiveWorkspace(ws.id, !ws.is_archived);
                          await loadWorkspaces(showArchived);
                        } catch {
                          setDeleteError('Couldn’t update archive status.');
                        }
                      }}
                      className="p-1.5 text-slate-500 hover:text-amber-700 rounded hover:bg-white"
                      title={ws.is_archived ? 'Restore workspace' : 'Archive workspace'}
                    >
                      {ws.is_archived ? <ArchiveRestore className="h-3 w-3" /> : <Archive className="h-3 w-3" />}
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveWorkspace(ws.id);
                        setRenameDialogOpen(true);
                        setIsOpen(false);
                      }}
                      className="p-1.5 text-slate-500 hover:text-teal-700 rounded hover:bg-white"
                      title="Rename workspace"
                    >
                      <Edit3 className="h-3 w-3" />
                    </button>
                    {workspaces.length > 1 && (
                      <button
                        disabled={deletingId !== null}
                        onClick={async () => {
                          if (!window.confirm(`Delete “${ws.name}” and all its research data?`)) return;
                          setDeleteError(null);
                          setDeletingId(ws.id);
                          try {
                            await deleteWorkspace(ws.id);
                          } catch {
                            setDeleteError('Couldn’t delete the workspace. Try again.');
                          } finally {
                            setDeletingId(null);
                          }
                        }}
                        className="p-1.5 text-slate-500 hover:text-rose-600 rounded hover:bg-white"
                        title="Delete workspace"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          {deleteError && <p role="alert" className="px-2 py-1 text-xs text-rose-700">{deleteError}</p>}

          {selectMode ? (
            <div className="pt-2 border-t border-slate-100 mt-1">
              <button
                type="button"
                disabled={deleting || Object.values(selectedIds).filter(Boolean).length === 0}
                onClick={async () => {
                  const ids = Object.keys(selectedIds).filter((id) => selectedIds[id]);
                  if (ids.length === 0) return;
                  setDeleting(true);
                  try {
                    await apiClient.bulkDeleteWorkspaces(ids);
                  } catch {
                    for (const id of ids) {
                      await deleteWorkspace(id);
                    }
                  } finally {
                    setSelectedIds({});
                    setSelectMode(false);
                    await loadWorkspaces();
                    setDeleting(false);
                  }
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>
                  {deleting
                    ? 'Deleting...'
                    : `Delete Selected (${Object.values(selectedIds).filter(Boolean).length})`}
                </span>
              </button>
            </div>
          ) : (
          <div className="pt-2 border-t border-slate-100 mt-1 grid grid-cols-2 gap-1.5">
            <button
              onClick={() => {
                setIsOpen(false);
                setCreateDialogOpen(true);
              }}
              className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-teal-700 text-xs font-medium transition-colors"
            >
              <Plus className="h-3 w-3" />
              <span>New</span>
            </button>

            <button
              onClick={() => {
                setIsOpen(false);
                setExportDialogOpen(true);
              }}
              className="flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 text-indigo-700 text-xs font-medium transition-colors"
            >
              <Package className="h-3 w-3" />
              <span>Import / Export</span>
            </button>
          </div>
          )}
        </div>
      )}
    </div>
  );
};
