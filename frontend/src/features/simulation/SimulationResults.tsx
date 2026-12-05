import { dengueApi } from '@/api/client'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology } from '@/types/dengue'
import type { SimulationConfig, SimulationRun } from '@/types/simulation'
import { AgentResults } from './AgentResults'
import { percent, readable } from './display'
import { policies } from './presets'
import { Readings, ResultTable } from './ResultTable'

const OBSERVED_STATE_LABELS = ['Risk', 'Breteau index', 'Hospital load', 'Kits', 'Rainfall', 'Uncertainty']
export type SimulationModule = 'search-csp' | 'planning' | 'uncertainty' | 'policy' | 'agents'

function PolicyComparison() {
  const benchmark = useModuleResult(dengueApi.getPolicyBenchmark)
  return (
    <section className="space-y-2" aria-label="Policy benchmark">
      <h3 className="text-control font-emphasis font-heading">Policy benchmark</h3>
      {benchmark.data ? <ResultTable label="Policy comparison" columns={['Policy', 'Mean reward', 'Mean new infections', 'Mean action cost']}
        rows={benchmark.data.map((row) => ({ id: row.policy, cells: [row.policy, row.mean_reward, row.mean_new_infections, row.mean_action_cost] }))} />
        : benchmark.failed ? <Button size="sm" variant="outline" onClick={benchmark.retry}>Retry policy benchmark</Button>
        : <p role="status" className="text-caption text-muted-foreground">Evaluating policies on held-out simulation seeds…</p>}
    </section>
  )
}

function SearchResults({ result, config, topology, ward }: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
  ward: string
}) {
  const route = result.ward_routes[ward]
  const path = !route.error && (route.available_beds ?? 0) > 0 ? route.path : undefined
  const name = (id: string) => config.wards[id] ?? config.hospitals[id] ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name ?? id
  const dispatch = result.allocations[ward]
  const cluster = result.risk_clusters.find((group) => group.includes(ward))
  const sites = [...new Set(result.field_reports.filter((report) => report.ward === ward && !report.needs_verification)
    .flatMap((report) => report.breeding_sites))]

  return (
    <div className="space-y-4">
      <h3 className="text-control font-emphasis font-heading">Hospital route</h3>
      {path?.length ? (
        <>
          <Readings values={[
            ['Destination', name(route.assigned_hospital ?? path.at(-1) ?? '')],
            ['Travel time', `${route.travel_time_min} min`],
            ['Beds available', route.available_beds],
          ]} />
          <p className="text-caption text-muted-foreground">{path.map(name).join(' → ')}</p>
        </>
      ) : <p className="text-control text-muted-foreground">{route.error ?? 'No route to a hospital with free beds.'}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-control font-emphasis font-heading">Resource allocation</h3>
        <Badge variant={result.csp_is_relaxed ? 'orange' : 'green'}>
          {result.csp_is_relaxed ? 'Best-effort allocation' : 'Feasible'}
        </Badge>
      </div>
      {result.csp_conflicts.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-caption text-muted-foreground">
          {result.csp_conflicts.map((conflict, index) => <li key={index}>{conflict}</li>)}
        </ul>
      )}
      <ResultTable label="Resource allocation" columns={['Ward', 'Teams', 'Kits', 'Beds', 'Vehicles', 'Units']}
        rows={Object.entries(result.allocations).map(([id, allocation]) => ({
          id, cells: [name(id), allocation.teams, allocation.kits, allocation.beds, allocation.vehicles ?? '—', allocation.spraying_units ?? '—'],
        }))} />
      <details className="border-t border-border pt-2">
        <summary className="cursor-pointer text-control font-heading">Field dispatch and mobility</summary>
        <dl className="mt-2 space-y-2 text-caption">
          <div><dt className="font-heading">Field route</dt><dd>{dispatch?.field_path?.length
            ? `${dispatch.field_path.map(name).join(' → ')} · ${dispatch.field_travel_time_min} min` : 'No dispatch allocated'}</dd></div>
          <div><dt className="font-heading">Beds reserved</dt><dd>{Object.entries(dispatch?.hospital_beds ?? {}).map(([id, beds]) => `${name(id)} · ${beds}`).join(', ') || 'None'}</dd></div>
          <div><dt className="font-heading">High-risk cluster</dt><dd>{cluster?.map(name).join(', ') || 'None for this ward'}</dd></div>
          <div><dt className="font-heading">Possible commuter pathways</dt><dd>{(result.commuter_pathways[ward] ?? [])
            .map((chain) => chain.map(name).join(' → ')).join(' / ') || 'None above the movement threshold'}</dd></div>
          <div><dt className="font-heading">Reported breeding locations</dt><dd>{sites.map(readable).join(', ') || 'No reviewed locations'}</dd></div>
        </dl>
      </details>
    </div>
  )
}

