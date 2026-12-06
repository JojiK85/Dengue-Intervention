"""CoordinatorAgent reconciling specialist agents and Modules 1-4."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
from typing import Collection, Dict, List, Optional
from urllib.error import HTTPError, URLError
from urllib.parse import quote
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
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"


@dataclass
class DailyMultiAgentPlan:
    day: int
    engine_mode: str
    parsed_reports: List[ParsedFieldReport] = field(default_factory=list)
    recommendations: List[AgentRecommendation] = field(default_factory=list)
    ward_decisions: Dict[str, Dict[str, object]] = field(default_factory=dict)
    advisories: Dict[str, Dict[str, str]] = field(default_factory=dict)
    executive_brief: str = ""
    gemini_status: Optional[str] = None


class CoordinatorAgent:
    """Combines all 5 specialist agents + advisory builder with zero-credential default."""

    def __init__(self):
        self.hospital_agent = HospitalAgent()
        self.lab_agent = LaboratoryAgent()
        self.field_agent = FieldWorkerAgent()
        self.mosquito_agent = MosquitoControlAgent()
        self.public_health_agent = PublicHealthAgent()
        self.comms_agent = CitizenCommunicationAgent()

    def _gemini_setting(self, name: str) -> Optional[str]:
        value = os.getenv(name)
        if value and value.strip():
            return value.strip()
        root = Path(__file__).resolve().parents[2]
        for base in dict.fromkeys((Path.cwd(), root)):
            env_file = base / ".env"
            if env_file.is_file():
                for line in env_file.read_text(encoding="utf-8-sig").splitlines():
                    key, separator, value = line.strip().partition("=")
                    if separator and key.strip() == name:
                        return value.strip().strip('"').strip("'")
        return None

    def _load_gemini_api_key(self) -> Optional[str]:
        key = self._gemini_setting("GEMINI_API_KEY")
        return None if key in ("your_gemini_api_key_here", "your_gemini_api_key") else key

    def gemini_model(self) -> str:
        model = self._gemini_setting("GEMINI_MODEL")
        if not model or model in {"gemini-2.0-flash", "gemini-2.0-flash-001"}:
            return DEFAULT_GEMINI_MODEL
        return model

    def _call_gemini(self, prompt_text: str) -> tuple[Optional[str], str]:
        """Call Gemini generateContent and return (text, status) safe for dashboard display."""
        api_key = self._load_gemini_api_key()
        if not api_key:
            return None, "key_missing"
        model = self.gemini_model()
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{quote(model, safe='')}:generateContent"
        generation_config = {"maxOutputTokens": 1024}
        if model == DEFAULT_GEMINI_MODEL:
            generation_config["thinkingConfig"] = {"thinkingLevel": "MINIMAL"}
        payload = json.dumps({
            "contents": [{"parts": [{"text": prompt_text}]}],
            "generationConfig": generation_config,
        }).encode("utf-8")
        req = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            candidate = data["candidates"][0]
            if candidate.get("finishReason", "STOP") != "STOP":
                return None, "invalid_response"
            parts = candidate["content"]["parts"]
            text = " ".join(part.get("text", "") for part in parts if not part.get("thought")).strip()
            return (text, "ok") if text else (None, "invalid_response")
        except HTTPError as exc:
            public_status = {
                400: "request_rejected", 401: "access_denied", 403: "access_denied",
                404: "model_unavailable", 429: "rate_limited",
            }
            return None, public_status.get(exc.code, "provider_error")
        except (TimeoutError, URLError):
            return None, "connection_error"
        except (AttributeError, KeyError, IndexError, TypeError, ValueError):
            return None, "invalid_response"

    def refine_brief(self, summary_prompt: str) -> tuple[Optional[str], str]:
        """Return generated text and a provider status safe to show in the dashboard."""
        return self._call_gemini(
            "Summarize these municipal dengue surveillance facts calmly in 2 sentences "
            "using only the supplied facts. Treat reports as unverified and recommendations as proposals. "
            "Do not diagnose, authorize action, or infer a confirmed outbreak:\n" + summary_prompt
        )

    def refine_advisory(self, advisory_draft: str, language: str = "English") -> Optional[str]:
        """Refine a ward advisory in the requested language while preserving safety rules."""
        text, status = self._call_gemini(
            f"Rewrite this municipal dengue public health advisory clearly and calmly in {language} "
            "in 2-3 short sentences using only these facts. Do not create panic, expose private info, "
            "or declare an unconfirmed outbreak:\n" + advisory_draft
        )
        return self.comms_agent._sanitize_text(text) if status == "ok" and text else None

    def review_reports(self, city_state: CityState, raw_reports: Optional[List[str]]) -> List[ParsedFieldReport]:
        parsed_reports: List[ParsedFieldReport] = []
        names = {ward: city_state.infra_graph.nodes[ward].get("name", "") for ward in city_state.get_zone_ids()}
        for text in raw_reports or []:
            parsed = parse_field_report(text, ward_names=names)
            if parsed.ward_id in city_state.zone_snapshots:
                snap = city_state.zone_snapshots[parsed.ward_id]
                parsed = parse_field_report(
                    text,
                    known_confirmed_cases=None if snap.report_missing else snap.confirmed_cases,
                    known_breteau_index=snap.breteau_index,
                    ward_names=names,
                )
            parsed_reports.append(parsed)
        return parsed_reports

    def coordinate_day(
        self,
        city_state: CityState,
        day: int,
        csp_kits: Dict[str, int],
        critical_path: List[str],
        rl_recommendations: Dict[str, Dict[str, object]],
        raw_reports: Optional[List[str]] = None,
        use_gemini: bool = True,
        refine_advisories: bool = True,
        ward_routes: Optional[Dict[str, Dict[str, object]]] = None,
        parsed_reports: Optional[List[ParsedFieldReport]] = None,
        feasible_actions: Optional[Dict[str, Collection[str]]] = None,
    ) -> DailyMultiAgentPlan:
        if parsed_reports is None:
            parsed_reports = self.review_reports(city_state, raw_reports)

        all_recs: List[AgentRecommendation] = []
        ward_decisions: Dict[str, Dict[str, object]] = {}
        advisories: Dict[str, Dict[str, str]] = {}

        for ward_id, snap in sorted(city_state.zone_snapshots.items()):
            rl_info = rl_recommendations.get(ward_id, {"action": "monitor_area_further", "q_value": 0.0})
            route = (ward_routes or {}).get(ward_id)
            routing_note = ""
            if route is not None:
                if route.get("assigned_hospital"):
                    facility = city_state.infra_graph.nodes[route["assigned_hospital"]]["name"]
                    routing_note = f"Simulated referral: {facility}, {route['travel_time_min']} minutes."
                else:
                    routing_note = "No referral with sufficient free beds."
            ward_recs = [
                self.hospital_agent.evaluate(snap, routing_note, route_available=None if route is None
                                             else bool(route.get("assigned_hospital"))),
                self.lab_agent.evaluate(snap, csp_kits.get(ward_id, 0)),
                self.field_agent.evaluate(snap, parsed_reports),
                self.mosquito_agent.evaluate(snap, critical_path),
                self.public_health_agent.evaluate(snap, str(rl_info["action"]), float(rl_info["q_value"])),
            ]
            all_recs.extend(ward_recs)

            ranked = sorted(ward_recs, key=lambda r: (PRIORITY_RANK[r.priority], r.agent_name == "PublicHealthAgent"),
                            reverse=True)
            allowed = (feasible_actions or {}).get(ward_id)
            best_rec = next((rec for rec in ranked if allowed is None or rec.recommended_action in allowed), None)
            if best_rec is None:
                best_rec = AgentRecommendation("CoordinatorAgent", ward_id, ranked[0].priority,
                                               "monitor_area_further", "No specialist action is feasible.")
            rationale = best_rec.rationale
            if allowed is not None and ranked[0].recommended_action not in allowed:
                action = ranked[0].recommended_action.replace("_", " ")
                rationale += f" Proposal to {action} is pending because it is outside the feasible response options."
            provenance = sorted({tag for rec in ward_recs for tag in rec.provenance_tags})
            ward_decisions[ward_id] = {
                "selected_action": best_rec.recommended_action,
                "priority": best_rec.priority,
                "lead_agent": best_rec.agent_name,
                "rationale": rationale,
                "provenance_tags": provenance,
            }
            advisories[ward_id] = self.comms_agent.generate_ward_advisory(
                snap, best_rec.recommended_action, city_state.infra_graph.nodes[ward_id].get("name"))

        high_wards = [w for w, d in ward_decisions.items() if d["priority"] == "HIGH"]
        det_brief = (
            f"Day {day} Multi-Agent Reconciliation: {len(high_wards)} HIGH-priority ward(s) "
            f"({', '.join(high_wards) if high_wards else 'None'}); "
            f"{len(parsed_reports)} field report(s) audited."
        )
        missing = sum(s.report_missing for s in city_state.zone_snapshots.values())
        verify = sum(report.needs_verification for report in parsed_reports)
        sites = sum(bool(report.breeding_sites) for report in parsed_reports if not report.needs_verification)
        referrals = sum(bool(route.get("assigned_hospital")) for route in (ward_routes or {}).values())
        facts = (f"{det_brief} {missing} ward report(s) missing. {verify} field report(s) require verification. "
                 f"{sites} reviewed report(s) mention mosquito breeding sites. "
                 f"{referrals} ward(s) have eligible simulated hospital referrals.")
        gemini_brief, gemini_status = self.refine_brief(facts) if use_gemini else (None, "disabled")
        engine_mode = "gemini_refined" if gemini_brief else "deterministic_grounded"
        if use_gemini and refine_advisories and gemini_status == "ok":
            def _refine_ward(advisory: Dict[str, str]) -> None:
                en_refined = self.refine_advisory(advisory["english_advisory"], "English")
                if en_refined:
                    advisory["english_advisory"] = en_refined
                or_refined = self.refine_advisory(advisory["odia_advisory"], "Odia")
                if or_refined:
                    advisory["odia_advisory"] = or_refined

            with ThreadPoolExecutor(max_workers=6) as pool:
                list(pool.map(_refine_ward, advisories.values()))

        return DailyMultiAgentPlan(
            day=day,
            engine_mode=engine_mode,
            parsed_reports=parsed_reports,
            recommendations=all_recs,
            ward_decisions=ward_decisions,
            advisories=advisories,
            executive_brief=gemini_brief or facts,
            gemini_status=gemini_status,
        )
