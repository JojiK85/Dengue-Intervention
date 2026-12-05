"""CoordinatorAgent reconciling specialist agents and Modules 1-4."""

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
from typing import Dict, List, Optional
import urllib.request

from src.city_state import CityState
from .advisory_generator import CitizenCommunicationAgent
from .field_parser import ParsedFieldReport, parse_field_report
from .specialist_agents import (
    AgentRecommendation,
    FieldWorkerAgent,
    HospitalAgent,
    LaboratoryAgent,
    MosquitoControlAgent,
    PublicHealthAgent,
)

PRIORITY_RANK = {"HIGH": 3, "MEDIUM": 2, "LOW": 1}


@dataclass
class DailyMultiAgentPlan:
    day: int
    engine_mode: str
    parsed_reports: List[ParsedFieldReport] = field(default_factory=list)
    recommendations: List[AgentRecommendation] = field(default_factory=list)
    ward_decisions: Dict[str, Dict[str, object]] = field(default_factory=dict)
    advisories: Dict[str, Dict[str, str]] = field(default_factory=dict)
    executive_brief: str = ""


class CoordinatorAgent:
    """Combines all 5 specialist agents + advisory builder with zero-credential default."""

    def __init__(self):
        self.hospital_agent = HospitalAgent()
        self.lab_agent = LaboratoryAgent()
        self.field_agent = FieldWorkerAgent()
        self.mosquito_agent = MosquitoControlAgent()
        self.public_health_agent = PublicHealthAgent()
        self.comms_agent = CitizenCommunicationAgent()

    def _load_gemini_api_key(self) -> Optional[str]:
        """Read GEMINI_API_KEY from environment or local untracked .env file."""
        key = os.getenv("GEMINI_API_KEY")
        if key:
            return key.strip()
        for base in (Path.cwd(), Path(__file__).resolve().parents[2]):
            env_file = base / ".env"
            if env_file.is_file():
                for line in env_file.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if line.startswith("GEMINI_API_KEY="):
                        val = line.split("=", 1)[1].strip().strip('"').strip("'")
                        if val and val != "your_gemini_api_key_here":
                            return val
        return None

    def _optional_gemini_refine(self, summary_prompt: str) -> Optional[str]:
        """Optional Gemini API phrasing hook; returns None when offline or unconfigured."""
        api_key = self._load_gemini_api_key()
        if not api_key:
            return None
        model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash")
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        payload = json.dumps({
            "contents": [{
                "parts": [{
                    "text": (
                        "Summarize these municipal dengue surveillance facts calmly in 2 sentences "
                        "without inventing numbers or causing panic:\n" + summary_prompt
                    )
                }]
            }],
            "generationConfig": {"temperature": 0.2, "maxOutputTokens": 180},
        }).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data["candidates"][0]["content"]["parts"][0]["text"].strip()
        except Exception:
            return None

    def coordinate_day(
        self,
        city_state: CityState,
        day: int,
        csp_kits: Dict[str, int],
        critical_path: List[str],
        rl_recommendations: Dict[str, Dict[str, object]],
        raw_reports: Optional[List[str]] = None,
    ) -> DailyMultiAgentPlan:
        parsed_reports: List[ParsedFieldReport] = []
        for text in raw_reports or []:
            parsed = parse_field_report(text)
            if parsed.ward_id in city_state.zone_snapshots:
                snap = city_state.zone_snapshots[parsed.ward_id]
                parsed = parse_field_report(
                    text,
                    known_confirmed_cases=snap.confirmed_cases,
                    known_breteau_index=snap.breteau_index,
                )
            parsed_reports.append(parsed)

        all_recs: List[AgentRecommendation] = []
        ward_decisions: Dict[str, Dict[str, object]] = {}
        advisories: Dict[str, Dict[str, str]] = {}

        for ward_id, snap in sorted(city_state.zone_snapshots.items()):
            rl_info = rl_recommendations.get(ward_id, {"action": "monitor_area_further", "q_value": 0.0})
            ward_recs = [
                self.hospital_agent.evaluate(snap),
                self.lab_agent.evaluate(snap, csp_kits.get(ward_id, 0)),
                self.field_agent.evaluate(snap, parsed_reports),
                self.mosquito_agent.evaluate(snap, critical_path),
                self.public_health_agent.evaluate(snap, str(rl_info["action"]), float(rl_info["q_value"])),
            ]
            all_recs.extend(ward_recs)

            # Reconcile by highest operational priority, preferring RL action on ties
            best_rec = max(ward_recs, key=lambda r: (PRIORITY_RANK.get(r.priority, 1), r.agent_name == "PublicHealthAgent"))
            provenance = sorted({tag for rec in ward_recs for tag in rec.provenance_tags})
            ward_decisions[ward_id] = {
                "selected_action": best_rec.recommended_action,
                "priority": best_rec.priority,
                "lead_agent": best_rec.agent_name,
                "rationale": best_rec.rationale,
                "provenance_tags": provenance,
            }
            advisories[ward_id] = self.comms_agent.generate_ward_advisory(snap, best_rec.recommended_action)

        high_wards = [w for w, d in ward_decisions.items() if d["priority"] == "HIGH"]
        det_brief = (
            f"Day {day} Multi-Agent Reconciliation: {len(high_wards)} HIGH-priority ward(s) "
            f"({', '.join(high_wards) if high_wards else 'None'}); "
            f"{len(parsed_reports)} field report(s) audited."
        )
        gemini_brief = self._optional_gemini_refine(det_brief)
        engine_mode = "gemini_refined" if gemini_brief else "deterministic_grounded"

        return DailyMultiAgentPlan(
            day=day,
            engine_mode=engine_mode,
            parsed_reports=parsed_reports,
            recommendations=all_recs,
            ward_decisions=ward_decisions,
            advisories=advisories,
            executive_brief=gemini_brief or det_brief,
        )
