from __future__ import annotations

import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.city_state import CityState, get_project_root, setup_logger
from src.coordinator import AdaptiveDengueCoordinator, generate_deterministic_sitrep
from src.dashboard_api import simulation_router, trained_policy
from src.scenario_inputs import SimulationRequest, input_limits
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


def _weather_regime(day: int) -> str:
    if 11 <= day <= 15:
        return "Monsoon Surge"
    if 20 <= day <= 24:
        return "Heatwave"
    return "Baseline"


def _apply_day_weather(city_state: CityState, day: int) -> None:
    if not city_state.weather_data.empty:
        day_weather = city_state.weather_data[city_state.weather_data["day"] == day]
        for _, row in day_weather.iterrows():
            zid = str(row["zone_id"])
            if zid in city_state.zone_snapshots:
                snap = city_state.zone_snapshots[zid]
                snap.rainfall_mm = float(row.get("rainfall_mm", 10.0))
                snap.temp_c = float(row.get("temperature_c", 29.0))
                snap.humidity_pct = float(row.get("humidity_pct", 72.0))
                snap.breteau_index = float(row.get("breteau_index", 15.0))
                snap.confirmed_cases = float(row.get("daily_reported_cases", 5.0))


def _run_isolated_day(
    city_state: CityState,
    day: int,
    weather_override: Optional[Dict[str, float]] = None,
    resource_override: Optional[Dict[str, int]] = None,
    saturated_hospitals: Optional[List[str]] = None,
) -> Dict[str, Any]:
    city_state.current_day = day
    for snap in city_state.zone_snapshots.values():
        snap.day = day

    _apply_day_weather(city_state, day)

    if weather_override:
        for snap in city_state.zone_snapshots.values():
            if weather_override.get("rainfall_mm") is not None:
                snap.rainfall_mm = float(weather_override["rainfall_mm"])
            if weather_override.get("temp_c") is not None:
                snap.temp_c = float(weather_override["temp_c"])

    if saturated_hospitals:
        for hid in saturated_hospitals:
            if hid in city_state.infra_graph.nodes:
                city_state.infra_graph.nodes[hid]["available_beds"] = 0

    risk_estimator = ZoneRiskEstimator()
    with tempfile.TemporaryDirectory() as tmpdir:
        risk_estimator.evaluate_city_surveillance(city_state, output_dir=Path(tmpdir))

    zone_risks = {zid: snap.alert_level for zid, snap in city_state.zone_snapshots.items()}
    avail_teams = int(resource_override.get("teams", 5)) if resource_override else 5
    avail_kits = int(resource_override.get("kits", 350)) if resource_override else 350
    avail_beds = int(resource_override.get("beds", 80)) if resource_override else 80

    csp_allocator = DengueResourceAllocator(city_state)
    csp_result = csp_allocator.allocate_resources(
        zone_risks=zone_risks,
        available_teams=avail_teams,
        total_kits=avail_kits,
        total_beds=avail_beds,
    )

    for zid, alloc in csp_result.allocation.items():
        if zid in city_state.zone_snapshots:
            city_state.zone_snapshots[zid].teams_active = alloc.get("teams", 0)
            city_state.zone_snapshots[zid].kits_remaining = alloc.get("kits", 0)

    search_evaluator = SearchEvaluator(city_state)
    routing_actions: List[Dict[str, Any]] = []
    for zid, snap in city_state.zone_snapshots.items():
        if snap.alert_level in ["RED", "ORANGE"]:
            routing_actions.append(search_evaluator.route_patient_to_best_hospital(zid, min_beds_required=2))

    target_zones = city_state.get_zone_ids()
    planner = InterventionPlanner(target_zones)
    goals_by_zone: Dict[str, set] = {}
    for zid, snap in city_state.zone_snapshots.items():
        if snap.alert_level in ["RED", "ORANGE"]:
            goals_by_zone[zid] = {
                f"surveillance_active_{zid}",
                f"breeding_containers_cleared_{zid}",
                f"adult_vectors_reduced_{zid}",
                f"surge_beds_mobilized_{zid}",
            }
        else:
            goals_by_zone[zid] = {f"surveillance_active_{zid}"}

    initial_state = {f"zone_active_{zid}" for zid in target_zones}
    current_weather = (
        "Rain"
        if any(s.rainfall_mm >= 50.0 for s in city_state.zone_snapshots.values())
        else "Clear"
    )
    multi_zone_plan = planner.build_multi_zone_plan(initial_state, goals_by_zone, current_weather)
    stages = planner.analyze_parallel_stages(multi_zone_plan)
    cpm_tasks, critical_path, project_duration = planner.build_cpm_schedule(multi_zone_plan)
    sitrep_text = generate_deterministic_sitrep(city_state, day, csp_result.status, critical_path)

    hospitals = []
    for n, d in city_state.infra_graph.nodes(data=True):
        if d.get("node_type") == "hospital":
            hospitals.append(
                {
                    "facility_id": n,
                    "name": d.get("name", n),
                    "total_beds": int(d.get("total_beds", 0)),
                    "available_beds": int(d.get("available_beds", 0)),
                }
            )

    return {
        "day": day,
        "weather_regime": _weather_regime(day),
        "weather_mode": current_weather,
        "city_summary": city_state.get_summary_snapshot(),
        "zones": {zid: snap.to_dict() for zid, snap in sorted(city_state.zone_snapshots.items())},
        "hospitals": hospitals,
        "csp": csp_result.to_dict(),
        "routing_actions": routing_actions,
        "planning": {
            "stages_count": len(stages),
            "stages": stages,
            "cpm_tasks": [t.to_dict() for t in cpm_tasks],
            "critical_path": critical_path,
            "project_duration_days": project_duration,
        },
        "sitrep": sitrep_text,
    }


