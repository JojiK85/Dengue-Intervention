import { useEffect, useRef, useState } from 'react'
import { dengueApi } from '@/api/client'
import type { ScenarioInput, SimulationRun } from '@/types/simulation'
import { useModuleResult } from './useModuleResult'

export function useIntegratedSimulation() {
  const config = useModuleResult(dengueApi.getSimulationConfig)
  const [completed, setCompleted] = useState<{ result: SimulationRun; input: ScenarioInput }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const controller = useRef<AbortController>(null)
  useEffect(() => () => controller.current?.abort(), [])

  async function run(input: ScenarioInput) {
    if (controller.current) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const result = await dengueApi.runSimulation(input, request.signal)
      if (!request.signal.aborted) {
        setCompleted({ result, input })
        setRevision((value) => value + 1)
        return result
      }
    } catch {
      if (!request.signal.aborted) setError('The simulation could not finish. Check the inputs and run it again.')
    } finally {
      if (!request.signal.aborted) {
        controller.current = null
        setBusy(false)
      }
    }
  }

  return { config, completed, busy, error, run, revision }
}
