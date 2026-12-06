import { UnexpectedApiResponse } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { SimulationForm } from '@/features/simulation/SimulationForm'
import type { useIntegratedSimulation } from '@/hooks/useIntegratedSimulation'
import type { ScenarioInput } from '@/types/simulation'

export function SimulationLabView({ simulation, day, ward, onRun }: {
  simulation: ReturnType<typeof useIntegratedSimulation>
  day: number
  ward: string
  onRun: (input: ScenarioInput) => void
}) {
  const { config, busy, error } = simulation

  if (!config.data) {
    return (
      <Card>
        <CardContent className="space-y-3 p-5">
          {config.loading ? <p role="status">Loading scenario inputs…</p> : (
            <>
              <p role="alert">
                {config.error instanceof UnexpectedApiResponse
                  ? config.error.message
                  : 'Could not load scenario inputs. Check that the dashboard server is running and retry.'}
              </p>
              <Button variant="outline" onClick={config.retry}>Retry loading</Button>
            </>
          )}
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-gutter">
      <SimulationForm config={config.data} busy={busy} onRun={onRun} day={day} ward={ward}
        previous={simulation.completed?.input.day === day && simulation.completed.input.ward === ward ? simulation.completed.input : undefined} />
      {(busy || error) && <section aria-label="Simulation status" className="min-w-0 space-y-3">
        {busy && <p role="status" className="rounded-control bg-accent p-3 text-control">Running the five-module simulation…</p>}
        {error && <p role="alert" className="rounded-control border border-border p-3 text-control text-[var(--chart-red)]">{error}</p>}
      </section>}
    </div>
  )
}
