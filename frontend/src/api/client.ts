import type {
  CityTopology,
  CspAllocationResult,
  DailySimulationState,
  PlanningReplanResponse,
  RoutingAction,
  ScenarioRow,
  SearchCompareResponse,
  UncertaintyInferResponse,
} from '@/types/dengue'
import type { GeminiCheck, PolicyBenchmark, ScenarioInput, SimulationConfig, SimulationRun } from '@/types/simulation'

export class UnexpectedApiResponse extends Error {
  constructor() {
    super('The server returned a web page instead of API data. Restart the dashboard server and retry.')
  }
}

async function apiRequest<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  })
  if (!res.ok) {
    const detail = await res.text()
    throw new Error(`API ${res.status}: ${detail}`)
  }
  if (res.headers.get('content-type')?.includes('text/html')) throw new UnexpectedApiResponse()
  return res.json() as Promise<T>
}

export const dengueApi = {
  getTopology: () => apiRequest<CityTopology>('/api/city/topology'),

  getSimulationConfig: (signal: AbortSignal) => apiRequest<SimulationConfig>('/api/config?include_benchmark=false', { signal }),

  getPolicyBenchmark: (signal: AbortSignal) => apiRequest<PolicyBenchmark[]>('/api/policies/benchmark', { signal }),

  runSimulation: (input: Partial<ScenarioInput>, signal: AbortSignal) =>
    apiRequest<SimulationRun>('/api/simulate', { method: 'POST', body: JSON.stringify(input), signal }),

  checkGemini: (signal: AbortSignal) =>
    apiRequest<GeminiCheck>('/api/gemini/check', { method: 'POST', signal }),

  getTimeline: (refresh = false) =>
    apiRequest<{ total_days: number; days: DailySimulationState[] }>(
      `/api/simulation/timeline?refresh=${refresh}`,
    ),

  simulateDay: (payload: {
    day: number
    rainfall_mm?: number | null
    temp_c?: number | null
    teams: number
    kits: number
    beds: number
    saturated_hospitals: string[]
  }) =>
    apiRequest<DailySimulationState>('/api/simulation/simulate-day', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  hospitalRoute: (payload: { origin: string; saturated_hospitals: string[] }, signal?: AbortSignal) =>
    apiRequest<RoutingAction>('/api/search/hospital-route', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),

  compareSearch: (payload: {
    origin: string
    destination: string
    saturated_hospitals?: string[]
    min_beds_required?: number
    day: number
    include_hospital_diversion?: boolean
  }, signal?: AbortSignal) =>
    apiRequest<SearchCompareResponse>('/api/search/compare', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),

  allocateCsp: (payload: {
    zone_risks: Record<string, string>
    available_teams: number
    total_kits: number
    total_beds: number
    vehicles?: number
    spraying_units?: number | null
    response_minutes?: number
    saturated_hospitals?: string[]
  }, signal?: AbortSignal) =>
    apiRequest<CspAllocationResult>('/api/csp/allocate', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),

  runPlanningReplan: (payload: {
    target_zones: string[]
    weather: string
    disruption_type?: string | null
    disruption_stage_id?: number
    disruption_zone?: string
    disruptions?: Array<{ type: string; stage_id: number; zone: string }>
  }, signal?: AbortSignal) =>
    apiRequest<PlanningReplanResponse>('/api/planning/replan', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),

  inferUncertainty: (payload: {
    day: number
    zone_id: string
    rainfall_mm: number
    temperature_c: number
    humidity_pct: number
    breteau_index: number
    mobility_influx?: number
    clinic_access_ratio: number
    daily_reported_cases: number | null
    suspected_cases?: number | null
    hospital_strain_observed?: boolean
    field_vector_signal?: boolean
    underreporting_factor: number
  }, signal?: AbortSignal) =>
    apiRequest<UncertaintyInferResponse>('/api/uncertainty/infer', {
      method: 'POST',
      signal,
      body: JSON.stringify(payload),
    }),

  runScenarios: (signal?: AbortSignal) =>
    apiRequest<{ total_scenarios: number; scenarios: ScenarioRow[] }>('/api/scenarios/run', {
      method: 'POST',
      signal,
    }),
}
