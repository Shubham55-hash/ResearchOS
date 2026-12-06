import React, { useState } from 'react';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';
import { useWorkspaceStore } from '../../store/workspaceStore';

export const CreateWorkspaceDialog: React.FC = () => {
  const { isCreateDialogOpen, setCreateDialogOpen, createWorkspace } = useWorkspaceStore();
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setName('');
    setDomain('');
    setDescription('');
    setError('');
  };

  const handleClose = () => {
    if (saving) return;
    reset();
    setCreateDialogOpen(false);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || !name.trim()) return;

    setSaving(true);
    setError('');
    try {
      await createWorkspace({ name, domain, description });
      reset();
    } catch {
      setError('Couldn’t create the workspace. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={isCreateDialogOpen}
      onClose={handleClose}
      title="New workspace"
      description="Create one workspace for each research project."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input label="Workspace name" required maxLength={255} autoFocus
          placeholder="e.g., Electricity demand forecasts" value={name}
          onChange={(event) => setName(event.target.value)} />
        <Input label="Research area (optional)" maxLength={100}
          placeholder="e.g., Energy forecasting" value={domain}
          onChange={(event) => setDomain(event.target.value)} />
        <div>
          <label htmlFor="workspace-description" className="mb-1.5 block text-xs font-medium text-slate-700">
            Description (optional)
          </label>
          <textarea id="workspace-description" rows={2} value={description}
            onChange={(event) => setDescription(event.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20" />
        </div>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={handleClose}>Cancel</Button>
          <Button type="submit" size="md" loading={saving} disabled={!name.trim()}>Create workspace</Button>
        </div>
      </form>
    </Dialog>
  );
};
