import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dagre from 'dagre';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  Node,
  Edge,
  Connection,
  BackgroundVariant,
  ReactFlowProvider,
  useReactFlow,
  Viewport,
} from '@xyflow/react';
import { ResearchNode, ResearchNodeData } from './ResearchNode';
import { CanvasToolbar } from './CanvasToolbar';

import { WorkspaceListView } from './WorkspaceListView';
import { WorkspaceOverview } from './WorkspaceOverview';
import { WorkspaceOnboarding } from '../onboarding/WorkspaceOnboarding';
import { ResearchProgressBar } from '../onboarding/ResearchProgressBar';
import { useWorkspaceStore, SelectedItem } from '../../store/workspaceStore';
import { apiClient } from '../../api/client';
import { ResearchNodeType, CanvasNodeResponse, CanvasEdgeResponse } from '../../types/api';
import { EmptyState } from '../ui/EmptyState';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { Input } from '../ui/Input';
import { nodeSource } from './nodeDisplay';
import { Layers, RefreshCw, AlertCircle, LayoutDashboard, Network, Map } from 'lucide-react';

function inspectNode(node: Node<ResearchNodeData>): SelectedItem {
  const { data } = node;
  const tags: unknown = data.node_metadata.tags;
  return {
    id: node.id,
    type: data.node_type,
    title: data.title,
    subtitle: nodeSource(data.node_type, data.source),
    status: data.status,
    metadata: data.node_metadata,
    tags: Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === 'string') : [],
    description: data.summary,
  };
}

