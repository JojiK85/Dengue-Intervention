import { useId, useMemo } from 'react'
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
  selectedFacilityId?: string
  onSelectFacility?: (facilityId: string) => void
  highlightedPath?: string[]
  previousPath?: string[]
  vehicleProgress?: number
  highlightedZones?: string[]
  wardLabels?: Record<string, string>
  layerMode?: CityMapLayer
}

const WIDTH = 760
const HEIGHT = 450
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

  // Reserve both ward dot centers and their below-node label centers (y + 38)
  const avoidZones = zones.flatMap((zone) => {
    const pt = coords[zone.zone_id]
    return [pt, { x: pt.x, y: pt.y + 38 }]
  })
  const placed: Point[] = [...avoidZones]
  const labelSide: Record<string, 'left' | 'right'> = {}

  for (const facility of facilities) {
    const pt = coords[facility.facility_id]
    const candidates = [
      pt,
      ...[-1, 1].flatMap((dir) => [
        { x: pt.x + dir * 64, y: pt.y - 36 },
        { x: pt.x + dir * 72, y: pt.y },
        { x: pt.x + dir * 64, y: pt.y + 36 },
        { x: pt.x + dir * 48, y: pt.y - 54 },
        { x: pt.x + dir * 48, y: pt.y + 54 },
      ]),
    ]
    const visible = candidates.filter(({ x, y }) => x >= 72 && x <= WIDTH - 96 && y >= 26 && y <= HEIGHT - 28)
    const clearance = (point: Point) => Math.min(...placed.map((other) => Math.hypot(point.x - other.x, point.y - other.y)))
    const position = visible.find((point) => clearance(point) >= 64)
      ?? [...visible].sort((a, b) => clearance(b) - clearance(a))[0]
      ?? pt
    coords[facility.facility_id] = position
    placed.push(position)

    // Pick left vs right text side with maximum clearance from wards & ward labels
    const leftAnchor = { x: position.x - 52, y: position.y }
    const rightAnchor = { x: position.x + 52, y: position.y }
    const leftClear = leftAnchor.x < 12 ? -1 : Math.min(...avoidZones.map((other) => Math.hypot(leftAnchor.x - other.x, leftAnchor.y - other.y)))
    const rightClear = rightAnchor.x > WIDTH - 12 ? -1 : Math.min(...avoidZones.map((other) => Math.hypot(rightAnchor.x - other.x, rightAnchor.y - other.y)))
    labelSide[facility.facility_id] = leftClear > rightClear ? 'left' : 'right'
  }

  return { coords, labelSide }
}

const roadKey = (from: string, to: string) => [from, to].sort().join('/')
const linePoints = (points: Point[]) => points.map(({ x, y }) => `${x},${y}`).join(' ')
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })
const shortLabel = (name: string) => name.split(' ')[0]

