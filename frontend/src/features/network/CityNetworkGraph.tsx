import { useId } from 'react'
import { Factory, Landmark, Waypoints } from 'lucide-react'
import type { AlgorithmStep, CityEdge, CityGraph, CityNode } from './algorithm'
import './city-network.css'

const ICONS = { capital: Landmark, industrial: Factory, hub: Waypoints }
const EDGE_ORDER = { idle: 0, explored: 1, evaluating: 2, selected: 3 }

function roadPath(edge: CityEdge, from: CityNode, to: CityNode) {
  const bend = edge.bend ?? 0.2
  const x = (from.x + to.x) / 2 - (to.y - from.y) * bend
  const y = (from.y + to.y) / 2 + (to.x - from.x) * bend
  return `M ${from.x},${from.y} Q ${x},${y} ${to.x},${to.y}`
}

export function CityNetworkGraph({
  graph,
  step,
}: {
  graph: CityGraph
  step?: AlgorithmStep
}) {
  const titleId = useId()
  const descriptionId = useId()
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const activeNodes = new Set(step?.activeNodeIds)
  const activeEdges = new Set(step?.activeEdgeIds)
  const exploredEdges = new Set(step?.exploredEdgeIds)
  const selectedEdges = new Set(step?.finalPathEdgeIds)
  const roads = graph.edges.flatMap((edge) => {
    const from = nodes.get(edge.source)
    const to = nodes.get(edge.target)
    if (!from || !to) return []
    const state: keyof typeof EDGE_ORDER = selectedEdges.has(edge.id) ? 'selected'
      : activeEdges.has(edge.id) ? 'evaluating'
        : exploredEdges.has(edge.id) ? 'explored' : 'idle'
    return [{ edge, from, to, state }]
  }).sort((a, b) => EDGE_ORDER[a.state] - EDGE_ORDER[b.state])
  const activeNames = graph.nodes.filter(({ id }) => activeNodes.has(id)).map(({ label }) => label)
  const highlightedRoads = roads
    .filter(({ state }) => state === 'selected' || state === 'evaluating')
    .map(({ from, to, state }) => `${from.label} to ${to.label}, ${state}`)

  return (
    <div className="@container bg-[var(--map-land)]">
      <svg
        className="city-network block h-auto w-full"
        viewBox={`0 0 ${graph.width} ${graph.height}`}
        role="img"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <title id={titleId}>City network graph</title>
        <desc id={descriptionId}>
          {graph.nodes.length} cities and {roads.length} roads. {activeNames.length > 0 && `Active cities: ${activeNames.join(', ')}. `}
          {highlightedRoads.join('. ')}
        </desc>
        {roads.map(({ edge, from, to, state }) => {
          const d = roadPath(edge, from, to)
          return (
            <g key={edge.id}>
              <path d={d} className="city-network-road" data-state={state} data-edge-id={edge.id} />
              {state === 'selected' && <path d={d} className="city-network-flow" aria-hidden="true" />}
            </g>
          )
        })}
        {graph.nodes.map(({ id, label, type, x, y }) => {
          const Icon = ICONS[type]
          const active = activeNodes.has(id)
          return (
            <g key={id} transform={`translate(${x} ${y})`} data-node-id={id} data-active={active} data-type={type}>
              <title>{label} · {type}</title>
              {active && <circle className="city-network-ring" r={27} />}
              <circle className="city-network-node" r={21} />
              <Icon x={-12} y={-12} width={24} height={24} strokeWidth={1.8} className="city-network-icon" aria-hidden="true" />
              <text y={45} textAnchor="middle" className="city-network-label">{label}</text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
