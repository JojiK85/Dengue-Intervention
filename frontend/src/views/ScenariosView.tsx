import { Play } from 'lucide-react'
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
            <CardTitle className="text-base">{result.data ? `${result.data.total_scenarios} stress scenarios` : 'Stress scenarios'}</CardTitle>
            <CardDescription>
              Each stress run is compared with a baseline for the same day.
            </CardDescription>
          </div>
          <Button size="sm" onClick={result.retry} disabled={loading}>
            <Play aria-hidden="true" className="h-3.5 w-3.5" />
            {loading ? 'Running comparisons…' : 'Run comparisons again'}
          </Button>
        </CardHeader>

        <CardContent className="pt-4">
          {loading && <p role="status" className="text-control text-muted-foreground">Running stress scenarios…</p>}
          {result.failed && <p role="alert" className="text-control text-[var(--chart-red)]">Could not run the stress scenarios. Run the suite to retry.</p>}
          {result.data && scenarios.length === 0 && <p className="text-control text-muted-foreground">No scenario results were returned.</p>}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {scenarios.map((s) => (
              <article
                key={s.scenario_id}
                className="rounded-xl border border-border bg-muted/20 p-4 transition-colors hover:bg-muted/40"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-control font-emphasis font-heading">{s.name}</h3>
                  <Badge variant={s.system_status === 'PASS' ? 'green' : 'orange'}>
                    {s.system_status === 'PASS' ? 'Criterion met' : 'Needs review'}
                  </Badge>
                </div>

                <p className="mt-2 text-caption text-muted-foreground">{s.trigger}</p>
                <dl className="mt-3 grid grid-cols-2 gap-3 rounded-control bg-accent p-3 text-caption">
                  <div><dt className="text-muted-foreground">Baseline</dt><dd className="mt-1 font-heading wrap-anywhere">{s.baseline_metric}</dd></div>
                  <div><dt className="text-muted-foreground">Stress run</dt><dd className="mt-1 font-heading wrap-anywhere">{s.key_metric}</dd></div>
                </dl>
                <p className="mt-3 text-caption text-muted-foreground">{s.module_response}</p>
              </article>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