def _get_timeline(force_refresh: bool = False) -> List[Dict[str, Any]]:
    global _TIMELINE_CACHE
    if _TIMELINE_CACHE is None or force_refresh:
        city = CityState()
        _TIMELINE_CACHE = [_run_isolated_day(city, d) for d in range(1, 31)]
    return _TIMELINE_CACHE


class SimulateDayRequest(BaseModel):
    day: int = Field(default=14, ge=1, le=30)
    rainfall_mm: Optional[float] = Field(default=None, ge=0.0, le=300.0)
    temp_c: Optional[float] = Field(default=None, ge=10.0, le=50.0)
    teams: int = Field(default=5, ge=0, le=20)
    kits: int = Field(default=350, ge=0, le=2000)
    beds: int = Field(default=80, ge=0, le=500)
    saturated_hospitals: List[str] = Field(default_factory=list)


class SearchCompareRequest(BaseModel):
    origin: str = "ZONE_SOUTH"
    destination: str = "HOSP_CIVIL_CENTRAL"
    saturated_hospitals: List[str] = Field(default_factory=list)
    min_beds_required: int = Field(default=2, ge=1, le=50)
    day: int = Field(default=14, ge=1, le=30)


_INPUT_LIMITS = input_limits()
_SCENARIO_DEFAULTS = SimulationRequest()


class CspAllocateRequest(BaseModel):
    zone_risks: Dict[str, str] = Field(
        default_factory=lambda: {
            "ZONE_CENTRAL": "YELLOW",
            "ZONE_EAST": "ORANGE",
            "ZONE_NORTH": "RED",
            "ZONE_SLUM_LAKE": "RED",
            "ZONE_SOUTH": "ORANGE",
            "ZONE_WEST": "GREEN",
        }
    )
    available_teams: int = Field(default=_SCENARIO_DEFAULTS.teams, ge=0, le=_INPUT_LIMITS["teams"]["max"])
    total_kits: int = Field(default=_SCENARIO_DEFAULTS.kits, ge=0, le=_INPUT_LIMITS["kits"]["max"])
    total_beds: int = Field(default=_SCENARIO_DEFAULTS.beds, ge=0, le=_INPUT_LIMITS["beds"]["max"])
    vehicles: int = Field(default=_SCENARIO_DEFAULTS.vehicles, ge=0, le=_INPUT_LIMITS["vehicles"]["max"])
    spraying_units: int | None = Field(default=None, ge=0, le=_INPUT_LIMITS["spraying_units"]["max"])
    response_minutes: int = Field(default=_SCENARIO_DEFAULTS.response_minutes,
                                  ge=_INPUT_LIMITS["response_minutes"]["min"], le=_INPUT_LIMITS["response_minutes"]["max"])
    saturated_hospitals: List[str] = Field(default_factory=list)


