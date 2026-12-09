import React, { useState, useRef } from 'react';
import { 
  FileUp, 
  Link as LinkIcon, 
  FileText, 
  BookOpen, 
  HelpCircle, 
  Lightbulb, 
  StickyNote, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  ExternalLink,
  Check
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { PaperResponse, KeyClaim } from '../../types/api';

export const PaperIngestDialog: React.FC = () => {
  const { 
    isPaperIngestDialogOpen, 
    paperQuestionId,
    setPaperIngestDialogOpen, 
    activeWorkspaceId,
    triggerGraphRefresh,
    addTimelineEvent,
    setViewMode,
    setFocusedNodeId,
    setDocumentReaderNodeId,
  } = useWorkspaceStore();

  const [activeTab, setActiveTab] = useState<'upload' | 'url'>('upload');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [paperUrl, setPaperUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PaperResponse | null>(null);
  const [convertedClaims, setConvertedClaims] = useState<Record<string, string>>({});
  const [convertingClaimId, setConvertingClaimId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleClose = () => {
    if (loading || convertingClaimId) return;
    setActiveTab('upload');
    setSelectedFile(null);
    setPaperUrl('');
    setError(null);
    setResult(null);
    setConvertedClaims({});
    setPaperIngestDialogOpen(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.name.toLowerCase().endsWith('.pdf')) {
        setSelectedFile(null);
        e.target.value = '';
        setError('Please select a valid .pdf file.');
        return;
      }
      setSelectedFile(file);
      setError(null);
    }
  };

  const handleStartAnalysis = async () => {
    if (!activeWorkspaceId) {
      setError('No active workspace selected.');
      return;
    }

    setLoading(true);
    setError(null);
    setResult(null);

    try {
      let paperData: PaperResponse;
      if (activeTab === 'upload') {
        if (!selectedFile) {
          setError('Please select a PDF file to upload.');
          setLoading(false);
          return;
        }
        paperData = await apiClient.uploadPaperPdf(activeWorkspaceId, selectedFile, paperQuestionId ?? undefined);
      } else {
        if (!paperUrl.trim()) {
          setError('Please enter a valid paper or arXiv URL.');
          setLoading(false);
          return;
        }
        paperData = await apiClient.ingestPaperUrl(activeWorkspaceId, paperUrl.trim(), paperQuestionId ?? undefined);
      }

      setResult(paperData);
      triggerGraphRefresh();

      addTimelineEvent({
        agent: 'Paper Analyst Service',
        action: `Ingested "${paperData.title.slice(0, 50)}..." via PyMuPDF`,
        status: 'completed',
        details: `Connected the paper to a research question and extracted ${paperData.analysis.key_claims.length} claims.`,
      });
    } catch (err: unknown) {
      if (err instanceof Error) {
        setError(err.message);
      } else {
        setError('An unexpected error occurred during paper extraction.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConvertClaim = async (claim: KeyClaim, targetType: 'hypothesis' | 'question' | 'note') => {
    if (!activeWorkspaceId || !result) return;
    setConvertingClaimId(claim.id);
    setError(null);

    try {
      await apiClient.convertClaimToNode(activeWorkspaceId, result.id, {
        claim_id: claim.id,
        claim_text: claim.claim,
        source_reference: claim.source_reference,
        target_node_type: targetType,
      });

      setConvertedClaims((prev) => ({ ...prev, [claim.id]: targetType }));
      triggerGraphRefresh();

      addTimelineEvent({
        agent: 'Canvas Engine',
        action: `Converted claim into ${targetType.toUpperCase()} node`,
        status: 'completed',
        details: `Linked claim to Paper node: ${claim.claim.slice(0, 60)}...`,
      });
    } catch (err: unknown) {
      console.error('Failed to convert claim:', err);
      setError('Couldn’t add the claim to the canvas. Try again.');
    } finally {
      setConvertingClaimId(null);
    }
  };

  return (
    <Dialog
      isOpen={isPaperIngestDialogOpen}
      onClose={handleClose}
      title="Import research paper"
      description={paperQuestionId
        ? 'Add a PDF or an open-access link to extract claims and attach the paper to your research question.'
        : 'Add a PDF or an open-access link to extract claims and suggest a research question.'}
      maxWidth="lg"
    >
      {!result ? (
        <div className="space-y-4">
          {/* Tabs: Upload vs URL */}
          <div className="flex border-b border-slate-100 text-xs">
            <button
              onClick={() => {
                setActiveTab('upload');
                setError(null);
              }}
              className={`py-2 px-3 font-medium border-b-2 flex items-center gap-1.5 transition-colors ${
                activeTab === 'upload'
                  ? 'border-teal-600 text-teal-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" />
              <span>Upload PDF Document</span>
            </button>
            <button
              onClick={() => {
                setActiveTab('url');
                setError(null);
              }}
              className={`py-2 px-3 font-medium border-b-2 flex items-center gap-1.5 transition-colors ${
                activeTab === 'url'
                  ? 'border-teal-600 text-teal-700'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <LinkIcon className="h-3.5 w-3.5" />
              <span>Paper URL / arXiv</span>
            </button>
          </div>

          {/* Upload Tab Body */}
          {activeTab === 'upload' && (
            <div className="space-y-3">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="hidden"
                onChange={handleFileChange}
              />

              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                className={`w-full border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all ${
                  selectedFile
                    ? 'border-teal-400 bg-teal-50/30'
                    : 'border-slate-200 hover:border-teal-300 hover:bg-slate-50'
                }`}
              >
                <div className="h-12 w-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-teal-600 mx-auto mb-3 shadow-2xs">
                  <FileText className="h-6 w-6" />
                </div>
                {selectedFile ? (
                  <div>
                    <div className="text-sm font-semibold text-slate-900">{selectedFile.name}</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {(selectedFile.size / 1024 / 1024).toFixed(2)} MB
                    </div>
                    <span className="inline-block mt-2 text-[11px] text-teal-700 font-medium bg-teal-100/60 px-2 py-0.5 rounded">
                      Click to choose another file
                    </span>
                  </div>
                ) : (
                  <div>
                    <div className="text-sm font-semibold text-slate-800">
                      Choose a PDF
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Supports ArXiv papers, conference preprints, or standard PDFs
                    </div>
                  </div>
                )}
              </button>
            </div>
          )}

          {/* URL Tab Body */}
          {activeTab === 'url' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="paper-url" className="block text-xs font-medium text-slate-700 mb-1">
                  Open-Access Paper Link or ArXiv URL
                </label>
                <div className="relative flex items-center">
                  <LinkIcon className="absolute left-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    id="paper-url"
                    type="url"
                    value={paperUrl}
                    onChange={(e) => setPaperUrl(e.target.value)}
                    placeholder="https://arxiv.org/abs/2203.15556 or direct PDF URL"
                    className="w-full rounded-xl border border-slate-200 pl-9 pr-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:border-teal-500 focus:outline-hidden focus:ring-2 focus:ring-teal-500/20"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Direct PDF URLs and ArXiv links (e.g. <code>arxiv.org/abs/...</code>) are automatically parsed and downloaded.
                </p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
              <div>{error}</div>
            </div>
          )}

          {/* Loading Extraction Indicator */}
          {loading && (
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-3">
              <RefreshCw className="h-5 w-5 text-teal-600 animate-spin shrink-0" />
              <div>
                <div className="text-xs font-semibold text-slate-800">Reading the paper…</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Segmenting sections, extracting scientific methodology, and formulating research question nodes.
                </div>
              </div>
            </div>
          )}

          {/* Footer Actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={handleClose} disabled={loading}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={loading}
              icon={<BookOpen className="h-3.5 w-3.5" />}
              onClick={handleStartAnalysis}
            >
              Import and extract claims
            </Button>
          </div>
        </div>
      ) : (
        /* Results View: Full Structured Analysis */
        <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
          {/* Header Summary */}
          <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/90">
            {result.is_duplicate && (
              <div className="mb-2.5 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Duplicate file detected (matching SHA-256 checksum). Reused existing workspace document without creating duplicates.
              </div>
            )}
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5">
                <Badge variant="teal" size="sm">
                  {result.is_duplicate ? 'Existing paper reused' : paperQuestionId ? 'Paper linked to your question' : 'Paper imported'}
                </Badge>
                {result.document_classification && (
                  <Badge variant="slate" size="sm" className="capitalize">
                    {result.document_classification.replace(/_/g, ' ')}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400">
                <span>{result.analysis.pages_count} pages</span>
                <span>•</span>
                <span>{result.publication_year || 'Year n/a'}</span>
              </div>
            </div>
            <h3 className="text-sm font-bold text-slate-900 leading-snug">
              {result.title}
            </h3>
            {result.authors.length > 0 && (
              <p className="text-xs text-slate-500 mt-1">
                {result.authors.join(', ')}
              </p>
            )}

            {/* Analysis Mode Badge (Strict labeling per guidelines) */}
            <div className="mt-3 pt-2.5 border-t border-slate-200/60 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-slate-600">Analyst Mode:</span>
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                {result.analysis.analysis_mode === 'basic_extraction' 
                  ? 'Basic Extraction (Local PyMuPDF Heuristics — No LLM API Key)' 
                  : 'LLM Enhanced'}
              </span>
            </div>
            {result.analysis.disclaimer && (
              <p className="text-[10px] text-slate-400 mt-1 italic">
                {result.analysis.disclaimer}
              </p>
            )}
          </div>

          {/* Formulated Research Question */}
          <div className="p-4 rounded-2xl bg-sky-50/60 border border-sky-200/80">
            <div className="flex items-center gap-2 mb-1 text-sky-900 font-semibold text-xs">
              <HelpCircle className="h-4 w-4 text-sky-700" />
              <span>{paperQuestionId ? 'Question suggested by the paper' : 'Research question added to the canvas'}</span>
            </div>
            <p className="text-xs text-sky-950 font-medium leading-relaxed mt-1">
              {result.analysis.research_question}
            </p>
          </div>

          {/* Scientific Methodology & Findings Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="font-semibold text-slate-800 mb-1 text-[11px] uppercase tracking-wider text-teal-700">
                Methodology
              </div>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                {result.analysis.method}
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
              <div className="font-semibold text-slate-800 mb-1 text-[11px] uppercase tracking-wider text-indigo-700">
                Dataset / Benchmark
              </div>
              <p className="text-slate-600 leading-relaxed text-[11px]">
                {result.analysis.dataset}
              </p>
            </div>
          </div>

          {/* Main Findings */}
          <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs">
            <div className="font-semibold text-slate-800 mb-2 text-[11px] uppercase tracking-wider text-emerald-700">
              Main Empirical Findings ({result.analysis.main_findings.length})
            </div>
            <ul className="space-y-1.5">
              {result.analysis.main_findings.map((finding, idx) => (
                <li key={idx} className="flex items-start gap-2 text-[11px] text-slate-700">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />
                  <span>{finding}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Limitations */}
          {result.analysis.limitations.length > 0 && (
            <div className="p-3.5 rounded-xl border border-slate-200 bg-white text-xs">
              <div className="font-semibold text-slate-800 mb-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                Important Limitations
              </div>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600">
                {result.analysis.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Key Claims & Claim-to-Node Conversion */}
          <div className="border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h4 className="text-xs font-semibold text-slate-900">
                  Extracted Claims with Source References ({result.analysis.key_claims.length})
                </h4>
                <p className="text-[11px] text-slate-500">
                  Convert extracted scientific claims into editable hypothesis or question canvas nodes.
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {result.analysis.key_claims.map((claim) => {
                const converted = convertedClaims[claim.id];
                const isConverting = convertingClaimId === claim.id;

                return (
                  <div
                    key={claim.id}
                    className="p-3 rounded-xl border border-slate-200/90 bg-slate-50/60 hover:bg-slate-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-[10px] font-mono font-medium px-1.5 py-0.5 rounded bg-white border border-slate-200 text-teal-700">
                        {claim.source_reference}
                      </span>
                      {converted ? (
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded">
                          <Check className="h-2.5 w-2.5" />
                          Converted to {converted.toUpperCase()}
                        </span>
                      ) : (
                        <div className="flex items-center gap-1">
                          <button
                            disabled={isConverting}
                            onClick={() => handleConvertClaim(claim, 'hypothesis')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded bg-white hover:bg-slate-100 border border-slate-200 text-amber-700 transition-colors disabled:opacity-50"
                            title="Spawn an empirical hypothesis node linked to this paper"
                          >
                            <Lightbulb className="h-2.5 w-2.5" />
                            <span>+ Hypothesis</span>
                          </button>
                          <button
                            disabled={isConverting}
                            onClick={() => handleConvertClaim(claim, 'note')}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 transition-colors disabled:opacity-50"
                            title="Spawn a note node"
                          >
                            <StickyNote className="h-2.5 w-2.5" />
                            <span>+ Note</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs font-medium text-slate-800 leading-snug">
                      "{claim.claim}"
                    </p>
                    <p className="text-[10px] text-slate-400 font-mono mt-1">
                      Excerpt: {claim.excerpt}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer View On Canvas Button */}
          <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
            {error && <p role="alert" className="text-xs text-rose-700">{error}</p>}
            {result.paper_node_id && (
              <Button
                variant="outline"
                size="sm"
                icon={<BookOpen className="h-3.5 w-3.5" />}
                disabled={convertingClaimId !== null}
                onClick={() => {
                  const nodeId = result.paper_node_id;
                  handleClose();
                  setViewMode('graph');
                  setDocumentReaderNodeId(nodeId);
                }}
              >
                Open Reader &amp; Q&amp;A
              </Button>
            )}
            <Button
              variant={paperQuestionId ? 'outline' : 'primary'}
              size="sm"
              icon={<ExternalLink className="h-3.5 w-3.5" />}
              disabled={convertingClaimId !== null}
              onClick={() => {
                setViewMode('graph');
                setFocusedNodeId(result.paper_node_id);
                handleClose();
              }}
            >
              View paper on canvas
            </Button>
            {paperQuestionId && (
              <Button size="sm" disabled={convertingClaimId !== null} onClick={() => {
                setViewMode('overview');
                handleClose();
              }}>Back to overview</Button>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
};