export function SpatialCityMap({
  topology,
  zones,
  hospitals,
  selectedZoneId,
  onSelectZone,
  selectedFacilityId,
  onSelectFacility,
  highlightedPath = [],
  previousPath = [],
  vehicleProgress,
  highlightedZones = [],
  wardLabels,
  layerMode = 'infra',
}: SpatialCityMapProps) {
  const markerId = useId()
  const { coords, labelSide } = useMemo(() => projectCity(topology), [topology])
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
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="block h-auto w-full select-none font-sans"
        aria-label={layerMode === 'mobility' ? 'Municipal commuter flow network' : 'Municipal city road network'}>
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
          {layerMode === 'infra' && (
            <>
              {roads.map((road) => (
                <polyline key={road.key} points={linePoints(road.points)} stroke="var(--city-map-road-edge)" strokeWidth={10} />
              ))}
              {roads.map((road) => (
                <polyline key={road.key} points={linePoints(road.points)} stroke="var(--city-map-road)" strokeWidth={7} />
              ))}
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
          .filter((edge) => edge.probability > 0 && edge.source === selectedZoneId)
          .map((edge) => {
            const from = coords[edge.source]
            const to = coords[edge.target]
            if (!from || !to) return null
            const cx = (from.x + to.x) / 2 - (to.y - from.y) * 0.15
            const cy = (from.y + to.y) / 2 + (to.x - from.x) * 0.15
            const tipDistance = Math.min(18, Math.hypot(cx - to.x, cy - to.y) / 2)
            const tipOffset = tipDistance / (Math.hypot(cx - to.x, cy - to.y) || 1)
            const tip = { x: to.x + (cx - to.x) * tipOffset, y: to.y + (cy - to.y) * tipOffset }
            return (
              <path key={`${edge.source}-${edge.target}`} d={`M ${from.x} ${from.y} Q ${cx} ${cy} ${tip.x} ${tip.y}`}
                fill="none" stroke="var(--chart-blue)" strokeWidth={1 + edge.probability * 6} opacity={0.85}
                data-flow-from={edge.source} strokeDasharray="5 4" markerEnd={`url(#${markerId})`}>
                <title>{`${topology.zones.find((zone) => zone.zone_id === edge.source)?.zone_name ?? edge.source} to ${topology.zones.find((zone) => zone.zone_id === edge.target)?.zone_name ?? edge.target} · ${percent.format(edge.probability)}`}</title>
              </path>
            )
          })}

        {layerMode === 'infra' && topology.facilities.map((facility) => {
          const pt = coords[facility.facility_id]
          const hospital = facility.facility_type === 'hospital'
          const available = hospitals?.find((item) => item.facility_id === facility.facility_id)?.available_beds ?? facility.available_beds
          const full = hospital && available <= 0
          const destination = layerMode === 'infra' && highlightedPath.at(-1) === facility.facility_id
          const facilityActive = selectedFacilityId === facility.facility_id
          const label = hospital
            ? `${shortLabel(facility.facility_name)} hosp.`
            : facility.facility_type === 'depot' ? 'Depot' : 'PCR lab'
          const labelOnLeft = labelSide[facility.facility_id] === 'left'
          const color = full ? 'var(--chart-red)' : (destination || facilityActive) ? 'var(--chart-blue)' : 'var(--chart-neutral)'
          return (
            <g
              key={facility.facility_id}
              transform={`translate(${pt.x} ${pt.y})`}
              role={onSelectFacility ? 'button' : undefined}
              tabIndex={onSelectFacility ? 0 : undefined}
              aria-label={`${facility.facility_name}${hospital ? `, ${available} free beds` : ''}`}
              aria-pressed={onSelectFacility ? facilityActive : undefined}
              onClick={onSelectFacility ? () => onSelectFacility(facility.facility_id) : undefined}
              onKeyDown={onSelectFacility ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectFacility(facility.facility_id)
                }
              } : undefined}
              className={cn(onSelectFacility && 'cursor-pointer')}
            >
              <title>{facility.facility_name}{hospital ? ` · ${available} free beds` : ''}</title>
              {facilityActive && <rect x={-17} y={-17} width={34} height={34} rx={8} fill="none" stroke="var(--chart-blue)" strokeWidth={2} strokeDasharray="3 2" />}
              <rect x={-13} y={-13} width={26} height={26} rx={6} fill="var(--card)" stroke={color} strokeWidth={destination || facilityActive ? 3 : 1.75} />
              {hospital ? (
                <path d="M -5 0 H 5 M 0 -5 V 5" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
              ) : facility.facility_type === 'depot' ? (
                <path d="M -6 -3 L 0 -7 L 6 -3 V 5 H -6 Z M -3 5 V 1 H 3 V 5" fill="none" stroke={color} strokeWidth={1.5} />
              ) : (
                <path d="M -2 -6 H 2 M -2 -6 V -2 L -5 5 H 5 L 2 -2 V -6 M -3 1 H 3" fill="none" stroke={color} strokeWidth={1.5} />
              )}
              <text x={labelOnLeft ? -18 : 18} y={4} textAnchor={labelOnLeft ? 'end' : 'start'}
                paintOrder="stroke" stroke="var(--city-map-land)" strokeWidth={4} strokeLinejoin="round"
                className="fill-foreground text-[18px] font-heading @[30rem]:text-[13px]">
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
          const name = shortLabel(zone.zone_name)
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
              className={cn('city-map-ward', onSelectZone && 'cursor-pointer')}>
              <title>{zone.zone_name}{snap?.underreporting_flag ? ' · Suspected under-reporting' : ''}</title>
              <circle r={26} fill="transparent" />
              {active && <circle r={14} fill="var(--card)" stroke="var(--chart-blue)" strokeWidth={2} />}
              <circle r={active ? 8 : 7} fill={color} stroke="var(--card)" strokeWidth={2} />
              <text y={30} textAnchor="middle" paintOrder="stroke" stroke="var(--city-map-land)" strokeWidth={4} strokeLinejoin="round"
                className="fill-foreground text-[22px] font-heading @[30rem]:text-[15px]">{name}</text>
              {sublabel && <text y={50} textAnchor="middle" paintOrder="stroke" stroke="var(--city-map-land)" strokeWidth={4} strokeLinejoin="round"
                className="fill-muted-foreground text-[17px] font-label @[30rem]:text-[12px]">{sublabel}</text>}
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
