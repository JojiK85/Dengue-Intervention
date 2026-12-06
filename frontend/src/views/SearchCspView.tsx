import { useCallback, useState } from 'react'
import { dengueApi } from '@/api/client'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select'
import { ResultTable } from '@/features/simulation/ResultTable'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology } from '@/types/dengue'

export function SearchCspView({ topology, origin, day }: { topology: CityTopology; origin: string; day: number }) {
  const destinations = topology.zones.filter((zone) => zone.zone_id !== origin)
  const [destination, setDestination] = useState(destinations[0]?.zone_id)
  const load = useCallback((signal: AbortSignal) => destination
    ? dengueApi.compareSearch({ origin, destination, day, include_hospital_diversion: false }, signal)
    : Promise.resolve(null), [origin, destination, day])
  const comparison = useModuleResult(load)
  const name = (id: string) => topology.zones.find((zone) => zone.zone_id === id)?.zone_name
    ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name ?? id

  if (!destinations.length) return <p className="text-control">A second ward is needed to compare road searches.</p>

  return (
    <div className="space-y-3">
      <p className="text-control text-muted-foreground">Compare searches from {name(origin)}. BFS searches by number of links, while UCS and A* optimize travel time.</p>
      <div className="max-w-sm">
        <SelectField label="Destination ward" value={destination} onChange={(event) => setDestination(event.target.value)}>
          {destinations.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
        </SelectField>
      </div>
      {comparison.loading && <p role="status" className="text-caption">Comparing road searches…</p>}
      {comparison.failed && <Button size="sm" variant="outline" onClick={comparison.retry}>Retry road search</Button>}
      {comparison.data && (
        <ResultTable label="Road search results" columns={['Method', 'Path', 'Travel time (min)', 'Nodes explored']}
          rows={comparison.data.comparisons.map((row) => ({
            id: row.algorithm,
            cells: [row.algorithm, row.path.map(name).join(' → ') || 'No route',
              row.cost?.toFixed(2) ?? 'Unavailable', row.nodes_expanded],
          }))} />
      )}
    </div>
  )
}
