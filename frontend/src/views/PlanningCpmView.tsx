import { useCallback, useState } from 'react'
import { dengueApi } from '@/api/client'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/select'
import { readable } from '@/features/simulation/display'
import { ResultTable } from '@/features/simulation/ResultTable'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology, CpmTask, PlanningStage, ReplanTrace } from '@/types/dengue'

interface PlanningCpmViewProps {
  topology: CityTopology
  ward: string
  initialWeather: 'Clear' | 'Rain'
}

const disruptions = [
  ['heavy_rainfall', 'Heavy rainfall'],
  ['surge', 'Sudden rise in case reports'],
  ['team_unavailable', 'Field team unavailable'],
  ['weak_efficacy', 'Follow-up target missed'],
]

export function PlanningStageExplorer({ stages, tasks, topology, trace }: {
  stages: PlanningStage[]
  tasks: CpmTask[]
  topology: CityTopology
  trace?: ReplanTrace | null
}) {
  const [selectedStage, setSelectedStage] = useState<number>()
  const choices = trace
    ? trace.final_execution_trace.map(({ stage_id, executed_actions, deferred_actions }) => ({
      id: stage_id, actions: executed_actions, deferred: deferred_actions ?? [],
    }))
    : stages.map(({ stage_id, actions }) => ({ id: stage_id, actions, deferred: [] }))
  const stage = choices.find(({ id }) => id === selectedStage) ?? choices[0]
  if (!stage) return <p className="text-control text-muted-foreground">No stages are available for this plan.</p>

  const wardName = (id: string) => topology.zones.find(({ zone_id }) => zone_id === id)?.zone_name ?? id
  const actionName = (name: string, zone: string) => readable(name.endsWith('_' + zone) ? name.slice(0, -zone.length - 1) : name)
  const rows = [...stage.actions, ...stage.deferred]
  const totals = stage.actions.reduce((total, action) => ({
    teams: total.teams + action.required_teams,
    kits: total.kits + action.required_kits,
    beds: total.beds + action.required_beds,
    cost: total.cost + action.cost_inr,
  }), { teams: 0, kits: 0, beds: 0, cost: 0 })

  return (
    <section className="space-y-3" aria-label={trace ? 'Replanned intervention stages' : 'Intervention stages'}>
      <ol className="flex flex-wrap gap-2" aria-label="Intervention stages">
        {choices.map(({ id }) => (
          <li key={id}>
            <Button size="sm" variant={stage.id === id ? 'secondary' : 'outline'}
              aria-current={stage.id === id ? 'step' : undefined} onClick={() => setSelectedStage(id)}>
              Stage {id}
            </Button>
          </li>
        ))}
      </ol>
      <div aria-live="polite" className="space-y-2">
        <h3 className="text-control font-heading">Stage {stage.id} {trace ? 'simulation' : 'actions'}</h3>
        <p className="text-caption text-muted-foreground">
          {stage.actions.length} {stage.actions.length === 1 ? 'action' : 'actions'} · {totals.teams} teams · {totals.kits} kits · {totals.beds} beds · ₹{totals.cost.toLocaleString()}
        </p>
        {stage.deferred.length > 0 && (
          <p className="text-caption">Deferred for unmet prerequisites: {stage.deferred.map(({ name, zone }) =>
            actionName(name, zone) + ' in ' + wardName(zone)).join(', ')}.</p>
        )}
        <ResultTable label={'Stage ' + stage.id + ' action list'} columns={['Action', 'Ward', 'Timing']}
          rows={rows.map((action) => {
            const task = trace ? undefined : tasks.find(({ task_id }) => task_id.endsWith('_' + action.name))
            return {
              id: action.name,
              cells: [actionName(action.name, action.zone), wardName(action.zone), 'status' in action && action.status === 'DEFERRED'
                ? 'Deferred'
                : task ? 'Day ' + task.ES + ' to ' + task.EF : action.duration_days + (action.duration_days === 1 ? ' day' : ' days')],
            }
          })} />
      </div>
    </section>
  )
}

