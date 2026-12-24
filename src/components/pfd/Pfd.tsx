import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { Background, Controls, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type NodeTypes, type EdgeTypes, type OnNodesChange } from '@xyflow/react';
import '@xyflow/react/style.css';
import { UnitTypeSchema } from '../../engine/schema';
import { useApp } from '../../store';
import { useAtelier } from '../../store/atelier';
import { ActionBar } from '../atelier/ActionBar';
import { StreamEdge } from './StreamEdge';
import { UnitNode, type UnitNodeType } from './UnitNode';

const nodeTypes: NodeTypes = { unit: UnitNode };
const edgeTypes: EdgeTypes = { stream: StreamEdge };
export const DND = 'application/x-equipement';

const FIT = { padding: { x: '64px', top: '46px', bottom: '46px' }, maxZoom: 1.25 } as const;

function Canvas() {
  const fs = useApp((s) => s.fs), loadId = useApp((s) => s.loadId), selected = useApp((s) => s.selected), view = useApp((s) => s.view), fit = useAtelier((s) => s.fit), linking = useAtelier((s) => !!s.linking);
  const { select, moveNodes, removeNodes, removeEdges, connect, addNode } = useApp.getState();
  const flow = useReactFlow();
  const [nodes, setNodes] = useState<UnitNodeType[]>([]);

  // Le store fait foi ; l'état local ne porte que les mesures et le glissement en cours
  useEffect(() => {
    setNodes((old) => fs.nodes.map((n) => {
      const o = old.find((x) => x.id === n.id), sel = selected?.kind === 'node' && selected.id === n.id;
      return { ...o, id: n.id, type: 'unit' as const, position: n.position, data: { unit: n.type, name: n.name }, selected: sel };
    }));
  }, [fs, selected]);
  useEffect(() => { const t = setTimeout(() => void flow.fitView(FIT), 90); return () => clearTimeout(t); }, [loadId, view, flow]);
  // Après un ajout, l'équipement concerné reste lisible et au centre, même si le schéma entier ne tient plus dans la vue
  useEffect(() => {
    if (!fit) return;
    const t = setTimeout(() => { const s = useApp.getState().selected; void flow.fitView(s?.kind === 'node' ? { ...FIT, minZoom: 0.7, nodes: [{ id: s.id }], maxZoom: Math.max(0.7, Math.min(1, flow.getZoom())), duration: 250 } : FIT); }, 90);
    return () => clearTimeout(t);
  }, [fit, flow]);

  const onNodesChange: OnNodesChange<UnitNodeType> = useCallback((c) => setNodes((n) => c.applyTo(n)), []);
  const edges: Edge[] = fs.edges.map((e) => ({ id: e.id, type: 'stream', source: e.source, sourceHandle: e.sourcePort, target: e.target, targetHandle: e.targetPort, selected: selected?.kind === 'edge' && selected.id === e.id }));
  const drop = (ev: DragEvent) => {
    const t = UnitTypeSchema.safeParse(ev.dataTransfer.getData(DND));
    if (!t.success) return;
    ev.preventDefault();
    const p = flow.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
    addNode(t.data, p.x - 45, p.y - 45);
  };
  return (<>
    <ReactFlow<UnitNodeType, Edge> className={linking ? 'linking' : undefined}
      nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onNodesChange={onNodesChange}
      onNodeClick={(_, n) => (linking ? useAtelier.getState().aim(n.id) : select({ kind: 'node', id: n.id }))} onEdgeClick={(_, e) => select({ kind: 'edge', id: e.id })} onPaneClick={() => { useAtelier.getState().setLinking(null); select(null); }}
      onNodeDragStop={(_, _n, all) => moveNodes(all.map((n) => ({ id: n.id, ...n.position })))}
      onNodesDelete={(n) => removeNodes(n.map((x) => x.id))} onEdgesDelete={(e) => removeEdges(e.map((x) => x.id))}
      onConnect={(c) => { if (c.source && c.target && c.sourceHandle && c.targetHandle) connect({ source: c.source, sourcePort: c.sourceHandle, target: c.target, targetPort: c.targetHandle }); }}
      onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }} onDrop={drop}
      connectOnClick={false} isValidConnection={(c) => c.source !== c.target}
      deleteKeyCode={['Delete', 'Backspace']} minZoom={0.2} maxZoom={2.5} fitView
    >
      <Background gap={20} size={1} color="#cfd9e2" />
      <Controls showInteractive={false} position="top-left" />
    </ReactFlow>
    {!fs.nodes.length && <div className="start"><b>Schéma vide</b><p>Suivez le guide pour choisir les composés, puis un modèle de départ. Ou touchez un équipement dans la liste.</p></div>}
    <ActionBar />
  </>);
}
export default function Pfd() { return <ReactFlowProvider><Canvas /></ReactFlowProvider>; }