class PlanningReplanRequest(BaseModel):
    target_zones: List[str] = Field(default_factory=lambda: ["ZONE_NORTH", "ZONE_SLUM_LAKE"])
    weather: str = "Clear"
    disruption_type: Optional[str] = None
    disruption_stage_id: int = Field(default=1, ge=1)
    disruption_zone: str = "ZONE_NORTH"


class UncertaintyInferRequest(BaseModel):
    zone_id: str = "ZONE_SLUM_LAKE"
    rainfall_mm: float = Field(default=62.0, ge=0.0, le=300.0)
    temperature_c: float = Field(default=28.5, ge=10.0, le=50.0)
    humidity_pct: float = Field(default=84.0, ge=0.0, le=100.0)
    breteau_index: float = Field(default=38.0, ge=0.0, le=120.0)
    mobility_influx: float = Field(default=0.28, ge=0.0, le=1.0)
    clinic_access_ratio: float = Field(default=0.28, ge=0.0, le=1.0)
    daily_reported_cases: float | None = Field(default=3.0, ge=0.0, le=500.0)
    suspected_cases: int | None = Field(default=None, ge=0, le=100000)
    underreporting_factor: float = Field(default=4.8, ge=1.0, le=10.0)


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
    weather_override = {}
    if req.rainfall_mm is not None:
        weather_override["rainfall_mm"] = req.rainfall_mm
    if req.temp_c is not None:
        weather_override["temp_c"] = req.temp_c

    return _run_isolated_day(
        city_state=city,
        day=req.day,
        weather_override=weather_override or None,
        resource_override={"teams": req.teams, "kits": req.kits, "beds": req.beds},
        saturated_hospitals=req.saturated_hospitals,
    )


@app.post("/api/search/compare")
def compare_search_algorithms(req: SearchCompareRequest) -> Dict[str, Any]:
    city = CityState()
    _apply_day_weather(city, req.day)
    for hid in req.saturated_hospitals:
        if hid in city.infra_graph.nodes:
            city.infra_graph.nodes[hid]["available_beds"] = 0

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
        if req.origin in city.zone_snapshots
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
    for node in req.saturated_hospitals:
        if node not in city.get_hospital_ids():
            raise HTTPException(status_code=422, detail="Choose an available hospital.")
        city.infra_graph.nodes[node]["available_beds"] = 0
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
    valid_zones = [z for z in req.target_zones if z in city.zone_snapshots] or city.get_zone_ids()[:2]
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
    if req.disruption_type:
        monitor = OnlineExecutionMonitor(valid_zones)
        disruptions = [
            {
                "stage_id": req.disruption_stage_id,
                "type": req.disruption_type,
                "zone": req.disruption_zone if req.disruption_zone in valid_zones else valid_zones[0],
            }
        ]
        replan_trace = monitor.execute_with_monitoring(stages, disruptions=disruptions)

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
    bn = DengueBayesianNetwork()
    estimator = ZoneRiskEstimator(bn)
    raw_features = {
        "rainfall_mm": req.rainfall_mm,
        "temperature_c": req.temperature_c,
        "humidity_pct": req.humidity_pct,
        "breteau_index": req.breteau_index,
        "mobility_influx": req.mobility_influx,
        "clinic_access_ratio": req.clinic_access_ratio,
        "daily_reported_cases": req.daily_reported_cases,
        "suspected_cases": req.suspected_cases,
        "underreporting_factor": req.underreporting_factor,
    }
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
