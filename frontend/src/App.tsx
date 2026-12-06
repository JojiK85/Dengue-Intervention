import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Activity, ArrowLeftRight, Bot, BrainCircuit, CalendarClock, House, Moon, RefreshCw, Route, Sun, TrendingUp } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { CityRouteSimulation } from '@/components/CityRouteSimulation'
import { DailyReport } from '@/components/DailyReport'
import type { CityMapLayer } from '@/components/SpatialCityMap'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DashboardContainer, DashboardNav, type DashboardNavItem } from '@/components/ui/dashboard-layout'
import { SelectField } from '@/components/ui/select'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { Readings } from '@/features/simulation/ResultTable'
import { FieldDispatchPanel, PlanningActionGuide, SimulationResults, type SimulationModule } from '@/features/simulation/SimulationResults'
import { useIntegratedSimulation } from '@/hooks/useIntegratedSimulation'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology, DailySimulationState } from '@/types/dengue'
import type { ScenarioInput } from '@/types/simulation'
import { PlanningCpmView } from '@/views/PlanningCpmView'
import { ScenariosView } from '@/views/ScenariosView'
import { SearchCspView } from '@/views/SearchCspView'
import { SimulationLabView } from '@/views/SimulationLabView'
import { UncertaintyView } from '@/views/UncertaintyView'

type InspectorTab = 'overview' | SimulationModule

const PANELS: DashboardNavItem<InspectorTab>[] = [
  { id: 'overview', label: 'Overview', subtitle: 'Inspect ward alerts, facilities and connections.', icon: House },
  { id: 'search-csp', label: 'Search & CSP', subtitle: 'Find field routes and distribute available teams, kits, and beds across wards.', icon: Route },
  { id: 'planning', label: 'Planning', subtitle: 'See which actions can run in parallel, which need earlier work, and what was deferred.', icon: CalendarClock },
  { id: 'uncertainty', label: 'Bayes Net', subtitle: 'Combine ward observations into risk probabilities and flag possible under-reporting.', icon: BrainCircuit },
  { id: 'policy', label: 'Learning Policy', subtitle: 'Use a trained policy to suggest a feasible intervention and compare policies on simulated runs.', icon: TrendingUp },
  { id: 'agents', label: 'Field Agents', subtitle: 'Review field evidence, specialist recommendations, and draft advisories for human review.', icon: Bot },
]

function ModuleExperiment({ label, description, children }: { label: string; description: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <details className="rounded-control border border-border bg-card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer px-4 py-3 text-control font-heading">{label}</summary>
      {open && (
        <div className="space-y-3 border-t border-border px-4 py-3">
          <p className="text-caption text-muted-foreground">{description}</p>
          {children}
        </div>
      )}
    </details>
  )
}

function DaySlider({ day, lastDay, onSelect }: { day: number; lastDay: number; onSelect: (day: number) => void }) {
  const [preview, setPreview] = useState(day)
  const [committedDay, setCommittedDay] = useState(day)
  if (committedDay !== day) {
    setCommittedDay(day)
    setPreview(day)
  }
  return (
    <div className="col-span-2 min-w-0 sm:w-44">
      <p className="flex justify-between gap-2 text-caption font-heading text-muted-foreground">
        <span>Timeline</span><span className="whitespace-nowrap tabular-nums">Day {preview} of {lastDay}</span>
      </p>
      <Slider thumbLabel="Simulation day" min={1} max={lastDay} value={[preview]}
        onValueChange={([value]) => setPreview(value)} onValueCommit={([value]) => onSelect(value)} />
    </div>
  )
}

