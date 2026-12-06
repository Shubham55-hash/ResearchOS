import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';
import { useWorkspaceStore } from '../../store/workspaceStore';

export const RenameWorkspaceDialog: React.FC = () => {
  const {
    isRenameDialogOpen,
    setRenameDialogOpen,
    workspaces,
    activeWorkspaceId,
    renameWorkspace,
    addTimelineEvent,
  } = useWorkspaceStore();

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId);

  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeWs && isRenameDialogOpen) {
      setName(activeWs.name);
      setDomain(activeWs.domain);
      setDescription(activeWs.description || '');
      setError(null);
    }
  }, [activeWs, isRenameDialogOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !name.trim()) return;

    setSaving(true);
    setError(null);
    try {
      const updated = await renameWorkspace(activeWorkspaceId, name.trim(), description.trim(), domain.trim());
      addTimelineEvent({
        agent: 'Workspace Manager',
        action: `Renamed workspace to "${updated.name}" (${updated.domain})`,
        status: 'completed',
      });
      setRenameDialogOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to update workspace.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={isRenameDialogOpen}
      onClose={() => setRenameDialogOpen(false)}
      title="Rename Research Workspace"
      description="Update the workspace title, scientific domain, and project scope."
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {error}
          </div>
        )}

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">Workspace Title *</label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Neural Scaling Laws & Efficiency"
            required
            autoFocus
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">Scientific Domain *</label>
          <Input
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="e.g. Systems & Deep Learning, Time Series, etc."
            required
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-semibold text-slate-700">Description / Scope</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Outline research focus, benchmark datasets, and hypotheses..."
            rows={3}
            className="w-full text-xs rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-slate-800 placeholder-slate-400 focus:bg-white focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20"
          />
        </div>

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
          <span className="text-[11px] text-slate-400 font-mono">
            ID: {activeWorkspaceId}
          </span>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRenameDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={saving || !name.trim()}
              icon={<Check className="w-3.5 h-3.5" />}
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};
