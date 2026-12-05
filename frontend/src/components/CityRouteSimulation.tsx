import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Ambulance, ArrowLeft, CircleAlert, Pause, Play, RotateCcw } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { SpatialCityMap, type CityMapLayer } from '@/components/SpatialCityMap'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SelectField } from '@/components/ui/select'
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
  highlightedZones?: string[]
}

const BEDS_REQUIRED = 2
const ROAD_STEP_MS = 1_250

function canPlay(route: RoutingAction | null | undefined, topology: CityTopology): route is RoutingAction & { path: string[] } {
  const path = route?.path
  return Boolean(route?.assigned_hospital && !route.error && (route.available_beds ?? 0) >= BEDS_REQUIRED && path && path.length > 1
    && path[0] === route.origin_zone && path.at(-1) === route.assigned_hospital
    && path.slice(1).every((to, index) => {
      const from = path[index]
      return topology.road_edges.some((edge) => (edge.source === from && edge.target === to) || (edge.source === to && edge.target === from))
    }))
}

export function CityRouteSimulation({ topology, state, origin, onSelectOrigin, layer, onLayerChange, inspector, highlightedZones }: CityRouteSimulationProps) {
  const initialRoute = state.routing_actions.find((item) => item.origin_zone === origin)
  const [route, setRoute] = useState<RoutingAction | null>(initialRoute ?? null)
  const [originalRoute, setOriginalRoute] = useState<RoutingAction | null>(initialRoute ?? null)
  const [closedHospital, setClosedHospital] = useState<string>()
  const [progress, setProgress] = useState(0)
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
    setProgress(0)
    setPlaying(false)
    setLoading(false)
    setError('')
  }

  useEffect(() => () => { request.current?.abort() }, [origin])

  const path = canPlay(route, topology) ? route.path : []
  const legs = Math.max(0, path.length - 1)
  const atEnd = progress >= legs
  const step = Math.min(Math.floor(progress), legs)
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
      const elapsed = (timestamp - started) / ROAD_STEP_MS
      const next = Math.min(legs, startAt + (reduced ? Math.floor(elapsed) : elapsed))
      setProgress(next)
      if (next < legs) frame = window.requestAnimationFrame(advance)
    }
    frame = window.requestAnimationFrame(advance)
    return () => window.cancelAnimationFrame(frame)
  }, [isPlaying, legs])

  async function computeRoute(blocked?: string) {
    const destination = blocked ?? state.hospitals[0]?.facility_id
    if (!destination) return
    setLoading(true)
    setPlaying(false)
    setError('')
    request.current?.abort()
    const pending = new AbortController()
    request.current = pending
    try {
      const result = await dengueApi.compareSearch({
        origin,
        destination,
        day: state.day,
        min_beds_required: BEDS_REQUIRED,
        saturated_hospitals: state.hospitals
          .filter((hospital) => hospital.available_beds < BEDS_REQUIRED || hospital.facility_id === blocked)
          .map((hospital) => hospital.facility_id),
      }, pending.signal)
      if (pending.signal.aborted) return
      const candidate = result.best_hospital_diversion
      setRoute(candidate)
      if (!blocked) setOriginalRoute(candidate)
      setClosedHospital(blocked)
      onLayerChange('infra')
      playbackStart.current = 0
      setProgress(0)
      setPlaying(canPlay(candidate, topology))
    } catch {
      if (!pending.signal.aborted) setError('The routing service could not complete this request. Try again.')
    } finally {
      if (!pending.signal.aborted) setLoading(false)
    }
  }

  function seek(position: number) {
    setPlaying(false)
    onLayerChange('infra')
    setProgress(position)
  }

  function togglePlayback() {
    onLayerChange('infra')
    if (atEnd) setProgress(0)
    playbackStart.current = atEnd ? 0 : progress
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
              <h2 id="city-map-heading" className="text-panel-title font-emphasis font-heading">Municipal ward &amp; facility map</h2>
              <p className="text-caption text-muted-foreground">Day {state.day} · Schematic road network</p>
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
            highlightedZones={highlightedZones}
          />
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 text-caption text-muted-foreground sm:px-gutter">
            <span className="inline-flex items-center gap-1.5"><span className={cn('w-4 border-t-2 border-[var(--chart-blue)]', layer === 'mobility' && 'border-dashed')} />{layer === 'infra' ? 'Ambulance route' : 'Commuter flow'}</span>
            {closedHospital && layer === 'infra' && <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-[var(--chart-neutral)]" />Original route</span>}
            <span>Ward percentages show the probability of high risk</span>
          </div>
        </section>

        <section aria-label={inspector ? 'Ward inspector' : 'Route details'} className={cn('min-w-0 border-t border-border bg-card', inspector ? 'lg:max-h-[min(70vh,43rem)] lg:overflow-y-auto lg:border-t-0 lg:border-l' : 'xl:border-t-0 xl:border-l')}>
          {inspector}
          {inspector ? <details className="border-t border-border px-4 py-2.5 sm:px-5"><summary className="cursor-pointer text-control font-heading">Ambulance routing controls</summary><div className="pt-3">{routeDetails()}</div></details> : <div className="p-4 sm:p-5">{routeDetails()}</div>}
        </section>
      </div>

      {legs > 0 && (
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
          <input type="range" min={0} max={legs} step={0.01} value={progress} disabled={loading}
            aria-label="Route progress" aria-valuetext={`Stop ${step + 1} of ${path.length}, ${name(path[step])}`}
            className="block h-5 w-full cursor-pointer accent-[var(--chart-blue)]"
            onChange={(event) => seek(Number(event.target.value))} />
          <ol className="flex flex-wrap gap-x-4 gap-y-1">
            {path.map((id, index) => (
              <li key={`${id}-${index}`}>
                <button type="button" aria-current={index === step ? 'step' : undefined} disabled={loading}
                  className={cn('flex min-h-9 cursor-pointer items-center gap-1.5 text-left text-caption', index === step ? 'font-heading text-[var(--chart-blue)]' : 'text-muted-foreground hover:text-foreground')}
                  onClick={() => seek(index)}>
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
          <SelectField label="Origin ward" value={origin} onChange={(event) => onSelectOrigin(event.target.value)}>
            {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
          </SelectField>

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
                ? 'No playable route to a hospital with two available beds.'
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