function RiskResults({ result, ward }: { result: SimulationRun; ward: string }) {
  const estimate = result.posteriors.find((row) => row.zone_id === ward)
  const snapshot = result.wards[ward]

  return (
    <div className="space-y-4">
      <Readings values={[
        ['Alert', <Badge key="alert" variant={alertVariant(snapshot.alert_level)}>{snapshot.alert_level}</Badge>],
        ['Confidence', percent(snapshot.confidence_score)],
        ['Confirmed cases', snapshot.report_missing ? 'Report missing' : snapshot.confirmed_cases],
        ['Suspected cases', snapshot.suspected_cases ?? 'Not recorded'],
        ['Estimated cases', snapshot.report_missing ? '—' : snapshot.estimated_true_cases],
      ]} />
      {snapshot.underreporting_flag && <p className="text-control text-[var(--chart-red)]">Possible under-reporting</p>}
      {estimate && <details className="border-t border-border pt-2">
        <summary className="cursor-pointer text-control font-heading">Observed evidence</summary>
        <Readings values={Object.entries(estimate.evidence).map(([factor, state]) => [readable(factor), readable(state)])} />
      </details>}
      {estimate ? (
        <ResultTable label="Bayesian risk probabilities" columns={['Risk level', 'Probability']}
          rows={([
            ['Low', estimate.P_Risk_Low, 'accent-[var(--chart-green)]'],
            ['Moderate', estimate.P_Risk_Mod, 'accent-[var(--chart-amber)]'],
            ['High', estimate.P_Risk_High, 'accent-[var(--chart-red)]'],
          ] as const).map(([label, value, color]) => ({
            id: label,
            cells: [label, <div key={label} className="flex items-center gap-3">
              <progress value={value} max={1} aria-label={`${label} risk probability`} className={`h-2 min-w-12 flex-1 ${color}`} />
              <span>{percent(value)}</span>
            </div>],
          }))} />
      ) : <p className="text-control text-muted-foreground">No posterior estimate for this ward.</p>}
    </div>
  )
}

export function SimulationResults({ result, config, topology, ward, module }: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
  ward: string
  module: SimulationModule
}) {
  const plan = result.planning_tasks.filter((task) => task.zone === ward).sort((a, b) => a.ES - b.ES)
  const recommendation = result.rl_recommendations[ward]
  const assessment = result.planning_monitor[ward]
  const deferred = result.planning_deferred.filter((action) => action.zone === ward)

  return (
    <div className="space-y-4">
        {module === 'search-csp' && <SearchResults result={result} config={config} topology={topology} ward={ward} />}
        {module === 'planning' && (
          <div className="space-y-4">
            <Readings values={[
              ['Citywide plan', `${result.project_duration_days} days`],
              ['Parallel stages', result.planning_stages_count],
              ['Critical-path tasks', result.critical_path.length],
            ]} />
            <ResultTable label="Selected ward schedule" columns={['Action', 'Start day', 'Finish day', 'Slack', 'Critical']}
              rows={plan.map((task) => ({
                id: task.task_id,
                cells: [readable(task.action_type || task.task_id), task.ES, task.EF, `${task.slack} days`, task.is_critical ? 'Yes' : 'No'],
              }))} />
            {assessment ? <section className="space-y-2" aria-label="Follow-up assessment">
              <h3 className="text-control font-heading">{assessment.status === 'target_met' ? 'Follow-up target met' : 'Reinspection added to plan'}</h3>
              <Readings values={[["Baseline index", assessment.baseline], ["Follow-up index", assessment.observed], ["Target index", assessment.target]]} />
            </section> : <p className="text-caption text-muted-foreground">No follow-up measurement recorded.</p>}
            {deferred.length > 0 && <ResultTable label="Deferred interventions" columns={['Action', 'Reason']}
              rows={deferred.map(({ action, reason }) => ({ id: action, cells: [readable(action), reason] }))} />}
          </div>
        )}
        {module === 'uncertainty' && <RiskResults result={result} ward={ward} />}
        {module === 'policy' && (
          <div className="space-y-4">
            {recommendation && (
              <>
                <Readings values={[
                  ['Policy', policies[result.policy]],
                  ['Action', readable(recommendation.action)],
                  ['Q-value', recommendation.q_value.toFixed(3)],
                ]} />
                <h3 className="text-control font-emphasis font-heading">Ward state bins</h3>
                <Readings values={OBSERVED_STATE_LABELS.map((label, index) => [label, recommendation.state[index]])} />
                <p className="text-caption text-muted-foreground">Last completed intervention: {recommendation.recent_intervention ? readable(recommendation.recent_intervention) : 'None recorded'}</p>
              </>
            )}
            <PolicyComparison />
          </div>
        )}
        {module === 'agents' && <AgentResults result={result} config={config} ward={ward} />}
    </div>
  )
}
