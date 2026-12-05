import json
from pathlib import Path
from typing import Dict, List, Any, Optional

from src.city_state import CityState, PlanStep, RoutingResult, get_outputs_dir, setup_logger
from src.module1_search import SearchEvaluator
from src.module1_csp import DengueResourceAllocator, AllocationResult
from src.module2_planning import InterventionPlanner, OnlineExecutionMonitor
from src.module3_uncertainty import ZoneRiskEstimator
from src.rl import TabularRLAgent, train_q_learning_and_sarsa
from src.agents import CoordinatorAgent

logger = setup_logger("coordinator")

def generate_deterministic_sitrep(
    city_state: CityState,
    day: int,
    csp_status: str,
    critical_path: List[str]
) -> str:
    summary = city_state.get_summary_snapshot()
    high_risk = summary["high_risk_zones"]
    underreported = summary["underreporting_zones"]

    sitrep_lines = [
        f"# MUNICIPAL DENGUE SITUATION REPORT (SITREP) - DAY {day:02d}",
        f"**Jurisdiction:** Urban Municipal Corporation | **Surveillance Cycle:** Longitudinal 30-Day Simulation",
        f"**Deterministic Decision-Support Engine:** Modules 1-3 (Search & CSP, Classical Planning, Bayesian Uncertainty)",
        "---",
        "### 1. Epidemiological Summary",
        f"- **Total Clinically Reported Cases:** {summary['total_confirmed_cases']}",
        f"- **Estimated True Infection Burden:** {summary['total_estimated_true_cases']} (accounting for under-reporting multipliers)",
        f"- **Hospital Surge Bed Occupancy:** {summary['total_beds_occupied']} occupied",
        f"- **Diagnostic Test Kits Remaining:** {summary['total_diagnostic_kits_remaining']}",
        f"- **High-Risk Wards (Alert ORANGE/RED):** {', '.join(high_risk) if high_risk else 'None'}",
        f"- **Latent Under-Reporting Alerts:** {', '.join(underreported) if underreported else 'None'}",
        "",
        "### 2. Algorithmic Decisions & Resource Directives",
        f"- **Module 3 (Bayesian Network):** Exact Variable Elimination inferred true outbreak risks; detected {len(underreported)} under-reported sectors.",
        f"- **Module 1 (CSP Allocator):** Allocation status: **{csp_status}**. Enforced strict team travel times and high-risk coverage constraints.",
        f"- **Module 2 (Intervention Planning):** Critical path activities governing schedule: `{', '.join(critical_path[:3])}`.",
        "",
        "### 3. Public Health Guidance & Preventative Advisories",
    ]

    for zid in high_risk:
        snap = city_state.zone_snapshots[zid]
        sitrep_lines.extend([
            f"**Ward {zid} (Alert {snap.alert_level}, True Risk {snap.risk_score:.2f}, Confidence {snap.confidence_score:.2f}):**",
            f"  - Vector Control Recommendation: Review the intervention plan and current conditions before approval.",
            f"  - Clinical Guidance: Mobilize triage beds at nearest referral facility; distribute diagnostic kits.",
            f"  - Citizen Advisory: Empty stagnant water coolers and overhead containers within 48 hours."
        ])

    if underreported:
        sitrep_lines.append("")
        sitrep_lines.append("**SPECIAL SURVEILLANCE DIRECTIVE (Under-Reporting Hotspots):**")
        for zid in underreported:
            sitrep_lines.append(
                f"  - Ward {zid} exhibits low clinic reporting despite high Breteau larval index. "
                f"Consider field verification with the local public-health team."
            )

    sitrep_lines.append("---")
    sitrep_lines.append("*Report generated deterministically by the Adaptive Dengue Surveillance Coordinator.*")
    return "\n".join(sitrep_lines)

