import { dengueApi } from '@/api/client'
import { Badge, alertVariant } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology } from '@/types/dengue'
import type { SimulationConfig, SimulationRun } from '@/types/simulation'
import { PlanningStageExplorer } from '@/views/PlanningCpmView'
import { AgentResults } from './AgentResults'
import { percent, readable } from './display'
import { policies } from './presets'
import { Readings, ResultTable } from './ResultTable'

const OBSERVED_STATE_LABELS = ['Risk', 'Breteau index', 'Hospital load', 'Kits', 'Rainfall', 'Uncertainty']
export type SimulationModule = 'search-csp' | 'planning' | 'uncertainty' | 'policy' | 'agents'

const PLANNING_ACTION_GUIDE = [
  ['Surveillance', '1 day · ₹1,500', 'Starts ward fever & mosquito tracking (unlocks inspection and lab testing).'],
  ['Public awareness', '1 day · ₹3,000', 'Runs community outreach to empty stagnant water containers.'],
  ['Field inspection', '1 day · 1 team · ₹4,500', 'Dispatches a team to locate larval breeding sites & check mosquito density.'],
  ['Laboratory testing', '1 day · 25 kits · ₹7,000', 'Runs diagnostic tests on suspected fever cases.'],
  ['Source reduction', '2 days · 1 team · ₹6,000', 'Clears and larvicides standing water & breeding containers.'],
  ['Chemical spraying', '1 day · 1 team · Dry only · ₹8,500', 'Fogs to reduce adult mosquitoes (skipped during rain).'],
  ['Hospital preparation', '1 day · 10 beds · ₹12,000', 'Mobilizes dengue surge beds and hospital triage.'],
  ['Follow-up assessment', '1 day · 1 team · ₹3,500', 'Re-checks the mosquito Breteau index after cleanup.'],
] as const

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

function SearchResults({ result, config, topology }: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
}) {
  const name = (id: string) => config.wards[id] ?? config.hospitals[id] ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name ?? id

  return (
    <div className="space-y-4">
      <h3 className="text-control font-emphasis font-heading">Resource allocation</h3>
      <p className="text-caption text-muted-foreground">
        Each cell shows assigned / target. Kit targets scale with each ward's population, alert level, and caseload. Surge beds are hospital beds reserved for a possible increase in admissions.
      </p>
      <div className="space-y-2">
        <div className="space-y-0.5 text-caption">
          <div className="font-heading font-emphasis text-foreground">Targets by alert level</div>
          <p className="text-muted-foreground">Patients are only referred to a hospital that has at least 5 free beds. Every ward always receives a minimum of 15 test kits.</p>
        </div>
        <ResultTable
          label="Targets by alert level"
          columns={['Alert level', 'Surge beds', 'Field teams & gear', 'Test kits']}
          rows={[
            { id: 'green', cells: [<Badge key="g" variant="green">GREEN</Badge>, '0', '0 field teams', '15 kits minimum (1 per 5,000 residents if larger)'] },
            { id: 'yellow', cells: [<Badge key="y" variant="yellow">YELLOW</Badge>, '5', '0 field teams', '1 kit per 2,000 residents (or 1.5 per case)'] },
            {
              id: 'orange-red',
              cells: [
                <span key="or" className="inline-flex flex-wrap gap-1"><Badge variant="orange">ORANGE</Badge><Badge variant="red">RED</Badge></span>,
                '15',
                '1 team, 1 vehicle, 1 sprayer',
                '1 kit per 1,000 residents (or 1.5 per case in a surge)',
              ],
            },
          ]}
        />
      </div>
      <ResultTable label="Resource allocation" columns={['Ward', 'Field teams', 'Test kits', 'Surge beds', 'Vehicles', 'Spraying units']}
        rows={Object.entries(result.allocations).map(([id, allocation]) => {
          const alert = result.wards[id]?.alert_level
          return {
            id,
            cells: [
              <span key="ward" className="inline-flex flex-wrap items-center gap-2">
                <span>{name(id)}</span>
                {alert && <Badge variant={alertVariant(alert)}>{alert}</Badge>}
              </span>,
              ...(['teams', 'kits', 'beds', 'vehicles', 'spraying_units'] as const).map((resource) => {
                const assigned = allocation[resource] ?? 0
                const required = result.allocation_requirements[id][resource]
                return <span key={resource} className="whitespace-nowrap">{assigned} / {required}
                  {required > assigned && <span className="block font-heading text-[var(--chart-red)]">{required - assigned} short</span>}
                </span>
              }),
            ],
          }
        })} />
      {result.csp_conflicts.length > 0 && (
        <div className="rounded-lg border border-border bg-muted/40 p-3 text-caption space-y-1.5">
          <div className="font-heading font-emphasis text-foreground">Why targets were missed</div>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {result.csp_conflicts.map((conflict, index) => <li key={index}>{conflict.replace(/\bZONE_[A-Z_]+\b/g, name)}</li>)}
          </ul>
        </div>
      )}
    </div>
  )
}

