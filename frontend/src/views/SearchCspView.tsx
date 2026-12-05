import { SelectField } from '@/components/ui/select'
import { useCallback, useState } from 'react'
import { AlertCircle, CheckCircle2, Navigation, ShieldAlert } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { dengueApi } from '@/api/client'
import { SpatialCityMap } from '@/components/SpatialCityMap'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { useModuleResult } from '@/hooks/useModuleResult'
import './SearchCspView.css'
import type {
  AlertLevel,
  CityTopology,
} from '@/types/dengue'

interface SearchCspViewProps {
  topology: CityTopology
}

const ALERT_OPTIONS: AlertLevel[] = ['GREEN', 'YELLOW', 'ORANGE', 'RED']

export function SearchCspView({ topology }: SearchCspViewProps) {
  // Search Pathfinding State
  const [origin, setOrigin] = useState('ZONE_NORTH')
  const [destination, setDestination] = useState('HOSP_CIVIL_CENTRAL')
  const [saturatedHospitals, setSaturatedHospitals] = useState<string[]>([])

  // CSP Allocator State
  const [zoneRisks, setZoneRisks] = useState<Record<string, AlertLevel>>({
    ZONE_CENTRAL: 'YELLOW',
    ZONE_EAST: 'ORANGE',
    ZONE_NORTH: 'RED',
    ZONE_SLUM_LAKE: 'RED',
    ZONE_SOUTH: 'ORANGE',
    ZONE_WEST: 'GREEN',
  })
  const [teams, setTeams] = useState(5)
  const [kits, setKits] = useState(350)
  const [beds, setBeds] = useState(80)

  const requestSearch = useCallback((signal: AbortSignal) => dengueApi.compareSearch({
    origin,
    destination,
    saturated_hospitals: saturatedHospitals,
    min_beds_required: 2,
    day: 14,
  }, signal), [origin, destination, saturatedHospitals])
  const requestCsp = useCallback((signal: AbortSignal) => dengueApi.allocateCsp({
    zone_risks: zoneRisks,
    available_teams: teams,
    total_kits: kits,
    total_beds: beds,
  }, signal), [zoneRisks, teams, kits, beds])
  const search = useModuleResult(requestSearch)
  const allocation = useModuleResult(requestCsp)
  const { data: searchResult, loading: searchLoading } = search
  const cspResult = allocation.data
  const suggestedRoute = searchResult?.best_hospital_diversion
  const diversion = suggestedRoute && (suggestedRoute.available_beds ?? 0) >= 2 && suggestedRoute.path?.length
    ? suggestedRoute
    : null

  const toggleSaturated = (hid: string) => {
    setSaturatedHospitals((prev) =>
      prev.includes(hid) ? prev.filter((x) => x !== hid) : [...prev, hid],
    )
  }

  const cspChartData = topology.zones.map((z) => {
    const alloc = cspResult?.allocation[z.zone_id]
    return {
      zone: z.zone_id.replace('ZONE_', '').replace('SLUM_LAKE', 'LAKE').toLowerCase().replace(/^./, (letter) => letter.toUpperCase()),
      kits: alloc?.kits ?? null,
      beds: alloc?.beds ?? null,
    }
  })

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* Section 1: Spatial Graph Search & Ambulance Diversion */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Module 1A — Spatial Graph Search &amp; Hospital Diversion Lab
              </CardTitle>
              <CardDescription>
                Compare BFS, DFS, UCS, and A* (admissible Haversine heuristic) across G_infra
              </CardDescription>
            </div>
            <Button size="sm" onClick={search.retry} disabled={searchLoading}>
              <Navigation className="h-3.5 w-3.5" />
              Recompute Routes
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Controls */}
            <div className="space-y-3 lg:col-span-4">
              <div>
                <SelectField
                  label="Origin Ward"
                  value={origin}
                  onChange={(e) => setOrigin(e.target.value)}
                >
                  {topology.zones.map((z) => (
                    <option key={z.zone_id} value={z.zone_id}>
                      {z.zone_id} ({z.zone_name})
                    </option>
                  ))}
                </SelectField>
              </div>

              <div>
                <SelectField
                  label="Target Facility"
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                >
                  {topology.facilities.map((f) => (
                    <option key={f.facility_id} value={f.facility_id}>
                      {f.facility_id} ({f.facility_name})
                    </option>
                  ))}
                </SelectField>
              </div>

              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-2">
                <div className="text-xs font-semibold">Simulate Hospital Saturation (0 Free Beds)</div>
                {topology.facilities
                  .filter((f) => f.facility_type === 'hospital')
                  .map((h) => (
                    <div key={h.facility_id} className="flex items-center justify-between text-xs">
                      <span className="text-[11px]">{h.facility_id}</span>
                      <Switch
                        aria-label={`Saturate ${h.facility_id}`}
                        checked={saturatedHospitals.includes(h.facility_id)}
                        onCheckedChange={() => toggleSaturated(h.facility_id)}
                      />
                    </div>
                  ))}
              </div>

              {search.failed && <p role="alert" className="text-control text-[var(--chart-red)]">Route comparison failed. Select Recompute Routes to retry.</p>}
              {searchResult && !diversion && <p className="text-control text-muted-foreground">No route to a hospital with two available beds.</p>}
              {diversion && (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs dark:border-sky-900/60 dark:bg-sky-950/40">
                  <div className="font-semibold text-sky-900 dark:text-sky-200">
                    Optimal A* Capacity-Aware Diversion
                  </div>
                  <div className="mt-1 text-[11px]">
                    Assigned:{' '}
                    <strong>{diversion.assigned_hospital}</strong> (
                    {diversion.travel_time_min} min)
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Path: {diversion.path?.join(' → ')}
                  </div>
                </div>
              )}
              <section aria-label="Search benchmark chart" className="min-w-0 rounded-control border border-border p-3">
                <h3 className="text-control font-emphasis font-heading">Search benchmark</h3>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-blue)]" /> Nodes expanded</span>
                  <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-green)]" /> Travel time (min)</span>
                </div>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={searchResult?.comparisons ?? []}
                      margin={{ top: 6, right: 12, left: -12, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="algorithm" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                      <Tooltip
                        contentStyle={{
                          fontSize: 'var(--text-caption)',
                          borderRadius: 'var(--radius-field)',
                          backgroundColor: 'var(--card)',
                          borderColor: 'var(--border)',
                        }}
                      />
                      <Bar dataKey="nodes_expanded" name="Nodes Expanded" fill="var(--chart-blue)" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="cost" name="Travel Time (min)" fill="var(--chart-green)" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>
            </div>

            <div className="min-w-0 space-y-4 lg:col-span-8">
              <section className="overflow-hidden rounded-control border border-border" aria-label="Routes and allocations by ward">
                <h3 className="border-b border-border px-4 py-3 text-control font-heading">Routes and allocations</h3>
                <SpatialCityMap
                  topology={topology}
                  selectedZoneId={origin}
                  onSelectZone={setOrigin}
                  highlightedPath={diversion?.path}
                  hospitals={topology.facilities
                    .filter((facility) => saturatedHospitals.includes(facility.facility_id))
                    .map((facility) => ({
                      facility_id: facility.facility_id,
                      name: facility.facility_name,
                      total_beds: facility.total_beds,
                      available_beds: 0,
                    }))}
                  wardLabels={Object.fromEntries(Object.entries(cspResult?.allocation ?? {}).map(([id, allocation]) => [
                    id,
                    `${allocation.teams} ${allocation.teams === 1 ? 'team' : 'teams'} · ${allocation.kits} ${allocation.kits === 1 ? 'kit' : 'kits'}`,
                  ]))}
                />
              </section>
              <div className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Algorithm</th>
                      <th className="px-3 py-2">Path</th>
                      <th className="px-3 py-2 text-right">Time (min)</th>
                      <th className="px-3 py-2 text-right">Nodes Expanded</th>
                      <th className="px-3 py-2 text-right">Runtime (μs)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border text-[11px] tabular-nums">
                    {searchResult?.comparisons.map((row) => (
                      <tr key={row.algorithm} className="hover:bg-muted/30">
                        <td className="px-3 py-2 font-sans font-semibold">{row.algorithm}</td>
                        <td className="px-3 py-2">{row.path.join(' → ')}</td>
                        <td className="px-3 py-2 text-right">{row.cost.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right font-semibold">{row.nodes_expanded}</td>
                        <td className="px-3 py-2 text-right">{row.execution_time_us.toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: CSP Scarcity Resource Allocator */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Module 1B — Constraint Satisfaction Resource Allocator (AC-3 + MRV + LCV)
              </CardTitle>
              <CardDescription>
                Adjust municipal resource limits and ward risk tiers to trigger hard satisfaction or conflict relaxation
              </CardDescription>
            </div>
            {cspResult && (
              <Badge variant={cspResult.is_relaxed ? 'orange' : 'green'}>
                {cspResult.is_relaxed ? (
                  <ShieldAlert className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {cspResult.status}
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Resource allocation chart" className="min-w-0 rounded-control border border-border p-4">
              <h3 className="text-control font-emphasis font-heading">Resource allocation by ward</h3>
              {allocation.loading && <p role="status" className="text-caption text-muted-foreground">Calculating allocations…</p>}
              {allocation.failed && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <p role="alert" className="text-caption text-[var(--chart-red)]">Could not calculate allocations.</p>
                  <Button size="sm" variant="outline" onClick={allocation.retry}>Retry allocation</Button>
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted-foreground">
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-green)]" /> Diagnostic kits</span>
                <span className="inline-flex items-center gap-1.5"><span className="size-2 rounded-full bg-[var(--chart-cyan)]" /> Surge beds</span>
              </div>
              <div className="h-52 w-full sm:h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={cspChartData} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                    <XAxis dataKey="zone" tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                    <YAxis tick={{ fontSize: 10, fill: 'var(--muted-foreground)' }} />
                    <Tooltip
                      contentStyle={{
                        fontSize: 'var(--text-caption)',
                        borderRadius: 'var(--radius-field)',
                        backgroundColor: 'var(--card)',
                        borderColor: 'var(--border)',
                      }}
                    />
                    <Bar dataKey="kits" name="Diagnostic Kits" fill="var(--chart-green)" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="beds" name="Surge Beds" fill="var(--chart-cyan)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
            <section aria-label="Resource limits" className="flex flex-col justify-between gap-3 rounded-control border border-border bg-muted/30 p-4">
              <h3 className="text-control font-emphasis font-heading">Resource limits</h3>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">Available Field Teams</span>
                  <span className="tabular-nums font-semibold">{teams} squads</span>
                </div>
                <Slider thumbLabel="Field teams" value={[teams]} min={0} max={10} step={1} onValueChange={([v]) => setTeams(v)} />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">Diagnostic Kits Inventory</span>
                  <span className="tabular-nums font-semibold">{kits} kits</span>
                </div>
                <Slider thumbLabel="Diagnostic kits" value={[kits]} min={0} max={600} step={10} onValueChange={([v]) => setKits(v)} />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="font-medium">Available Surge Beds</span>
                  <span className="tabular-nums font-semibold">{beds} beds</span>
                </div>
                <Slider thumbLabel="Surge beds" value={[beds]} min={0} max={160} step={5} onValueChange={([v]) => setBeds(v)} />
              </div>
            </section>
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-2">
            <section aria-label="Ward risk levels" className="space-y-3 rounded-control border border-border p-4">
              <h3 className="text-control font-emphasis font-heading">Ward risk levels</h3>
              {topology.zones.map((z) => (
                <div key={z.zone_id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                  <span className="text-caption">{z.zone_name}</span>
                  <div role="group" aria-label={z.zone_name + ' risk level'} className="flex flex-wrap gap-1">
                    {ALERT_OPTIONS.map((opt) => (
                      <Button
                        key={opt}
                        size="sm"
                        className="csp-risk-option min-h-9 px-2 font-heading"
                        variant="outline"
                        data-risk={opt.toLowerCase()}
                        aria-pressed={zoneRisks[z.zone_id] === opt}
                        onClick={() => setZoneRisks((prev) => ({ ...prev, [z.zone_id]: opt }))}
                      >
                        {opt[0] + opt.slice(1).toLowerCase()}
                      </Button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
            <div className="min-w-0 space-y-3">
              {cspResult && cspResult.conflicts.length > 0 && (
                <div className="rounded-lg border border-orange-200 bg-orange-50/80 p-3 text-xs text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/40 dark:text-orange-200">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertCircle className="h-4 w-4" />
                    ConflictExplainer Diagnosis (Relaxed Priority Allocation Active)
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px]">
                    {cspResult.conflicts.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="overflow-x-auto rounded-lg border border-border">
                <table aria-label="Resource allocation details" className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-muted/50 text-[11px] uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Ward</th>
                      <th className="px-3 py-2">Alert</th>
                      <th className="px-3 py-2 text-right">Teams</th>
                      <th className="px-3 py-2 text-right">Kits</th>
                      <th className="px-3 py-2 text-right">Surge Beds</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {topology.zones.map((z) => {
                      const alloc = cspResult?.allocation[z.zone_id]
                      return (
                        <tr key={z.zone_id} className="hover:bg-muted/30">
                          <td className="px-3 py-2 text-[11px] font-medium">{z.zone_id}</td>
                          <td className="px-3 py-2">
                            <Badge variant={alertVariant(zoneRisks[z.zone_id])}>
                              {zoneRisks[z.zone_id]}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{alloc?.teams ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{alloc?.kits ?? '—'}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{alloc?.beds ?? '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
