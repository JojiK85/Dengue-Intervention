import type { CpmTask, CspAllocationResult, DailySimulationState, HospitalStatus, PlanningStage, RoutingAction, ZoneSnapshot } from './dengue'

export type LearningPolicy = 'q_learning' | 'sarsa'
export type WardObservation = 'confirmed_cases' | 'suspected_cases' | 'breteau_index' | 'rainfall_mm'
  | 'temperature_c' | 'humidity_pct' | 'bed_occupancy_pct' | 'follow_up_breteau_index'

export interface ScenarioInput {
  day: number
  ward: string
  kits: number
  teams: number
  beds: number
  vehicles: number
  spraying_units: number | null
  response_minutes: number
  citywide_rainfall_mm: number | null
  observations: Partial<Record<WardObservation, number>> & { report_missing?: boolean }
  unavailable_hospital: string | null
  policy: LearningPolicy
  report: string
  use_gemini: boolean
  recent_intervention: string | null
}

export interface SimulationConfig {
  wards: Record<string, string>
  hospitals: Record<string, string>
  gemini_model: string
  gemini_key_configured: boolean
  interventions: string[]
  defaults: ScenarioInput
  presets: Record<string, Partial<ScenarioInput>>
  simulation_days: number
  limits: Record<string, { min?: number; max?: number }>
}

export interface PolicyBenchmark {
  policy: string
  mean_reward: number
  mean_new_infections: number
  mean_action_cost: number
}

export interface GeminiCheck {
  model: string
  status: string
  sample: string | null
}

export interface SimulationRun {
  day: number
  weather_mode: DailySimulationState['weather_mode']
  selected_ward: string
  policy: LearningPolicy
  city_summary: DailySimulationState['city_summary']
  wards: Record<string, ZoneSnapshot>
  selected_route: RoutingAction
  ward_routes: Record<string, RoutingAction>
  risk_clusters: string[][]
  commuter_pathways: Record<string, string[][]>
  hospitals: HospitalStatus[]
  csp_status: CspAllocationResult['status']
  csp_is_relaxed: boolean
  csp_conflicts: string[]
  allocations: CspAllocationResult['allocation']
  allocation_requirements: Record<string, Record<'teams' | 'kits' | 'beds' | 'vehicles' | 'spraying_units', number>>
  planning_tasks: CpmTask[]
  planning_stages: PlanningStage[]
  planning_stages_count: number
  ward_weather: Record<string, DailySimulationState['weather_mode']>
  critical_path: string[]
  project_duration_days: number
  posteriors: Array<{
    zone_id: string
    P_Risk_Low: number
    P_Risk_Mod: number
    P_Risk_High: number
    estimated_true_cases: number
    evidence: Record<string, string>
  }>
  planning_monitor: Record<string, { baseline: number; observed: number; target: number; status: 'target_met' | 'reassessment_needed' }>
  planning_deferred: Array<{ zone: string; action: string; reason: string }>
  rl_recommendations: Record<string, {
    state: number[]
    action: string
    q_value: number
    recent_intervention: string | null
    policy_state?: 'trained_state' | 'nearest_trained_state' | 'untrained_policy'
  }>
  multi_agent_mode: 'gemini_refined' | 'deterministic_grounded'
  multi_agent_brief: string
  gemini_status: string | null
  ward_decisions: Record<string, { selected_action: string; priority: string; lead_agent: string; rationale: string }>
  specialist_recommendations: Array<{ agent: string; ward: string; action: string; priority: string; rationale: string }>
  field_reports: Array<{
    ward: string | null
    breeding_sites: string[]
    symptoms: string[]
    credibility: number
    flags: string[]
    needs_verification: boolean
  }>
  advisories: Record<string, { english_advisory: string; odia_advisory: string }>
  sitrep: string
}
