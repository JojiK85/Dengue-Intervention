import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BedDouble,
  CloudRain,
  Pause,
  Play,
  RotateCcw,
  Users,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { dengueApi } from '@/api/client'
import { CityRouteSimulation } from '@/components/CityRouteSimulation'
import { DailyReport } from '@/components/DailyReport'
import type { CityMapLayer } from '@/components/SpatialCityMap'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { MetricCard } from '@/components/ui/metric-card'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import type { CityTopology, DailySimulationState } from '@/types/dengue'

interface OverviewViewProps {
  topology: CityTopology
  timeline: DailySimulationState[]
  selectedDay: number
  onSelectDay: (day: number) => void
  onNavigateTab: (tab: string) => void
}

export function OverviewView({
  topology,
  timeline,
  selectedDay,
  onSelectDay,
  onNavigateTab,
}: OverviewViewProps) {
  const [selectedZoneId, setSelectedZoneId] = useState<string>('ZONE_NORTH')
  const [layerMode, setLayerMode] = useState<CityMapLayer>('infra')
  const [isPlaying, setIsPlaying] = useState(false)

  const [whatIfResult, setWhatIfResult] = useState<DailySimulationState | null>(null)
  const [simLoading, setSimLoading] = useState(false)
  const [simulationError, setSimulationError] = useState('')
  const [overrideRain, setOverrideRain] = useState<number>(85)
  const [overrideTeams, setOverrideTeams] = useState<number>(5)
  const [overrideKits, setOverrideKits] = useState<number>(350)
  const [overrideBeds, setOverrideBeds] = useState<number>(80)
  const [saturateCentralHosp, setSaturateCentralHosp] = useState<boolean>(false)

  const baselineState = timeline[selectedDay - 1] ?? timeline[0]
  const activeOverride = whatIfResult?.day === selectedDay ? whatIfResult : null
  const activeState = activeOverride ?? baselineState

  // Clear what-if override when user scrubs to another day
  useEffect(() => {
    setWhatIfResult(null)
  }, [selectedDay])

  // Playback timer
  useEffect(() => {
    if (!isPlaying) return
    const timer = window.setInterval(() => {
      onSelectDay(selectedDay >= 30 ? 1 : selectedDay + 1)
    }, 900)
    return () => window.clearInterval(timer)
  }, [isPlaying, selectedDay, onSelectDay])

  const trendData = useMemo(
    () =>
      timeline.map((d) => ({
        day: `D${d.day}`,
        reported: d.city_summary.total_confirmed_cases,
        estimated: d.city_summary.total_estimated_true_cases,
        rain: Number(
          (
            Object.values(d.zones).reduce((acc, z) => acc + z.rainfall_mm, 0) /
            Math.max(1, Object.keys(d.zones).length)
          ).toFixed(1),
        ),
      })),
    [timeline],
  )

  const selectedZone = activeState?.zones[selectedZoneId]
  const selectedDemographic = topology.zones.find((z) => z.zone_id === selectedZoneId)
  const selectedRoute = activeState?.routing_actions.find((r) => r.origin_zone === selectedZoneId)

  const applyWhatIf = async () => {
    setIsPlaying(false)
    setSimLoading(true)
    setSimulationError('')
    try {
      const res = await dengueApi.simulateDay({
        day: selectedDay,
        rainfall_mm: overrideRain,
        teams: overrideTeams,
        kits: overrideKits,
        beds: overrideBeds,
        saturated_hospitals: saturateCentralHosp ? ['HOSP_CIVIL_CENTRAL'] : [],
      })
      setWhatIfResult(res)
    } catch {
      setSimulationError('Could not run the simulation. Try again.')
    } finally {
      setSimLoading(false)
    }
  }

  if (!activeState) return null

  return (
    <div className="space-y-gutter animate-panel-enter">
      {/* Longitudinal 30-Day Simulation Control Bar */}
      <Card aria-label="Day and simulation settings">
        <CardContent className="p-4 sm:p-5">
          <div className="grid items-center gap-3 min-[420px]:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[auto_minmax(12rem,1fr)_auto]">
            <div className="flex flex-wrap items-center gap-3 min-[420px]:col-span-2 lg:col-span-1">
              <Button
                variant="outline"
                size="icon"
                disabled={simLoading}
                onClick={() => setIsPlaying((p) => !p)}
                title={isPlaying ? 'Pause simulation playback' : 'Play 30-day cycle'}
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </Button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold tabular-nums">
                    Simulation Day {String(activeState.day).padStart(2, '0')} / 30
                  </span>
                  <Badge
                    variant={
                      activeState.weather_regime === 'Monsoon Surge'
                        ? 'orange'
                        : activeState.weather_regime === 'Heatwave'
                          ? 'yellow'
                          : 'secondary'
                    }
                  >
                    <CloudRain className="h-3 w-3" />
                    {activeState.weather_regime}
                  </Badge>
                  {activeOverride && <Badge variant="secondary">Custom simulation</Badge>}
                </div>
                <p className="mt-0.5 text-caption text-muted-foreground">30-day municipal simulation</p>
              </div>
            </div>

            <div className="flex min-w-0 items-center gap-3">
              <span className="text-[11px] text-muted-foreground">D01</span>
              <Slider
                thumbLabel="Simulation day"
                disabled={simLoading}
                value={[selectedDay]}
                min={1}
                max={30}
                step={1}
                onValueChange={([val]) => {
                  setIsPlaying(false)
                  onSelectDay(val)
                }}
              />
              <span className="text-[11px] text-muted-foreground">D30</span>
            </div>

            <div>
              <DailyReport
                state={activeState}
                topology={topology}
                isOverride={Boolean(activeOverride)}
                onOpen={() => setIsPlaying(false)}
              />
            </div>
          </div>

          <section aria-labelledby="simulation-settings" className="mt-4 space-y-3 border-t border-border pt-4">
            <h2 id="simulation-settings" className="text-control font-emphasis font-heading">Simulation settings</h2>
            <div className="grid gap-x-5 gap-y-3 min-[380px]:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Rainfall</span>
                  <span className="tabular-nums font-semibold">{overrideRain} mm</span>
                </div>
                <Slider
                  thumbLabel="Rainfall override"
                  value={[overrideRain]}
                  min={0}
                  max={140}
                  step={5}
                  onValueChange={([v]) => setOverrideRain(v)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Field Teams</span>
                  <span className="tabular-nums font-semibold">{overrideTeams} squads</span>
                </div>
                <Slider
                  thumbLabel="Field teams"
                  value={[overrideTeams]}
                  min={0}
                  max={10}
                  step={1}
                  onValueChange={([v]) => setOverrideTeams(v)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Diagnostic Kits</span>
                  <span className="tabular-nums font-semibold">{overrideKits} kits</span>
                </div>
                <Slider
                  thumbLabel="Diagnostic kits"
                  value={[overrideKits]}
                  min={0}
                  max={600}
                  step={10}
                  onValueChange={([v]) => setOverrideKits(v)}
                />
              </div>
              <div className="space-y-2">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">Surge Beds</span>
                  <span className="tabular-nums font-semibold">{overrideBeds} beds</span>
                </div>
                <Slider
                  thumbLabel="Surge beds"
                  value={[overrideBeds]}
                  min={0}
                  max={160}
                  step={5}
                  onValueChange={([v]) => setOverrideBeds(v)}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-control font-label">
                <Switch checked={saturateCentralHosp} onCheckedChange={setSaturateCentralHosp} />
                Simulate full Central Hospital
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {activeOverride && (
                  <Button variant="ghost" disabled={simLoading} onClick={() => setWhatIfResult(null)}>
                    <RotateCcw aria-hidden="true" className="size-4" /> Reset to baseline
                  </Button>
                )}
                <Button onClick={() => void applyWhatIf()} disabled={simLoading}>
                  {simLoading ? 'Running simulation…' : 'Run simulation'}
                </Button>
              </div>
            </div>
            {simulationError && <p role="alert" className="text-caption text-[var(--chart-red)]">{simulationError}</p>}
          </section>
        </CardContent>
      </Card>

      <CityRouteSimulation
        key={[activeState.day, selectedZoneId, ...activeState.hospitals.map((hospital) => hospital.available_beds)].join('/')}
        topology={topology}
        state={activeState}
        origin={selectedZoneId}
        onSelectOrigin={setSelectedZoneId}
        layer={layerMode}
        onLayerChange={setLayerMode}
      />

      <section aria-labelledby="city-indicators" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <h2 id="city-indicators" className="sr-only">City indicators</h2>
        <MetricCard
          tone="ice"
          icon={Activity}
          label="Estimated cases"
          value={activeState.city_summary.total_estimated_true_cases}
          detail={`${activeState.city_summary.total_confirmed_cases} confirmed cases`}
        />
        <MetricCard
          tone="coral"
          icon={AlertTriangle}
          label="High-risk wards"
          value={activeState.city_summary.high_risk_zones.length}
          detail={activeState.city_summary.underreporting_zones.length
            ? 'Suspected under-reporting: ' + activeState.city_summary.underreporting_zones
                .map((zone) => zone.replace('ZONE_', ''))
                .join(', ')
            : 'No under-reporting hotspots'}
        />
        <MetricCard
          tone="aqua"
          icon={Users}
          label="Diagnostic kits"
          value={activeState.city_summary.total_diagnostic_kits_remaining}
          detail={activeState.csp.is_relaxed
            ? `${activeState.csp.status} · ${activeState.csp.conflicts.length} conflicts relaxed`
            : 'Ward demand constraints met'}
        />
        <MetricCard
          tone="lime"
          icon={BedDouble}
          label="Intervention duration"
          value={activeState.planning.project_duration_days + ' days'}
          detail={`${activeState.planning.stages_count} parallel stages · ${activeState.city_summary.total_beds_occupied} beds occupied`}
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-12">
        <Card className="flex flex-col justify-between xl:col-span-5">
          <div>
            <CardHeader className="border-b border-border pb-3">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base">
                    {selectedDemographic?.zone_name ?? selectedZoneId}
                  </CardTitle>
                  <CardDescription className="text-[11px]">
                    {selectedZoneId} · Pop {selectedDemographic?.population.toLocaleString()} ·{' '}
                    {selectedDemographic?.vulnerability_tier} Vuln
                  </CardDescription>
                </div>
                {selectedZone && (
                  <Badge variant={alertVariant(selectedZone.alert_level)}>
                    {selectedZone.alert_level}
                  </Badge>
                )}
              </div>
            </CardHeader>

            {selectedZone && (
              <CardContent className="space-y-3 pt-4">
                {selectedZone.underreporting_flag && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200">
                    <strong>Silent Transmission Alert:</strong> Low clinical reporting (
                    {Math.round((selectedDemographic?.clinic_access_ratio ?? 0.4) * 100)}% clinic
                    access) masks high larval risk.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                    <div className="text-muted-foreground">Posterior P(High Risk)</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {(selectedZone.risk_score * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                    <div className="text-muted-foreground">Entropy Confidence</div>
                    <div className="mt-0.5 text-base font-bold tabular-nums">
                      {(selectedZone.confidence_score * 100).toFixed(1)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                    <div className="text-muted-foreground">Confirmed / Est. True</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      {selectedZone.confirmed_cases} / {selectedZone.estimated_true_cases}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-muted/30 p-2.5">
                    <div className="text-muted-foreground">Breteau Index &amp; Rain</div>
                    <div className="mt-0.5 text-sm font-semibold tabular-nums">
                      BI {selectedZone.breteau_index} · {selectedZone.rainfall_mm}mm
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
                  <div className="font-semibold text-foreground">Assigned CSP Resources</div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Field Squads Dispatched</span>
                    <span className="tabular-nums font-semibold text-foreground">
                      {selectedZone.teams_active} squad(s)
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Diagnostic Kits Allocated</span>
                    <span className="tabular-nums font-semibold text-foreground">
                      {selectedZone.kits_remaining} kits
                    </span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Local Surge Beds</span>
                    <span className="tabular-nums font-semibold text-foreground">
                      {selectedZone.beds_occupied} / {selectedZone.beds_capacity} occupied
                    </span>
                  </div>
                </div>

                {selectedRoute && !selectedRoute.error && (
                  <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs dark:border-sky-900/60 dark:bg-sky-950/40">
                    <div className="font-semibold text-sky-900 dark:text-sky-200">
                      Day simulation route
                    </div>
                    <div className="mt-1 text-[11px] text-sky-800 dark:text-sky-300">
                      {selectedRoute.path?.join(' → ')}
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {selectedRoute.travel_time_min} min transit · {selectedRoute.available_beds}{' '}
                      beds free
                    </div>
                  </div>
                )}
              </CardContent>
            )}
          </div>

          <div className="flex flex-wrap gap-2 border-t border-border p-3">
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => onNavigateTab('search-csp')}
            >
              Inspect Routing &amp; CSP
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="flex-1"
              onClick={() => onNavigateTab('uncertainty')}
            >
              Bayes Net Lab
            </Button>
          </div>
        </Card>
        <Card className="xl:col-span-7">
          <CardHeader>
            <CardTitle>30-Day Municipal Epidemiological Curve</CardTitle>
            <CardDescription>
              Reported clinical counts vs. Bayesian estimated true infections across all 6 wards
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full overflow-x-clip">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="trueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-red)" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="var(--chart-red)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="repFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--chart-blue)" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="var(--chart-blue)" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="day" tick={{ fontSize: 10 }} interval={2} />
                  <YAxis tick={{ fontSize: 10 }} />
                  <Tooltip
                    contentStyle={{
                      fontSize: 'var(--text-caption)',
                      borderRadius: 'var(--radius-field)',
                      backgroundColor: 'var(--card)',
                      borderColor: 'var(--border)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="estimated"
                    name="Estimated True Cases"
                    stroke="var(--chart-red)"
                    strokeWidth={2}
                    fill="url(#trueFill)"
                  />
                  <Area
                    type="monotone"
                    dataKey="reported"
                    name="Reported Cases"
                    stroke="var(--chart-blue)"
                    strokeWidth={2}
                    fill="url(#repFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

      </div>
    </div>
  )
}
