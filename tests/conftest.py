import pytest


@pytest.fixture(autouse=True)
def disable_live_gemini(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "your_gemini_api_key_here")