const ResearchCanvasFlow: React.FC = () => {
  const {
    activeWorkspaceId,
    workspaces,
    setSelectedItem,
    searchQuery,
    graphRefreshTrigger,
    isReplayMode,
    replaySnapshot,
    exitReplay,
    viewMode,
    setViewMode,
    selectedTopicId,
    setSelectedTopicId,
    focusedNodeId,
    setFocusedNodeId,
    triggerGraphRefresh,
    setPaperIngestDialogOpen,
    setActiveExperimentRunId,
    setExperimentDialogOpen,
  } = useWorkspaceStore();

  const { setCenter, fitView, setViewport, viewportInitialized } = useReactFlow();

  useEffect(() => {
    (window as any).__researchosCamera = {
      fitView: (opts?: any) => fitView({ padding: 0.25, minZoom: 0.55, maxZoom: 1.05, duration: 700, ...opts }),
      setCenter: (x: number, y: number, opts?: any) => setCenter(x, y, { zoom: 0.95, duration: 650, ...opts }),
    };
    return () => {
      delete (window as any).__researchosCamera;
    };
  }, [fitView, setCenter]);

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<ResearchNodeData>>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [rawNodes, setRawNodes] = useState<CanvasNodeResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dismissedOnboarding, setDismissedOnboarding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showMinimap, setShowMinimap] = useState(false);

  const [focusDepth, setFocusDepth] = useState(1);
  const [focusType, setFocusType] = useState('all');
  const [newItem, setNewItem] = useState<{ type: ResearchNodeType; title: string; summary: string } | null>(null);
  const [savingItem, setSavingItem] = useState(false);
  const [itemError, setItemError] = useState('');
  const [workflowStages, setWorkflowStages] = useState<Record<string, boolean> | undefined>(undefined);
  const [pendingConnection, setPendingConnection] = useState<Connection | null>(null);
  const [edgeLabel, setEdgeLabel] = useState('supports');
  const [edgeRationale, setEdgeRationale] = useState('');
  const [savingEdge, setSavingEdge] = useState(false);
  const restoredViewportFor = useRef<string | null>(null);
  const requestId = useRef(0);
  const isAddingNode = useRef(false);

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId);

  // Define node types for React Flow
  const nodeTypes = useMemo(
    () => ({
      researchNode: ResearchNode,
    }),
    []
  );

  // Sync node edit to backend and state
  const handleNodeEdit = useCallback(
    async (nodeId: string, updates: { title?: string; summary?: string }) => {
      if (!activeWorkspaceId || isReplayMode) return;

      if (nodeId.startsWith('proposal-')) {
        const taskId = nodeId.replace('proposal-', '');
        try {
          await apiClient.editAgentProposal(activeWorkspaceId, taskId, {
            task_description: updates.title,
            evidence_explanation: updates.summary,
          });
          setNodes((nds) =>
            nds.map((n) => {
              if (n.id === nodeId) {
                return {
                  ...n,
                  data: {
                    ...n.data,
                    title: updates.title !== undefined ? updates.title : n.data.title,
                    summary: updates.summary !== undefined ? updates.summary : n.data.summary,
                  },
                };
              }
              return n;
            })
          );
        } catch (err: unknown) {
          console.error('Failed to edit proposal node:', err);
        }
        return;
      }

      try {
        const updated = await apiClient.updateNode(activeWorkspaceId, nodeId, updates);
        setNodes((nds) =>
          nds.map((n) => {
            if (n.id === nodeId) {
              return {
                ...n,
                data: {
                  ...n.data,
                  title: updated.title,
                  summary: updated.summary,
                },
              };
            }
            return n;
          })
        );

        setRawNodes((prev) =>
          prev.map((rn) =>
            rn.id === nodeId ? { ...rn, title: updated.title, summary: updated.summary } : rn
          )
        );

        // If this node is selected, update inspector item
        const { activeWorkspaceId: currentId, selectedItem, isReplayMode: replaying } = useWorkspaceStore.getState();
        if (currentId === activeWorkspaceId && !replaying && selectedItem?.id === nodeId) {
          setSelectedItem({
            ...selectedItem,
            title: updated.title,
            description: updated.summary,
          });
        }
      } catch (err: unknown) {
        console.error('Failed to update node:', err);
        setActionError('Couldn’t save the node. Try again.');
      }
    },
    [activeWorkspaceId, setSelectedItem, isReplayMode, setNodes]
  );

  // Sync node delete to backend and state
  const handleNodeDelete = useCallback(
    async (nodeId: string) => {
      if (!activeWorkspaceId || isReplayMode) return;

      const clearSelection = () => {
        const state = useWorkspaceStore.getState();
        if (state.activeWorkspaceId === activeWorkspaceId && !state.isReplayMode && state.selectedItem?.id === nodeId) {
          setSelectedItem(null);
        }
      };

      if (nodeId.startsWith('proposal-')) {
        const taskId = nodeId.replace('proposal-', '');
        try {
          await apiClient.rejectAgentTask(activeWorkspaceId, taskId);
          setNodes((nds) => nds.filter((n) => n.id !== nodeId));
          setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
          clearSelection();
          triggerGraphRefresh();
        } catch (err: unknown) {
          console.error('Failed to reject proposal on node delete:', err);
          setActionError('Couldn’t reject the proposal. Try again.');
        }
        return;
      }

      try {
        await apiClient.deleteNode(activeWorkspaceId, nodeId);
        setNodes((nds) => nds.filter((n) => n.id !== nodeId));
        setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
        setRawNodes((prev) => prev.filter((rn) => rn.id !== nodeId));
        clearSelection();
      } catch (err: unknown) {
        console.error('Failed to delete node:', err);
        setActionError('Couldn’t delete the node. Try again.');
      }
    },
    [activeWorkspaceId, setSelectedItem, isReplayMode, setNodes, setEdges, triggerGraphRefresh]
  );

  // Approve proposal from canvas node
  const handleApproveProposal = useCallback(
    async (taskId: string) => {
      if (!activeWorkspaceId) return;
      try {
        await apiClient.approveAgentTask(activeWorkspaceId, taskId);
        triggerGraphRefresh();
      } catch (err: unknown) {
        console.error('Failed to approve proposal on canvas:', err);
        setActionError('Couldn’t approve the proposal. Try again.');
      }
    },
    [activeWorkspaceId, triggerGraphRefresh]
  );

  // Reject proposal from canvas node
  const handleRejectProposal = useCallback(
    async (taskId: string) => {
      if (!activeWorkspaceId) return;
      try {
        await apiClient.rejectAgentTask(activeWorkspaceId, taskId);
        triggerGraphRefresh();
      } catch (err: unknown) {
        console.error('Failed to reject proposal on canvas:', err);
        setActionError('Couldn’t reject the proposal. Try again.');
      }
    },
    [activeWorkspaceId, triggerGraphRefresh]
  );

  // Transform backend response into React Flow nodes
  const mapBackendNodesToFlow = useCallback(
    (backendNodes: CanvasNodeResponse[]): Node<ResearchNodeData>[] => {
      return backendNodes.map((bn) => ({
        id: bn.id,
        type: 'researchNode',
        deletable: false,
        position: { x: bn.position_x, y: bn.position_y },
        data: {
          id: bn.id,
          node_type: bn.node_type,
          title: bn.title,
          summary: bn.summary || '',
          status: bn.status,
          source: bn.source || '',
          parent_id: bn.parent_id,
          node_metadata: bn.node_metadata || {},
          readOnly: isReplayMode,
          onEdit: isReplayMode ? undefined : handleNodeEdit,
          onDelete: isReplayMode ? undefined : handleNodeDelete,
        },
      }));
    },
    [handleNodeEdit, handleNodeDelete, isReplayMode]
  );

  // Transform backend response into React Flow edges
  const mapBackendEdgesToFlow = useCallback((backendEdges: CanvasEdgeResponse[]): Edge[] => {
    return backendEdges.map((be) => ({
      id: be.id,
      source: be.source,
      target: be.target,
      sourceHandle: be.source_handle || undefined,
      targetHandle: be.target_handle || undefined,
      label: be.label || undefined,
      type: be.edge_type || 'smoothstep',
      deletable: !isReplayMode,
    }));
  }, [isReplayMode]);

  // Fetch full graph state for current workspace from SQLite backend
  const loadGraph = useCallback(async () => {
    if (!activeWorkspaceId) return;
    const currentRequest = ++requestId.current;
    setError(null);

    try {
      const [graph, agentTasks, wf] = await Promise.all([
        apiClient.getGraph(activeWorkspaceId),
        apiClient.listAgentTasks(activeWorkspaceId).catch(() => []),
        apiClient.getWorkflow<{ stages?: Record<string, boolean> }>(activeWorkspaceId).catch(() => null),
      ]);

      if (currentRequest !== requestId.current) return;
      if (wf?.stages) setWorkflowStages(wf.stages);
      setRawNodes(graph.nodes);
      const baseNodes = mapBackendNodesToFlow(graph.nodes);
      const baseEdges = mapBackendEdgesToFlow(graph.edges);

      // Render proposed agent tasks as suggested canvas nodes
      const proposedTasks = agentTasks.filter(
        (t) => t.status === 'proposed' && t.proposed_action?.node_data
      );

      const proposedNodes: Node<ResearchNodeData>[] = proposedTasks.map((task, idx) => {
        const nd = task.proposed_action.node_data!;
        return {
          id: `proposal-${task.id}`,
          type: 'researchNode',
          deletable: false,
          draggable: false,
          connectable: false,
          position: {
            x: 250 + (idx * 60) % 360,
            y: 420 + (idx * 40) % 220,
          },
          data: {
            id: `proposal-${task.id}`,
            task_id: task.id,
            is_proposal: true,
            node_type: nd.node_type || 'hypothesis',
            title: nd.title,
            summary: nd.summary || '',
            status: 'proposed',
            source: `Agent: ${task.agent_name}`,
            node_metadata: {
              ...(nd.node_metadata || {}),
              task_id: task.id,
              confidence: task.confidence_score,
              confidence_explanation: task.confidence_explanation,
              is_simulated: task.is_simulated,
            },
            onApproveProposal: handleApproveProposal,
            onRejectProposal: handleRejectProposal,
            onEdit: handleNodeEdit,
            onDelete: handleNodeDelete,
          },
        };
      });

      const proposedEdges: Edge[] = proposedTasks
        .filter((t) => t.proposed_action?.edge_data)
        .map((task) => {
          const ed = task.proposed_action.edge_data!;
          return {
            id: `proposal-edge-${task.id}`,
            source: ed.source,
            target: `proposal-${task.id}`,
            label: ed.label || 'suggests',
            type: ed.edge_type || 'smoothstep',
            deletable: false,
            style: { stroke: '#0d9488', strokeDasharray: '5,5' },
          };
        });

      setNodes([...baseNodes, ...proposedNodes]);
      setEdges([...baseEdges, ...proposedEdges]);
      const { selectedItem } = useWorkspaceStore.getState();
      if (selectedItem?.id.startsWith('proposal-') && !proposedNodes.some((node) => node.id === selectedItem.id)) {
        setSelectedItem(null);
      } else if (selectedItem) {
        const refreshed = baseNodes.find((node) => node.id === selectedItem.id);
        if (refreshed && refreshed.data.status !== selectedItem.status) {
          const { isInspectorOpen } = useWorkspaceStore.getState();
          if (isInspectorOpen) setSelectedItem(inspectNode(refreshed));
        }
      }
    } catch (err: unknown) {
      if (currentRequest !== requestId.current) return;
      console.error('Failed to load workspace graph from backend:', err);
      setError('Could not connect to backend to load workspace entities.');
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [activeWorkspaceId, mapBackendNodesToFlow, mapBackendEdgesToFlow, handleNodeEdit, handleNodeDelete, handleApproveProposal, handleRejectProposal, setNodes, setEdges, setSelectedItem]);

  // Initial load and workspace change
  useEffect(() => {
    if (!isReplayMode) {
      loadGraph();
    }
  return () => { requestId.current += 1; };
  }, [activeWorkspaceId, loadGraph, graphRefreshTrigger, isReplayMode]);

  // Handle Time Machine Replay Mode
  useEffect(() => {
    if (isReplayMode && replaySnapshot) {
      const snapNodes = mapBackendNodesToFlow(replaySnapshot.snapshot_data.nodes);
      const snapEdges = mapBackendEdgesToFlow(replaySnapshot.snapshot_data.edges);
      setNodes(snapNodes);
      setEdges(snapEdges);
      setRawNodes(replaySnapshot.snapshot_data.nodes);
      setError(null);
      setActionError(null);
      setLoading(false);
    }
  }, [isReplayMode, replaySnapshot, mapBackendNodesToFlow, mapBackendEdgesToFlow, setNodes, setEdges]);

  // Handle Focus Node from Global Search or List View
  useEffect(() => {
    if (focusedNodeId && viewportInitialized && nodes.length > 0) {
      const target = nodes.find((n) => n.id === focusedNodeId);
      if (target) {
        const width = target.measured?.width ?? 288;
        const height = target.measured?.height ?? 120;
        setCenter(target.position.x + width / 2, target.position.y + height / 2, { zoom: 1.15, duration: 400 });
        setNodes((nds) =>
          nds.map((n) => ({
            ...n,
            selected: n.id === focusedNodeId,
          }))
        );

        setSelectedItem(inspectNode(target));

        setFocusedNodeId(null);
      }
    }
  }, [focusedNodeId, viewportInitialized, nodes, setCenter, setNodes, setSelectedItem, setFocusedNodeId]);

  // Drag stop -> persist updated coordinates to backend
  const onNodeDragStop = useCallback(
    async (_event: any, node: Node) => {
      if (!activeWorkspaceId || isReplayMode || node.id.startsWith('proposal-')) return;

      try {
        await apiClient.batchUpdatePositions(activeWorkspaceId, [
          {
            id: node.id,
            position_x: node.position.x,
            position_y: node.position.y,
          },
        ]);
      } catch (err: unknown) {
        console.error('Failed to persist node position:', err);
        setActionError('Couldn’t save the position. The canvas was reloaded.');
        loadGraph();
      }
    },
    [activeWorkspaceId, isReplayMode, loadGraph]
  );

  // Restore persisted viewport for active workspace
  useEffect(() => {
    if (!activeWorkspaceId || !viewportInitialized || restoredViewportFor.current === activeWorkspaceId) return;
    try {
      const raw = localStorage.getItem(`researchos_viewport_${activeWorkspaceId}`);
      if (raw) {
        const vp = JSON.parse(raw) as Viewport;
        if (typeof vp.x === 'number' && typeof vp.y === 'number' && typeof vp.zoom === 'number') {
          setViewport(vp, { duration: 0 });
        }
      }
    } catch {
      // ignore storage errors
    }
    restoredViewportFor.current = activeWorkspaceId;
  }, [activeWorkspaceId, viewportInitialized, setViewport]);

  const handleMoveEnd = useCallback((_event: unknown, viewport: Viewport) => {
    if (!activeWorkspaceId || isReplayMode) return;
    try {
      localStorage.setItem(`researchos_viewport_${activeWorkspaceId}`, JSON.stringify(viewport));
    } catch {
      // ignore storage errors
    }
  }, [activeWorkspaceId, isReplayMode]);

  // New edge connection -> open semantic relationship picker
  const onConnect = useCallback(
    (connection: Connection) => {
      if (!activeWorkspaceId || isReplayMode) return;
      if (!connection.source || !connection.target || connection.source === connection.target) return;
      const srcNode = nodes.find((n) => n.id === connection.source);
      const tgtNode = nodes.find((n) => n.id === connection.target);
      const pair = `${srcNode?.data.node_type || ''}->${tgtNode?.data.node_type || ''}`;
      const defaultRel =
        pair === 'paper->evidence' || pair === 'document->evidence' ? 'provides' :
        pair === 'evidence->hypothesis' ? 'supports' :
        pair === 'question->hypothesis' ? 'motivates' :
        pair === 'experiment->hypothesis' ? 'tests' :
        pair === 'experiment->dataset' ? 'uses' :
        pair === 'experiment->result' ? 'produces' :
        pair === 'fix->failure' ? 'resolves' :
        'supports';
      setEdgeLabel(defaultRel);
      setEdgeRationale('');
      setPendingConnection(connection);
    },
    [activeWorkspaceId, isReplayMode, nodes]
  );

  const submitPendingEdge = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !pendingConnection?.source || !pendingConnection?.target || savingEdge) return;
    const connection = pendingConnection;
    const chosenLabel = edgeLabel.trim() || 'related_to';
    if (edges.some((edge) => edge.source === connection.source && edge.target === connection.target && edge.label === chosenLabel)) {
      setPendingConnection(null);
      return;
    }
    setSavingEdge(true);
    const newEdgeId = `edge-${crypto.randomUUID()}`;
    setEdges((eds) =>
      addEdge(
        {
          ...connection,
          id: newEdgeId,
          type: 'smoothstep',
          label: chosenLabel,
        },
        eds
      )
    );
    try {
      await apiClient.createEdge(activeWorkspaceId, {
        id: newEdgeId,
        source: connection.source,
        target: connection.target,
        source_handle: connection.sourceHandle || undefined,
        target_handle: connection.targetHandle || undefined,
        label: chosenLabel,
        rationale: edgeRationale.trim() || undefined,
        edge_type: 'smoothstep',
      });
      setPendingConnection(null);
    } catch (err: unknown) {
      console.error('Failed to persist new edge:', err);
      setActionError('Couldn’t create the connection. Check for duplicate relationships.');
      setEdges((eds) => eds.filter((ed) => ed.id !== newEdgeId));
    } finally {
      setSavingEdge(false);
    }
  }, [activeWorkspaceId, pendingConnection, savingEdge, edgeLabel, edgeRationale, edges, setEdges]);

  // Edge deletion
  const onEdgesDelete = useCallback(
    async (deletedEdges: Edge[]) => {
      if (!activeWorkspaceId || isReplayMode) return;

      for (const edge of deletedEdges) {
        if (edge.id.startsWith('proposal-')) continue;
        try {
          await apiClient.deleteEdge(activeWorkspaceId, edge.id);
        } catch (err: unknown) {
          console.error(`Failed to delete edge ${edge.id}:`, err);
          setActionError('Couldn’t delete the connection. Try again.');
          setEdges((current) => current.some((item) => item.id === edge.id) ? current : [...current, edge]);
        }
      }
    },
    [activeWorkspaceId, isReplayMode, setEdges]
  );

  const saveNode = useCallback(
    async (type: ResearchNodeType, title: string, summary?: string) => {
      if (!activeWorkspaceId || isReplayMode || isAddingNode.current) throw new Error('Cannot save an item right now.');
      isAddingNode.current = true;

      const rightmost = nodes.reduce<Node<ResearchNodeData> | undefined>(
        (right, node) => !right || node.position.x > right.position.x ? node : right,
        undefined,
      );

      try {
        const created = await apiClient.createNode(activeWorkspaceId, {
          node_type: type,
          title,
          summary,
          position_x: rightmost ? rightmost.position.x + (rightmost.measured?.width ?? 320) + 48 : 0,
          position_y: rightmost?.position.y ?? 0,
        });

        const state = useWorkspaceStore.getState();
        if (state.activeWorkspaceId !== activeWorkspaceId || state.isReplayMode) return;
        setNodes((nds) => [...nds, ...mapBackendNodesToFlow([created])]);
        setRawNodes((prev) => [...prev, created]);
        return created;
      } finally {
        isAddingNode.current = false;
      }
    },
    [activeWorkspaceId, isReplayMode, nodes, mapBackendNodesToFlow, setNodes]
  );

  const openAddItem = (type: ResearchNodeType) => {
    if (type === 'paper') {
      setPaperIngestDialogOpen(true);
    } else if (type === 'experiment') {
      setActiveExperimentRunId(null);
      setExperimentDialogOpen(true);
    } else {
      setNewItem({ type, title: '', summary: '' });
      setItemError('');
    }
  };

  const submitItem = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newItem || !newItem.title.trim() || savingItem) return;
    setSavingItem(true);
    setItemError('');
    try {
      const saved = await saveNode(newItem.type, newItem.title.trim(), newItem.summary.trim() || undefined);
      if (saved) {
        setViewMode('graph');
        setFocusedNodeId(saved.id);
      }
      setNewItem(null);
    } catch {
      setItemError('Couldn’t save the item. Try again.');
    } finally {
      setSavingItem(false);
    }
  };

  // Topic Options calculation for Topic Mode
  const topicOptions = useMemo(() => {
    return rawNodes
      .filter((n) => ['topic', 'question', 'hypothesis', 'experiment'].includes(n.node_type))
      .map((n) => ({ id: n.id, title: n.title }));
  }, [rawNodes]);

  // Set default selected topic when entering Topic Mode
  useEffect(() => {
    if (viewMode === 'topic' && !topicOptions.some((topic) => topic.id === selectedTopicId)) {
      if (topicOptions.length) setSelectedTopicId(topicOptions[0].id);
      else setViewMode('graph');
    }
  }, [viewMode, selectedTopicId, topicOptions, setSelectedTopicId, setViewMode]);

  // Filtered nodes considering Search & Topic Focus mode
  const filteredNodes = useMemo(() => {
    let base = nodes;

    // Focused Topic View Isolation
    if (viewMode === 'topic' && selectedTopicId) {
      const connectedIds = new Set<string>([selectedTopicId]);
      for (let depth = 0; depth < focusDepth; depth++) {
        const frontier = new Set(connectedIds);
        edges.forEach(e => {
          if (frontier.has(e.source)) connectedIds.add(e.target);
          if (frontier.has(e.target)) connectedIds.add(e.source);
        });
      }
      base = base.filter(node => connectedIds.has(node.id) && (focusType === 'all' || node.id === selectedTopicId || node.data.node_type === focusType));
    }
    const collapsedMembers = new Set<string>();
    nodes.filter(n => n.data.node_type === 'topic' && n.data.node_metadata.collapsed).forEach(topic => {
      edges.filter(e => e.source === topic.id && e.label === 'contains').forEach(e => collapsedMembers.add(e.target));
    });
    base = base.filter(n => !collapsedMembers.has(n.id) || n.id === selectedTopicId);

    // Global Search filtering highlight
    if (!searchQuery.trim()) return base;
    const query = searchQuery.toLowerCase();
    return base.map((node) => {
      const match =
        node.data.title.toLowerCase().includes(query) ||
        (node.data.summary && node.data.summary.toLowerCase().includes(query)) ||
        node.data.node_type.toLowerCase().includes(query);
      return {
        ...node,
        selected: match || node.selected,
      };
    });
  }, [nodes, edges, viewMode, selectedTopicId, searchQuery, focusDepth, focusType]);

  const handleAutoLayout = useCallback(async () => {
    if (!activeWorkspaceId || isReplayMode || nodes.length === 0) return;

    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: 'TB',
      nodesep: 64,
      ranksep: 96,
      marginx: 60,
      marginy: 60,
    });

    nodes.forEach((n) => {
      const width = n.measured?.width ?? (n.data.node_type === 'topic' ? 320 : 288);
      const height = n.measured?.height ?? 140;
      g.setNode(n.id, { width, height });
    });

    const nodeIds = new Set(nodes.map((n) => n.id));
    edges.forEach((e) => {
      if (nodeIds.has(e.source) && nodeIds.has(e.target) && e.source !== e.target) {
        g.setEdge(e.source, e.target);
      }
    });

    dagre.layout(g);

    const updatedPositions: Array<{ id: string; position_x: number; position_y: number }> = [];
    const nextNodes = nodes.map((n) => {
      const pos = g.node(n.id);
      const width = n.measured?.width ?? (n.data.node_type === 'topic' ? 320 : 288);
      const height = n.measured?.height ?? 140;
      const x = Math.round(pos.x - width / 2);
      const y = Math.round(pos.y - height / 2);
      if (!n.id.startsWith('proposal-')) {
        updatedPositions.push({ id: n.id, position_x: x, position_y: y });
      }
      return { ...n, position: { x, y } };
    });

    setNodes(nextNodes);
    fitView({ padding: 0.22, duration: 450 });
    if (updatedPositions.length > 0) {
      try {
        await apiClient.batchUpdatePositions(activeWorkspaceId, updatedPositions);
      } catch (err) {
        console.error('Failed to persist auto-layout positions:', err);
      }
    }
  }, [activeWorkspaceId, isReplayMode, nodes, edges, setNodes, fitView]);

  return (
    <div className={`flex-1 min-h-0 flex flex-col relative overflow-hidden ${viewMode === 'overview' ? 'bg-[#f4f7f7]' : 'bg-white'}`}>
      <div className="border-b border-slate-200 bg-white px-4 pt-3 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-0 pb-2">
            <p className="truncate text-xs font-medium text-teal-800">{activeWorkspace?.domain}</p>
            <h1 className="truncate text-lg font-semibold tracking-tight sm:text-xl">{activeWorkspace?.name}</h1>
          </div>
          {!isReplayMode && (
            <nav aria-label="Workspace views" className="flex gap-3">
              <button type="button" aria-current={viewMode === 'overview' ? 'page' : undefined}
                className={`flex items-center gap-2 border-b-2 px-2.5 pb-2.5 pt-1 text-sm font-medium ${viewMode === 'overview' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-600 hover:text-teal-800'}`}
                onClick={() => setViewMode('overview')}><LayoutDashboard size={15} /> Overview</button>
              <button type="button" aria-current={viewMode !== 'overview' ? 'page' : undefined}
                className={`flex items-center gap-2 border-b-2 px-2.5 pb-2.5 pt-1 text-sm font-medium ${viewMode !== 'overview' ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-600 hover:text-teal-800'}`}
                onClick={() => { if (viewMode === 'overview') setViewMode('graph'); }}><Network size={15} /> Canvas</button>
            </nav>
          )}
        </div>
      </div>
      {!loading && !error && !isReplayMode && viewMode !== 'overview' && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-4 py-2 sm:px-6">
          <CanvasToolbar
            onAddNode={openAddItem}
            onAutoLayout={handleAutoLayout}
            nodeCount={rawNodes.length}
            edgeCount={edges.length}
            topicOptions={topicOptions}
          />
          <Button variant="outline" onClick={() => useWorkspaceStore.getState().setOrganizationDialogOpen(true)}>Organize</Button>
          <Button variant="ghost" onClick={() => useWorkspaceStore.getState().setAgentTeamDialogOpen(true)}>Research team</Button>
          {viewMode !== 'list' && nodes.length > 0 && (
            <Button variant="ghost" icon={<Map size={14} />} aria-pressed={showMinimap}
              onClick={() => setShowMinimap((visible) => !visible)}>
              {showMinimap ? 'Hide minimap' : 'Show minimap'}
            </Button>
          )}
        </div>
      )}
      {!loading && !error && !isReplayMode && (viewMode === 'graph' || viewMode === 'topic') && nodes.length > 0 && (
        <p className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600 sm:px-6">
          Select a card to read or edit it. Drag between the dots on two cards to connect them.
        </p>
      )}
      {isReplayMode && replaySnapshot && (
        <div className="flex items-center justify-between gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-950">
          <div className="min-w-0 truncate"><strong>Read-only replay</strong> · {replaySnapshot.title}</div>
          <Button variant="outline" size="xs" onClick={exitReplay}>Return to live canvas</Button>
        </div>
      )}
      {viewMode === 'topic' && <div className="flex flex-wrap gap-3 px-6 py-2 border-b bg-white text-xs">
        <label>Connection depth <select aria-label="Connection depth" value={focusDepth} onChange={e => setFocusDepth(Number(e.target.value))}>{[1,2,3,4].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
        <label>Item type <select aria-label="Focused item type" value={focusType} onChange={e => setFocusType(e.target.value)}><option value="all">All types</option>{Array.from(new Set(nodes.map(n => n.data.node_type))).map(t => <option key={t} value={t}>{t}</option>)}</select></label>
        <button className="text-teal-800 underline" onClick={() => setViewMode('graph')}>Return to full graph</button>
      </div>}
      {actionError && (
        <div role="alert" className="flex justify-between gap-3 border-b border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-900">
          {actionError}
          <button onClick={() => setActionError(null)} className="underline">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="p-6 rounded-2xl bg-white border border-slate-200/90 shadow-sm flex items-center gap-3">
            <RefreshCw className="h-5 w-5 text-teal-600 animate-spin" />
            <div role="status" className="text-sm font-medium text-slate-700">Loading canvas…</div>
          </div>
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="p-6 rounded-2xl bg-rose-50 border border-rose-200 shadow-sm max-w-md text-center">
            <AlertCircle className="h-8 w-8 text-rose-600 mx-auto mb-2" />
            <h4 className="text-sm font-semibold text-rose-900">Failed to load research canvas</h4>
            <p className="text-xs text-rose-700 mt-1">{error}</p>
            <button
              onClick={loadGraph}
              className="mt-4 px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 transition-colors"
            >
              Retry Connection
            </button>
          </div>
        </div>
      ) : viewMode === 'overview' && activeWorkspace ? (
        <WorkspaceOverview workspace={activeWorkspace} nodes={rawNodes} edges={edges}
          onSaveQuestion={async (title) => { await saveNode('question', title); }} />
      ) : viewMode === 'list' ? (
        /* Clean List / Grid View */
        <div className="flex-1 min-h-0 overflow-auto bg-slate-50">
          <WorkspaceListView nodes={rawNodes} edges={edges} />
        </div>
      ) : nodes.length === 0 ? (
        !isReplayMode && rawNodes.length === 0 && !dismissedOnboarding ? (
          <WorkspaceOnboarding onDismissToBlank={() => setDismissedOnboarding(true)} />
        ) : (
        <div className="flex flex-1 min-h-0 items-center justify-center overflow-auto px-4 py-5">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm max-w-lg w-full text-center">
            <EmptyState
              icon={<Layers className="h-6 w-6 text-teal-600" />}
              title={isReplayMode ? 'This snapshot has no nodes' : 'Start building your research canvas'}
              description={isReplayMode ? 'Return to the live canvas to continue working.' : 'Import a paper to collect evidence, or add a question to define what you want to investigate.'}
              actionText={isReplayMode ? undefined : 'Import paper'}
              onAction={() => setPaperIngestDialogOpen(true)}
              secondaryActionText={isReplayMode ? undefined : 'Add a question'}
              onSecondaryAction={() => openAddItem('question')}
            />
          </div>
        </div>
        )
      ) : (
        /* Full React Flow Canvas */
        <div className="flex-1 min-h-0 w-full bg-[#f4f8f8]">
          <ReactFlow
            nodes={filteredNodes}
            edges={edges.filter(e => filteredNodes.some(n => n.id === e.source) && filteredNodes.some(n => n.id === e.target))}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            onNodeClick={(_, node) => setSelectedItem(inspectNode(node))}
            onPaneClick={() => setSelectedItem(null)}
            nodesDraggable={!isReplayMode}
            nodesConnectable={!isReplayMode}
            deleteKeyCode={isReplayMode ? null : 'Backspace'}
            onNodeDragStop={onNodeDragStop}
            onMoveEnd={handleMoveEnd}
            onEdgesDelete={onEdgesDelete}
            nodeTypes={nodeTypes as any}
            fitView
            fitViewOptions={{ padding: 0.25 }}
            minZoom={0.2}
            maxZoom={2}
            defaultEdgeOptions={{
              type: 'smoothstep',
              style: { stroke: '#0d9488', strokeWidth: 1.75 },
            }}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={24}
              size={1}
              color="#cbd5e1"
            />
            <Controls
              position="bottom-left"
              showInteractive={false}
              className="mb-3 ml-4"
            />
            {showMinimap && !isReplayMode && (
              <MiniMap position="bottom-right" className="mb-3 mr-4" zoomable pannable
                nodeColor="#0f766e" style={{ width: 140, height: 96 }} />
            )}

            <div className="absolute top-3 right-4 z-10">
              <ResearchProgressBar nodes={rawNodes} stages={workflowStages} />
            </div>
          </ReactFlow>
        </div>
      )}
      <Dialog
        isOpen={pendingConnection !== null}
        onClose={() => { if (!savingEdge) setPendingConnection(null); }}
        title="Define Semantic Relationship"
        description="Specify why these research items are connected."
      >
        <form onSubmit={submitPendingEdge} className="space-y-3 text-xs">
          <div>
            <label htmlFor="edge-rel-type" className="block font-medium text-slate-700 mb-1">
              Relationship type
            </label>
            <select
              id="edge-rel-type"
              value={edgeLabel}
              onChange={(e) => setEdgeLabel(e.target.value)}
              className="w-full rounded-lg border border-slate-200 p-2 text-xs bg-white"
            >
              {[
                'provides',
                'supports',
                'contradicts',
                'motivates',
                'tests',
                'uses',
                'produces',
                'resolves',
                'extends',
                'related_to',
              ].map((rel) => (
                <option key={rel} value={rel}>
                  {rel}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="edge-rel-rationale" className="block font-medium text-slate-700 mb-1">
              Rationale (optional)
            </label>
            <textarea
              id="edge-rel-rationale"
              rows={2}
              value={edgeRationale}
              onChange={(e) => setEdgeRationale(e.target.value)}
              placeholder="Briefly explain why this connection holds..."
              className="w-full rounded-lg border border-slate-200 p-2 text-xs resize-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" disabled={savingEdge} onClick={() => setPendingConnection(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingEdge}>
              Create Connection
            </Button>
          </div>
        </form>
      </Dialog>
      <Dialog isOpen={newItem !== null} onClose={() => { if (!savingItem) setNewItem(null); }}
        title={newItem ? `Add ${newItem.type === 'question' ? 'research question' : newItem.type}` : undefined}>
        {newItem && (
          <form onSubmit={submitItem} className="space-y-4">
            <Input label={newItem.type === 'question' ? 'Research question' : 'Title'} required autoFocus maxLength={255}
              value={newItem.title} onChange={(event) => setNewItem({ ...newItem, title: event.target.value })} />
            <div>
              <label htmlFor="new-item-summary" className="mb-1.5 block text-xs font-medium text-slate-700">Notes (optional)</label>
              <textarea id="new-item-summary" rows={3} value={newItem.summary}
                onChange={(event) => setNewItem({ ...newItem, summary: event.target.value })}
                className="w-full rounded-lg border border-slate-200 p-2.5 text-sm" />
            </div>
            {itemError && <p role="alert" className="text-sm text-rose-700">{itemError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={savingItem} onClick={() => setNewItem(null)}>Cancel</Button>
              <Button type="submit" loading={savingItem} disabled={!newItem.title.trim()}>Save item</Button>
            </div>
          </form>
        )}
      </Dialog>
    </div>
  );
};

export const ResearchCanvas: React.FC = () => {
  return (
    <ReactFlowProvider>
      <ResearchCanvasFlow />
    </ReactFlowProvider>
  );
};
