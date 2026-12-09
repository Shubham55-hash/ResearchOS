import React, { useEffect, useState } from 'react';
import {
  Download,
  Share2,
  FileText,
  Bookmark,
  BarChart3,
  Network,
  Clock,
  Package,
  Upload,
  Copy,
  Check,
  ShieldCheck
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ShareLinkResponse, ImportBundleResult } from '../../types/api';

export const ExportAndShareDialog: React.FC = () => {
  const {
    isExportDialogOpen,
    setExportDialogOpen,
    activeWorkspaceId,
    loadWorkspaces,
    setActiveWorkspace,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [activeTab, setActiveTab] = useState<'export' | 'bundle' | 'share'>('export');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [shareInfo, setShareInfo] = useState<ShareLinkResponse | null>(null);
  const [shareLinks, setShareLinks] = useState<Array<{ share_token: string; revoked: boolean; read_only_path: string; created_at?: string }>>([]);
  const [copied, setCopied] = useState<string | null>(null);
  const [importJsonText, setImportJsonText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportBundleResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shareUrl = shareInfo?.workspace_id === activeWorkspaceId
    ? new URL(shareInfo.read_only_path, window.location.origin).href
    : null;

  useEffect(() => {
    if (isExportDialogOpen) {
      setActiveTab(activeWorkspaceId ? 'export' : 'bundle');
      setError(null);
      if (activeWorkspaceId) {
        apiClient.listShareLinks(activeWorkspaceId).then(setShareLinks).catch(() => {});
      }
    }
  }, [isExportDialogOpen, activeWorkspaceId]);

  const triggerDownload = (filename: string, content: string, mimeType: string) => {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportSynthesis = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('synthesis');
    try {
      const text = await apiClient.exportResearchSynthesis(activeWorkspaceId);
      triggerDownload(`synthesis_${activeWorkspaceId}.md`, text, 'text/markdown');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported Research Synthesis Report (Markdown)',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export synthesis.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportBibliography = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('bib');
    try {
      const text = await apiClient.exportBibliography(activeWorkspaceId);
      triggerDownload(`bibliography_${activeWorkspaceId}.bib`, text, 'text/plain');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported BibTeX and APA Bibliography',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export bibliography.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportExperimentsCsv = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('csv');
    try {
      const csv = await apiClient.exportExperimentsCsv(activeWorkspaceId);
      triggerDownload(`experiments_${activeWorkspaceId}.csv`, csv, 'text/csv');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported Experiment Metrics & Baselines (CSV)',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export experiments CSV.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportGraphJson = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('graph');
    try {
      const data = await apiClient.exportGraphConnections(activeWorkspaceId);
      triggerDownload(`graph_${activeWorkspaceId}.json`, JSON.stringify(data, null, 2), 'application/json');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported Canvas Graph & Adjacency Matrix (JSON)',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export graph JSON.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportTimeline = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('timeline');
    try {
      const text = await apiClient.exportResearchTimeline(activeWorkspaceId, 'markdown');
      triggerDownload(`timeline_${activeWorkspaceId}.md`, text, 'text/markdown');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported Research DNA Chronological Timeline (Markdown)',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export timeline.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportPortableBundle = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('bundle');
    try {
      const bundle = await apiClient.exportPortableBundle(activeWorkspaceId);
      triggerDownload(`${activeWorkspaceId}.researchos.json`, JSON.stringify(bundle, null, 2), 'application/json');
      addTimelineEvent({
        agent: 'Export Engine',
        action: 'Exported Standalone Portable Workspace Bundle (.researchos.json)',
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to export portable bundle.');
    } finally {
      setDownloading(null);
    }
  };

  const handleImportBundle = async () => {
    if (!importJsonText.trim()) return;
    setImporting(true);
    setError(null);
    try {
      const parsed = JSON.parse(importJsonText);
      const res = await apiClient.importPortableBundle(parsed);
      setImportResult(res);
      await loadWorkspaces();
      setActiveWorkspace(res.workspace_id);
      addTimelineEvent({
        agent: 'Import Engine',
        action: `Imported workspace "${res.name}" with ${res.imported_counts.nodes} nodes`,
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to import bundle. Ensure valid JSON.');
    } finally {
      setImporting(false);
    }
  };

  const handleExportHtmlReport = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('html');
    try {
      const html = await apiClient.exportReportHtml(activeWorkspaceId);
      triggerDownload(`research_report_${activeWorkspaceId}.html`, html, 'text/html');
    } catch (err: any) {
      setError(err?.message || 'Failed to export HTML report.');
    } finally {
      setDownloading(null);
    }
  };

  const handleExportJsonReport = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('report-json');
    try {
      const data = await apiClient.exportReportJson(activeWorkspaceId);
      triggerDownload(`research_report_${activeWorkspaceId}.json`, JSON.stringify(data, null, 2), 'application/json');
    } catch (err: any) {
      setError(err?.message || 'Failed to export JSON report.');
    } finally {
      setDownloading(null);
    }
  };

  const handleCreateShareLink = async () => {
    if (!activeWorkspaceId) return;
    setDownloading('link');
    try {
      const res = await apiClient.createShareLink(activeWorkspaceId);
      setShareInfo(res);
      const updated = await apiClient.listShareLinks(activeWorkspaceId);
      setShareLinks(updated);
      addTimelineEvent({
        agent: 'Sharing Engine',
        action: `Generated Read-Only Share Token (${res.share_token})`,
        status: 'completed',
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to generate share link.');
    } finally {
      setDownloading(null);
    }
  };

  const handleRevokeShareLink = async (token: string) => {
    if (!activeWorkspaceId) return;
    try {
      await apiClient.revokeShareLink(activeWorkspaceId, token);
      const updated = await apiClient.listShareLinks(activeWorkspaceId);
      setShareLinks(updated);
      if (shareInfo?.share_token === token) setShareInfo(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to revoke share link.');
    }
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setError('Clipboard access is unavailable. Select the link to copy it manually.');
    }
  };

  return (
    <Dialog
      isOpen={isExportDialogOpen}
      onClose={() => setExportDialogOpen(false)}
      title="Export & Workspace Sharing"
      maxWidth="3xl"
    >
      <div className="flex flex-col h-[580px] max-h-[80vh]">
        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3 mb-4">
          <div className="flex flex-wrap items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              onClick={() => setActiveTab('export')}
              disabled={!activeWorkspaceId}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'export' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Download className="w-3.5 h-3.5 text-teal-600" />
              <span>Research Assets</span>
            </button>

            <button
              onClick={() => setActiveTab('bundle')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'bundle' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Package className="w-3.5 h-3.5 text-indigo-600" />
              <span>Portable bundle</span>
            </button>

            <button
              onClick={() => setActiveTab('share')}
              disabled={!activeWorkspaceId}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-all ${
                activeTab === 'share' ? 'bg-white text-teal-800 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Share2 className="w-3.5 h-3.5 text-amber-600" />
              <span>Read-Only Sharing</span>
            </button>
          </div>

          {activeWorkspaceId && <Badge variant="teal" size="sm" className="font-mono text-[10px]">
            Workspace: {activeWorkspaceId}
          </Badge>}
        </div>

        {error && (
          <div className="mb-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center justify-between">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="font-bold text-rose-600 text-xs">
              ✕
            </button>
          </div>
        )}

        {/* Tab 1: Export Research Assets */}
        {activeTab === 'export' && (
          <div className="flex-1 overflow-y-auto space-y-3.5 pr-1">
            <p className="text-xs text-slate-500">
              Export verified scientific assets, empirical metrics, bibliographies, and graph topologies directly from local SQLite.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {/* Synthesis */}
              <div className="p-4 bg-white border border-slate-200/90 rounded-2xl shadow-2xs flex flex-col justify-between space-y-2 hover:border-teal-300 transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-700">
                      <FileText className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Research Synthesis Report</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Executive summary in standard Markdown (.md) linking questions, hypotheses, papers, and benchmark outcomes.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleExportSynthesis}
                    disabled={downloading === 'synthesis'}
                    icon={<Download className="w-3.5 h-3.5 text-teal-600" />}
                  >
                    {downloading === 'synthesis' ? 'Exporting...' : 'Markdown (.md)'}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleExportHtmlReport}
                    disabled={downloading === 'html'}
                    icon={<Download className="w-3.5 h-3.5 text-indigo-600" />}
                  >
                    {downloading === 'html' ? 'Exporting...' : '11-Section HTML'}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleExportJsonReport}
                    disabled={downloading === 'report-json'}
                    icon={<Download className="w-3.5 h-3.5 text-slate-600" />}
                  >
                    {downloading === 'report-json' ? 'Exporting...' : '11-Section JSON'}
                  </Button>
                </div>
              </div>

              {/* Bibliography */}
              <div className="p-4 bg-white border border-slate-200/90 rounded-2xl shadow-2xs flex flex-col justify-between space-y-2 hover:border-teal-300 transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700">
                      <Bookmark className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Bibliography (BibTeX & APA)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Standard BibTeX citation entries and formatted reference list extracted from ingested scientific papers.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleExportBibliography}
                  disabled={downloading === 'bib'}
                  icon={<Download className="w-3.5 h-3.5 text-indigo-600" />}
                >
                  {downloading === 'bib' ? 'Exporting...' : 'Download BibTeX (.bib)'}
                </Button>
              </div>

              {/* Experiments */}
              <div className="p-4 bg-white border border-slate-200/90 rounded-2xl shadow-2xs flex flex-col justify-between space-y-2 hover:border-teal-300 transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
                      <BarChart3 className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Experiment Results (CSV)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Tabular metrics spreadsheet with MAE, RMSE, baseline comparisons, parameters, and runtimes.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleExportExperimentsCsv}
                  disabled={downloading === 'csv'}
                  icon={<Download className="w-3.5 h-3.5 text-emerald-600" />}
                >
                  {downloading === 'csv' ? 'Exporting...' : 'Download Metrics (.csv)'}
                </Button>
              </div>

              {/* Graph Connections */}
              <div className="p-4 bg-white border border-slate-200/90 rounded-2xl shadow-2xs flex flex-col justify-between space-y-2 hover:border-teal-300 transition-colors">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-700">
                      <Network className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Graph Adjacency Matrix</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Full JSON network structure of all nodes, coordinates, metadata, and directional edge connections.
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={handleExportGraphJson}
                  disabled={downloading === 'graph'}
                  icon={<Download className="w-3.5 h-3.5 text-sky-600" />}
                >
                  {downloading === 'graph' ? 'Exporting...' : 'Download Graph (.json)'}
                </Button>
              </div>

              {/* Timeline */}
              <div className="p-4 bg-white border border-slate-200/90 rounded-2xl shadow-2xs flex flex-col justify-between space-y-2 hover:border-teal-300 transition-colors sm:col-span-2">
                <div>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700">
                      <Clock className="w-4 h-4" />
                    </div>
                    <span className="text-xs font-bold text-slate-900">Research DNA Chronological Timeline</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                    Complete milestone progression log tracing Question → Evidence → Hypothesis → Experiment → Result.
                  </p>
                </div>
                <div className="pt-1">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleExportTimeline}
                    disabled={downloading === 'timeline'}
                    icon={<Download className="w-3.5 h-3.5 text-amber-600" />}
                  >
                    {downloading === 'timeline' ? 'Exporting...' : 'Download Milestone Log (.md)'}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Portable Workspace Bundle */}
        {activeTab === 'bundle' && (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            <div className="p-3 bg-indigo-50/70 border border-indigo-200/70 rounded-xl text-xs space-y-1">
              <div className="font-semibold text-indigo-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                <span>Local Offline Export & Import (100% Cloud Independent)</span>
              </div>
              <p className="text-[11px] text-indigo-800 leading-relaxed">
                A portable <code>.researchos.json</code> bundle packages all nodes, edges, papers, experiments, snapshots, and research memory. Another researcher can import it locally without any external accounts or paid cloud infrastructure.
              </p>
            </div>

            {/* Export Section */}
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-2">
              <div className="text-xs font-bold text-slate-900">1. Export Current Workspace Bundle</div>
              <p className="text-[11px] text-slate-500">
                Generate a standalone, portable snapshot file of this entire research environment.
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={handleExportPortableBundle}
                disabled={!activeWorkspaceId || downloading === 'bundle'}
                icon={<Download className="w-3.5 h-3.5" />}
              >
                {downloading === 'bundle' ? 'Packaging Bundle...' : 'Export .researchos.json Bundle'}
              </Button>
            </div>

            {/* Import Section */}
            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
              <div className="text-xs font-bold text-slate-900">2. Import Workspace Bundle</div>
              <p className="text-[11px] text-slate-500">
                Paste JSON bundle contents or upload a file to recreate the workspace in your local SQLite database:
              </p>

              <textarea
                value={importJsonText}
                onChange={(e) => setImportJsonText(e.target.value)}
                placeholder='Paste raw .researchos.json content here (e.g. { "version": "1.0", "workspace": { ... } })'
                rows={4}
                className="w-full text-xs font-mono p-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-teal-500"
              />

              <div className="flex items-center justify-between">
                <input
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (ev) => {
                        setImportJsonText(ev.target?.result as string);
                      };
                      reader.readAsText(file);
                    }
                  }}
                  className="text-xs text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
                />

                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleImportBundle}
                  disabled={importing || !importJsonText.trim()}
                  icon={<Upload className="w-3.5 h-3.5" />}
                >
                  {importing ? 'Importing...' : 'Import into Local Workspace'}
                </Button>
              </div>

              {importResult && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-950 space-y-1">
                  <div className="font-semibold">{importResult.message}</div>
                  <div className="text-[11px] text-emerald-800">
                    Imported {importResult.imported_counts.nodes} nodes, {importResult.imported_counts.edges} edges,{' '}
                    {importResult.imported_counts.papers} papers, {importResult.imported_counts.experiments} experiments.
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Read-Only Collaborative Sharing */}
        {activeTab === 'share' && (
          <div className="flex-1 overflow-y-auto space-y-4 pr-1">
            <div className="p-3 bg-amber-50/70 border border-amber-200/70 rounded-xl text-xs space-y-1">
              <div className="font-semibold text-amber-900 flex items-center gap-1.5">
                <Share2 className="w-4 h-4 text-amber-600" />
                <span>Share the research canvas</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed">
                Anyone who has the link and can reach this ResearchOS server can view the current canvas.
              </p>
            </div>

            <div className="p-4 bg-white border border-slate-200 rounded-2xl shadow-2xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-900">Read-only link</div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={handleCreateShareLink}
                  disabled={downloading === 'link'}
                  icon={<Share2 className="w-3.5 h-3.5" />}
                >
                  {downloading === 'link' ? 'Generating...' : 'Generate Share Link'}
                </Button>
              </div>

              {shareUrl && (
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      aria-label="Read-only share link"
                      value={shareUrl}
                      className="min-w-0 flex-1 text-xs font-mono p-2 border border-slate-200 rounded-lg bg-white"
                    />
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleCopyText(shareUrl)}
                    >
                      {copied === shareUrl ? <Check className="w-3 h-3 text-teal-600" /> : <Copy className="w-3 h-3" />}
                      <span className="ml-1">{copied === shareUrl ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>

                  <a href={shareUrl} target="_blank" rel="noopener noreferrer" className="inline-block font-medium text-teal-800 underline">Open shared canvas</a>
                </div>
              )}

              {shareLinks.length > 0 && (
                <div className="pt-2 border-t border-slate-100 space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-700">Issued Share Links</div>
                  {shareLinks.map((lnk) => (
                    <div key={lnk.share_token} className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200">
                      <span className="font-mono text-slate-700 truncate">{lnk.share_token}</span>
                      {lnk.revoked ? (
                        <Badge variant="slate" size="sm">Revoked</Badge>
                      ) : (
                        <button
                          onClick={() => handleRevokeShareLink(lnk.share_token)}
                          className="text-rose-600 hover:underline font-medium shrink-0"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
