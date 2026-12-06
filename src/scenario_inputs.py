"""Scenario inputs shared by the website and the evaluation runner."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from src.city_state import REFERRAL_BEDS_REQUIRED, CityState
from src.coordinator import AdaptiveDengueCoordinator
from src.module1_search import SearchEvaluator


SIMULATION_DAYS = 30


class WardObservations(BaseModel):
    confirmed_cases: int | None = Field(default=None, ge=0, le=100000)
    breteau_index: float | None = Field(default=None, ge=0, le=100)
    rainfall_mm: float | None = Field(default=None, ge=0, le=500)
    temperature_c: float | None = Field(default=None, ge=10, le=50)
    humidity_pct: float | None = Field(default=None, ge=0, le=100)
    bed_occupancy_pct: int | None = Field(default=None, ge=0, le=100)
    report_missing: bool = False
    suspected_cases: int | None = Field(default=None, ge=0, le=100000)
    follow_up_breteau_index: float | None = Field(default=None, ge=0, le=100)

    @model_validator(mode="after")
    def validate_report(self):
        if self.report_missing and self.confirmed_cases is not None:
            raise ValueError("A missing report cannot also supply a confirmed case count.")
        return self


class SimulationRequest(BaseModel):
    day: int = Field(default=1, ge=1, le=SIMULATION_DAYS)
    ward: str = "ZONE_NORTH"
    kits: int = Field(default=1900, ge=0, le=10000)
    teams: int = Field(default=5, ge=0, le=100)
    beds: int = Field(default=80, ge=0, le=10000)
    vehicles: int = Field(default=5, ge=0, le=100)
    spraying_units: int | None = Field(default=None, ge=0, le=100)
    response_minutes: int = Field(default=30, ge=1, le=180)
    observations: WardObservations = Field(default_factory=WardObservations)
    citywide_rainfall_mm: float | None = Field(default=None, ge=0, le=500)
    unavailable_hospital: str | None = None
    policy: Literal["q_learning", "sarsa"] | None = None
    report: str = Field(default="", max_length=2000)
    use_gemini: bool | None = None
    recent_intervention: str | None = None


def scenario_presets(city: CityState) -> dict[str, dict]:
    referral = SearchEvaluator(city).route_patient_to_best_hospital(
        "ZONE_CENTRAL", min_beds_required=REFERRAL_BEDS_REQUIRED,
    )
    eligible = referral.get("available_beds", 0) >= REFERRAL_BEDS_REQUIRED
    return {
        "Daily baseline": {},
        "Sudden case surge": {"day": 1, "ward": "ZONE_NORTH", "observations": {"confirmed_cases": 65}},
        "Possible under-reporting": {
            "day": 2, "ward": "ZONE_SOUTH",
            "observations": {"confirmed_cases": 2, "breteau_index": 45, "rainfall_mm": 55},
        },
        "Mosquito-density spike": {"day": 3, "ward": "ZONE_EAST", "observations": {"breteau_index": 48}},
        "Heavy rainfall": {
            "day": 4, "ward": "ZONE_NORTH", "citywide_rainfall_mm": 85,
            "observations": {"confirmed_cases": 65, "breteau_index": 48},
        },
        "Diagnostic-kit shortage": {"day": 5, "kits": 30},
        "Field-team outage": {"day": 14, "teams": 1},
        "Hospital crowding": {
            "day": 7, "ward": "ZONE_CENTRAL", "observations": {"bed_occupancy_pct": 100},
            "unavailable_hospital": referral.get("assigned_hospital") if eligible else None,
        },
        "Misleading citizen report": {
            "day": 8, "ward": "ZONE_WEST", "observations": {"confirmed_cases": 1},
            "report": "Forwarded message claims hundreds of deaths in West Ward and an impending lockdown.",
        },
    }


def input_limits() -> dict[str, dict[str, int]]:
    fields = {**SimulationRequest.model_json_schema()["properties"],
              **WardObservations.model_json_schema()["properties"]}
    limits = {}
    for name, schema in fields.items():
        for variant in schema.get("anyOf", [schema]):
            if "minimum" in variant or "maximum" in variant:
                limits[name] = {key: variant[bound] for key, bound in
                                (("min", "minimum"), ("max", "maximum")) if bound in variant}
    return limits


def run_scenario(
    request: SimulationRequest,
    coordinator: AdaptiveDengueCoordinator,
    *,
    refine_advisories: bool = True,
) -> dict:
    if request.unavailable_hospital:
        coordinator.city_state.infra_graph.nodes[request.unavailable_hospital]["available_beds"] = 0
    use_gemini = (
        bool(coordinator.multi_agent_coordinator._load_gemini_api_key())
        if request.use_gemini is None
        else request.use_gemini
    )
    return coordinator.run_day(
        request.day,
        weather_override={"rainfall_mm": request.citywide_rainfall_mm} if request.citywide_rainfall_mm is not None else None,
        resource_override={name: getattr(request, name) for name in
                           ("kits", "teams", "beds", "vehicles", "spraying_units", "response_minutes")},
        raw_reports=[request.report.strip()] if request.report.strip() else None,
        ward_overrides={request.ward: request.observations.model_dump(exclude_unset=True, exclude_none=True)},
        recent_interventions={request.ward: request.recent_intervention} if request.recent_intervention else None,
        use_gemini=use_gemini,
        refine_advisories=refine_advisories,
        save_artifacts=False,
    )
