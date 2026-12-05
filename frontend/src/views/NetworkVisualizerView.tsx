import { Pause, Play, SkipForward } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { SelectField } from '@/components/ui/select'
import { runCustomAlgorithm, type CityGraph } from '@/features/network/algorithm'
import { CityNetworkGraph } from '@/features/network/CityNetworkGraph'
import { usePlayback } from '@/features/network/usePlayback'

const SAMPLE_GRAPH: CityGraph = {
  width: 640,
  height: 380,
  nodes: [
    { id: 'civic', label: 'Civic Center', type: 'capital', x: 103, y: 162 },
    { id: 'north', label: 'Northworks', type: 'industrial', x: 259, y: 64 },
    { id: 'river', label: 'River Junction', type: 'hub', x: 282, y: 186 },
    { id: 'east', label: 'East Exchange', type: 'hub', x: 492, y: 95 },
    { id: 'south', label: 'South Foundry', type: 'industrial', x: 213, y: 300 },
    { id: 'port', label: 'Port Terminal', type: 'hub', x: 514, y: 269 },
  ],
  edges: [
    { id: 'civic-north', source: 'civic', target: 'north', bend: -0.19 },
    { id: 'civic-river', source: 'civic', target: 'river', bend: -0.22 },
    { id: 'civic-south', source: 'civic', target: 'south', bend: 0.12 },
    { id: 'north-east', source: 'north', target: 'east', bend: -0.2 },
    { id: 'north-river', source: 'north', target: 'river', bend: 0.23 },
    { id: 'river-east', source: 'river', target: 'east', bend: -0.17 },
    { id: 'river-south', source: 'river', target: 'south', bend: 0.08 },
    { id: 'east-port', source: 'east', target: 'port', bend: -0.28 },
    { id: 'south-port', source: 'south', target: 'port', bend: -0.16 },
  ],
}

const STEPS = runCustomAlgorithm(SAMPLE_GRAPH)
const ROAD_STATES = [
  { state: 'idle', label: 'Idle' },
  { state: 'explored', label: 'Explored' },
  { state: 'evaluating', label: 'Evaluating' },
  { state: 'selected', label: 'Selected route' },
]

export function NetworkVisualizerView() {
  const playback = usePlayback(STEPS)
  const activeCity = SAMPLE_GRAPH.nodes.filter(({ id }) => playback.step?.activeNodeIds.includes(id)).map(({ label }) => label)

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <CardTitle>Sample city network</CardTitle>
        <p className="text-control text-muted-foreground">Breadth-first search from Civic Center to Port Terminal.</p>
        <div className="flex flex-wrap items-end justify-between gap-3 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={STEPS.length < 2} onClick={playback.isPlaying ? playback.pause : playback.play}>
              {playback.isPlaying ? <Pause aria-hidden="true" size={16} /> : <Play aria-hidden="true" size={16} />}
              {playback.isPlaying ? 'Pause' : playback.index === STEPS.length - 1 ? 'Replay' : 'Play'}
            </Button>
            <Button variant="outline" disabled={playback.index >= STEPS.length - 1} onClick={playback.next}>
              <SkipForward aria-hidden="true" size={16} /> Next step
            </Button>
          </div>
          <SelectField label="Speed" value={playback.speed} onChange={(event) => playback.setSpeed(Number(event.target.value))}>
            <option value={0.5}>0.5×</option>
            <option value={1}>1×</option>
            <option value={2}>2×</option>
            <option value={4}>4×</option>
          </SelectField>
        </div>
      </CardHeader>
      <CityNetworkGraph graph={SAMPLE_GRAPH} step={playback.step} />
      <CardContent className="space-y-4 border-t border-border pt-4">
        <ul aria-label="Road states" className="flex flex-wrap gap-x-5 gap-y-2 text-caption text-muted-foreground">
          {ROAD_STATES.map(({ state, label }) => (
            <li key={state} className="inline-flex items-center gap-1.5">
              <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden="true">
                <path d="M 2 6 H 22" className="city-network-swatch" data-state={state} fill="none" />
              </svg>
              {label}
            </li>
          ))}
        </ul>
        <p role="status" className="text-caption text-muted-foreground">
          {STEPS.length === 0 ? 'No steps available.' : `Step ${playback.index + 1} of ${STEPS.length}`}
          {activeCity.length > 0 && ` · ${activeCity.join(' and ')}`}
        </p>
        {playback.step && (
          <dl className="grid gap-3 rounded-control bg-muted p-4 sm:grid-cols-3">
            {Object.entries(playback.step.metrics).map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-2 sm:block">
                <dt className="text-caption text-muted-foreground">{label}</dt>
                <dd className="text-panel-title font-emphasis font-heading tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}
