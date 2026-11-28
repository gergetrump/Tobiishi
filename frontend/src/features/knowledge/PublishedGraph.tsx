export type GraphNode = { id: string; kind: string; title: string };
export type GraphLink = { source_id: string; target_id: string; type: "requires" | "related_to"; inferred: boolean };
export type GraphData = {
  revision: number;
  nodes: GraphNode[];
  links: GraphLink[];
  truncated: boolean;
  links_truncated: boolean;
};

const colors: Record<string, string> = {
  definition: "#346a7d",
  theorem: "#604c9d",
  method: "#286e4d",
  claim: "#a05c2d",
  example: "#8b5471",
  exercise: "#81631e",
};

export default function PublishedGraph({ graph, selectedId, onSelect }: {
  graph: GraphData | null;
  selectedId?: string;
  onSelect: (id: string) => void;
}) {
  if (!graph) return <p>Loading published graph…</p>;
  if (graph.nodes.length === 0) return <p>No published items yet. Publish a reviewed batch to populate the graph.</p>;

  const columns = Math.min(4, graph.nodes.length);
  const rows = Math.ceil(graph.nodes.length / columns);
  const height = Math.max(200, rows * 130 + 50);
  const positions = new Map(graph.nodes.map((node, index) => [node.id, {
    x: 125 + (index % columns) * 235,
    y: 95 + Math.floor(index / columns) * 130,
  }]));

  return <>
    <p>{graph.nodes.length} published item(s) · {graph.links.length} relationship(s) · revision {graph.revision}</p>
    <p className="graph-legend"><span>→ requires</span><span>┄ related to</span></p>
    <div className="graph-viewport">
      <svg viewBox={`0 0 960 ${height}`} role="group" aria-label="Published knowledge items connected by requires and related-to relationships">
        <defs><marker id="graph-arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto" markerUnits="strokeWidth">
          <path d="M0,0 L0,6 L9,3 z" fill="#68776b" />
        </marker></defs>
        {graph.links.map(link => {
          const source = positions.get(link.source_id);
          const target = positions.get(link.target_id);
          if (!source || !target) return null;
          return <line key={`${link.source_id}-${link.target_id}-${link.type}`}
            x1={source.x} y1={source.y} x2={target.x} y2={target.y}
            stroke="#68776b" strokeWidth="2" opacity="0.65"
            strokeDasharray={link.type === "related_to" ? "6 5" : undefined}
            markerEnd={link.type === "requires" ? "url(#graph-arrow)" : undefined} />;
        })}
        {graph.nodes.map(node => {
          const point = positions.get(node.id)!;
          return <g key={node.id} className="graph-node" role="button" tabIndex={0}
            aria-label={`${node.kind}: ${node.title}`}
            onClick={() => onSelect(node.id)}
            onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(node.id); } }}>
            <title>{node.kind}: {node.title}</title>
            <rect x={point.x - 95} y={point.y - 33} width="190" height="66" rx="11"
              fill={colors[node.kind] ?? "#4a6254"} stroke={selectedId === node.id ? "#142b1e" : "white"}
              strokeWidth={selectedId === node.id ? 4 : 2} />
            <text x={point.x} y={point.y - 6} textAnchor="middle" fill="white" fontSize="12" fontWeight="bold">
              {node.kind.toUpperCase()}
            </text>
            <text x={point.x} y={point.y + 15} textAnchor="middle" fill="white" fontSize="14">
              {node.title.length > 22 ? `${node.title.slice(0, 21)}…` : node.title}
            </text>
          </g>;
        })}
      </svg>
    </div>
    {(graph.truncated || graph.links_truncated) &&
      <p>Showing the first {graph.nodes.length} items and {graph.links.length} relationships in this preview.</p>}
    <details><summary>Browse graph items as a list</summary>
      <ul>{graph.nodes.map(node => <li key={node.id}>
        <button type="button" onClick={() => onSelect(node.id)}>{node.title}</button> ({node.kind})
      </li>)}</ul>
    </details>
  </>;
}