export function PlanningCpmView({ topology, ward, initialWeather }: PlanningCpmViewProps) {
  const [selectedZones, setSelectedZones] = useState([ward])
  const [weather, setWeather] = useState<'Clear' | 'Rain'>(initialWeather)
  const [disruptionType, setDisruptionType] = useState(disruptions[0][0])
  const [disruptionStage, setDisruptionStage] = useState<number>()
  const [disruptionZone, setDisruptionZone] = useState(ward)
  const [applied, setApplied] = useState<Parameters<typeof dengueApi.runPlanningReplan>[0]>()

  const baseline = useModuleResult(useCallback((signal: AbortSignal) => dengueApi.runPlanningReplan({
    target_zones: selectedZones, weather,
  }, signal), [selectedZones, weather]))
  const preview = useModuleResult(useCallback((signal: AbortSignal) => applied
    ? dengueApi.runPlanningReplan(applied, signal) : Promise.resolve(null), [applied]))
  const initial = baseline.data
  const targetWard = selectedZones.includes(disruptionZone) ? disruptionZone : selectedZones[0]
  const eventStage = initial?.initial_stages.find(({ stage_id }) => stage_id === disruptionStage) ?? initial?.initial_stages[0]
  const trace = preview.data?.replan_trace

  function changeTargets(id: string) {
    if (selectedZones.length === 1 && selectedZones.includes(id)) return
    setSelectedZones((current) => current.includes(id) ? current.filter((zone) => zone !== id) : [...current, id])
    setApplied(undefined)
  }

  return (
    <div className="space-y-4">
      <p className="text-caption text-muted-foreground">Build a separate planning example, then apply a disruption to see how its stages change.</p>
      <fieldset className="space-y-2">
        <legend className="text-caption font-heading">Target wards</legend>
        <div className="flex flex-wrap gap-2">
          {topology.zones.map(({ zone_id, zone_name }) => (
            <Button key={zone_id} size="sm" variant={selectedZones.includes(zone_id) ? 'secondary' : 'outline'}
              aria-pressed={selectedZones.includes(zone_id)}
              onClick={() => changeTargets(zone_id)}>{zone_name}</Button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <SelectField label="Starting weather" value={weather} onChange={(event) => {
          setWeather(event.target.value === 'Rain' ? 'Rain' : 'Clear')
          setApplied(undefined)
        }}>
          <option>Clear</option>
          <option>Rain</option>
        </SelectField>
        <SelectField label="Disruption" value={disruptionType} onChange={(event) => setDisruptionType(event.target.value)}>
          {disruptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </SelectField>
        <SelectField label="Affected ward" value={targetWard} onChange={(event) => setDisruptionZone(event.target.value)}>
          {topology.zones.filter(({ zone_id }) => selectedZones.includes(zone_id)).map(({ zone_id, zone_name }) => (
            <option key={zone_id} value={zone_id}>{zone_name}</option>
          ))}
        </SelectField>
        <SelectField label="Apply at stage" value={eventStage?.stage_id ?? ''} disabled={!eventStage}
          onChange={(event) => setDisruptionStage(Number(event.target.value))}>
          {!eventStage && <option value="">No stages available</option>}
          {initial?.initial_stages.map(({ stage_id }) => <option key={stage_id} value={stage_id}>Stage {stage_id}</option>)}
        </SelectField>
      </div>
      {baseline.loading && <p role="status" className="text-caption">Calculating the initial schedule…</p>}
      {baseline.failed && <div role="alert" className="space-y-2">
        <p>The initial schedule could not be loaded.</p>
        <Button size="sm" variant="outline" onClick={baseline.retry}>Retry schedule</Button>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!eventStage || Boolean(applied && preview.loading)} onClick={() => {
          if (eventStage) setApplied({
            target_zones: selectedZones, weather, disruption_type: disruptionType,
            disruption_stage_id: eventStage.stage_id, disruption_zone: targetWard,
          })
        }}>{applied && preview.loading ? 'Testing disruption…' : 'Test disruption'}</Button>
        {applied && <Button size="sm" variant="outline" onClick={() => setApplied(undefined)}>Show initial schedule</Button>}
      </div>
      {preview.failed && <p role="alert" className="text-control">The disruption preview could not be loaded. Try testing it again.</p>}
      {initial && (
        <>
          <h3 className="text-control font-heading">{trace ? 'After the disruption' : 'Initial schedule'}</h3>
          {trace?.replanning_events.map((event) => (
            <p key={event.stage_id} className="text-caption">Stage {event.stage_id}. {event.remedial_action}</p>
          ))}
          <PlanningStageExplorer key={trace ? 'replanned' : 'initial'} stages={initial.initial_stages} tasks={initial.cpm_tasks}
            topology={topology} trace={trace} />
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer text-control font-heading">Initial critical path</summary>
            <p className="mt-2 text-caption text-muted-foreground">
              {initial.project_duration_days} days · {initial.critical_path.length} critical tasks
            </p>
            <div className="mt-2 space-y-2">
              {initial.cpm_tasks.map((task) => (
                <div key={task.task_id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 text-caption">
                  <span>{readable(task.action_type)} · {topology.zones.find(({ zone_id }) => zone_id === task.zone)?.zone_name ?? task.zone}</span>
                  <div className="relative h-2 rounded bg-muted" aria-hidden="true">
                    <div className={'absolute h-full rounded ' + (task.is_critical ? 'bg-rose-600' : 'bg-sky-600')}
                      style={{ left: task.ES / Math.max(1, initial.project_duration_days) * 100 + '%',
                        width: task.duration / Math.max(1, initial.project_duration_days) * 100 + '%' }} />
                  </div>
                  <span className="text-right tabular-nums">
                    Day {task.ES} to {task.EF}
                    <span className="block text-muted-foreground">{task.is_critical ? 'Critical' : task.slack + ' days slack'}</span>
                  </span>
                </div>
              ))}
            </div>
          </details>
        </>
      )}
    </div>
  )
}
