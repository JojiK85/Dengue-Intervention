from fastapi.testclient import TestClient

from api.server import app

client = TestClient(app)


def test_health_and_topology():
    health = client.get("/api/health")
    assert health.status_code == 200
    h_data = health.json()
    assert h_data["status"] == "ok"
    assert h_data["zones_count"] == 6
    assert h_data["hospitals_count"] == 3

    topo = client.get("/api/city/topology")
    assert topo.status_code == 200
    t_data = topo.json()
    assert len(t_data["zones"]) == 6
    assert len(t_data["facilities"]) == 5
    assert len(t_data["road_edges"]) >= 20
    assert len(t_data["mobility_edges"]) > 0


def test_timeline_and_what_if_simulation():
    timeline = client.get("/api/simulation/timeline")
    assert timeline.status_code == 200
    tl_data = timeline.json()
    assert tl_data["total_days"] == 30
    assert tl_data["days"][13]["weather_regime"] == "Monsoon Surge"

    what_if = client.post(
        "/api/simulation/simulate-day",
        json={
            "day": 14,
            "rainfall_mm": 90.0,
            "teams": 2,
            "kits": 120,
            "beds": 40,
            "saturated_hospitals": ["HOSP_CIVIL_CENTRAL"],
        },
    )
    assert what_if.status_code == 200
    sim = what_if.json()
    assert sim["day"] == 14
    assert sim["weather_mode"] == "Rain"
    assert sim["csp"]["is_relaxed"] is True
    assert len(sim["sitrep"]) > 50


def test_search_compare_endpoint():
    resp = client.post(
        "/api/search/compare",
        json={
            "origin": "ZONE_NORTH",
            "destination": "HOSP_CIVIL_CENTRAL",
            "saturated_hospitals": ["HOSP_NORTH_SUBDIV"],
            "min_beds_required": 1,
            "day": 14,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["comparisons"]) == 4
    assert data["best_hospital_diversion"]["assigned_hospital"] != "HOSP_NORTH_SUBDIV"


def test_overview_referral_and_ward_search_have_separate_inputs():
    request = {"origin": "ZONE_CENTRAL"}
    ordinary = client.post("/api/search/hospital-route", json=request).json()
    current_hospital = ordinary["assigned_hospital"]
    diverted = client.post("/api/search/hospital-route", json={
        **request, "saturated_hospitals": [current_hospital],
    }).json()
    assert diverted["assigned_hospital"] != current_hospital
    assert diverted["path"][0] == request["origin"]
    assert client.post("/api/search/hospital-route", json=request).json()["assigned_hospital"] == current_hospital
    assert client.post("/api/search/hospital-route", json={"origin": current_hospital}).status_code == 422

    comparison = client.post("/api/search/compare", json={
        **request, "destination": "ZONE_NORTH", "include_hospital_diversion": False,
    }).json()
    assert comparison["best_hospital_diversion"] is None
    assert len(comparison["comparisons"]) == 4


def test_csp_planning_uncertainty_and_scenarios():
    csp_resp = client.post(
        "/api/csp/allocate",
        json={
            "zone_risks": {
                "ZONE_CENTRAL": "RED",
                "ZONE_EAST": "RED",
                "ZONE_NORTH": "RED",
                "ZONE_SLUM_LAKE": "RED",
                "ZONE_SOUTH": "RED",
                "ZONE_WEST": "RED",
            },
            "available_teams": 1,
            "total_kits": 30,
            "total_beds": 20,
        },
    )
    assert csp_resp.status_code == 200
    assert csp_resp.json()["status"] == "INFEASIBLE_RELAXED"

    plan_resp = client.post(
        "/api/planning/replan",
        json={
            "target_zones": ["ZONE_NORTH"],
            "weather": "Clear",
            "disruption_type": "heavy_rainfall",
            "disruption_stage_id": 1,
            "disruption_zone": "ZONE_NORTH",
        },
    )
    assert plan_resp.status_code == 200
    p_data = plan_resp.json()
    assert p_data["project_duration_days"] > 0
    assert p_data["replan_trace"]["replanning_events_count"] == 1

    unc_resp = client.post(
        "/api/uncertainty/infer",
        json={
            "zone_id": "ZONE_SLUM_LAKE",
            "rainfall_mm": 65.0,
            "temperature_c": 29.0,
            "humidity_pct": 85.0,
            "breteau_index": 40.0,
            "mobility_influx": 0.30,
            "clinic_access_ratio": 0.28,
            "daily_reported_cases": 2.0,
            "underreporting_factor": 4.8,
        },
    )
    assert unc_resp.status_code == 200
    u_data = unc_resp.json()
    assert u_data["underreporting_detected"] is True
    assert {node["id"] for node in u_data["dag"]["nodes"]} >= {"ReportedCases", "SuspectedCases", "TrueRisk"}

    scen_resp = client.post("/api/scenarios/run")
    assert scen_resp.status_code == 200
    s_data = scen_resp.json()
    assert s_data["total_scenarios"] == 8
