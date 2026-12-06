import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Ambulance, Pause, Play, RotateCcw } from 'lucide-react'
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
  selectedFacilityId?: string
  onSelectFacility?: (facilityId: string) => void
  facilityDetails?: ReactNode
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

export function CityRouteSimulation({
  topology, state, origin, onSelectOrigin, layer, onLayerChange,
  selectedFacilityId, onSelectFacility, facilityDetails, inspector,
}: CityRouteSimulationProps) {
  const route = state.routing_actions.find((item) => item.origin_zone === origin) ?? null
  const [elapsed, setElapsed] = useState(0)
  const playbackStart = useRef(0)
  const [playing, setPlaying] = useState(false)
  const [previousOrigin, setPreviousOrigin] = useState(origin)
  const [previousFacility, setPreviousFacility] = useState(selectedFacilityId)
  if (previousOrigin !== origin || previousFacility !== selectedFacilityId) {
    setPreviousOrigin(origin)
    setPreviousFacility(selectedFacilityId)
    setElapsed(0)
    setPlaying(false)
  }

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
  const name = (id: string) => topology.zones.find((zone) => zone.zone_id === id)?.zone_name
    ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name
    ?? id

  useEffect(() => {
    if (!isPlaying || duration <= 0) return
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
            hospitals={state.hospitals}
            selectedZoneId={selectedFacilityId ? undefined : origin}
            onSelectZone={onSelectOrigin}
            selectedFacilityId={selectedFacilityId}
            onSelectFacility={onSelectFacility}
            highlightedPath={selectedFacilityId ? [] : path}
            vehicleProgress={!selectedFacilityId && legs > 0 ? progress : undefined}
            layerMode={layer}
          />
          <div className="flex flex-wrap gap-x-4 gap-y-2 border-t border-border px-4 py-2.5 text-caption text-muted-foreground sm:px-gutter">
            {layer === 'infra' ? (
              <>
                {legs > 0 && <span className="inline-flex items-center gap-1.5"><span className="w-4 border-t-2 border-[var(--chart-blue)]" />Ambulance route</span>}
                <span>Ward percentages show the estimated probability of high dengue risk.</span>
              </>
            ) : (
              <span>Arrows start at {name(origin)}. Thicker arrows show a larger share of modeled trips between wards.</span>
            )}
          </div>
        </section>

        <section aria-label={facilityDetails ? 'Facility details' : inspector ? 'Ward inspector' : 'Route details'} className={cn('min-w-0 border-t border-border bg-card', inspector ? 'lg:border-t-0 lg:border-l' : 'xl:border-t-0 xl:border-l')}>
          {facilityDetails ? (
            <div className="p-4 sm:p-5">{facilityDetails}</div>
          ) : (
            <>
              {inspector}
              <div className={cn('p-4 sm:p-5', inspector && 'border-t border-border')}>{routeDetails()}</div>
            </>
          )}
        </section>
      </div>
    </Card>
  )

  function routeDetails() {
    return (
        <div className="flex min-w-0 flex-col gap-3">
          <h2 className="flex items-center gap-2 text-panel-title font-emphasis font-heading"><Ambulance aria-hidden="true" className="size-5 shrink-0 text-[var(--chart-blue)]" /> Ambulance routing</h2>
          <p className="text-caption text-muted-foreground">From {name(origin)}</p>
          <div aria-live="polite" className="space-y-3">
            {legs > 0 && route?.assigned_hospital ? (
              <dl className="grid grid-cols-2 gap-3 rounded-control bg-accent p-3.5">
                <div className="col-span-2">
                  <dt className="text-caption text-muted-foreground">Destination hospital</dt>
                  <dd className="font-heading leading-tight">{currentHospital?.name ?? name(route.assigned_hospital)}</dd>
                </div>
                <div><dt className="text-caption text-muted-foreground">Travel time</dt><dd className="text-control font-emphasis font-heading tabular-nums">{route.travel_time_min ?? '—'} min</dd></div>
                <div>
                  <dt className="text-caption text-muted-foreground">Beds usable (this ward)</dt>
                  <dd className="text-control font-emphasis font-heading tabular-nums">
                    {route.available_beds ?? currentHospital?.available_beds ?? '—'}
                    {currentHospital?.csp_reserved_beds ? ` (${currentHospital.csp_reserved_beds} hospital reserved)` : ''}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-caption text-muted-foreground">Route path</dt>
                  <dd className="mt-0.5 text-caption font-heading text-foreground">
                    {path.map(name).join(' → ')}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-control text-muted-foreground">{route?.error ?? 'No eligible hospital with available beds.'}</p>
            )}
          </div>
          {legs > 0 && (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={togglePlayback}>
                {isPlaying ? <Pause aria-hidden="true" className="size-3.5" /> : <Play aria-hidden="true" className="size-3.5" />}
                {isPlaying ? 'Pause' : atEnd ? 'Replay route' : 'Play route'}
              </Button>
              <Button variant="outline" size="sm" onClick={() => seek(0)}>
                <RotateCcw aria-hidden="true" className="size-3.5" /> Reset
              </Button>
            </div>
          )}
        </div>
    )
  }
}
