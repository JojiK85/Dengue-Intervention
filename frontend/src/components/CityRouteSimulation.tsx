import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Ambulance, ArrowLeft, CircleAlert, Pause, Play, RotateCcw } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { SpatialCityMap, type CityMapLayer } from '@/components/SpatialCityMap'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { CityTopology, DailySimulationState, RoutingAction } from '@/types/dengue'

interface CityRouteSimulationProps {
  topology: CityTopology
  state: Pick<DailySimulationState, 'day' | 'zones' | 'hospitals' | 'routing_actions'>
  origin: string
  onSelectOrigin: (zoneId: string) => void
  layer: CityMapLayer
  onLayerChange: (layer: CityMapLayer) => void
  inspector?: ReactNode
}

const REPLAY_MS_PER_MINUTE = 700

function roadDurations(route: RoutingAction | null, topology: CityTopology): number[] {
  const path = route?.path
  if (!route?.assigned_hospital || route.error || !path || path.length < 2
    || path[0] !== route.origin_zone || path.at(-1) !== route.assigned_hospital) return []
  const times = path.slice(1).map((to, index) => {
    const from = path[index]
    return topology.road_edges.find((edge) => (edge.source === from && edge.target === to)
      || (edge.source === to && edge.target === from))?.travel_time_min ?? 0
  })
  return times.every((time) => time > 0) ? times : []
}

