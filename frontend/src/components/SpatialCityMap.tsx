import { useId, useMemo, useState } from 'react'
import { cn } from '@/lib/utils'
import type { AlertLevel, CityTopology, HospitalStatus, ZoneSnapshot } from '@/types/dengue'
import './SpatialCityMap.css'

type Point = { x: number; y: number }
type MapZone = Pick<ZoneSnapshot, 'risk_score' | 'alert_level' | 'underreporting_flag'>
export type CityMapLayer = 'infra' | 'mobility'

interface SpatialCityMapProps {
  topology: CityTopology
  zones?: Record<string, MapZone>
  hospitals?: HospitalStatus[]
  selectedZoneId?: string
  onSelectZone?: (zoneId: string) => void
  highlightedPath?: string[]
  previousPath?: string[]
  vehicleProgress?: number
  highlightedZones?: string[]
  wardLabels?: Record<string, string>
  layerMode?: CityMapLayer
}

const WIDTH = 760
const HEIGHT = 450
const CENTER_OFFSETS: Record<string, Point> = {
  HOSP_CIVIL_CENTRAL: { x: -52, y: -46 },
  DEPOT_CENTRAL_VECTOR: { x: -65, y: 30 },
  LAB_MUNICIPAL_PCR: { x: 65, y: -28 },
}
const HOSPITAL_LABELS: Record<string, string> = {
  HOSP_CIVIL_CENTRAL: 'Civil Hosp.',
  HOSP_NORTH_SUBDIV: 'North Hosp.',
  HOSP_SOUTH_GENERAL: 'South Hosp.',
}
const ALERT_COLORS: Record<AlertLevel, string> = {
  GREEN: 'var(--chart-green)',
  YELLOW: 'var(--chart-amber)',
  ORANGE: 'var(--map-orange)',
  RED: 'var(--chart-red)',
}

function projectCity({ zones, facilities }: CityTopology) {
  const nodes = [
    ...zones.map((zone) => ({ ...zone, id: zone.zone_id })),
    ...facilities.map((facility) => ({ ...facility, id: facility.facility_id })),
  ]
  const lats = nodes.map((node) => node.lat)
  const lons = nodes.map((node) => node.lon)
  const minLat = Math.min(...lats)
  const minLon = Math.min(...lons)
  const latSpan = Math.max(Math.max(...lats) - minLat, 0.001)
  const lonSpan = Math.max(Math.max(...lons) - minLon, 0.001)
  const coords = Object.fromEntries(nodes.map((node) => [
    node.id,
    {
      x: 78 + ((node.lon - minLon) / lonSpan) * (WIDTH - 156),
      y: 55 + (1 - (node.lat - minLat) / latSpan) * (HEIGHT - 125),
    },
  ]))

  const center = coords.ZONE_CENTRAL
  if (center) {
    for (const [id, offset] of Object.entries(CENTER_OFFSETS)) {
      if (coords[id]) coords[id] = { x: center.x + offset.x, y: center.y + offset.y }
    }
  }

  return coords
}

const roadKey = (from: string, to: string) => [from, to].sort().join('/')
const linePoints = (points: Point[]) => points.map(({ x, y }) => `${x},${y}`).join(' ')

