from io import BytesIO
import json
from urllib.error import HTTPError

from src import dashboard_api
from src.agents import CoordinatorAgent
from src.rl import TabularRLAgent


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
        assert request.full_url.endswith("/gemini-3.6-flash:generateContent")
        assert "test-key" not in request.full_url
        assert request.get_header("X-goog-api-key") == "test-key"
        assert "Synthetic test data" in request.data.decode()
        assert json.loads(request.data)["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "MINIMAL"
        return BytesIO(b'{"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"Test brief."}]}}]}')

    monkeypatch.setattr("urllib.request.urlopen", respond)
    result = dashboard_api.check_gemini()
    assert result == {"model": "gemini-3.6-flash", "status": "ok", "sample": "Test brief."}


def test_gemini_quota_returns_safe_status(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")

    def reject(request, timeout):
        raise HTTPError(request.full_url, 429, "Quota limit details", None, None)

    monkeypatch.setattr("urllib.request.urlopen", reject)
    assert CoordinatorAgent().refine_brief("Synthetic test") == (None, "rate_limited")
