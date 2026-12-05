import { SelectField } from '@/components/ui/select'
import { useCallback, useState } from 'react'
import { CalendarClock, CloudLightning, RefreshCw } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { SpatialCityMap } from '@/components/SpatialCityMap'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useModuleResult } from '@/hooks/useModuleResult'
import type { CityTopology, PlanningReplanResponse } from '@/types/dengue'
import { cn } from '@/lib/utils'

interface PlanningCpmViewProps {
  topology: CityTopology
  ward: string
  initialWeather: 'Clear' | 'Rain'
}

const DISRUPTIONS = [
  { value: '', label: 'None (Nominal Plan)' },
  { value: 'heavy_rainfall', label: 'Heavy Monsoon Rainfall (85mm washout)' },
  { value: 'surge', label: 'Sudden Clinical Case Surge' },
  { value: 'team_unavailable', label: 'Field Team Vehicle Breakdown' },
  { value: 'weak_efficacy', label: 'Follow-up Breteau > 20 (Weak Efficacy)' },
]

export function PlanningCpmView({ topology, ward, initialWeather }: PlanningCpmViewProps) {
  const [selectedZones, setSelectedZones] = useState<string[]>([ward])
  const [weather, setWeather] = useState<'Clear' | 'Rain'>(initialWeather)
  const [disruptionType, setDisruptionType] = useState('')
  const [stage, setStage] = useState<{ plan: PlanningReplanResponse; index: number }>()
  const requestPlan = useCallback((signal: AbortSignal) => dengueApi.runPlanningReplan({
    target_zones: selectedZones,
    weather,
    disruption_type: disruptionType || null,
    disruption_stage_id: 1,
    disruption_zone: selectedZones[0] ?? ward,
  }, signal), [selectedZones, weather, disruptionType, ward])
  const plan = useModuleResult(requestPlan)
  const { data, loading } = plan
  const stageIndex = stage && stage.plan === data ? stage.index : 0

  const toggleZone = (zid: string) => {
    setSelectedZones((prev) => {
      if (prev.includes(zid)) {
        return prev.length > 1 ? prev.filter((z) => z !== zid) : prev
      }
      return [...prev, zid]
    })
  }

  const stages = data?.replan_trace?.final_execution_trace.map((stage) => ({
    id: stage.stage_id,
    actions: stage.executed_actions,
  })) ?? data?.initial_stages.map((stage) => ({ id: stage.stage_id, actions: stage.actions })) ?? []
  const activeStage = stages[stageIndex]
  const affectedWards = activeStage ? [...new Set(activeStage.actions.map((action) => action.zone))] : []
  const disruptions = data?.replan_trace?.replanning_events ?? []

  const maxDuration = Math.max(1, data?.project_duration_days ?? 5)

  return (
    <div className="space-y-5 animate-panel-enter">
      {/* Configuration Card */}
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Module 2 — Classical STRIPS Planning, CPM &amp; Online Replanning
              </CardTitle>
              <CardDescription>
                Partition causal actions into concurrent stages (max 4 teams), compute critical path slack, and inject live disruptions
              </CardDescription>
            </div>
            <Button size="sm" onClick={plan.retry} disabled={loading}>
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              Recompute Schedule
            </Button>
          </div>
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-4 pt-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            <div className="text-xs font-medium text-muted-foreground">Target Outbreak Wards</div>
            <div className="flex flex-wrap gap-1.5">
              {topology.zones.map((z) => {
                const active = selectedZones.includes(z.zone_id)
                return (
                  <button
                    key={z.zone_id}
                    type="button"
                    onClick={() => toggleZone(z.zone_id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {z.zone_id.replace('ZONE_', '')}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2 lg:col-span-3">
            <div className="text-xs font-medium text-muted-foreground">Initial Weather Precondition</div>
            <div className="flex gap-2">
              {(['Clear', 'Rain'] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWeather(w)}
                  className={cn(
                    'flex-1 rounded-lg border px-3 py-1.5 text-xs font-medium transition cursor-pointer',
                    weather === w
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground',
                  )}
                >
                  {w} {w === 'Rain' ? '(Blocks Fogging)' : ''}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 lg:col-span-4">
            <SelectField
              label="Field Disruption"
              value={disruptionType}
              onChange={(e) => setDisruptionType(e.target.value)}
            >
              {DISRUPTIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </SelectField>
          </div>
        </CardContent>
      </Card>

      {/* Interactive CPM Gantt Chart */}
      {plan.failed && <p role="alert" className="text-control text-[var(--chart-red)]">Planning failed. Select Recompute Schedule to retry.</p>}

      {data && activeStage && (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle>Intervention stages by ward</CardTitle>
            <CardDescription>{data?.replan_trace ? 'Replanned execution' : 'Initial schedule'} · Select a stage to show its wards.</CardDescription>
          </CardHeader>
          <SpatialCityMap topology={topology} highlightedZones={affectedWards} />
          <CardContent className="space-y-3 border-t border-border pt-4">
            <ol aria-label="Intervention stages" className="flex flex-wrap items-center gap-2">
              {stages.map((stage, index) => {
                const hasDisruption = disruptions.some((event) => event.stage_id === stage.id)
                return (
                  <li key={stage.id + '-' + index} className="flex items-center gap-2">
                    {index > 0 && <span aria-hidden="true" className="w-3 border-t border-border" />}
                    <Button
                      size="sm"
                      variant={index === stageIndex ? 'secondary' : 'outline'}
                      aria-current={index === stageIndex ? 'step' : undefined}
                      onClick={() => setStage({ plan: data, index })}
                    >
                      Stage {stage.id}{hasDisruption ? ' · Replanned' : ''}
                    </Button>
                  </li>
                )
              })}
            </ol>
            <p className="text-caption text-muted-foreground">
              {affectedWards.length
                ? affectedWards.map((id) => topology.zones.find((zone) => zone.zone_id === id)?.zone_name ?? id).join(' · ')
                : 'No ward assigned for this stage'}
            </p>
            {disruptions.filter((event) => event.stage_id === activeStage.id).map((event) => (
              <p key={event.event_type + event.target_zone} className="text-control font-heading">{event.remedial_action}</p>
            ))}
          </CardContent>
        </Card>
      )}

      {data && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-accent-foreground" />
                Critical Path Method (CPM) Activity-On-Node Gantt
              </CardTitle>
              <CardDescription>
                Makespan: <strong>{data.project_duration_days} days</strong> ·{' '}
                {data.critical_path.length} Critical Tasks (Slack = 0)
              </CardDescription>
            </div>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-rose-600" /> Critical (Slack = 0)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-sky-600" /> Non-Critical (Slack &gt; 0)
              </span>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-4">
            {data.cpm_tasks.map((task) => {
              const leftPct = (task.ES / maxDuration) * 100
              const widthPct = Math.max(8, (task.duration / maxDuration) * 100)
              return (
                <div key={task.task_id} className="grid grid-cols-12 items-center gap-3 text-xs">
                  <div className="col-span-4 truncate text-[11px]" title={task.task_id}>
                    {task.task_id}
                  </div>
                  <div className="col-span-6 relative h-6 rounded-md bg-muted/50 border border-border/60">
                    <div
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={cn(
                        'absolute top-0.5 bottom-0.5 flex items-center justify-center rounded text-[10px] tabular-nums font-semibold text-white transition-all duration-300',
                        task.is_critical ? 'bg-rose-600' : 'bg-sky-600',
                      )}
                    >
                      {task.ES}→{task.EF}d
                    </div>
                  </div>
                  <div className="col-span-2 text-right text-[11px] tabular-nums">
                    {task.is_critical ? (
                      <Badge variant="red">CRIT</Badge>
                    ) : (
                      <span className="text-muted-foreground">+{task.slack}d slack</span>
                    )}
                  </div>
                </div>
              )
            })}
          </CardContent>
        </Card>
      )}

      {/* Parallel Stages vs Online Replan Trace */}
      {data && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Concurrent Execution Stages (Initial Plan)</CardTitle>
              <CardDescription>
                Mutex-free parallel packing under 4-team municipal workforce ceiling
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {data.initial_stages.map((stage) => (
                <div key={stage.stage_id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Stage {stage.stage_id}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {stage.total_teams_required} teams · {stage.total_kits_required} kits · ₹
                      {stage.total_cost_inr.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {stage.actions.map((act) => (
                      <Badge key={act.name} variant="secondary" className="text-[10px]">
                        {act.name}
                      </Badge>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <CloudLightning className="h-4 w-4 text-orange-600" />
                Online Execution Monitor &amp; Replanning Trace
              </CardTitle>
              <CardDescription>
                Dynamic schedule repair when field shocks invalidate preconditions
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.replan_trace ? (
                <>
                  {data.replan_trace.replanning_events.map((ev, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-orange-200 bg-orange-50/70 p-3 text-xs dark:border-orange-900/60 dark:bg-orange-950/40"
                    >
                      <div className="font-semibold text-orange-900 dark:text-orange-200">
                        Disruption at Stage {ev.stage_id}: {ev.event_type} ({ev.target_zone})
                      </div>
                      <p className="mt-1 text-[11px] text-muted-foreground">{ev.reason}</p>
                      <p className="mt-1 font-medium text-foreground">
                        Remedy: {ev.remedial_action}
                      </p>
                    </div>
                  ))}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold">Repaired Execution Stages</div>
                    {data.replan_trace.final_execution_trace.map((st) => (
                      <div
                        key={st.stage_id}
                        className="rounded-lg border border-border bg-muted/30 p-2.5 text-xs"
                      >
                        <div className="font-semibold">Executed Stage {st.stage_id}</div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {st.executed_actions.map((a, idx) => (
                            <Badge key={`${a.name}-${idx}`} variant="green" className="text-[10px]">
                              ✓ {a.name}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="rounded-lg border border-border bg-muted/30 p-4 text-xs text-muted-foreground">
                  No disruption selected. Choose a field shock above to observe dynamic STRIPS plan repair.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