class AdaptiveDengueCoordinator:
    def __init__(self, city_state: Optional[CityState] = None, rl_agent: Optional[TabularRLAgent] = None):
        self.city_state = city_state or CityState()
        self.risk_estimator = ZoneRiskEstimator()
        self.search_evaluator = SearchEvaluator(self.city_state)
        self.csp_allocator = DengueResourceAllocator(self.city_state)

        target_zones = self.city_state.get_zone_ids()
        self.planner = InterventionPlanner(target_zones)
        self.monitor = OnlineExecutionMonitor(target_zones)

        if rl_agent is not None:
            self.rl_agent = rl_agent
        else:
            rl_bundle = train_q_learning_and_sarsa(episodes=150)
            self.rl_agent = rl_bundle["q_agent"]
        self.multi_agent_coordinator = CoordinatorAgent()

    def _snapshot_to_rl_state(self, snap: Any) -> tuple:
        risk_bin = 2 if snap.risk_score >= 0.65 else (1 if snap.risk_score >= 0.35 else 0)
        bi_bin = 2 if snap.breteau_index >= 30.0 else (1 if snap.breteau_index >= 15.0 else 0)
        occ = snap.beds_occupied / max(1, snap.beds_capacity)
        hosp_bin = 2 if occ >= 0.85 else (1 if occ >= 0.60 else 0)
        kit_bin = 0 if snap.kits_remaining < 15 else (1 if snap.kits_remaining < 40 else 2)
        rain_bin = 2 if snap.rainfall_mm >= 40.0 else (1 if snap.rainfall_mm >= 15.0 else 0)
        unc_bin = 1 if snap.confidence_score < 0.65 else 0
        return (risk_bin, bi_bin, hosp_bin, kit_bin, rain_bin, unc_bin)

    def run_day(
        self,
        day: int,
        weather_override: Optional[Dict[str, float]] = None,
        resource_override: Optional[Dict[str, int]] = None,
        raw_reports: Optional[List[str]] = None,
        *,
        ward_overrides: Optional[Dict[str, Dict[str, float]]] = None,
        use_gemini: bool = True,
        save_artifacts: bool = True,
    ) -> Dict[str, Any]:
        self.city_state.current_day = day
        logger.info(f"=== Commencing Decision Pipeline for Day {day:02d} ===")

        if not self.city_state.weather_data.empty:
            day_weather = self.city_state.weather_data[self.city_state.weather_data["day"] == day]
            for _, row in day_weather.iterrows():
                zid = str(row["zone_id"])
                if zid in self.city_state.zone_snapshots:
                    snap = self.city_state.zone_snapshots[zid]
                    snap.rainfall_mm = float(row.get("rainfall_mm", 10.0))
                    snap.temp_c = float(row.get("temperature_c", 29.0))
                    snap.humidity_pct = float(row.get("humidity_pct", 72.0))
                    snap.breteau_index = float(row.get("breteau_index", 15.0))
                    snap.confirmed_cases = float(row.get("daily_reported_cases", 5.0))

        if weather_override:
            for snap in self.city_state.zone_snapshots.values():
                if "rainfall_mm" in weather_override:
                    snap.rainfall_mm = weather_override["rainfall_mm"]
                if "temp_c" in weather_override:
                    snap.temp_c = weather_override["temp_c"]

        for zid, observations in (ward_overrides or {}).items():
            snap = self.city_state.zone_snapshots[zid]
            snap.confirmed_cases = observations.get("confirmed_cases", snap.confirmed_cases)
            snap.breteau_index = observations.get("breteau_index", snap.breteau_index)
            snap.rainfall_mm = observations.get("rainfall_mm", snap.rainfall_mm)
            if "bed_occupancy_pct" in observations:
                snap.beds_occupied = round(snap.beds_capacity * observations["bed_occupancy_pct"] / 100)

        posterior = self.risk_estimator.evaluate_city_surveillance(self.city_state, save_artifacts=save_artifacts)
        zone_risks = {zid: snap.alert_level for zid, snap in self.city_state.zone_snapshots.items()}

        avail_teams = resource_override.get("teams", 5) if resource_override else 5
        avail_kits = resource_override.get("kits", 350) if resource_override else 350
        avail_beds = resource_override.get("beds", 80) if resource_override else 80

        csp_result: AllocationResult = self.csp_allocator.allocate_resources(
            zone_risks=zone_risks,
            available_teams=avail_teams,
            total_kits=avail_kits,
            total_beds=avail_beds
        )

        for zid, alloc in csp_result.allocation.items():
            if zid in self.city_state.zone_snapshots:
                self.city_state.zone_snapshots[zid].teams_active = alloc.get("teams", 0)
                self.city_state.zone_snapshots[zid].kits_remaining = alloc.get("kits", 0)

        routing_actions = []
        for zid, snap in self.city_state.zone_snapshots.items():
            if snap.alert_level in ["RED", "ORANGE"]:
                route_info = self.search_evaluator.route_patient_to_best_hospital(zid, min_beds_required=2)
                routing_actions.append(route_info)

        goals_by_zone = {}
        for zid, snap in self.city_state.zone_snapshots.items():
            if snap.alert_level in ["RED", "ORANGE"]:
                goals_by_zone[zid] = {
                    f"surveillance_active_{zid}",
                    f"breeding_containers_cleared_{zid}",
                    f"adult_vectors_reduced_{zid}",
                    f"surge_beds_mobilized_{zid}"
                }
            else:
                goals_by_zone[zid] = {f"surveillance_active_{zid}"}

        initial_state = {f"zone_active_{zid}" for zid in self.city_state.get_zone_ids()}
        current_weather = "Rain" if any(s.rainfall_mm >= 50.0 for s in self.city_state.zone_snapshots.values()) else "Clear"

        multi_zone_plan = self.planner.build_multi_zone_plan(initial_state, goals_by_zone, current_weather)
        stages = self.planner.analyze_parallel_stages(multi_zone_plan)
        cpm_tasks, critical_path, project_duration = self.planner.build_cpm_schedule(multi_zone_plan)

        rl_recommendations: Dict[str, Dict[str, Any]] = {}
        for zid, snap in self.city_state.zone_snapshots.items():
            state_tuple = self._snapshot_to_rl_state(snap)
            action_name, q_val = self.rl_agent.recommend_ward_action(state_tuple)
            rl_recommendations[zid] = {"state": state_tuple, "action": action_name, "q_value": round(q_val, 3)}

        csp_kits = {zid: alloc.get("kits", 0) for zid, alloc in csp_result.allocation.items()}
        ma_plan = self.multi_agent_coordinator.coordinate_day(
            city_state=self.city_state,
            day=day,
            csp_kits=csp_kits,
            critical_path=critical_path,
            rl_recommendations=rl_recommendations,
            raw_reports=raw_reports,
            use_gemini=use_gemini,
        )

        sitrep_text = generate_deterministic_sitrep(self.city_state, day, csp_result.status, critical_path)

        daily_summary = {
            "day": day,
            "city_summary": self.city_state.get_summary_snapshot(),
            "csp_status": csp_result.status,
            "csp_is_relaxed": csp_result.is_relaxed,
            "csp_conflicts": csp_result.conflicts,
            "routing_actions": routing_actions,
            "planning_stages_count": len(stages),
            "critical_path": critical_path,
            "project_duration_days": project_duration,
            "rl_recommendations": rl_recommendations,
            "multi_agent_mode": ma_plan.engine_mode,
            "multi_agent_brief": ma_plan.executive_brief,
            "ward_decisions": ma_plan.ward_decisions,
            "advisories": ma_plan.advisories,
            "sitrep": sitrep_text,
        }

        if not save_artifacts:
            return {
                **daily_summary,
                "gemini_status": ma_plan.gemini_status,
                "allocations": csp_result.allocation,
                "planning_tasks": [task.to_dict() for task in cpm_tasks],
                "posteriors": posterior.to_dict(orient="records"),
                "specialist_recommendations": [
                    {"agent": rec.agent_name, "ward": rec.ward_id, "action": rec.recommended_action,
                     "priority": rec.priority, "rationale": rec.rationale, "provenance": rec.provenance_tags}
                    for rec in ma_plan.recommendations
                ],
                "field_reports": [
                    {"ward": report.ward_id, "breeding_sites": report.breeding_sites,
                     "symptoms": report.symptom_mentions, "credibility": report.credibility_score,
                     "flags": report.contradiction_flags, "needs_verification": report.needs_verification}
                    for report in ma_plan.parsed_reports
                ],
            }

        log_dir = get_outputs_dir() / "logs"
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / f"city_state_day{day:02d}.json"
        with open(log_path, "w", encoding="utf-8") as f:
            json.dump(daily_summary, f, indent=2)

        return daily_summary

    def run_simulation_pipeline(self, num_days: int = 30) -> List[Dict[str, Any]]:
        logger.info(f"Starting Longitudinal Municipal Simulation for {num_days} Days...")
        pipeline_history = []
        for d in range(1, num_days + 1):
            day_result = self.run_day(d)
            pipeline_history.append(day_result)
        logger.info("Longitudinal simulation complete.")
        return pipeline_history
