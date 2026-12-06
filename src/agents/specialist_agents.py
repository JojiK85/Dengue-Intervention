"""Five grounded specialist agents reading Modules 1-4 and CityState outputs."""

from dataclasses import dataclass, field
from typing import Dict, List

from src.city_state import ZoneSnapshot
from .field_parser import ParsedFieldReport


@dataclass
class AgentRecommendation:
    agent_name: str
    ward_id: str
    priority: str
    recommended_action: str
    rationale: str
    provenance_tags: List[str] = field(default_factory=list)


class HospitalAgent:
    """Monitors ward hospital bed occupancy and triggers triage or surge prep."""

    def evaluate(self, snap: ZoneSnapshot, routing_note: str = "", route_available: bool | None = None) -> AgentRecommendation:
        occ = snap.beds_occupied / max(1, snap.beds_capacity)
        if route_available is False:
            priority, action = "HIGH", "escalate_to_authorities"
            rationale = f"Ward bed occupancy is {occ:.0%}. Request a capacity review."
        elif occ >= 0.85:
            priority, action = "HIGH", "increase_hospital_preparedness"
            rationale = f"Bed occupancy at {occ:.0%}. Review overflow capacity with hospital staff."
        elif occ >= 0.65:
            priority, action = "MEDIUM", "monitor_area_further"
            rationale = f"Bed occupancy at {occ:.0%}. Monitor triage capacity."
        else:
            priority, action = "LOW", "monitor_area_further"
            rationale = f"Bed occupancy stable at {occ:.0%}."
        if routing_note:
            rationale += f" ({routing_note})"
        return AgentRecommendation(
            agent_name="HospitalAgent",
            ward_id=snap.zone_id,
            priority=priority,
            recommended_action=action,
            rationale=rationale,
            provenance_tags=[
                f"CityState:beds={snap.beds_occupied}/{snap.beds_capacity}",
                f"Module1:eligible_referral={route_available}" if route_available is not None else "Module1:referral_not_checked",
            ],
        )


class LaboratoryAgent:
    """Checks diagnostic kit stock and under-reporting signals from CSP & CityState."""

    def evaluate(self, snap: ZoneSnapshot, csp_kits_assigned: int) -> AgentRecommendation:
        if snap.underreporting_flag or snap.kits_remaining < 18:
            priority, action = "HIGH", "allocate_extra_tests"
            reason = "Possible under-reporting flagged" if snap.underreporting_flag else "Ward kit stock is low"
            rationale = f"{reason}. CSP allocated {csp_kits_assigned} kits."
        else:
            priority, action = "LOW", "monitor_area_further"
            rationale = f"Kit inventory adequate ({snap.kits_remaining} remaining; {csp_kits_assigned} assigned)."
        return AgentRecommendation(
            agent_name="LaboratoryAgent",
            ward_id=snap.zone_id,
            priority=priority,
            recommended_action=action,
            rationale=rationale,
            provenance_tags=[
                f"CityState:kits={snap.kits_remaining}",
                f"CityState:underreporting={snap.underreporting_flag}",
                f"Module1_CSP:kits_assigned={csp_kits_assigned}",
            ],
        )


class FieldWorkerAgent:
    """Reconciles citizen/ASHA field reports with ward uncertainty."""

    def evaluate(self, snap: ZoneSnapshot, reports: List[ParsedFieldReport]) -> AgentRecommendation:
        ward_reports = [r for r in reports if r.ward_id == snap.zone_id]
        unverified_count = sum(r.needs_verification for r in ward_reports)
        low_confidence = snap.confidence_score < 0.60
        if unverified_count or low_confidence:
            priority, action = "HIGH", "dispatch_surveillance_team"
            reasons = []
            if unverified_count:
                reasons.append(f"{unverified_count} unverified field report(s)")
            if low_confidence:
                reasons.append(f"low surveillance confidence ({snap.confidence_score:.0%} < 60%)")
            verb = "require" if unverified_count and (low_confidence or unverified_count > 1) else "requires"
            rationale = f"{' and '.join(reasons).capitalize()} {verb} field verification."
        elif ward_reports:
            priority, action = "MEDIUM", "inspect_breeding_sites"
            rationale = f"{len(ward_reports)} field report(s) note local mosquito/fever signals."
        else:
            priority, action = "LOW", "monitor_area_further"
            rationale = "No conflicting citizen reports pending verification."
        return AgentRecommendation(
            agent_name="FieldWorkerAgent",
            ward_id=snap.zone_id,
            priority=priority,
            recommended_action=action,
            rationale=rationale,
            provenance_tags=[
                f"Module3:confidence={snap.confidence_score:.2f}",
                f"Module5_Parser:reports={len(ward_reports)}",
            ],
        )


class MosquitoControlAgent:
    """Evaluates vector index, rainfall, and Module 2 critical path spraying readiness."""

    def evaluate(self, snap: ZoneSnapshot, critical_path: List[str]) -> AgentRecommendation:
        if snap.breteau_index >= 25.0:
            priority, action = "HIGH", "conduct_mosquito_control"
            rationale = f"Breteau Index {snap.breteau_index:.1f} with {snap.rainfall_mm:.1f}mm rainfall."
        elif snap.breteau_index >= 15.0 or snap.rainfall_mm >= 30.0:
            priority, action = "MEDIUM", "inspect_breeding_sites"
            rationale = f"Moderate vector risk (BI={snap.breteau_index:.1f}, rain={snap.rainfall_mm:.1f}mm)."
        else:
            priority, action = "LOW", "monitor_area_further"
            rationale = f"Vector index controlled (BI={snap.breteau_index:.1f})."
        return AgentRecommendation(
            agent_name="MosquitoControlAgent",
            ward_id=snap.zone_id,
            priority=priority,
            recommended_action=action,
            rationale=rationale,
            provenance_tags=[
                f"CityState:breteau={snap.breteau_index:.1f}",
                f"CityState:rain_mm={snap.rainfall_mm:.1f}",
                f"Module2_CPM:ward_critical_tasks={sum(task.endswith(f'_{snap.zone_id}') for task in critical_path)}",
            ],
        )


class PublicHealthAgent:
    """Combines Bayesian posterior risk (Module 3) with RL policy recommendation (Module 4)."""

    def evaluate(self, snap: ZoneSnapshot, rl_action: str, q_value: float) -> AgentRecommendation:
        if snap.risk_score >= 0.68:
            priority = "HIGH"
        elif snap.risk_score >= 0.40:
            priority = "MEDIUM"
        else:
            priority = "LOW"
        rationale = (
            f"Posterior risk {snap.risk_score:.2f} (confidence {snap.confidence_score:.2f}); "
            f"RL policy recommends '{rl_action}' (Q={q_value:.2f})."
        )
        return AgentRecommendation(
            agent_name="PublicHealthAgent",
            ward_id=snap.zone_id,
            priority=priority,
            recommended_action=rl_action,
            rationale=rationale,
            provenance_tags=[
                f"Module3:posterior_risk={snap.risk_score:.2f}",
                f"Module3:confidence={snap.confidence_score:.2f}",
                f"Module4_RL:action={rl_action}",
            ],
        )