export function CityRouteSimulation({ topology, state, origin, onSelectOrigin, layer, onLayerChange, inspector }: CityRouteSimulationProps) {
  const initialRoute = state.routing_actions.find((item) => item.origin_zone === origin)
  const [route, setRoute] = useState<RoutingAction | null>(initialRoute ?? null)
  const [originalRoute, setOriginalRoute] = useState<RoutingAction | null>(initialRoute ?? null)
  const [closedHospital, setClosedHospital] = useState<string>()
  const [elapsed, setElapsed] = useState(0)
  const playbackStart = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController>(null)
  const [previousOrigin, setPreviousOrigin] = useState(origin)
  if (previousOrigin !== origin) {
    setPreviousOrigin(origin)
    setRoute(initialRoute ?? null)
    setOriginalRoute(initialRoute ?? null)
    setClosedHospital(undefined)
    setElapsed(0)
    setPlaying(false)
    setLoading(false)
    setError('')
  }

  useEffect(() => () => { request.current?.abort() }, [origin])

  const stops = useMemo(() => {
    const arrivals = [0]
    for (const duration of roadDurations(route, topology)) arrivals.push(arrivals[arrivals.length - 1] + duration)
    return arrivals
  }, [route, topology])
  const legs = stops.length - 1
  const path = legs > 0 ? route?.path ?? [] : []
  const duration = stops[legs]
  const atEnd = elapsed >= duration
  const step = stops.findLastIndex((arrival) => arrival <= elapsed)
  const progress = atEnd ? legs : step + (elapsed - stops[step]) / (stops[step + 1] - stops[step])
  const isPlaying = playing && !atEnd
  const currentHospital = state.hospitals.find((hospital) => hospital.facility_id === route?.assigned_hospital)
  const divertedFrom = state.hospitals.find((hospital) => hospital.facility_id === closedHospital)
  const name = (id: string) => topology.zones.find((zone) => zone.zone_id === id)?.zone_name
    ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name
    ?? id

  useEffect(() => {
    if (!isPlaying) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const startAt = playbackStart.current
    let started: number | undefined
    let frame = 0
    const advance = (timestamp: number) => {
      started ??= timestamp
      const next = Math.min(duration, startAt + (timestamp - started) / REPLAY_MS_PER_MINUTE)
      setElapsed(reduced ? stops[stops.findLastIndex((arrival) => arrival <= next)] : next)
      if (next < duration) frame = window.requestAnimationFrame(advance)
    }
    frame = window.requestAnimationFrame(advance)
    return () => window.cancelAnimationFrame(frame)
  }, [isPlaying, duration, stops])

  async function computeRoute(blocked?: string) {
    if (!state.hospitals.length) return
    setLoading(true)
    setPlaying(false)
    setError('')
    request.current?.abort()
    const pending = new AbortController()
    request.current = pending
    try {
      const candidate = await dengueApi.hospitalRoute({
        origin,
        saturated_hospitals: state.hospitals
          .filter((hospital) => hospital.available_beds === 0 || hospital.facility_id === blocked)
          .map((hospital) => hospital.facility_id),
      }, pending.signal)
      if (pending.signal.aborted) return
      setRoute(candidate)
      if (!blocked) setOriginalRoute(candidate)
      setClosedHospital(blocked)
      onLayerChange('infra')
      playbackStart.current = 0
      setElapsed(0)
      setPlaying(roadDurations(candidate, topology).length > 0)
    } catch {
      if (!pending.signal.aborted) setError('The routing service could not complete this request. Try again.')
    } finally {
      if (!pending.signal.aborted) setLoading(false)
    }
  }

  function seek(minutes: number) {
    setPlaying(false)
    onLayerChange('infra')
    setElapsed(minutes)
  }

  function togglePlayback() {
    onLayerChange('infra')
    if (atEnd) setElapsed(0)
    playbackStart.current = atEnd ? 0 : elapsed
    setPlaying(!isPlaying)
  }

  function resetRoute() {
    setClosedHospital(undefined)
    setRoute(originalRoute)
    setError('')
    seek(0)
  }

  return (
    <Card className="overflow-hidden" aria-labelledby="city-map-heading">
      <div className={cn('grid items-start', inspector ? 'lg:grid-cols-[minmax(0,1fr)_minmax(20rem,34%)]' : 'xl:grid-cols-[minmax(0,1fr)_17rem] 2xl:grid-cols-[minmax(0,1fr)_19rem]')}>
        <section className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4 sm:px-gutter">
            <div>
              <h2 id="city-map-heading" className="text-panel-title font-emphasis font-heading">Ward map</h2>
              <p className="text-caption text-muted-foreground">Day {state.day} · Synthetic city schematic</p>
            </div>
            <div role="group" aria-label="Map layers" className="flex rounded-control bg-muted p-1">
              <Button size="sm" variant={layer === 'infra' ? 'outline' : 'ghost'} aria-pressed={layer === 'infra'} onClick={() => onLayerChange('infra')}>Roads</Button>
              <Button size="sm" variant={layer === 'mobility' ? 'outline' : 'ghost'} aria-pressed={layer === 'mobility'} onClick={() => {
                setPlaying(false)
                onLayerChange('mobility')
              }}>Commuter flow</Button>
            </div>
          </div>
          <SpatialCityMap
            topology={topology}
            zones={state.zones}
            hospitals={state.hospitals.map((hospital) => hospital.facility_id === closedHospital
              ? { ...hospital, available_beds: 0 }
              : hospital)}
            selectedZoneId={origin}
            onSelectZone={onSelectOrigin}
            highlightedPath={path}
            previousPath={closedHospital ? originalRoute?.path : undefined}
            vehicleProgress={legs > 0 ? progress : undefined}
            layerMode={layer}
          />
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 text-caption text-muted-foreground sm:px-gutter">
            {layer === 'infra' ? (
              <>
                {legs > 0 && <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-[var(--chart-blue)]" />Ambulance route</span>}
                {closedHospital && originalRoute?.path && <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-[var(--chart-neutral)]" />Original route</span>}
                <span>Ward percentages show the estimated probability of high dengue risk.</span>
              </>
            ) : (
              <span>Arrows start at {name(origin)}. Thicker arrows show a larger share of modeled trips between wards.</span>
            )}
          </div>
        </section>

        <section aria-label={inspector ? 'Ward inspector' : 'Route details'} className={cn('min-w-0 border-t border-border bg-card', inspector ? 'lg:max-h-[min(70vh,43rem)] lg:overflow-y-auto lg:border-t-0 lg:border-l' : 'xl:border-t-0 xl:border-l')}>
          {inspector}
          {inspector ? <details className="border-t border-border px-4 py-2.5 sm:px-5"><summary className="cursor-pointer text-control font-heading">Ambulance routing controls</summary><div className="pt-3">{routeDetails()}</div></details> : <div className="p-4 sm:p-5">{routeDetails()}</div>}
        </section>
      </div>

      {legs > 0 && layer === 'infra' && (
        <section aria-label="Route replay" className="space-y-3 border-t border-border bg-card px-4 py-4 sm:px-gutter">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-control font-emphasis font-heading">{closedHospital ? 'Diversion replay' : 'Route replay'}</h2>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={loading} onClick={() => seek(0)}><RotateCcw aria-hidden="true" className="size-3.5" /> Reset</Button>
              <Button variant="secondary" size="sm" disabled={loading} onClick={togglePlayback}>
                {isPlaying ? <Pause aria-hidden="true" className="size-3.5" /> : <Play aria-hidden="true" className="size-3.5" />}
                {isPlaying ? 'Pause' : atEnd ? 'Replay route' : 'Play route'}
              </Button>
            </div>
          </div>
          <input type="range" min={0} max={duration} step="any" value={elapsed} disabled={loading}
            aria-label="Route progress" aria-valuetext={`${elapsed.toFixed(1)} min, stop ${step + 1} of ${path.length}, ${name(path[step])}`}
            className="block h-5 w-full cursor-pointer accent-[var(--chart-blue)]"
            onChange={(event) => seek(Number(event.target.value))} />
          <ol className="flex flex-wrap gap-x-4 gap-y-1">
            {path.map((id, index) => (
              <li key={`${id}-${index}`}>
                <button type="button" aria-current={index === step ? 'step' : undefined} disabled={loading}
                  className={cn('flex min-h-9 cursor-pointer items-center gap-1.5 text-left text-caption', index === step ? 'font-heading text-[var(--chart-blue)]' : 'text-muted-foreground hover:text-foreground')}
                  onClick={() => seek(stops[index])}>
                  <span className={cn('size-2 shrink-0 rounded-full border border-current', index <= step && 'bg-current')} />
                  {name(id)}
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </Card>
  )

  function routeDetails() {
    return (
        <div className="flex min-w-0 flex-col gap-3">
          <h2 className="flex items-center gap-2 text-panel-title font-emphasis font-heading"><Ambulance aria-hidden="true" className="size-5 shrink-0 text-[var(--chart-blue)]" /> Ambulance routing</h2>
          <p className="text-caption text-muted-foreground">From {name(origin)}</p>
          <div aria-live="polite" className="space-y-3">
            {divertedFrom && (
              <p className="flex items-start gap-2 rounded-control border border-[var(--chart-red)] px-3 py-2 text-caption">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-[var(--chart-red)]" />
                {divertedFrom.name} is full in this simulation.
              </p>
            )}
            {legs > 0 && route?.assigned_hospital ? (
              <dl className="grid grid-cols-2 gap-3 rounded-control bg-accent p-3.5">
                <div className="col-span-2">
                  <dt className="text-caption text-muted-foreground">{closedHospital ? 'Diversion destination' : 'Destination hospital'}</dt>
                  <dd className="font-heading leading-tight">{currentHospital?.name ?? name(route.assigned_hospital)}</dd>
                </div>
                <div><dt className="text-caption text-muted-foreground">Travel time</dt><dd className="text-control font-emphasis font-heading tabular-nums">{route.travel_time_min ?? '—'} min</dd></div>
                <div><dt className="text-caption text-muted-foreground">Beds available</dt><dd className="text-control font-emphasis font-heading tabular-nums">{route.available_beds ?? '—'}</dd></div>
              </dl>
            ) : (
              <p className="text-control text-muted-foreground">{route || closedHospital
                ? route?.error ?? 'No playable route to an eligible hospital.'
                : 'Find an ambulance route for the selected ward.'}</p>
            )}
            {error && <p role="alert" className="text-caption text-[var(--chart-red)]">{error}</p>}
          </div>

          {closedHospital ? (
            <Button variant="outline" className="mt-auto self-start" onClick={resetRoute}>
              <ArrowLeft aria-hidden="true" className="size-4" /> Restore original route
            </Button>
          ) : (
            <Button className="mt-auto self-start" disabled={loading || state.hospitals.length === 0} onClick={() => void computeRoute(legs > 0 ? route?.assigned_hospital : undefined)}>
              {loading ? 'Calculating route…' : legs > 0 ? 'Simulate hospital full' : 'Find route'}
            </Button>
          )}
        </div>
    )
  }
}
