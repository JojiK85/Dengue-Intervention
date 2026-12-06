import type { LearningPolicy } from '@/types/simulation'

export const policies: Record<LearningPolicy, string> = { q_learning: 'Q-learning', sarsa: 'SARSA' }
