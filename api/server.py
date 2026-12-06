from __future__ import annotations

import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.city_state import REFERRAL_BEDS_REQUIRED, CityState, get_project_root, setup_logger
from src.coordinator import AdaptiveDengueCoordinator
from src.dashboard_api import simulation_router, trained_policy
from src.scenario_inputs import SIMULATION_DAYS, SimulationRequest, input_limits
from src.data_generator import generate_all_synthetic_data
from src.module1_csp import DengueResourceAllocator
from src.module1_search import (
    SearchEvaluator,
    a_star_search,
    breadth_first_search,
    depth_first_search,
    uniform_cost_search,
)
from src.module2_planning import InterventionPlanner, OnlineExecutionMonitor
from src.module3_uncertainty import DengueBayesianNetwork, VariableElimination, ZoneRiskEstimator
from src.scenario_runner import ScenarioRunner

logger = setup_logger("api_server")

app = FastAPI(
    title="Adaptive Dengue Surveillance & Intervention EOC API",
    version="1.0.0",
    description="Module analyses and integrated five-module simulations.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^http://(?:localhost|127\.0\.0\.1)(?::\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(simulation_router)

# Ensure baseline synthetic CSVs exist on startup
generate_all_synthetic_data(overwrite=False)

_TIMELINE_CACHE: Optional[List[Dict[str, Any]]] = None


def _close_hospitals(city: CityState, hospital_ids: List[str]) -> None:
    hospitals = set(city.get_hospital_ids())
    if not set(hospital_ids).issubset(hospitals):
        raise HTTPException(status_code=422, detail="Choose an available hospital.")
    for node in hospital_ids:
        city.infra_graph.nodes[node]["available_beds"] = 0


def _run_isolated_day(
    coordinator: AdaptiveDengueCoordinator,
    day: int,
    weather_override: Optional[Dict[str, float]] = None,
    resource_override: Optional[Dict[str, int]] = None,
) -> Dict[str, Any]:
    city = coordinator.city_state
    result = coordinator.run_day(
        day, weather_override=weather_override, resource_override=resource_override, save_artifacts=False,
    )
    if result["weather_mode"] == "Rain":
        weather_regime = "Monsoon Surge"
    elif any(snap.temp_c >= 32 for snap in city.zone_snapshots.values()):
        weather_regime = "Heatwave"
    else:
        weather_regime = "Baseline"
    return {
        "day": day,
        "weather_regime": weather_regime,
        "weather_mode": result["weather_mode"],
        "city_summary": result["city_summary"],
        "zones": {zid: snap.to_dict() for zid, snap in sorted(city.zone_snapshots.items())},
        "hospitals": [
            {"facility_id": node, **{key: city.infra_graph.nodes[node][key]
                                    for key in ("name", "total_beds", "available_beds")}}
            for node in city.get_hospital_ids()
        ],
        "csp": result["csp"],
        "routing_actions": result["routing_actions"],
        "planning": {
            "stages_count": result["planning_stages_count"],
            "stages": result["planning_stages"],
            "cpm_tasks": result["planning_tasks"],
            "critical_path": result["critical_path"],
            "project_duration_days": result["project_duration_days"],
        },
        "sitrep": result["sitrep"],
    }


def _get_timeline(force_refresh: bool = False) -> List[Dict[str, Any]]:
    global _TIMELINE_CACHE
    if _TIMELINE_CACHE is None or force_refresh:
        city = CityState()
        coordinator = AdaptiveDengueCoordinator(city, rl_agent=trained_policy("q_learning"))
        _TIMELINE_CACHE = [_run_isolated_day(coordinator, day) for day in range(1, SIMULATION_DAYS + 1)]
    return _TIMELINE_CACHE


_INPUT_LIMITS = input_limits()
_SCENARIO_DEFAULTS = SimulationRequest()


class SimulateDayRequest(BaseModel):
    day: int = Field(default=_SCENARIO_DEFAULTS.day, ge=1, le=SIMULATION_DAYS)
    rainfall_mm: Optional[float] = Field(default=None, ge=0.0, le=300.0)
    temp_c: Optional[float] = Field(default=None, ge=10.0, le=50.0)
    teams: int = Field(default=5, ge=0, le=20)
    kits: int = Field(default=_SCENARIO_DEFAULTS.kits, ge=0, le=_INPUT_LIMITS["kits"]["max"])
    beds: int = Field(default=80, ge=0, le=500)
    saturated_hospitals: List[str] = Field(default_factory=list)


class HospitalRouteRequest(BaseModel):
    origin: str
    saturated_hospitals: List[str] = Field(default_factory=list)


class SearchCompareRequest(HospitalRouteRequest):
    origin: str = "ZONE_SOUTH"
    destination: str = "HOSP_CIVIL_CENTRAL"
    min_beds_required: int = Field(default=REFERRAL_BEDS_REQUIRED, ge=1, le=50)
    day: int = Field(default=_SCENARIO_DEFAULTS.day, ge=1, le=SIMULATION_DAYS)
    include_hospital_diversion: bool = True


class CspAllocateRequest(BaseModel):
    day: int = Field(default=_SCENARIO_DEFAULTS.day, ge=1, le=SIMULATION_DAYS)
    zone_risks: Dict[str, str] = Field(default_factory=dict)
    available_teams: int = Field(default=_SCENARIO_DEFAULTS.teams, ge=0, le=_INPUT_LIMITS["teams"]["max"])
    total_kits: int = Field(default=_SCENARIO_DEFAULTS.kits, ge=0, le=_INPUT_LIMITS["kits"]["max"])
    total_beds: int = Field(default=_SCENARIO_DEFAULTS.beds, ge=0, le=_INPUT_LIMITS["beds"]["max"])
    vehicles: int = Field(default=_SCENARIO_DEFAULTS.vehicles, ge=0, le=_INPUT_LIMITS["vehicles"]["max"])
    spraying_units: int | None = Field(default=None, ge=0, le=_INPUT_LIMITS["spraying_units"]["max"])
    response_minutes: int = Field(default=_SCENARIO_DEFAULTS.response_minutes,
                                  ge=_INPUT_LIMITS["response_minutes"]["min"], le=_INPUT_LIMITS["response_minutes"]["max"])
    saturated_hospitals: List[str] = Field(default_factory=list)


class PlanningDisruptionItem(BaseModel):
    type: Literal["surge", "heavy_rainfall", "team_unavailable", "weak_efficacy"]
    stage_id: int = Field(default=1, ge=1)
    zone: str


class PlanningReplanRequest(BaseModel):
    target_zones: List[str] = Field(default_factory=lambda: ["ZONE_NORTH", "ZONE_SLUM_LAKE"])
    weather: Literal["Clear", "Rain"] = "Clear"
    disruption_type: Literal["surge", "heavy_rainfall", "team_unavailable", "weak_efficacy"] | None = None
    disruption_stage_id: int = Field(default=1, ge=1)
    disruption_zone: str | None = None
    disruptions: List[PlanningDisruptionItem] = Field(default_factory=list)


class UncertaintyInferRequest(BaseModel):
    zone_id: str = "ZONE_SLUM_LAKE"
    day: int = Field(default=_SCENARIO_DEFAULTS.day, ge=1, le=SIMULATION_DAYS)
    rainfall_mm: float | None = Field(default=None, ge=0.0, le=500.0)
    temperature_c: float | None = Field(default=None, ge=10.0, le=50.0)
    humidity_pct: float | None = Field(default=None, ge=0.0, le=100.0)
    breteau_index: float | None = Field(default=None, ge=0.0, le=120.0)
    mobility_influx: float | None = Field(default=None, ge=0.0, le=1.0)
    clinic_access_ratio: float | None = Field(default=None, ge=0.0, le=1.0)
    daily_reported_cases: float | None = Field(default=None, ge=0.0, le=100000.0)
    suspected_cases: int | None = Field(default=None, ge=0, le=100000)
    underreporting_factor: float | None = Field(default=None, ge=1.0, le=10.0)
    field_vector_signal: bool | None = None
    hospital_strain_observed: bool | None = None


@app.get("/api/health")
def health_check() -> Dict[str, Any]:
    city = CityState()
    return {
        "status": "ok",
        "zones_count": len(city.get_zone_ids()),
        "hospitals_count": len(city.get_hospital_ids()),
        "infra_edges_count": city.infra_graph.number_of_edges(),
        "mobility_edges_count": city.mobility_graph.number_of_edges(),
    }


@app.get("/api/city/topology")
def get_city_topology() -> Dict[str, Any]:
    city = CityState()
    zones = city.zones.to_dict(orient="records") if not city.zones.empty else []
    for zone in zones:
        zone["mobility_influx"] = city.commuter_influx(zone["zone_id"])
    facilities = city.infrastructure.to_dict(orient="records") if not city.infrastructure.empty else []

    road_edges = []
    for u, v, data in city.infra_graph.edges(data=True):
        road_edges.append(
            {
                "source": u,
                "target": v,
                "distance_km": float(data.get("distance_km", 0.0)),
                "travel_time_min": float(data.get("travel_time_min", 0.0)),
            }
        )

    mobility_edges = []
    for u, v, data in city.mobility_graph.edges(data=True):
        w = float(data.get("weight", 0.0))
        if w > 0.0:
            mobility_edges.append({"source": u, "target": v, "probability": w})

    return {
        "zones": zones,
        "facilities": facilities,
        "road_edges": road_edges,
        "mobility_edges": mobility_edges,
    }


@app.get("/api/simulation/timeline")
def get_simulation_timeline(refresh: bool = False) -> Dict[str, Any]:
    days = _get_timeline(force_refresh=refresh)
    return {"total_days": len(days), "days": days}


@app.post("/api/simulation/simulate-day")
def simulate_what_if_day(req: SimulateDayRequest) -> Dict[str, Any]:
    city = CityState()
    _close_hospitals(city, req.saturated_hospitals)
    coordinator = AdaptiveDengueCoordinator(city, rl_agent=trained_policy("q_learning"))
    weather_override = {}
    if req.rainfall_mm is not None:
        weather_override["rainfall_mm"] = req.rainfall_mm
    if req.temp_c is not None:
        weather_override["temp_c"] = req.temp_c

    return _run_isolated_day(
        coordinator=coordinator,
        day=req.day,
        weather_override=weather_override or None,
        resource_override={"teams": req.teams, "kits": req.kits, "beds": req.beds},
    )


@app.post("/api/search/hospital-route")
def find_hospital_route(req: HospitalRouteRequest) -> Dict[str, Any]:
    city = CityState()
    if req.origin not in city.zone_snapshots:
        raise HTTPException(status_code=422, detail="Choose an available origin ward.")
    _close_hospitals(city, req.saturated_hospitals)
    return SearchEvaluator(city).route_patient_to_best_hospital(req.origin, REFERRAL_BEDS_REQUIRED)


@app.post("/api/search/compare")
def compare_search_algorithms(req: SearchCompareRequest) -> Dict[str, Any]:
    city = CityState()
    _close_hospitals(city, req.saturated_hospitals)

    if req.origin not in city.infra_graph or req.destination not in city.infra_graph:
        raise HTTPException(status_code=400, detail="Invalid origin or destination node ID.")

    results = [
        breadth_first_search(city.infra_graph, req.origin, req.destination).to_dict(),
        depth_first_search(city.infra_graph, req.origin, req.destination).to_dict(),
        uniform_cost_search(city.infra_graph, req.origin, req.destination).to_dict(),
        a_star_search(city.infra_graph, req.origin, req.destination).to_dict(),
    ]

    evaluator = SearchEvaluator(city)
    best_hospital_route = (
        evaluator.route_patient_to_best_hospital(req.origin, min_beds_required=req.min_beds_required)
        if req.include_hospital_diversion and req.origin in city.zone_snapshots
        else None
    )
    pathways = (
        evaluator.trace_transmission_pathways(req.origin, min_flux=0.20)
        if req.origin in city.mobility_graph
        else []
    )

    return {
        "origin": req.origin,
        "destination": req.destination,
        "comparisons": results,
        "best_hospital_diversion": best_hospital_route,
        "transmission_pathways": pathways[:6],
    }


@app.post("/api/csp/allocate")
def run_csp_allocation(req: CspAllocateRequest) -> Dict[str, Any]:
    city = CityState()
    _close_hospitals(city, req.saturated_hospitals)
    if not set(req.zone_risks).issubset(city.zone_snapshots):
        raise HTTPException(status_code=422, detail="Choose available wards for risk overrides.")
    if not set(req.zone_risks.values()) <= {"GREEN", "YELLOW", "ORANGE", "RED"}:
        raise HTTPException(status_code=422, detail="Choose GREEN, YELLOW, ORANGE or RED for ward risk.")
    city.apply_daily_observations(req.day)
    ZoneRiskEstimator().evaluate_city_surveillance(city, save_artifacts=False)
    allocator = DengueResourceAllocator(city)
    result = allocator.allocate_resources(
        zone_risks=req.zone_risks,
        available_teams=req.available_teams,
        total_kits=req.total_kits,
        total_beds=req.total_beds,
        vehicles=req.vehicles,
        spraying_units=req.spraying_units,
        response_minutes=req.response_minutes,
    )
    return result.to_dict()


@app.post("/api/planning/replan")
def run_planning_and_replan(req: PlanningReplanRequest) -> Dict[str, Any]:
    city = CityState()
    valid_zones = list(dict.fromkeys(req.target_zones))
    if not valid_zones or not set(valid_zones).issubset(city.zone_snapshots):
        raise HTTPException(status_code=422, detail="Choose one or more available target wards.")
    planner = InterventionPlanner(valid_zones)
    initial_state = {f"zone_active_{z}" for z in valid_zones}
    goals_by_zone = {
        z: {
            f"surveillance_active_{z}",
            f"breeding_containers_cleared_{z}",
            f"adult_vectors_reduced_{z}",
            f"surge_beds_mobilized_{z}",
            f"follow_up_recorded_{z}",
        }
        for z in valid_zones
    }

    plan = planner.build_multi_zone_plan(initial_state, goals_by_zone, req.weather)
    stages = planner.analyze_parallel_stages(plan)
    cpm_tasks, critical_path, duration = planner.build_cpm_schedule(plan, stages)

    replan_trace = None
    disruption_items = [item.model_dump() for item in req.disruptions]
    if req.disruption_type and not disruption_items:
        disruption_items = [{
            "stage_id": req.disruption_stage_id,
            "type": req.disruption_type,
            "zone": req.disruption_zone or valid_zones[0],
        }]
    if disruption_items:
        valid_stage_ids = {stage["stage_id"] for stage in stages}
        for item in disruption_items:
            if item["zone"] not in valid_zones:
                raise HTTPException(status_code=422, detail="Choose a disruption ward from the plan.")
            if item["stage_id"] not in valid_stage_ids:
                raise HTTPException(status_code=422, detail="Choose an existing plan stage for the disruption.")
        monitor = OnlineExecutionMonitor(valid_zones)
        replan_trace = monitor.execute_with_monitoring(stages, disruptions=disruption_items)

    return {
        "target_zones": valid_zones,
        "weather": req.weather,
        "initial_stages": stages,
        "cpm_tasks": [t.to_dict() for t in cpm_tasks],
        "critical_path": critical_path,
        "project_duration_days": duration,
        "replan_trace": replan_trace,
    }


@app.post("/api/uncertainty/infer")
def infer_bayesian_risk(req: UncertaintyInferRequest) -> Dict[str, Any]:
    city = CityState()
    if req.zone_id not in city.zone_snapshots:
        raise HTTPException(status_code=422, detail="Choose an available ward.")
    city.apply_daily_observations(req.day)
    snap = city.zone_snapshots[req.zone_id]
    zone = city.zones.set_index("zone_id").loc[req.zone_id]
    bn = DengueBayesianNetwork()
    estimator = ZoneRiskEstimator(bn)
    raw_features = {
        "rainfall_mm": snap.rainfall_mm,
        "temperature_c": snap.temp_c,
        "humidity_pct": snap.humidity_pct,
        "breteau_index": snap.breteau_index,
        "mobility_influx": city.commuter_influx(req.zone_id),
        "clinic_access_ratio": float(zone["clinic_access_ratio"]),
        "daily_reported_cases": None if snap.report_missing else snap.confirmed_cases,
        "suspected_cases": snap.suspected_cases,
        "underreporting_factor": float(zone["underreporting_factor"]),
    }
    raw_features.update(req.model_dump(exclude={"day", "zone_id"}, exclude_none=True))
    if "daily_reported_cases" in req.model_fields_set:
        raw_features["daily_reported_cases"] = req.daily_reported_cases
    res = estimator.estimate_zone_risk(req.zone_id, raw_features)
    ve = VariableElimination(bn)
    hospital_strain = ve.query("HospitalStrain", res["evidence"])

    dag_nodes = [
        {"id": name, "values": node.values, "parents": node.parents, "observed_state": res["evidence"].get(name)}
        for name, node in bn.nodes.items()
    ]
    dag_edges = [
        {"source": parent, "target": name}
        for name, node in bn.nodes.items()
        for parent in node.parents
    ]

    return {
        **res,
        "hospital_strain_posterior": hospital_strain,
        "dag": {"nodes": dag_nodes, "edges": dag_edges},
    }


@app.post("/api/scenarios/run")
def run_stress_scenarios() -> Dict[str, Any]:
    city = CityState()
    coordinator = AdaptiveDengueCoordinator(city, rl_agent=trained_policy("q_learning"))
    runner = ScenarioRunner(coordinator)
    with tempfile.TemporaryDirectory() as tmpdir:
        df = runner.run_all_scenarios(output_dir=Path(tmpdir))
    return {"total_scenarios": len(df), "scenarios": df.to_dict(orient="records")}


# Optional production SPA mount when frontend/dist exists
_FRONTEND_DIST = (get_project_root() / "frontend" / "dist").resolve()
if _FRONTEND_DIST.exists():
    assets_dir = _FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend_assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> FileResponse:
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API route not found.")
        candidate = (_FRONTEND_DIST / full_path).resolve()
        if not candidate.is_relative_to(_FRONTEND_DIST):
            raise HTTPException(status_code=404, detail="File not found.")
        if full_path and candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_FRONTEND_DIST / "index.html"))
