from io import BytesIO
import json
from urllib.error import HTTPError

from fastapi.testclient import TestClient

from api.server import app
from src import dashboard_api
from src.agents import CoordinatorAgent
from src.rl import TabularRLAgent


def test_operations_dashboard_exposes_the_five_module_simulation(monkeypatch):
    monkeypatch.setattr(dashboard_api, "trained_policy", lambda policy: TabularRLAgent(algorithm=policy))
    client = TestClient(app)

    assert client.get("/api/health").status_code == 200
    wards = client.get("/api/config?include_benchmark=false").json()["wards"]
    assert "ZONE_NORTH" in wards

    response = client.post("/api/simulate", json={"policy": "sarsa", "ward": "ZONE_NORTH"})
    assert response.status_code == 200
    result = response.json()
    assert result["policy"] == "sarsa"
    assert result["selected_route"]
    assert result["allocations"]
    assert result["planning_tasks"]
    assert "P_Risk_Mod" in result["posteriors"][0]
    assert result["rl_recommendations"]["ZONE_NORTH"]
    assert result["ward_decisions"]["ZONE_NORTH"]
    assert result["gemini_status"] == "disabled"


def test_presets_and_constraints_use_the_live_simulation_inputs(monkeypatch):
    monkeypatch.setattr(dashboard_api, "trained_policy", lambda policy: TabularRLAgent(algorithm=policy))
    client = TestClient(app)
    catalog = client.get("/api/config?include_benchmark=false").json()
    assert len(catalog["presets"]) == 9
    assert catalog["limits"]["day"]["max"] == catalog["simulation_days"]
    heavy_rain = catalog["presets"]["Heavy rainfall"]
    response = client.post("/api/simulate", json={**heavy_rain, "kits": 0, "beds": 0})
    assert response.status_code == 200
    result = response.json()
    assert result["selected_route"] == result["ward_routes"][heavy_rain["ward"]]
    assert all(ward["rainfall_mm"] == heavy_rain["citywide_rainfall_mm"] for ward in result["wards"].values())
    assert not {"laboratory_testing", "hospital_preparation"} & {task["action_type"] for task in result["planning_tasks"]}
    assert any("diagnostic kits" in item["reason"] for item in result["planning_deferred"])
    assert "Policy and agent proposals" in result["sitrep"]


def test_command_center_shares_evidence_replanning_and_policy_history(monkeypatch):
    monkeypatch.setattr(dashboard_api, "trained_policy", lambda policy: TabularRLAgent(algorithm=policy))
    client = TestClient(app)
    payload = {
        "ward": "ZONE_NORTH", "teams": 1, "vehicles": 1,
        "recent_intervention": "inspect_breeding_sites",
        "report": "Health worker in North Ward found stagnant water in open drains.",
        "observations": {"report_missing": True, "suspected_cases": 8,
                         "breteau_index": 35, "follow_up_breteau_index": 31},
    }
    response = client.post("/api/simulate", json=payload)
    assert response.status_code == 200
    result = response.json()
    ward = payload["ward"]
    posterior = next(row for row in result["posteriors"] if row["zone_id"] == ward)
    assert posterior["report_missing"] and posterior["suspected_cases"] == 8
    assert "ReportedCases" not in posterior["evidence"]
    assert posterior["evidence"]["SuspectedCases"] == "Present"
    assert posterior["evidence"]["FieldVectorSignal"] == "Present"
    assert result["planning_monitor"][ward]["status"] == "reassessment_needed"
    assert all(stage["total_teams_required"] <= 1 for stage in result["planning_stages"])
    assert any(task["action_type"] == "repeat_inspection" for task in result["planning_tasks"])
    assert result["rl_recommendations"][ward]["state"][-1] == 3
    assert result["advisories"][ward]["odia_advisory"] != result["advisories"][ward]["english_advisory"]
    assert sum(row["vehicles"] for row in result["allocations"].values()) <= 1
    payload["observations"]["confirmed_cases"] = 0
    assert client.post("/api/simulate", json=payload).status_code == 422


def test_simulation_uses_ward_overrides_before_inference_and_keeps_raw_report_private(monkeypatch):
    monkeypatch.setattr(dashboard_api, "trained_policy", lambda policy: TabularRLAgent(algorithm=policy))
    request = dashboard_api.SimulationRequest(
        day=1,
        ward="ZONE_NORTH",
        observations={"confirmed_cases": 65},
        report="WhatsApp rumor from North Ward. Call 9876543210.",
        kits=30,
    )
    result = dashboard_api.simulate(request)

    assert result["wards"]["ZONE_NORTH"]["confirmed_cases"] == 65
    assert next(row for row in result["posteriors"] if row["zone_id"] == "ZONE_NORTH")["confirmed_cases"] == 65
    assert result["csp_is_relaxed"] is True
    assert result["field_reports"][0]["needs_verification"] is True
    assert "9876543210" not in json.dumps(result)
    assert result["gemini_status"] == "disabled"


def test_gemini_check_uses_supported_model_and_request_header(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.0-flash")

    def respond(request, timeout):
        assert request.full_url.endswith("/gemini-3.5-flash-lite:generateContent")
        assert "test-key" not in request.full_url
        assert request.get_header("X-goog-api-key") == "test-key"
        assert "Synthetic test data" in request.data.decode()
        assert json.loads(request.data)["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "MINIMAL"
        return BytesIO(b'{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"Test brief."}]}}]}')

    monkeypatch.setattr("urllib.request.urlopen", respond)
    result = dashboard_api.check_gemini()
    assert result == {"model": "gemini-3.5-flash-lite", "status": "ok", "sample": "Test brief."}


def test_gemini_quota_returns_safe_status(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    def reject(request, timeout):
        raise HTTPError(request.full_url, 429, "Quota limit details", None, None)

    monkeypatch.setattr("urllib.request.urlopen", reject)
    assert CoordinatorAgent().refine_brief("Synthetic test") == (None, "rate_limited")
