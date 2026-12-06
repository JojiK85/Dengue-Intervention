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
import { SimulationResults, type SimulationModule } from '@/features/simulation/SimulationResults'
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

function CommandCenter({ topology, timeline }: { topology: CityTopology; timeline: DailySimulationState[] }) {
  const [selectedDay, setDay] = useState<number>()
  const [ward, setWard] = useState(topology.zones[0].zone_id)
  const [panel, setPanel] = useState<InspectorTab>('overview')
  const [layer, setLayer] = useState<CityMapLayer>('infra')
  const [showInputs, setShowInputs] = useState(false)
  const [appliedRun, setAppliedRun] = useState(true)
  const simulation = useIntegratedSimulation()
  const { config, completed } = simulation
  const defaultDay = timeline.find((entry) => entry.day === config.data?.defaults.day)
  const day = selectedDay ?? defaultDay?.day ?? timeline[0].day
  const custom = appliedRun && completed?.result.day === day ? completed.result : undefined
  const loadBaseline = useCallback((signal: AbortSignal) => custom
    ? Promise.resolve(custom)
    : dengueApi.runSimulation({ day }, signal), [custom, day])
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
        <div className="w-full sm:w-64">
          <SelectField label="Selected ward" value={ward} onChange={(event) => setWard(event.target.value)}>
            {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
          </SelectField>
        </div>
      </div>
      {panel === 'overview' ? (
        <CityRouteSimulation key={`${day}/${custom ? simulation.revision : result ? 'baseline' : 'timeline'}`}
          topology={topology} state={map} origin={ward} onSelectOrigin={setWard} layer={layer} onLayerChange={setLayer}
          inspector={snapshot && (
            <section aria-label="Ward and city totals" className="space-y-3 p-3 sm:p-4">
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
      ) : result && config.data ? (
        <>
          <Card><CardContent className="p-4 sm:p-5">
            <SimulationResults key={toolKey + panel} module={panel} topology={topology} config={config.data} result={result} ward={ward} />
          </CardContent></Card>
          {panel === 'search-csp' && (
            <ModuleExperiment key={toolKey + panel} label="Compare road search algorithms"
              description="Compare paths between two wards. Use Run scenario above to test different resource limits.">
              <SearchCspView topology={topology} origin={ward} day={day} />
            </ModuleExperiment>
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