export function SpatialCityMap({
  topology,
  zones,
  hospitals,
  selectedZoneId,
  onSelectZone,
  highlightedPath = [],
  previousPath = [],
  vehicleProgress,
  highlightedZones = [],
  wardLabels,
  layerMode = 'infra',
}: SpatialCityMapProps) {
  const markerId = useId()
  const [hoveredZone, setHoveredZone] = useState<string>()
  const coords = useMemo(() => projectCity(topology), [topology])
  const roads = useMemo(() => topology.road_edges.flatMap((edge) => {
    const from = coords[edge.source]
    const to = coords[edge.target]
    if (!from || !to) return []
    const dx = to.x - from.x
    const dy = to.y - from.y
    const bend = { x: from.x + dx * 0.52 - dy * 0.08, y: from.y + dy * 0.52 + dx * 0.08 }
    return [{ ...edge, key: roadKey(edge.source, edge.target), points: [from, bend, to] }]
  }), [coords, topology.road_edges])

  function routeRoads(path: string[]) {
    return path.slice(1).flatMap((to, index) => {
      const from = path[index]
      const road = roads.find((item) => item.key === roadKey(from, to))
      return road ? [{ ...road, points: road.source === from ? road.points : [...road.points].reverse(), index }] : []
    })
  }

  const route = routeRoads(highlightedPath)
  const prior = routeRoads(previousPath)
  const stepIndex = Math.min(Math.floor(vehicleProgress ?? 0), highlightedPath.length - 2)
  const currentRoad = route.find((road) => road.index === stepIndex)
  const point = currentRoad && vehicleProgress !== undefined
    ? pointOnRoad(currentRoad.points, vehicleProgress - stepIndex)
    : null

  return (
    <div className="@container relative overflow-hidden bg-[var(--city-map-land)]">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-auto w-full select-none font-sans" aria-label="Bhubaneswar city road network">
        <defs>
          <marker id={markerId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1 L 10 5 L 0 9 Z" fill="var(--chart-blue)" />
          </marker>
        </defs>

        {topology.zones.map((zone) => {
          const pt = coords[zone.zone_id]
          const active = selectedZoneId === zone.zone_id || highlightedZones.includes(zone.zone_id)
          return (
            <ellipse key={zone.zone_id} cx={pt.x} cy={pt.y} rx={52} ry={38} transform={`rotate(-12 ${pt.x} ${pt.y})`}
              fill={active ? 'var(--map-selected)' : 'var(--city-map-ward)'} stroke="var(--city-map-boundary)" strokeDasharray="4 4" />
          )
        })}

        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {roads.map((road) => (
            <polyline key={road.key} points={linePoints(road.points)} stroke="var(--city-map-road-edge)" strokeWidth={10} />
          ))}
          {roads.map((road) => (
            <polyline key={road.key} points={linePoints(road.points)} stroke="var(--city-map-road)" strokeWidth={7} />
          ))}
          {layerMode === 'infra' && (
            <>
              {prior.map((road) => (
                <polyline key={road.index} points={linePoints(road.points)} stroke="var(--chart-neutral)" strokeWidth={3} strokeDasharray="4 6" />
              ))}
              {route.map((road) => (
                <g key={road.index}>
                  <polyline points={linePoints(road.points)} stroke="var(--city-map-road)" strokeWidth={9} />
                  <polyline points={linePoints(road.points)} stroke="var(--chart-blue)" strokeWidth={4.5} />
                </g>
              ))}
            </>
          )}
        </g>

        {layerMode === 'mobility' && topology.mobility_edges
          .filter((edge) => edge.probability >= 0.18)
          .map((edge) => {
            const from = coords[edge.source]
            const to = coords[edge.target]
            if (!from || !to) return null
            const cx = (from.x + to.x) / 2 - (to.y - from.y) * 0.15
            const cy = (from.y + to.y) / 2 + (to.x - from.x) * 0.15
            const active = edge.source === (hoveredZone ?? selectedZoneId)
            return (
              <path key={`${edge.source}-${edge.target}`} d={`M ${from.x} ${from.y} Q ${cx} ${cy} ${to.x} ${to.y}`}
                fill="none" stroke="var(--chart-blue)" strokeWidth={active ? 2.5 : 1.5} opacity={active ? 0.95 : 0.35}
                strokeDasharray="5 4" markerEnd={`url(#${markerId})`} />
            )
          })}

        {topology.facilities.map((facility) => {
          const pt = coords[facility.facility_id]
          const hospital = facility.facility_type === 'hospital'
          const available = hospitals?.find((item) => item.facility_id === facility.facility_id)?.available_beds ?? facility.available_beds
          const full = hospital && available <= 0
          const destination = layerMode === 'infra' && highlightedPath.at(-1) === facility.facility_id
          const label = hospital
            ? HOSPITAL_LABELS[facility.facility_id] ?? 'Hospital'
            : facility.facility_type === 'depot' ? 'Depot' : 'PCR lab'
          const sideLabel = facility.facility_id === 'HOSP_NORTH_SUBDIV' || facility.facility_id === 'HOSP_SOUTH_GENERAL'
          const depotLabelOnLeft = wardLabels && facility.facility_type === 'depot'
          const color = full ? 'var(--chart-red)' : destination ? 'var(--chart-blue)' : 'var(--chart-neutral)'
          return (
            <g key={facility.facility_id} transform={`translate(${pt.x} ${pt.y})`}>
              <title>{facility.facility_name}{hospital ? ` · ${available} free beds` : ''}</title>
              <rect x={-13} y={-13} width={26} height={26} rx={6} fill="var(--card)" stroke={color} strokeWidth={destination ? 3 : 1.75} />
              {hospital ? (
                <path d="M -5 0 H 5 M 0 -5 V 5" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
              ) : facility.facility_type === 'depot' ? (
                <path d="M -6 -3 L 0 -7 L 6 -3 V 5 H -6 Z M -3 5 V 1 H 3 V 5" fill="none" stroke={color} strokeWidth={1.5} />
              ) : (
                <path d="M -2 -6 H 2 M -2 -6 V -2 L -5 5 H 5 L 2 -2 V -6 M -3 1 H 3" fill="none" stroke={color} strokeWidth={1.5} />
              )}
              <text x={depotLabelOnLeft ? -18 : sideLabel ? 18 : 0}
                y={depotLabelOnLeft || sideLabel ? 4 : 27}
                textAnchor={depotLabelOnLeft ? 'end' : sideLabel ? 'start' : 'middle'}
                className="fill-foreground text-[17px] font-heading @[30rem]:text-[13px]">
                {label}{full ? ' · Full' : ''}
              </text>
            </g>
          )
        })}

        {topology.zones.map((zone) => {
          const id = zone.zone_id
          const pt = coords[id]
          const snap = zones?.[id]
          const active = selectedZoneId === id || highlightedZones.includes(id)
          const name = id.replace('ZONE_', '').replace('SLUM_LAKE', 'Lake').toLowerCase().replace(/^./, (letter) => letter.toUpperCase())
          const sublabel = wardLabels?.[id] ?? (snap ? `${Math.round(snap.risk_score * 100)}% risk` : undefined)
          const color = snap ? ALERT_COLORS[snap.alert_level] : 'var(--chart-neutral)'
          return (
            <g key={id} transform={`translate(${pt.x} ${pt.y})`}
              role={onSelectZone ? 'button' : undefined} tabIndex={onSelectZone ? 0 : undefined}
              aria-label={`${zone.zone_name}${sublabel ? `, ${sublabel}` : ''}`}
              aria-pressed={onSelectZone ? selectedZoneId === id : undefined}
              onClick={onSelectZone ? () => onSelectZone(id) : undefined}
              onKeyDown={onSelectZone ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectZone(id)
                }
              } : undefined}
              onMouseEnter={() => setHoveredZone(id)} onMouseLeave={() => setHoveredZone(undefined)}
              className={cn('city-map-ward', onSelectZone && 'cursor-pointer')}>
              <title>{zone.zone_name}{snap?.underreporting_flag ? ' · Suspected under-reporting' : ''}</title>
              <circle r={22} fill="transparent" />
              {active && <circle r={14} fill="var(--card)" stroke="var(--chart-blue)" strokeWidth={2} />}
              <circle r={active ? 8 : 7} fill={color} stroke="var(--card)" strokeWidth={2} />
              <text y={31} textAnchor="middle" className="fill-foreground text-[20px] font-heading @[30rem]:text-[15px]">{name}</text>
              {sublabel && <text y={54} textAnchor="middle" className="fill-muted-foreground text-[16px] font-label @[30rem]:text-[12px]">{sublabel}</text>}
            </g>
          )
        })}

        {layerMode === 'infra' && point && (
          <g transform={`translate(${point.x} ${point.y})`} className="pointer-events-none" data-vehicle="" aria-hidden="true">
            <circle r={13} fill="var(--card)" stroke="var(--chart-blue)" strokeWidth={2} />
            <path d="M -7 4 V -4 H 2 V -1 H 5 L 7 2 V 4 Z M -5 0 H -1 M -3 -2 V 2" fill="none" stroke="var(--chart-blue)" strokeWidth={1.5} strokeLinejoin="round" />
            <circle cx={-4} cy={5} r={1.6} fill="var(--chart-blue)" />
            <circle cx={4} cy={5} r={1.6} fill="var(--chart-blue)" />
          </g>
        )}
      </svg>
    </div>
  )
}

function pointOnRoad([from, bend, to]: Point[], fraction: number): Point {
  const first = Math.hypot(bend.x - from.x, bend.y - from.y)
  const second = Math.hypot(to.x - bend.x, to.y - bend.y)
  const distance = Math.min(1, Math.max(0, fraction)) * (first + second)
  const [start, end, amount] = distance <= first
    ? [from, bend, first ? distance / first : 0] as const
    : [bend, to, second ? (distance - first) / second : 1] as const
  return { x: start.x + (end.x - start.x) * amount, y: start.y + (end.y - start.y) * amount }
}
