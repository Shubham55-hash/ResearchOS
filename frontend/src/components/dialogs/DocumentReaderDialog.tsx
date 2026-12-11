import React, { useEffect, useState, useCallback } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Highlighter,
  MessageSquare,
  Plus,
  Send,
  AlertCircle,
  ExternalLink,
  Check,
  LoaderCircle,
} from 'lucide-react';
import { Dialog } from '../ui/Dialog';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { apiClient } from '../../api/client';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { DocumentQAResponse, DocumentReaderResponse } from '../../types/api';

export const DocumentReaderDialog: React.FC = () => {
  const {
    documentReaderNodeId,
    setDocumentReaderNodeId,
    activeWorkspaceId,
    triggerGraphRefresh,
    addTimelineEvent,
  } = useWorkspaceStore();

  const [reader, setReader] = useState<DocumentReaderResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewTab, setViewTab] = useState<'text' | 'pdf'>('text');
  const [currentPage, setCurrentPage] = useState(1);

  // Q&A state
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [qaResult, setQaResult] = useState<DocumentQAResponse | null>(null);
  const [qaError, setQaError] = useState<string | null>(null);
  const [savedAs, setSavedAs] = useState<string | null>(null);

  const loadReader = useCallback(async () => {
    if (!activeWorkspaceId || !documentReaderNodeId) return;
    setLoading(true);
    setError(null);
    setQaResult(null);
    setQaError(null);
    setSavedAs(null);
    setQuestion('');
    try {
      const data = await apiClient.getDocumentReader(activeWorkspaceId, documentReaderNodeId);
      setReader(data);
      setCurrentPage(1);
      setViewTab(data.has_pdf ? 'pdf' : 'text');
    } catch (err: any) {
      setError(err?.message || 'Failed to load document reader.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId, documentReaderNodeId]);

  useEffect(() => {
    if (documentReaderNodeId && activeWorkspaceId) {
      loadReader();
    }
  }, [documentReaderNodeId, activeWorkspaceId, loadReader]);

  const handleAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !documentReaderNodeId || !question.trim() || asking) return;
    setAsking(true);
    setQaError(null);
    setSavedAs(null);
    try {
      const res = await apiClient.askDocumentQuestion(activeWorkspaceId, documentReaderNodeId, question.trim());
      setQaResult(res);
    } catch (err: any) {
      setQaError(err?.message || 'Could not query document.');
    } finally {
      setAsking(false);
    }
  };

  const handleSaveAnswer = async (nodeType: 'evidence' | 'note') => {
    if (!activeWorkspaceId || !reader || !qaResult) return;
    const firstCitation = qaResult.citations[0];
    const pageRef = firstCitation ? `Page ${firstCitation.page}` : `Page ${currentPage}`;
    try {
      const created = await apiClient.createNode(activeWorkspaceId, {
        node_type: nodeType,
        title: `${nodeType === 'evidence' ? 'Evidence' : 'Note'}: ${question.trim().slice(0, 60)}`,
        summary: qaResult.answer,
        status: 'active',
        source: `${reader.title} (${pageRef})`,
        node_metadata: {
          source_document_id: reader.node_id,
          page_reference: pageRef,
          excerpt: firstCitation?.excerpt || qaResult.answer.slice(0, 240),
          question: question.trim(),
        },
      });
      await apiClient.createEdge(activeWorkspaceId, {
        source: reader.node_id,
        target: created.id,
        label: nodeType === 'evidence' ? 'provides_evidence' : 'informs',
        rationale: `Saved from Document Reader Q&A (${pageRef})`,
      }).catch(() => {});
      setSavedAs(nodeType);
      triggerGraphRefresh();
      addTimelineEvent({
        agent: 'Document Reader',
        action: `Saved grounded Q&A answer as ${nodeType}`,
        status: 'completed',
        details: `${reader.title} (${pageRef})`,
      });
    } catch (err: any) {
      setQaError(err?.message || 'Failed to save answer to canvas.');
    }
  };

  const activePageData = reader?.pages.find((p) => p.page === currentPage) || reader?.pages[0];
  const pageHighlights = (reader?.highlights || []).filter((h) =>
    h.page_reference.includes(`Page ${currentPage}`) || currentPage === 1
  );

  const renderHighlightedText = (text: string) => {
    if (!text) return <span className="text-slate-400">No text on this page.</span>;
    const snippets = pageHighlights
      .map((h) => h.excerpt.replace(/^\.\.\.\s*|\s*\.\.\.$/g, '').trim())
      .filter((s) => s.length >= 12);

    if (snippets.length === 0) {
      return <div className="whitespace-pre-wrap text-xs text-slate-700 leading-relaxed">{text}</div>;
    }

    let segments: Array<{ text: string; highlighted: boolean }> = [{ text, highlighted: false }];
    snippets.forEach((snippet) => {
      const needle = snippet.slice(0, 80);
      const next: typeof segments = [];
      segments.forEach((seg) => {
        if (seg.highlighted) {
          next.push(seg);
          return;
        }
        const idx = seg.text.toLowerCase().indexOf(needle.toLowerCase());
        if (idx === -1) {
          next.push(seg);
        } else {
          if (idx > 0) next.push({ text: seg.text.slice(0, idx), highlighted: false });
          next.push({ text: seg.text.slice(idx, idx + needle.length), highlighted: true });
          if (idx + needle.length < seg.text.length) {
            next.push({ text: seg.text.slice(idx + needle.length), highlighted: false });
          }
        }
      });
      segments = next;
    });

    return (
      <div className="whitespace-pre-wrap text-xs text-slate-700 leading-relaxed">
        {segments.map((seg, i) =>
          seg.highlighted ? (
            <mark key={i} className="bg-teal-100 text-teal-950 rounded px-0.5 font-medium">
              {seg.text}
            </mark>
          ) : (
            <React.Fragment key={i}>{seg.text}</React.Fragment>
          )
        )}
      </div>
    );
  };

  return (
    <Dialog
      isOpen={documentReaderNodeId !== null}
      onClose={() => setDocumentReaderNodeId(null)}
      title={reader?.title || 'Document Reader & Q&A'}
      description="Read original pages, inspect highlighted evidence, and ask source-grounded questions"
      maxWidth="3xl"
    >
      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
          <LoaderCircle className="h-5 w-5 animate-spin text-teal-600" />
          <span>Loading document pages...</span>
        </div>
      ) : error ? (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : reader ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 h-[72vh]">
          {/* Left Pane: Original PDF / Extracted Text with Highlights */}
          <div className="lg:col-span-7 flex flex-col border border-slate-200 rounded-xl overflow-hidden bg-white min-h-0">
            <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {reader.has_pdf && (
                  <button
                    type="button"
                    onClick={() => setViewTab('pdf')}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                      viewTab === 'pdf' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                    }`}
                  >
                    Original PDF
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setViewTab('text')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    viewTab === 'text' ? 'bg-teal-600 text-white' : 'text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  Text &amp; Highlights
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                {reader.source_url && /^https?:\/\//i.test(reader.source_url) && (
                  <a
                    href={reader.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-teal-700 hover:underline mr-2"
                  >
                    <ExternalLink className="h-3 w-3" /> Source URL
                  </a>
                )}
                {viewTab === 'text' && reader.pages.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={currentPage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                      aria-label="Previous page"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono text-[11px] text-slate-600 px-1">
                      Page {currentPage} / {reader.page_count}
                    </span>
                    <button
                      type="button"
                      disabled={currentPage >= reader.page_count}
                      onClick={() => setCurrentPage((p) => Math.min(reader.page_count, p + 1))}
                      className="p-1 rounded border border-slate-200 bg-white disabled:opacity-40"
                      aria-label="Next page"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {viewTab === 'pdf' && reader.pdf_path ? (
              <iframe
                title={reader.title}
                src={`${apiClient.resolveUrl(reader.pdf_path)}#page=${currentPage}`}
                className="w-full flex-1 border-0 bg-slate-100"
              />
            ) : (
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {pageHighlights.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-200/80 text-[11px] text-teal-900 flex items-center gap-1.5">
                    <Highlighter className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                    <span>{pageHighlights.length} extracted evidence passage(s) highlighted</span>
                  </div>
                )}
                {renderHighlightedText(activePageData?.text || reader.raw_text)}
              </div>
            )}
          </div>

          {/* Right Pane: Source-Grounded Question Answering */}
          <div className="lg:col-span-5 flex flex-col border border-slate-200 rounded-xl overflow-hidden bg-slate-50/60 min-h-0">
            <div className="px-3.5 py-2.5 bg-white border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <MessageSquare className="h-3.5 w-3.5 text-teal-600" />
                <span>Document Q&amp;A</span>
              </div>
              <Badge variant="teal" size="sm" className="text-[10px]">
                Source-Grounded
              </Badge>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
              {!qaResult && !qaError && (
                <div className="p-4 rounded-xl bg-white border border-slate-200/80 text-xs text-slate-500 space-y-2">
                  <div className="flex items-center gap-1.5 font-semibold text-slate-700">
                    <BookOpen className="h-3.5 w-3.5 text-teal-600" />
                    <span>Ask about this document</span>
                  </div>
                  <p className="leading-relaxed">
                    Answers are retrieved from relevant pages of this document. If the document does not support an answer, ResearchOS will explicitly say so.
                  </p>
                </div>
              )}

              {qaError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
                  {qaError}
                </div>
              )}

              {qaResult && (
                <div className="space-y-3">
                  <div
                    className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                      qaResult.supported
                        ? 'bg-white border-teal-200'
                        : 'bg-amber-50/70 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={qaResult.supported ? 'emerald' : 'amber'} size="sm" className="text-[10px]">
                        {qaResult.supported ? 'Supported by Document' : 'Not Supported by Document'}
                      </Badge>
                      <span className="text-[10px] font-mono text-slate-400">{qaResult.analysis_mode}</span>
                    </div>
                    <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{qaResult.answer}</p>

                    {qaResult.supported && (
                      <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                        {savedAs ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                            <Check className="h-3 w-3" /> Saved to canvas as {savedAs}
                          </span>
                        ) : (
                          <>
                            <Button
                              variant="primary"
                              size="xs"
                              icon={<Plus className="h-3 w-3" />}
                              onClick={() => handleSaveAnswer('evidence')}
                            >
                              Save as Evidence
                            </Button>
                            <Button
                              variant="outline"
                              size="xs"
                              icon={<FileText className="h-3 w-3" />}
                              onClick={() => handleSaveAnswer('note')}
                            >
                              Save as Note
                            </Button>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {qaResult.citations.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        Supporting Passages (Click to Jump)
                      </div>
                      {qaResult.citations.map((cit, i) => (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setCurrentPage(cit.page);
                            setViewTab('text');
                          }}
                          className="w-full text-left p-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-300 transition-colors text-[11px] space-y-1 cursor-pointer"
                        >
                          <span className="inline-block px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 font-mono text-[10px] font-semibold">
                            Page {cit.page}
                          </span>
                          <p className="text-slate-600 line-clamp-3 leading-relaxed">{cit.excerpt}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <form onSubmit={handleAsk} className="p-3 bg-white border-t border-slate-200 flex items-center gap-2">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask a question about this document..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:border-teal-500 focus:outline-hidden"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={asking}
                disabled={!question.trim() || asking}
                icon={<Send className="h-3.5 w-3.5" />}
              >
                Ask
              </Button>
            </form>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
};
