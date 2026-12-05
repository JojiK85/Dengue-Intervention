import { CheckCircle2, Play, ShieldCheck } from 'lucide-react'
import { dengueApi } from '@/api/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useModuleResult } from '@/hooks/useModuleResult'

export function ScenariosView() {
  const result = useModuleResult(dengueApi.runScenarios)
  const scenarios = result.data?.scenarios ?? []
  const { loading } = result

  return (
    <div className="space-y-gutter animate-panel-enter">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-border">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              8 Mandatory Public-Health Stress Scenarios
            </CardTitle>
            <CardDescription>
              Live execution against the integrated Modules 1–3 coordinator (ScenarioRunner)
            </CardDescription>
          </div>
          <Button size="sm" onClick={result.retry} disabled={loading}>
            <Play className="h-3.5 w-3.5" />
            {loading ? 'Executing Suite...' : 'Re-Run All 8 Scenarios'}
          </Button>
        </CardHeader>

        <CardContent className="pt-4">
          {loading && <p role="status" className="text-control text-muted-foreground">Running stress scenarios…</p>}
          {result.failed && <p role="alert" className="text-control text-[var(--chart-red)]">Could not run the stress scenarios. Run the suite to retry.</p>}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {scenarios.map((s) => (
              <div
                key={s.scenario_id}
                className="rounded-xl border border-border bg-muted/20 p-4 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-muted-foreground">
                      SCENARIO {String(s.scenario_id).padStart(2, '0')}
                    </div>
                    <h4 className="text-sm font-semibold text-foreground">{s.name}</h4>
                  </div>
                  <Badge variant="green">
                    <CheckCircle2 className="h-3 w-3" />
                    {s.system_status}
                  </Badge>
                </div>

                <div className="mt-2.5 space-y-1.5 text-xs">
                  <div>
                    <span className="font-medium text-muted-foreground">Trigger: </span>
                    <span className="text-foreground">{s.trigger}</span>
                  </div>
                  <div>
                    <span className="font-medium text-muted-foreground">AI Response: </span>
                    <span className="text-foreground">{s.module_response}</span>
                  </div>
                </div>

                <div className="mt-3 border-t border-border pt-2 text-[11px] text-accent-foreground">
                  Metric: {s.key_metric}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