function initialPanelFromHash(): InspectorTab {
  const hash = window.location.hash.replace(/^#/, '') as InspectorTab
  return PANELS.some((item) => item.id === hash) ? hash : 'overview'
}

function initialDayFromStorage(lastDay: number): number | undefined {
  try {
    const saved = Number(window.localStorage.getItem('dengue_selected_day'))
    return Number.isInteger(saved) && saved >= 1 && saved <= lastDay ? saved : undefined
  } catch {
    return undefined
  }
}

function CommandCenter({ topology, timeline }: { topology: CityTopology; timeline: DailySimulationState[] }) {
  const [selectedDay, setSelectedDay] = useState<number | undefined>(() => initialDayFromStorage(timeline.length))
  const setDay = useCallback((nextDay: number) => {
    setSelectedDay(nextDay)
    try {
      window.localStorage.setItem('dengue_selected_day', String(nextDay))
    } catch {
      // ignore storage errors
    }
  }, [])
  const [ward, setWard] = useState(topology.zones[0].zone_id)
  const [selectedFacilityId, setSelectedFacilityId] = useState<string | undefined>()
  const [panel, setPanelState] = useState<InspectorTab>(initialPanelFromHash)
  const setPanel = useCallback((next: InspectorTab) => {
    setPanelState(next)
    const targetUrl = next === 'overview'
      ? `${window.location.pathname}${window.location.search}`
      : `#${next}`
    window.history.replaceState(null, '', targetUrl)
  }, [])
  const [layer, setLayer] = useState<CityMapLayer>('infra')
  const [showInputs, setShowInputs] = useState(false)
  const [appliedRun, setAppliedRun] = useState(true)
  const [geminiMode, setGeminiMode] = useState<boolean | undefined>()
  const simulation = useIntegratedSimulation()
  const { config, completed } = simulation
  const defaultDay = timeline.find((entry) => entry.day === config.data?.defaults.day)
  const day = selectedDay ?? defaultDay?.day ?? timeline[0].day
  useEffect(() => {
    setSelectedFacilityId(undefined)
  }, [ward, day, panel])
  const custom = appliedRun && completed?.result.day === day ? completed.result : undefined
  const loadBaseline = useCallback((signal: AbortSignal) => custom
    ? Promise.resolve(custom)
    : dengueApi.runSimulation({ day, ...(geminiMode !== undefined ? { use_gemini: geminiMode } : {}) }, signal), [custom, day, geminiMode])
  const baseline = useModuleResult(loadBaseline)
  const result = custom ?? baseline.data
  const savedDay = timeline.find((entry) => entry.day === day) ?? timeline[0]
  const map = result ? {
    ...savedDay, day: result.day, zones: result.wards, sitrep: result.sitrep,
    weather_mode: result.weather_mode,
    city_summary: result.city_summary, hospitals: result.hospitals,
    routing_actions: Object.values(result.ward_routes),
  } : savedDay
  const wardName = topology.zones.find((zone) => zone.zone_id === ward)?.zone_name ?? ward
  const snapshot = map.zones[ward]
  const missingReports = Object.values(map.zones).filter((zone) => zone.report_missing).length
  const selectedFacility = selectedFacilityId ? topology.facilities.find((f) => f.facility_id === selectedFacilityId) : undefined
  const facilityHospital = selectedFacility ? map.hospitals.find((h) => h.facility_id === selectedFacility.facility_id) : undefined
  const sumAlloc = (key: 'kits' | 'teams' | 'beds' | 'spraying_units') =>
    Object.values(result?.allocations ?? {}).reduce((acc, item) => acc + (item[key] ?? 0), 0)
  const sumReq = (key: 'kits' | 'teams' | 'beds' | 'spraying_units') =>
    Object.values(result?.allocation_requirements ?? {}).reduce((acc, item) => acc + (item[key] ?? 0), 0)
  const totalFacilityKits = topology.facilities.reduce((acc, f) => acc + f.diagnostic_kits, 0)
  const totalFacilityTeams = topology.facilities.reduce((acc, f) => acc + f.inspection_teams, 0)
  const totalFacilitySprayers = topology.facilities.reduce((acc, f) => acc + f.spraying_units, 0)
  const routedWards = selectedFacility
    ? map.routing_actions
      .filter((r) => r.assigned_hospital === selectedFacility.facility_id)
      .map((r) => topology.zones.find((z) => z.zone_id === r.origin_zone)?.zone_name ?? r.origin_zone)
    : []
  const reservedByWard = selectedFacility
    ? Object.entries(result?.allocations ?? {})
      .map(([zid, alloc]) => ({
        name: topology.zones.find((z) => z.zone_id === zid)?.zone_name ?? zid,
        beds: alloc.hospital_beds?.[selectedFacility.facility_id] ?? 0,
      }))
      .filter((entry) => entry.beds > 0)
    : []
  const toolKey = `${day}/${ward}/${custom ? simulation.revision : result ? 'baseline' : 'timeline'}`

  async function runScenario(input: ScenarioInput) {
    if (await simulation.run(input)) {
      setAppliedRun(true)
      setDay(input.day)
      setWard(input.ward)
      setShowInputs(false)
    }
  }

  const activePanel = PANELS.find(({ id }) => id === panel)!

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-page-title font-emphasis font-heading tracking-tight">City Command</h1>
          <p className="mt-1 text-caption text-muted-foreground">Synthetic urban municipality · Dengue surveillance</p>
        </div>
        <div className="grid w-full grid-cols-2 items-end gap-2 sm:flex sm:w-auto sm:gap-3">
          <DaySlider day={day} lastDay={timeline.at(-1)?.day ?? day} onSelect={setDay} />
          <DailyReport state={map} topology={topology} isOverride={Boolean(custom)} />
          <Button aria-expanded={showInputs} aria-controls="scenario-inputs" onClick={() => setShowInputs((open) => !open)}>
            {showInputs ? 'Hide scenario inputs' : 'Run scenario'}
          </Button>
        </div>
      </div>
      <section id="scenario-inputs" hidden={!showInputs} aria-label="Scenario simulation">
        {showInputs && <SimulationLabView key={day + '/' + ward} simulation={simulation} day={day} ward={ward}
          onRun={(input) => void runScenario(input)} />}
      </section>
      {custom && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-accent px-3 py-1.5">
          <p className="text-caption font-heading">Scenario applied · Day {day} · {config.data?.wards[custom.selected_ward] ?? custom.selected_ward}</p>
          <Button size="sm" variant="outline" onClick={() => setAppliedRun(false)}>Restore baseline</Button>
        </div>
      )}
      <DashboardNav items={PANELS} active={panel} label="Dashboard modules" onSelect={setPanel} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-panel-title font-emphasis font-heading">{activePanel.label}</h2>
          <p className="text-caption text-muted-foreground">{activePanel.subtitle}</p>
        </div>
      </div>
      {panel === 'overview' ? (
        <div className="space-y-gutter">
          <Card aria-label="Module workflow">
            <CardContent className="p-3 sm:p-4">
              <div className="mb-2 text-caption font-heading text-muted-foreground">System workflow</div>
              <div className="flex flex-wrap items-center gap-2 text-caption">
                {([
                  ['uncertainty', '1. Bayes Net', 'Risk & confidence'],
                  ['search-csp', '2. Search & CSP', 'Routes & resources'],
                  ['planning', '3. Planning', 'CPM schedule'],
                  ['policy', '4. RL Policy', 'Best ward action'],
                  ['agents', '5. Field Agents', 'Reconcile & advise'],
                ] as const).map(([tabId, title, desc], idx) => (
                  <div key={tabId} className="flex items-center gap-2">
                    {idx > 0 && <span aria-hidden="true" className="text-muted-foreground">→</span>}
                    <button
                      type="button"
                      onClick={() => setPanel(tabId)}
                      className="rounded-control border border-border bg-muted/30 px-2.5 py-1.5 text-left transition-colors hover:bg-accent"
                    >
                      <span className="font-heading font-emphasis text-foreground">{title}</span>
                      <span className="ml-1.5 text-muted-foreground">({desc})</span>
                    </button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
          <CityRouteSimulation key={`${day}/${custom ? simulation.revision : result ? 'baseline' : 'timeline'}`}
          topology={topology} state={map} origin={ward}
          onSelectOrigin={(nextWard) => {
            setSelectedFacilityId(undefined)
            setWard(nextWard)
          }}
          layer={layer} onLayerChange={setLayer}
          selectedFacilityId={selectedFacilityId}
          onSelectFacility={(id) => setSelectedFacilityId((prev) => (prev === id ? undefined : id))}
          facilityDetails={selectedFacility && (
            <section aria-label="Facility details" className="space-y-3">
              <SelectField
                label="Inspect ward or facility"
                value={selectedFacility.facility_id}
                onChange={(event) => {
                  const next = event.target.value
                  if (topology.facilities.some((f) => f.facility_id === next)) {
                    setSelectedFacilityId(next)
                  } else {
                    setSelectedFacilityId(undefined)
                    setWard(next)
                  }
                }}
              >
                <optgroup label="Wards">
                  {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
                </optgroup>
                <optgroup label="Hospitals & Facilities">
                  {topology.facilities.map((facility) => <option key={facility.facility_id} value={facility.facility_id}>{facility.facility_name}</option>)}
                </optgroup>
              </SelectField>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-control font-emphasis font-heading">{selectedFacility.facility_name}</h3>
                  <p className="text-caption text-muted-foreground">
                    {selectedFacility.facility_type === 'hospital' ? 'Hospital' : selectedFacility.facility_type === 'depot' ? 'Vector Control Depot' : 'PCR Testing Lab'}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => setSelectedFacilityId(undefined)}>Back to ward</Button>
              </div>
              {selectedFacility.facility_type === 'hospital' && (() => {
                const initialFree = facilityHospital?.initial_available_beds ?? selectedFacility.available_beds
                const alreadyOccupied = Math.max(0, selectedFacility.total_beds - initialFree)
                const freeAfterCsp = facilityHospital?.available_beds ?? selectedFacility.available_beds
                const reserved = facilityHospital?.csp_reserved_beds ?? 0
                return (
                  <>
                    <Readings values={[
                      ['Already occupied', `${alreadyOccupied} / ${selectedFacility.total_beds}`],
                      ['CSP reserved', reserved],
                      ['Free (after CSP)', `${freeAfterCsp} / ${selectedFacility.total_beds}`],
                      ['Kits in stock', selectedFacility.diagnostic_kits],
                    ]} />
                    <p className="text-caption text-muted-foreground">
                      Reserved by ward: {reservedByWard.length
                        ? reservedByWard.map((entry) => `${entry.name} (${entry.beds})`).join(', ')
                        : 'None'}
                    </p>
                    <p className="text-caption text-muted-foreground">
                      Routed wards: {routedWards.length ? routedWards.join(', ') : 'None'}
                    </p>
                  </>
                )
              })()}
              {selectedFacility.facility_type === 'depot' && (
                <>
                  <Readings values={[
                    ['Depot kits', selectedFacility.diagnostic_kits],
                    ['Teams', selectedFacility.inspection_teams],
                    ['Sprayers', selectedFacility.spraying_units],
                  ]} />
                  {result && (
                    <div className="space-y-1.5 rounded-control bg-muted/40 p-3 text-caption">
                      <div className="font-heading text-foreground">Citywide CSP (Allocated / Required · Remaining)</div>
                      <p>Kits: <strong>{sumAlloc('kits')}</strong> / {sumReq('kits')} · <strong>{Math.max(0, totalFacilityKits - sumAlloc('kits'))}</strong> left of {totalFacilityKits}</p>
                      <p>Teams: <strong>{sumAlloc('teams')}</strong> / {sumReq('teams')} · <strong>{Math.max(0, totalFacilityTeams - sumAlloc('teams'))}</strong> left of {totalFacilityTeams}</p>
                      <p>Sprayers: <strong>{sumAlloc('spraying_units')}</strong> / {sumReq('spraying_units')} · <strong>{Math.max(0, totalFacilitySprayers - sumAlloc('spraying_units'))}</strong> left of {totalFacilitySprayers}</p>
                      <p>Surge beds: <strong>{sumAlloc('beds')}</strong> / {sumReq('beds')}</p>
                    </div>
                  )}
                </>
              )}
              {selectedFacility.facility_type === 'testing_lab' && (
                <Readings values={[
                  ['Kits in stock', selectedFacility.diagnostic_kits],
                  ...(result ? [
                    ['Kits allocated', `${sumAlloc('kits')} / ${sumReq('kits')}`] as [string, string | number],
                    ['City kits left', Math.max(0, totalFacilityKits - sumAlloc('kits'))] as [string, string | number],
                  ] : []),
                ]} />
              )}
            </section>
          )}
          inspector={snapshot && (
            <section aria-label="Ward and city totals" className="space-y-3 p-3 sm:p-4">
                  <SelectField
                    label="Inspect ward or facility"
                    value={ward}
                    onChange={(event) => {
                      const next = event.target.value
                      if (topology.facilities.some((f) => f.facility_id === next)) {
                        setSelectedFacilityId(next)
                      } else {
                        setSelectedFacilityId(undefined)
                        setWard(next)
                      }
                    }}
                  >
                    <optgroup label="Wards">
                      {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
                    </optgroup>
                    <optgroup label="Hospitals & Facilities">
                      {topology.facilities.map((facility) => <option key={facility.facility_id} value={facility.facility_id}>{facility.facility_name}</option>)}
                    </optgroup>
                  </SelectField>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-panel-title font-emphasis font-heading">{wardName}</h2>
                    <Badge variant={alertVariant(snapshot.alert_level)}>{snapshot.alert_level}</Badge>
                  </div>
                  <Readings values={[
                    ['Confirmed', snapshot.report_missing ? 'Missing' : snapshot.confirmed_cases],
                    ['Estimated', snapshot.report_missing ? '—' : snapshot.estimated_true_cases],
                    ['Confidence', new Intl.NumberFormat(undefined, { style: 'percent' }).format(snapshot.confidence_score)],
                  ]} />
                  {snapshot.underreporting_flag && <p className="text-caption text-muted-foreground">Possible under-reporting</p>}
                  <h3 className="text-control font-emphasis font-heading">Citywide</h3>
                  <Readings values={[
                    ['Reported', map.city_summary.total_confirmed_cases], ['Estimated', map.city_summary.total_estimated_true_cases],
                    ['High-risk wards', map.city_summary.high_risk_zones.length],
                  ]} />
                  {missingReports > 0 && <p className="text-caption text-muted-foreground">
                    Case totals exclude {missingReports} {missingReports === 1 ? 'ward with a missing report' : 'wards with missing reports'}.
                  </p>}
            </section>
          )} />
        </div>
      ) : result && config.data ? (
        <>
          {panel === 'planning' && (
            <Card>
              <CardContent className="p-4 sm:p-5">
                <PlanningActionGuide />
              </CardContent>
            </Card>
          )}
          <Card><CardContent className="p-4 sm:p-5">
            <SimulationResults
              key={toolKey + panel}
              module={panel}
              topology={topology}
              config={config.data}
              result={result}
              ward={ward}
              onSelectWard={setWard}
              onToggleGemini={(useGemini) => {
                if (custom && completed) {
                  void simulation.run({ ...completed.input, day, ward, use_gemini: useGemini })
                } else {
                  setGeminiMode(useGemini)
                }
              }}
              geminiBusy={custom ? simulation.busy : baseline.loading}
            />
          </CardContent></Card>
          {panel === 'search-csp' && (
            <>
              <Card>
                <CardContent className="p-4 sm:p-5">
                  <FieldDispatchPanel result={result} config={config.data} topology={topology} ward={ward} onSelectWard={setWard} />
                </CardContent>
              </Card>
              <Card>
                <CardContent className="space-y-3 p-4 sm:p-5">
                  <div>
                    <h3 className="text-control font-emphasis font-heading">Compare road search algorithms</h3>
                    <p className="text-caption text-muted-foreground">Compare paths between two wards. Use Run scenario above to test different resource limits.</p>
                  </div>
                  <SearchCspView topology={topology} origin={ward} onSelectOrigin={setWard} day={day} />
                </CardContent>
              </Card>
            </>
          )}
          {panel === 'planning' && (
            <ModuleExperiment key={toolKey + panel} label="Test a planning disruption"
              description="Preview how a disruption changes an example schedule. The current run stays on screen above.">
              <PlanningCpmView topology={topology} ward={ward} initialWeather={result.ward_weather[ward]} />
            </ModuleExperiment>
          )}
          {panel === 'uncertainty' && (
            <ModuleExperiment key={toolKey + panel} label="Test different ward observations"
              description="Change the evidence below to see how the risk probabilities respond.">
              <UncertaintyView topology={topology} snapshots={map.zones} initialWard={ward} limits={config.data.limits}
                posteriors={result.posteriors} />
            </ModuleExperiment>
          )}
        </>
      ) : baseline.failed || config.failed ? (
        <Card><CardContent className="space-y-3 p-4">
          <p role="alert" className="text-control">Could not load the model results for this day.</p>
          <Button variant="outline" size="sm" onClick={() => { baseline.retry(); if (config.failed) config.retry() }}>Retry results</Button>
        </CardContent></Card>
      ) : <p role="status" className="text-control text-muted-foreground">Loading model results for day {day}…</p>}
    </div>
  )
}

export function App() {
  const [darkMode, setDarkMode] = useState(false)
  const [compare, setCompare] = useState(false)
  const [refresh, setRefresh] = useState(false)
  const bootstrap = useModuleResult(useCallback(async () => {
    const [topology, timeline] = await Promise.all([dengueApi.getTopology(), dengueApi.getTimeline(refresh)])
    return { topology, days: timeline.days }
  }, [refresh]))

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
  }, [darkMode])

  return (
    <>
      <a href="#dashboard-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:rounded-field focus:bg-card focus:p-3">Skip to dashboard</a>
      <header className="border-b border-border bg-card">
        <DashboardContainer className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 py-3 sm:grid-cols-[1fr_auto_1fr]">
          <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-control bg-secondary"><Activity aria-hidden="true" className="size-5 text-accent-foreground" /></span>
            <p className="text-control font-heading">Municipal Dengue Operations</p>
          </div>
          <nav aria-label="Workspace" className="col-span-2 col-start-1 row-start-2 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
            <Button size="sm" variant={compare ? 'ghost' : 'secondary'} aria-current={!compare ? 'page' : undefined} onClick={() => setCompare(false)}>Command Center</Button>
            <Button size="sm" variant={compare ? 'secondary' : 'ghost'} aria-current={compare ? 'page' : undefined} onClick={() => setCompare(true)}>
              <ArrowLeftRight aria-hidden="true" className="size-4" /> Compare Scenarios
            </Button>
          </nav>
          <div className="col-start-2 row-start-1 flex items-center gap-1.5 justify-self-end sm:col-start-3">
            <Sun aria-hidden="true" className="hidden size-4 text-muted-foreground sm:block" />
            <Switch aria-label="Dark mode" checked={darkMode} onCheckedChange={setDarkMode} />
            <Moon aria-hidden="true" className="hidden size-4 text-muted-foreground sm:block" />
            <Button variant="ghost" size="icon" title="Refresh timeline" aria-label="Refresh timeline" disabled={bootstrap.loading}
              onClick={() => refresh ? bootstrap.retry() : setRefresh(true)}><RefreshCw aria-hidden="true" className="size-4" /></Button>
          </div>
        </DashboardContainer>
      </header>
      <DashboardContainer className="py-4 sm:py-5">
        <main id="dashboard-main" tabIndex={-1} className="min-w-0">
          {bootstrap.data?.days.length ? (
            <>
              <div hidden={compare}><CommandCenter topology={bootstrap.data.topology} timeline={bootstrap.data.days} /></div>
              {compare && <div className="space-y-4"><h1 className="text-page-title font-emphasis font-heading">Compare Scenarios</h1><ScenariosView /></div>}
            </>
          ) : (
            <Card><CardContent className="space-y-3 p-5">
              {bootstrap.loading ? <p role="status">Loading the city timeline…</p> : <>
                <p role="alert">Could not load the city timeline. Check that the dashboard server is running.</p>
                <Button size="sm" onClick={bootstrap.retry}>Retry connection</Button>
              </>}
            </CardContent></Card>
          )}
        </main>
      </DashboardContainer>
    </>
  )
}

export default App
