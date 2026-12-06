"""Local API for the React simulation dashboard."""

from copy import deepcopy
from functools import lru_cache

from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from src.agents import CoordinatorAgent
from src.city_state import CityState, get_project_root
from src.coordinator import AdaptiveDengueCoordinator
from src.rl.q_learning import train_agent
from src.rl.dengue_env import ACTIONS
from src.rl.rl_baselines import evaluate_all_policies
from src.scenario_inputs import SIMULATION_DAYS, SimulationRequest, input_limits, run_scenario, scenario_presets


app = FastAPI(title="Dengue Surveillance Lab")
simulation_router = APIRouter()
ROOT = get_project_root()
DIST = ROOT / "web" / "dist"


@lru_cache(maxsize=2)
def trained_policy(policy: str):
    seed = 42 if policy == "q_learning" else 43
    return train_agent(algorithm=policy, seed=seed)[0]


@lru_cache(maxsize=1)
def policy_benchmark():
    return evaluate_all_policies(trained_policy("q_learning"), trained_policy("sarsa"),
                                 save_artifacts=False).to_dict(orient="records")


@lru_cache(maxsize=1)
def best_policy_name() -> str:
    scores = {row["policy"]: row["mean_reward"] for row in policy_benchmark()}
    q_score = scores.get("Q-Learning (Trained)", float("-inf"))
    s_score = scores.get("SARSA (Trained)", float("-inf"))
    return "sarsa" if s_score > q_score else "q_learning"


@simulation_router.get("/api/policies/benchmark")
def benchmark():
    return policy_benchmark()


@simulation_router.get("/api/config")
def config(include_benchmark: bool = True):
    city = CityState()
    agent = CoordinatorAgent()
    return {
        "wards": {ward: city.infra_graph.nodes[ward]["name"] for ward in city.get_zone_ids()},
        "hospitals": {node: city.infra_graph.nodes[node]["name"] for node in city.get_hospital_ids()},
        "gemini_model": agent.gemini_model(),
        "gemini_key_configured": bool(agent._load_gemini_api_key()),
        "interventions": ACTIONS,
        "defaults": {**SimulationRequest().model_dump(), "policy": best_policy_name()},
        "presets": scenario_presets(city),
        "simulation_days": SIMULATION_DAYS,
        "limits": input_limits(),
        "rl_benchmark": policy_benchmark() if include_benchmark else [],
    }


@simulation_router.post("/api/gemini/check")
def check_gemini():
    agent = CoordinatorAgent()
    text, status = agent.refine_brief(
        "Synthetic test data. Ward North is under routine surveillance. No surge has been confirmed."
    )
    return {"model": agent.gemini_model(), "status": status, "sample": text}


@simulation_router.post("/api/simulate")
def simulate(request: SimulationRequest):
    city = CityState()
    if request.ward not in city.zone_snapshots:
        raise HTTPException(status_code=422, detail="Choose an available ward.")
    if request.recent_intervention is not None and request.recent_intervention not in ACTIONS:
        raise HTTPException(status_code=422, detail="Choose a valid completed intervention.")
    if request.unavailable_hospital is not None and request.unavailable_hospital not in city.get_hospital_ids():
        raise HTTPException(status_code=422, detail="Choose an available hospital.")

    chosen_policy = request.policy or best_policy_name()
    coordinator = AdaptiveDengueCoordinator(city, rl_agent=deepcopy(trained_policy(chosen_policy)))
    result = run_scenario(request, coordinator)
    reserved_by_hospital: Dict[str, int] = {}
    for alloc in result.get("allocations", {}).values():
        for hid, count in alloc.get("hospital_beds", {}).items():
            reserved_by_hospital[hid] = reserved_by_hospital.get(hid, 0) + int(count)
    hospitals = []
    for node in city.get_hospital_ids():
        initial_avail = int(city.infra_graph.nodes[node].get("available_beds", 0))
        reserved = reserved_by_hospital.get(node, 0)
        hospitals.append({
            "facility_id": node,
            "name": city.infra_graph.nodes[node]["name"],
            "total_beds": int(city.infra_graph.nodes[node].get("total_beds", 0)),
            "initial_available_beds": initial_avail,
            "csp_reserved_beds": reserved,
            "available_beds": max(0, initial_avail - reserved),
        })
    return {
        **result,
        "hospitals": hospitals,
        "selected_ward": request.ward,
        "wards": {ward: snapshot.to_dict() for ward, snapshot in city.zone_snapshots.items()},
        "selected_route": result["ward_routes"][request.ward],
        "policy": chosen_policy,
    }


app.include_router(simulation_router)

if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/", include_in_schema=False)
def dashboard():
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(status_code=503, detail="Build the dashboard with npm --prefix web run build.")
    return FileResponse(index)
