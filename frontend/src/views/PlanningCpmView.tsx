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

  const stageTiming = (actions: PlanningStage['actions']) => {
    const matched = actions
      .map((action) => tasks.find(({ task_id }) => task_id.endsWith('_' + action.name)))
      .filter((task): task is CpmTask => Boolean(task))
    if (!matched.length) return ''
    const start = Math.min(...matched.map((task) => task.ES))
    const end = Math.max(...matched.map((task) => task.EF))
    return ` (Day ${start}–${end})`
  }

  return (
    <section className="space-y-3" aria-label={trace ? 'Replanned intervention stages' : 'Intervention stages'}>
      <ol className="flex flex-wrap gap-2" aria-label="Intervention stages">
        {choices.map(({ id, actions }) => (
          <li key={id}>
            <Button size="sm" variant={stage.id === id ? 'secondary' : 'outline'}
              aria-current={stage.id === id ? 'step' : undefined} onClick={() => setSelectedStage(id)}>
              Stage {id}{!trace ? stageTiming(actions) : ''}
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
              cells: [
                actionName(action.name, action.zone),
                wardName(action.zone),
                'status' in action && action.status === 'DEFERRED'
                  ? 'Deferred'
                  : task ? 'Day ' + task.ES + ' to ' + task.EF : action.duration_days + (action.duration_days === 1 ? ' day' : ' days'),
              ],
            }
          })} />
      </div>
    </section>
  )
}

export function PlanningCpmView({ topology, ward, initialWeather }: PlanningCpmViewProps) {
  const allZoneIds = topology.zones.map(({ zone_id }) => zone_id)
  const selectedZones = allZoneIds.length ? allZoneIds : [ward]
  const [weather, setWeather] = useState<'Clear' | 'Rain'>(initialWeather)
  const [disruptionType, setDisruptionType] = useState(disruptions[0][0])
  const [disruptionStage, setDisruptionStage] = useState<number>()
  const [disruptionZone, setDisruptionZone] = useState(ward)
  const [queued, setQueued] = useState<Array<{ type: string; stage_id: number; zone: string }>>([])
  const [applied, setApplied] = useState<Parameters<typeof dengueApi.runPlanningReplan>[0]>()

  const baseline = useModuleResult(useCallback((signal: AbortSignal) => dengueApi.runPlanningReplan({
    target_zones: selectedZones, weather,
  }, signal), [selectedZones.join(','), weather]))
  const preview = useModuleResult(useCallback((signal: AbortSignal) => applied
    ? dengueApi.runPlanningReplan(applied, signal) : Promise.resolve(null), [applied]))
  const initial = baseline.data
  const targetWard = selectedZones.includes(disruptionZone) ? disruptionZone : selectedZones[0]
  const eventStage = initial?.initial_stages.find(({ stage_id }) => stage_id === disruptionStage) ?? initial?.initial_stages[0]
  const trace = preview.data?.replan_trace

  function addDisruption() {
    if (!eventStage) return
    const nextItem = { type: disruptionType, stage_id: eventStage.stage_id, zone: targetWard }
    setQueued((current) => current.some((item) => item.type === nextItem.type && item.stage_id === nextItem.stage_id && item.zone === nextItem.zone)
      ? current
      : [...current, nextItem])
    setApplied(undefined)
  }

  const wardLabel = (id: string) => topology.zones.find(({ zone_id }) => zone_id === id)?.zone_name ?? id
  const disruptionLabel = (id: string) => disruptions.find(([key]) => key === id)?.[1] ?? id

  return (
    <div className="space-y-4">
      <p className="text-caption text-muted-foreground">Apply one or more mid-plan disruptions across the citywide schedule to see how stages adapt.</p>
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
          {topology.zones.map(({ zone_id, zone_name }) => (
            <option key={zone_id} value={zone_id}>{zone_name}</option>
          ))}
        </SelectField>
        <SelectField label="Apply at stage" value={eventStage?.stage_id ?? ''} disabled={!eventStage}
          onChange={(event) => setDisruptionStage(Number(event.target.value))}>
          {!eventStage && <option value="">No stages available</option>}
          {initial?.initial_stages.map(({ stage_id, actions }) => {
            const matched = actions
              .map((action) => initial.cpm_tasks.find(({ task_id }) => task_id.endsWith('_' + action.name)))
              .filter((task): task is CpmTask => Boolean(task))
            const days = matched.length
              ? ` (Day ${Math.min(...matched.map((t) => t.ES))}–${Math.max(...matched.map((t) => t.EF))})`
              : ''
            return <option key={stage_id} value={stage_id}>Stage {stage_id}{days}</option>
          })}
        </SelectField>
      </div>
      {baseline.loading && <p role="status" className="text-caption">Calculating the initial schedule…</p>}
      {baseline.failed && <div role="alert" className="space-y-2">
        <p>The initial schedule could not be loaded.</p>
        <Button size="sm" variant="outline" onClick={baseline.retry}>Retry schedule</Button>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={!eventStage} onClick={addDisruption}>+ Add disruption</Button>
        <Button size="sm" disabled={!eventStage || Boolean(applied && preview.loading)} onClick={() => {
          if (!eventStage) return
          const items = queued.length > 0 ? queued : [{ type: disruptionType, stage_id: eventStage.stage_id, zone: targetWard }]
          setApplied({ target_zones: selectedZones, weather, disruptions: items })
        }}>{applied && preview.loading ? 'Testing disruption…' : queued.length > 1 ? `Test ${queued.length} disruptions` : 'Test disruption'}</Button>
        {applied && <Button size="sm" variant="outline" onClick={() => setApplied(undefined)}>Clear result</Button>}
      </div>
      {queued.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-caption">
          <span className="font-heading text-muted-foreground">Queued disruptions:</span>
          {queued.map((item, index) => (
            <Button key={`${item.type}-${item.zone}-${item.stage_id}`} size="sm" variant="secondary"
              onClick={() => {
                setQueued((current) => current.filter((_, idx) => idx !== index))
                setApplied(undefined)
              }}>
              {disruptionLabel(item.type)} · {wardLabel(item.zone)} · Stage {item.stage_id} ×
            </Button>
          ))}
        </div>
      )}
      {preview.failed && <p role="alert" className="text-control">The disruption preview could not be loaded. Try testing it again.</p>}
      {initial && trace && (
        <>
          <h3 className="text-control font-heading">After the disruption</h3>
          {trace.replanning_events.map((event) => (
            <p key={event.stage_id} className="text-caption">Stage {event.stage_id}. {event.remedial_action}</p>
          ))}
          <PlanningStageExplorer key="replanned" stages={initial.initial_stages} tasks={initial.cpm_tasks}
            topology={topology} trace={trace} />
        </>
      )}
    </div>
  )
}
