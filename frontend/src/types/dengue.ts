export type AlertLevel = 'GREEN' | 'YELLOW' | 'ORANGE' | 'RED'

export interface ZoneDemographic {
  zone_id: string
  zone_name: string
  lat: number
  lon: number
  population: number
  area_sq_km: number
  vulnerability_tier: string
  clinic_access_ratio: number
  underreporting_factor: number
  mobility_influx?: number | null
  initial_cases: number
  initial_breteau: number
  hospital_bed_capacity: number
  initial_hospital_beds_occupied: number
  initial_diagnostic_kits: number
}

export interface FacilityNode {
  facility_id: string
  facility_name: string
  facility_type: 'hospital' | 'depot' | 'testing_lab'
  lat: number
  lon: number
  total_beds: number
  available_beds: number
  diagnostic_kits: number
  inspection_teams: number
  spraying_units: number
}

export interface RoadEdge {
  source: string
  target: string
  distance_km: number
  travel_time_min: number
}

export interface MobilityEdge {
  source: string
  target: string
  probability: number
}

export interface CityTopology {
  zones: ZoneDemographic[]
  facilities: FacilityNode[]
  road_edges: RoadEdge[]
  mobility_edges: MobilityEdge[]
}

export interface ZoneSnapshot {
  zone_id: string
  day: number
  confirmed_cases: number
  estimated_true_cases: number
  cumulative_cases: number
  breteau_index: number
  adult_vector_density: number
  rainfall_mm: number
  temp_c: number
  humidity_pct: number
  beds_occupied: number
  beds_capacity: number
  kits_remaining: number
  teams_active: number
  risk_score: number
  alert_level: AlertLevel
  underreporting_flag: boolean
  confidence_score: number
  report_missing?: boolean
  suspected_cases?: number | null
}

export interface HospitalStatus {
  facility_id: string
  name: string
  total_beds: number
  available_beds: number
  initial_available_beds?: number
  csp_reserved_beds?: number
}

export interface CspAllocationResult {
  status: 'FEASIBLE' | 'INFEASIBLE_RELAXED'
  allocation: Record<string, { teams: number; kits: number; beds: number; vehicles?: number; spraying_units?: number;
    field_travel_time_min?: number | null; hospital_beds?: Record<string, number>; field_path?: string[] }>
  conflicts: string[]
  is_relaxed: boolean
}

export interface RoutingAction {
  origin_zone: string
  assigned_hospital?: string
  available_beds?: number
  path?: string[]
  travel_time_min?: number
  nodes_expanded?: number
  error?: string
}

export interface CpmTask {
  task_id: string
  zone: string
  action_type: string
  duration: number
  dependencies: string[]
  ES: number
  EF: number
  LS: number
  LF: number
  slack: number
  is_critical: boolean
}

export interface PlanningStageAction {
  name: string
  zone: string
  preconditions: string[]
  add_effects: string[]
  delete_effects: string[]
  duration_days: number
  required_teams: number
  required_kits: number
  required_beds: number
  cost_inr: number
  weather_constraint: string | null
}

export interface PlanningStage {
  stage_id: number
  concurrent_actions_count: number
  total_teams_required: number
  total_kits_required: number
  total_cost_inr: number
  actions: PlanningStageAction[]
}

export interface DailySimulationState {
  day: number
  weather_regime: 'Baseline' | 'Monsoon Surge' | 'Heatwave'
  weather_mode: 'Clear' | 'Rain'
  city_summary: {
    day: number
    total_zones: number
    total_confirmed_cases: number
    total_estimated_true_cases: number
    total_beds_occupied: number
    total_diagnostic_kits_remaining: number
    high_risk_zones: string[]
    underreporting_zones: string[]
  }
  zones: Record<string, ZoneSnapshot>
  hospitals: HospitalStatus[]
  csp: CspAllocationResult
  routing_actions: RoutingAction[]
  planning: {
    stages_count: number
    stages: PlanningStage[]
    cpm_tasks: CpmTask[]
    critical_path: string[]
    project_duration_days: number
  }
  sitrep: string
}

export interface SearchAlgorithmResult {
  algorithm: string
  path: string[]
  cost: number | null
  nodes_expanded: number
  execution_time_us: number
}

export interface SearchCompareResponse {
  origin: string
  destination: string
  comparisons: SearchAlgorithmResult[]
  best_hospital_diversion: RoutingAction | null
  transmission_pathways: string[][]
}

export interface ReplanTrace {
  total_stages_executed: number
  replanning_events_count: number
  replanning_events: Array<{
    stage_id: number
    event_type: string
    target_zone: string
    reason: string
    remedial_action: string
  }>
  final_execution_trace: Array<{
    stage_id: number
    executed_actions: Array<PlanningStageAction & { status: string }>
    deferred_actions?: Array<PlanningStageAction & { status: string; missing_preconditions: string[] }>
  }>
}

export interface PlanningReplanResponse {
  target_zones: string[]
  weather: string
  initial_stages: PlanningStage[]
  cpm_tasks: CpmTask[]
  critical_path: string[]
  project_duration_days: number
  replan_trace: ReplanTrace | null
}

export interface UncertaintyInferResponse {
  zone_id: string
  evidence: Record<string, string>
  posterior_risk: Record<string, number>
  p_high: number
  p_mod: number
  p_low: number
  alert_level: AlertLevel
  underreporting_detected: boolean
  confidence_score: number
  estimated_true_cases: number
  hospital_strain_posterior: Record<string, number>
  dag: {
    nodes: Array<{
      id: string
      values: string[]
      parents: string[]
      observed_state: string | null
    }>
    edges: Array<{ source: string; target: string }>
  }
}

export interface ScenarioRow {
  scenario_id: number
  name: string
  trigger: string
  module_response: string
  system_status: string
  key_metric: string
  baseline_metric: string
  day?: number
  ward?: string
  baseline_csp_status?: string
  stress_csp_status?: string
  stress_brief?: string
  stress_sitrep?: string
}
