import { useEffect, useState } from 'react';
import { Background, Controls, ReactFlow } from '@xyflow/react';
import { AlertCircle, LockKeyhole, Network } from 'lucide-react';
import { apiClient } from '../../api/client';
import { SharedWorkspaceResponse } from '../../types/api';
import { EmptyState } from '../ui/EmptyState';
import { ResearchNode } from './ResearchNode';

const nodeTypes = { researchNode: ResearchNode };

export function SharedWorkspace({ token }: { token: string }) {
  const [data, setData] = useState<SharedWorkspaceResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setFailed(false);
    apiClient.getSharedWorkspace(token).then(
      (workspace) => { if (current) setData(workspace); },
      () => { if (current) setFailed(true); },
    );
    return () => { current = false; };
  }, [token, attempt]);

  const selected = data?.graph.nodes.find((node) => node.id === selectedId);

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 text-slate-900">
      <header className="flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-4 sm:px-7">
        <div className="flex min-w-0 items-center gap-3">
          <div className="rounded-xl bg-teal-700 p-2.5 text-white"><Network size={18} /></div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-teal-700">ResearchOS</p>
            <h1 className="truncate text-lg font-semibold">{data?.workspace.name ?? 'Shared workspace'}</h1>
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1.5 text-xs font-medium text-teal-800">
          <LockKeyhole size={13} /> Read only
        </span>
      </header>
      <main className="workspace-grid relative flex flex-1 min-h-0 flex-col">
        {failed ? (
          <div className="m-auto">
            <EmptyState icon={<AlertCircle size={22} />} title="Shared workspace unavailable"
              description="Check the link and that the ResearchOS server is reachable."
              actionText="Try again" onAction={() => setAttempt((value) => value + 1)} />
          </div>
        ) : !data ? (
          <p role="status" className="m-auto text-sm text-slate-600">Loading shared workspace…</p>
        ) : data.graph.nodes.length === 0 ? (
          <div className="m-auto">
            <EmptyState icon={<Network size={22} />} title="This workspace has no nodes yet"
              description={data.workspace.description || data.workspace.domain} />
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0">
              <ReactFlow
                nodes={data.graph.nodes.map((node) => ({
                  id: node.id,
                  type: 'researchNode',
                  position: { x: node.position_x, y: node.position_y },
                  selected: node.id === selectedId,
                  data: { ...node, readOnly: true },
                }))}
                edges={data.graph.edges.map((edge) => ({
                  ...edge,
                  type: edge.edge_type || 'smoothstep',
                  sourceHandle: edge.source_handle,
                  targetHandle: edge.target_handle,
                }))}
                nodeTypes={nodeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                deleteKeyCode={null}
                onNodeClick={(_, node) => setSelectedId(node.id)}
                onPaneClick={() => setSelectedId(null)}
                fitView
                minZoom={0.2}
              >
                <Background color="#b5c7cc" gap={24} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            {selected && (
              <aside className="max-h-56 overflow-auto border-t border-slate-200 bg-white px-5 py-4 sm:absolute sm:bottom-4 sm:right-4 sm:max-w-sm sm:rounded-xl sm:border sm:shadow-sm">
                <h2 className="font-semibold">{selected.title}</h2>
                {selected.summary && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{selected.summary}</p>}
              </aside>
            )}
          </>
        )}
      </main>
    </div>
  );
}
