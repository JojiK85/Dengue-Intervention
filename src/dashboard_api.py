"""Local API for the React simulation dashboard."""

import csv
from copy import deepcopy
from functools import lru_cache
from typing import Literal

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from src.agents import CoordinatorAgent
from src.city_state import CityState, get_project_root
from src.coordinator import AdaptiveDengueCoordinator
from src.rl.q_learning import train_agent


app = FastAPI(title="Dengue Surveillance Lab")
ROOT = get_project_root()
DIST = ROOT / "web" / "dist"


class WardObservations(BaseModel):
    confirmed_cases: int | None = Field(default=None, ge=0, le=100000)
    breteau_index: float | None = Field(default=None, ge=0, le=100)
    rainfall_mm: float | None = Field(default=None, ge=0, le=500)
    bed_occupancy_pct: int | None = Field(default=None, ge=0, le=100)


class SimulationRequest(BaseModel):
    day: int = Field(default=6, ge=1, le=30)
    ward: str = "ZONE_NORTH"
    kits: int = Field(default=350, ge=0, le=10000)
    teams: int = Field(default=5, ge=0, le=100)
    beds: int = Field(default=80, ge=0, le=10000)
    observations: WardObservations = Field(default_factory=WardObservations)
    unavailable_hospital: str | None = None
    policy: Literal["q_learning", "sarsa"] = "q_learning"
    report: str = Field(default="", max_length=2000)
    use_gemini: bool = False


@lru_cache(maxsize=2)
def trained_policy(policy: str):
    seed = 42 if policy == "q_learning" else 43
    return train_agent(algorithm=policy, episodes=150, seed=seed)[0]


@app.get("/api/config")
def config():
    city = CityState()
    agent = CoordinatorAgent()
    benchmark = ROOT / "outputs" / "tables" / "rl_baseline_comparison.csv"
    policies = []
    if benchmark.is_file():
        with benchmark.open(encoding="utf-8", newline="") as source:
            policies = list(csv.DictReader(source))

    return {
        "wards": {ward: city.infra_graph.nodes[ward]["name"] for ward in city.get_zone_ids()},
        "hospitals": {node: city.infra_graph.nodes[node]["name"] for node in city.get_hospital_ids()},
        "gemini_model": agent.gemini_model(),
        "gemini_key_configured": bool(agent._load_gemini_api_key()),
        "rl_benchmark": policies,
    }


@app.post("/api/gemini/check")
def check_gemini():
    agent = CoordinatorAgent()
    text, status = agent.refine_brief(
        "Synthetic test data. Ward North is under routine surveillance. No surge has been confirmed."
    )
    return {"model": agent.gemini_model(), "status": status, "sample": text}


@app.post("/api/simulate")
def simulate(request: SimulationRequest):
    city = CityState()
    if request.ward not in city.zone_snapshots:
        raise HTTPException(status_code=422, detail="Choose an available ward.")
    if request.unavailable_hospital is not None:
        if request.unavailable_hospital not in city.get_hospital_ids():
            raise HTTPException(status_code=422, detail="Choose an available hospital.")
        city.infra_graph.nodes[request.unavailable_hospital]["available_beds"] = 0

    coordinator = AdaptiveDengueCoordinator(city, rl_agent=deepcopy(trained_policy(request.policy)))
    result = coordinator.run_day(
        request.day,
        resource_override={"kits": request.kits, "teams": request.teams, "beds": request.beds},
        raw_reports=[request.report.strip()] if request.report.strip() else None,
        ward_overrides={request.ward: request.observations.model_dump(exclude_none=True)},
        use_gemini=request.use_gemini,
        save_artifacts=False,
    )
    return {
        **result,
        "selected_ward": request.ward,
        "wards": {ward: snapshot.to_dict() for ward, snapshot in city.zone_snapshots.items()},
        "selected_route": coordinator.search_evaluator.route_patient_to_best_hospital(request.ward),
        "policy": request.policy,
    }


if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")


@app.get("/", include_in_schema=False)
def dashboard():
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(status_code=503, detail="Build the dashboard with npm --prefix web run build.")
    return FileResponse(index)