export function FieldDispatchPanel({ result, config, topology, ward, onSelectWard }: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
  ward: string
  onSelectWard: (zoneId: string) => void
}) {
  const name = (id: string) => config.wards[id] ?? config.hospitals[id] ?? topology.facilities.find((facility) => facility.facility_id === id)?.facility_name ?? id
  const dispatch = result.allocations[ward]
  const cluster = result.risk_clusters.find((group) => group.includes(ward))
  const sites = [...new Set(result.field_reports.filter((report) => report.ward === ward && !report.needs_verification)
    .flatMap((report) => report.breeding_sites))]

  return (
    <div className="space-y-3">
      <div className="space-y-2 border-b border-border pb-3">
        <h3 className="text-control font-emphasis font-heading">Field dispatch and mobility for {name(ward)}</h3>
        <div className="max-w-xs">
          <SelectField label="Selected ward" value={ward} onChange={(event) => onSelectWard(event.target.value)}>
            {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
          </SelectField>
        </div>
      </div>
      <dl className="space-y-2 text-caption">
        <div><dt className="font-heading">Field route</dt><dd>{dispatch?.field_path?.length
          ? `${dispatch.field_path.map(name).join(' → ')} · ${dispatch.field_travel_time_min} min` : 'No dispatch allocated'}</dd></div>
        <div><dt className="font-heading">Beds reserved</dt><dd>{Object.entries(dispatch?.hospital_beds ?? {}).map(([id, beds]) => `${name(id)} · ${beds}`).join(', ') || 'None'}</dd></div>
        <div><dt className="font-heading">High-risk cluster</dt><dd>{cluster?.map(name).join(', ') || 'None for this ward'}</dd></div>
        <div><dt className="font-heading">Possible commuter pathways</dt><dd>
          {result.commuter_pathways[ward]?.length ? <ol className="list-decimal space-y-1 pl-5">
            {result.commuter_pathways[ward].map((chain) => <li key={chain.join('/')}>{chain.map(name).join(' → ')}</li>)}
          </ol> : 'None above the movement threshold'}
        </dd></div>
        <div><dt className="font-heading">Reported breeding locations</dt><dd>{sites.map(readable).join(', ') || 'No reviewed locations'}</dd></div>
      </dl>
    </div>
  )
}

function RiskResults({ result, topology, ward, onSelectWard }: {
  result: SimulationRun
  topology: CityTopology
  ward: string
  onSelectWard?: (zoneId: string) => void
}) {
  const estimate = result.posteriors.find((row) => row.zone_id === ward)
  const snapshot = result.wards[ward]

  return (
    <div className="space-y-4">
      {onSelectWard && (
        <div className="max-w-xs">
          <SelectField label="Selected ward" value={ward} onChange={(event) => onSelectWard(event.target.value)}>
            {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
          </SelectField>
        </div>
      )}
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
        <div className="space-y-2">
          <div className="text-caption font-heading font-emphasis text-foreground">Bayesian risk probabilities</div>
          <div className="grid gap-3 sm:grid-cols-3">
            {([
              ['Low', estimate.P_Risk_Low, 'green', 'bg-emerald-500'],
              ['Moderate', estimate.P_Risk_Mod, 'yellow', 'bg-amber-500'],
              ['High', estimate.P_Risk_High, 'red', 'bg-rose-500'],
            ] as const).map(([label, value, badge, barColor]) => (
              <div key={label} className="rounded-lg border border-border bg-card p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={badge}>{label} risk</Badge>
                  <span className="text-lg font-semibold font-heading tabular-nums text-foreground">{percent(value)}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.round(value * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : <p className="text-control text-muted-foreground">No posterior estimate for this ward.</p>}
    </div>
  )
}

export function PlanningActionGuide() {
  return (
    <div className="space-y-3">
      <h3 className="text-control font-emphasis font-heading">What each planning action does</h3>
      <ResultTable
        label="Planning action guide"
        columns={['Action', 'Duration & resources', 'What it does']}
        rows={PLANNING_ACTION_GUIDE.map(([action, resources, summary]) => ({
          id: action,
          cells: [action, resources, summary],
        }))}
      />
    </div>
  )
}

export function SimulationResults({ result, config, topology, ward, onSelectWard, module, onToggleGemini, geminiBusy }: {
  result: SimulationRun
  config: SimulationConfig
  topology: CityTopology
  ward: string
  onSelectWard?: (zoneId: string) => void
  module: SimulationModule
  onToggleGemini?: (useGemini: boolean) => void
  geminiBusy?: boolean
}) {
  const recommendation = result.rl_recommendations[ward]
  const assessment = result.planning_monitor[ward]
  const deferred = result.planning_deferred.filter((action) => action.zone === ward)

  return (
    <div className="space-y-4">
        {module === 'search-csp' && <SearchResults result={result} config={config} topology={topology} />}
        {module === 'planning' && (
          <div className="space-y-4">
            <Readings values={[
              ['Citywide plan', `${result.project_duration_days} days`],
              ['Parallel stages', result.planning_stages_count],
              ['Critical-path tasks', result.critical_path.length],
            ]} />
            <PlanningStageExplorer stages={result.planning_stages} tasks={result.planning_tasks} topology={topology} />
            {assessment ? <section className="space-y-2" aria-label="Follow-up assessment">
              <h3 className="text-control font-heading">{assessment.status === 'target_met' ? 'Follow-up target met' : 'Follow-up below target'}</h3>
              <Readings values={[["Baseline index", assessment.baseline], ["Follow-up index", assessment.observed], ["Target index", assessment.target]]} />
            </section> : null}
            {deferred.length > 0 && (
              <section className="space-y-2" aria-label="Deferred interventions">
                <div>
                  <h3 className="text-control font-emphasis font-heading">Deferred interventions</h3>
                  <p className="text-caption text-muted-foreground">
                    Actions skipped because the ward's CSP allocation did not cover their required resources.
                  </p>
                </div>
                <ResultTable label="Deferred interventions" columns={['Action', 'Reason']}
                  rows={deferred.map(({ action, reason }) => ({ id: action, cells: [readable(action), reason] }))} />
              </section>
            )}
          </div>
        )}
        {module === 'uncertainty' && <RiskResults result={result} topology={topology} ward={ward} onSelectWard={onSelectWard} />}
        {module === 'policy' && (
          <div className="space-y-4">
            {onSelectWard && (
              <div className="max-w-xs">
                <SelectField label="Selected ward" value={ward} onChange={(event) => onSelectWard(event.target.value)}>
                  {topology.zones.map((zone) => <option key={zone.zone_id} value={zone.zone_id}>{zone.zone_name}</option>)}
                </SelectField>
              </div>
            )}
            {recommendation && (
              <>
                <Readings values={[
                  ['Policy', policies[result.policy]],
                  ['Action', readable(recommendation.action)],
                  ['Q-value', recommendation.policy_state === 'untrained_policy' ? 'Unavailable' : recommendation.q_value.toFixed(3)],
                ]} />
                {recommendation.policy_state === 'nearest_trained_state' && (
                  <p className="text-caption text-muted-foreground">
                    This exact combination of ward bins did not occur during simulated training, so the policy matched it to the closest trained state in the Q-table.
                  </p>
                )}
                {recommendation.policy_state === 'untrained_policy' && (
                  <p className="text-caption text-muted-foreground">The policy has no trained states. This is the fallback action.</p>
                )}
                <h3 className="text-control font-emphasis font-heading">Ward state bins</h3>
                <Readings values={OBSERVED_STATE_LABELS.map((label, index) => [label, recommendation.state[index]])} />
                <div className="space-y-2">
                  <div className="text-caption font-heading font-emphasis text-foreground">What the state bin numbers mean</div>
                  <ResultTable
                    label="Ward state bin guide"
                    columns={['Factor', '0', '1', '2']}
                    rows={[
                      { id: 'risk', cells: ['Risk', 'Low (< 35%)', 'Moderate (35–64%)', 'High (≥ 65%)'] },
                      { id: 'breteau', cells: ['Breteau index', 'Low (< 15)', 'Moderate (15–29)', 'High (≥ 30)'] },
                      { id: 'hospital', cells: ['Hospital load', 'Normal (< 60%)', 'Strained (60–84%)', 'Overloaded (≥ 85%)'] },
                      { id: 'kits', cells: ['Kits', 'Scarce (< 15)', 'Moderate (15–39)', 'Adequate (≥ 40)'] },
                      { id: 'rainfall', cells: ['Rainfall', 'Light (< 15 mm)', 'Moderate (15–39 mm)', 'Heavy (≥ 40 mm)'] },
                      { id: 'uncertainty', cells: ['Uncertainty', 'Low (< 30%)', 'Moderate (30–59%)', 'High (≥ 60%)'] },
                    ]}
                  />
                </div>
                <p className="text-caption text-muted-foreground">Last completed intervention: {recommendation.recent_intervention ? readable(recommendation.recent_intervention) : 'None recorded'}</p>
              </>
            )}
            <PolicyComparison />
          </div>
        )}
        {module === 'agents' && (
          <AgentResults
            result={result}
            config={config}
            topology={topology}
            ward={ward}
            onSelectWard={onSelectWard}
            onToggleGemini={onToggleGemini}
            geminiBusy={geminiBusy}
          />
        )}
    </div>
  )
}
