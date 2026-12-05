import { useEffect, useState } from 'react'

export function useModuleResult<T>(request: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{
    request: typeof request
    attempt: number
    data: T | null
    failed: boolean
  }>()

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    async function load() {
      try {
        const data = await request(signal)
        if (!signal.aborted) setResult({ request, attempt, data, failed: false })
      } catch {
        if (!signal.aborted) setResult({ request, attempt, data: null, failed: true })
      }
    }

    void load()
    return () => controller.abort()
  }, [attempt, request])

  const current = result?.request === request && result.attempt === attempt ? result : undefined

  return {
    data: current?.data ?? null,
    loading: !current,
    failed: current?.failed ?? false,
    retry: () => setAttempt((value) => value + 1),
  }
}
