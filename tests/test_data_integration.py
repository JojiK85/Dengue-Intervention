import networkx as nx
from fastapi.testclient import TestClient

from api.server import app
from src.city_state import CityState
from src.module3_uncertainty import ZoneRiskEstimator
from src.scenario_inputs import SIMULATION_DAYS


def test_synthetic_data_has_valid_links_capacity_and_daily_coverage():
    city = CityState()
    zones = set(city.get_zone_ids())
    facilities = set(city.infrastructure["facility_id"])
    assert city.zones["zone_id"].is_unique and city.infrastructure["facility_id"].is_unique
    assert zones.isdisjoint(facilities)
    assert set(city.infra_graph) == zones | facilities
    assert set(city.mobility_graph) == zones
    assert nx.is_connected(city.infra_graph)
    assert all(edge["distance_km"] > 0 and edge["travel_time_min"] > 0
               for _, _, edge in city.infra_graph.edges(data=True))
    assert all(abs(total - 1) <= .001 for _, total in city.mobility_graph.out_degree(weight="weight"))
    assert all(0 <= city.commuter_influx(ward) <= 1 for ward in zones)
    assert city.infrastructure["available_beds"].between(0, city.infrastructure["total_beds"]).all()

    daily = city.weather_data
    assert not daily.duplicated(["day", "zone_id"]).any()
    assert set(zip(daily["day"], daily["zone_id"])) == {
        (day, zone) for day in range(1, SIMULATION_DAYS + 1) for zone in zones
    }
    assert daily["humidity_pct"].between(0, 100).all()
    assert daily["breteau_index"].between(0, 100).all()
    assert daily["rainfall_mm"].ge(0).all()
    assert daily["daily_reported_cases"].between(0, daily["daily_true_cases"]).all()


def test_missing_csv_case_report_is_distinct_from_zero_and_previous_day():
    city = CityState()
    ward = "ZONE_NORTH"
    city.apply_daily_observations(1)
    previous = city.zone_snapshots[ward].confirmed_cases
    assert previous == 4
    day_two = (city.weather_data["day"] == 2) & (city.weather_data["zone_id"] == ward)
    city.weather_data.loc[day_two, "daily_reported_cases"] = float("nan")
    city.apply_daily_observations(2)
    result = ZoneRiskEstimator().evaluate_city_surveillance(city, save_artifacts=False).set_index("zone_id").loc[ward]
    assert result["report_missing"]
    assert "ReportedCases" not in result["evidence"]
    assert result["evidence"]["MobilityInflux"] == "High"
    assert city.zone_snapshots[ward].confirmed_cases == 0
    assert city.zone_snapshots[ward].cumulative_cases == previous


def test_same_day_endpoints_share_pipeline_and_live_ward_evidence():
    client = TestClient(app)
    day = 14
    selected = "ZONE_EAST"
    what_if = client.post("/api/simulation/simulate-day", json={"day": day}).json()
    integrated = client.post("/api/simulate", json={"day": day, "ward": selected}).json()
    inferred = client.post("/api/uncertainty/infer", json={"day": day, "zone_id": selected}).json()
    posterior = next(row for row in integrated["posteriors"] if row["zone_id"] == selected)

    assert integrated["allocations"] == what_if["csp"]["allocation"]
    assert integrated["planning_tasks"] == what_if["planning"]["cpm_tasks"]
    assert integrated["wards"] == what_if["zones"]
    assert inferred["evidence"] == posterior["evidence"]
    assert round(inferred["p_high"], 3) == posterior["P_Risk_High"]
    assert client.post("/api/search/compare", json={"saturated_hospitals": [selected]}).status_code == 422
    assert client.post("/api/planning/replan", json={
        "target_zones": [selected], "disruption_type": "heavy_rainfall", "disruption_stage_id": 999,
    }).status_code == 422


def test_planning_tool_can_use_the_selected_wards_weather():
    client = TestClient(app)
    result = client.post("/api/simulate", json={
        "ward": "ZONE_NORTH", "citywide_rainfall_mm": 10, "observations": {"rainfall_mm": 85},
    }).json()
    assert result["weather_mode"] == "Rain"
    assert result["ward_weather"]["ZONE_NORTH"] == "Rain"
    assert result["ward_weather"]["ZONE_EAST"] == "Clear"
