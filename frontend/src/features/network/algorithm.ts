export type CityType = 'capital' | 'industrial' | 'hub'

export interface CityNode {
  id: string
  label: string
  type: CityType
  x: number
  y: number
}

export interface CityEdge {
  id: string
  source: CityNode['id']
  target: CityNode['id']
  bend?: number
}

export interface CityGraph {
  width: number
  height: number
  nodes: CityNode[]
  edges: CityEdge[]
}

export interface AlgorithmStep {
  activeNodeIds: CityNode['id'][]
  activeEdgeIds: CityEdge['id'][]
  exploredEdgeIds: CityEdge['id'][]
  finalPathEdgeIds: CityEdge['id'][]
  metrics: Record<string, string | number>
}

// Replace this demo traversal with an algorithm that returns the same sequence of snapshots.
export function runCustomAlgorithm(graph: CityGraph): AlgorithmStep[] {
  const start = graph.nodes[0]?.id
  const goal = graph.nodes.at(-1)?.id
  if (start === undefined || goal === undefined) return []

  const steps: AlgorithmStep[] = []
  const discovered = new Map<string, { nodeId: string; edgeId: string } | null>([[start, null]])
  const explored = new Set<string>()
  const adjacency = new Map(graph.nodes.map(({ id }) => [id, [] as CityEdge[]]))
  for (const edge of graph.edges) {
    const source = adjacency.get(edge.source)
    const target = adjacency.get(edge.target)
    if (source && target) {
      source.push(edge)
      target.push(edge)
    }
  }

  function addStep(activeNodeIds: string[], activeEdgeIds: string[], finalPathEdgeIds: string[] = [], route?: number | 'No route') {
    steps.push({
      activeNodeIds,
      activeEdgeIds,
      exploredEdgeIds: [...explored],
      finalPathEdgeIds,
      metrics: {
        'Cities reached': discovered.size,
        'Roads explored': explored.size,
        'Route length (roads)': route ?? '—',
      },
    })
  }

  addStep([], [])
  const queue = [start]
  for (let index = 0; index < queue.length; index++) {
    const current = queue[index]
    if (current === goal) {
      const path: string[] = []
      for (let parent = discovered.get(goal); parent; parent = discovered.get(parent.nodeId)) {
        path.push(parent.edgeId)
      }
      addStep([goal], [], path.reverse(), path.length)
      return steps
    }

    for (const edge of adjacency.get(current) ?? []) {
      if (explored.has(edge.id)) continue
      const next = edge.source === current ? edge.target : edge.source
      addStep([current, next], [edge.id])
      explored.add(edge.id)
      if (!discovered.has(next)) {
        discovered.set(next, { nodeId: current, edgeId: edge.id })
        queue.push(next)
      }
    }
  }

  addStep([], [], [], 'No route')
  return steps
}
