import { useEffect, useState } from 'react'
import type { AlgorithmStep } from './algorithm'

const STEP_MS = 850

export function usePlayback(steps: AlgorithmStep[]) {
  const [state, setState] = useState({ steps, index: 0, playing: false })
  const [speed, setSpeed] = useState(1)
  const current = state.steps === steps ? state : { steps, index: 0, playing: false }
  if (current !== state) setState(current)

  const lastIndex = steps.length - 1
  const { index, playing } = current

  useEffect(() => {
    if (!playing || index >= lastIndex) return
    const timer = window.setTimeout(() => {
      setState((previous) => {
        if (previous.steps !== steps || !previous.playing || previous.index !== index) return previous
        const next = index + 1
        return { steps, index: next, playing: next < lastIndex }
      })
    }, STEP_MS / speed)
    return () => window.clearTimeout(timer)
  }, [index, lastIndex, playing, speed, steps])

  return {
    index,
    step: steps[index],
    isPlaying: playing,
    speed,
    setSpeed: (value: number) => {
      if (Number.isFinite(value) && value > 0) setSpeed(value)
    },
    play: () => {
      if (lastIndex > 0) setState({ steps, index: index >= lastIndex ? 0 : index, playing: true })
    },
    pause: () => setState({ steps, index, playing: false }),
    next: () => {
      if (index < lastIndex) setState({ steps, index: index + 1, playing: false })
    },
  }
}
