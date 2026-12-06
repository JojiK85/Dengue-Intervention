import json
from dataclasses import replace
from typing import Dict, List, Any, Optional

from src.city_state import HEAVY_RAIN_MM, REFERRAL_BEDS_REQUIRED, CityState, get_outputs_dir, setup_logger
from src.module1_search import SearchEvaluator
from src.module1_csp import DengueResourceAllocator, AllocationResult
from src.module2_planning import InterventionPlanner, OnlineExecutionMonitor
from src.module3_uncertainty import ZoneRiskEstimator
from src.rl import TabularRLAgent, evaluate_all_policies, train_q_learning_and_sarsa
from src.rl.dengue_env import encode_ward_state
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
        f"- **Module 1 (CSP Allocator):** Allocation status: **{csp_status}**. Allocations respect fleet, equipment, bed capacity, and travel limits.",
        f"- **Module 2 (Intervention Planning):** Critical path activities governing schedule: `{', '.join(critical_path[:3])}`.",
        "",
        "### 3. Public Health Guidance & Preventative Advisories",
    ]
    missing = [zone for zone, snap in city_state.zone_snapshots.items() if snap.report_missing]
    if missing:
        sitrep_lines.insert(11, f"- **Missing confirmed reports:** {', '.join(missing)}. Confirmed and estimated case totals exclude these wards.")

    for zid in high_risk:
        snap = city_state.zone_snapshots[zid]
        sitrep_lines.extend([
            f"**Ward {zid} (Alert {snap.alert_level}, True Risk {snap.risk_score:.2f}, Confidence {snap.confidence_score:.2f}):**",
            f"  - Vector Control Recommendation: Review the intervention plan and current conditions before approval.",
            f"  - Capacity review: Check the current bed and kit allocations before deciding how to respond.",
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
            rl_bundle = train_q_learning_and_sarsa()
            bench = evaluate_all_policies(rl_bundle["q_agent"], rl_bundle["sarsa_agent"], save_artifacts=False)
            scores = dict(zip(bench["policy"], bench["mean_reward"]))
            best_key = "sarsa_agent" if scores.get("SARSA (Trained)", float("-inf")) > scores.get("Q-Learning (Trained)", float("-inf")) else "q_agent"
            self.rl_agent = rl_bundle[best_key]
        self.multi_agent_coordinator = CoordinatorAgent()

    def _snapshot_to_rl_state(self, snap: Any, recent_action: Optional[str] = None) -> tuple:
        return encode_ward_state(snap.risk_score, snap.breteau_index,
            snap.beds_occupied / max(1, snap.beds_capacity), snap.kits_remaining,
            snap.rainfall_mm, 1 - snap.confidence_score, recent_action)

    def run_day(
        self,
        day: int,
        weather_override: Optional[Dict[str, float]] = None,
        resource_override: Optional[Dict[str, Optional[int]]] = None,
        raw_reports: Optional[List[str]] = None,
        *,
        ward_overrides: Optional[Dict[str, Dict[str, Any]]] = None,
        recent_interventions: Optional[Dict[str, str]] = None,
        use_gemini: bool = False,
        refine_advisories: bool = True,
        save_artifacts: bool = True,
    ) -> Dict[str, Any]:
        self.city_state.apply_daily_observations(day)
        logger.info(f"=== Commencing Decision Pipeline for Day {day:02d} ===")

        if weather_override:
            for snap in self.city_state.zone_snapshots.values():
                if "rainfall_mm" in weather_override:
                    snap.rainfall_mm = weather_override["rainfall_mm"]
                if "temp_c" in weather_override:
                    snap.temp_c = weather_override["temp_c"]

        for zid, observations in (ward_overrides or {}).items():
            snap = self.city_state.zone_snapshots[zid]
            prior_cases = snap.confirmed_cases
            if "confirmed_cases" in observations:
                snap.confirmed_cases = observations["confirmed_cases"]
                snap.report_missing = False
            if observations.get("report_missing"):
                snap.report_missing = True
                snap.confirmed_cases = 0.0
            snap.cumulative_cases += snap.confirmed_cases - prior_cases
            snap.suspected_cases = observations.get("suspected_cases", snap.suspected_cases)
            snap.breteau_index = observations.get("breteau_index", snap.breteau_index)
            snap.rainfall_mm = observations.get("rainfall_mm", snap.rainfall_mm)
            snap.temp_c = observations.get("temperature_c", snap.temp_c)
            snap.humidity_pct = observations.get("humidity_pct", snap.humidity_pct)
            if "bed_occupancy_pct" in observations:
                snap.beds_occupied = round(snap.beds_capacity * observations["bed_occupancy_pct"] / 100)

        parsed_reports = self.multi_agent_coordinator.review_reports(self.city_state, raw_reports)
        evidence = {}
        for zid, observations in (ward_overrides or {}).items():
            if "bed_occupancy_pct" in observations:
                evidence[zid] = {"hospital_strain_observed": observations["bed_occupancy_pct"] >= 85}
        for report in parsed_reports:
            if (report.ward_id in self.city_state.zone_snapshots and not report.needs_verification
                    and "trained_field_worker_source" in report.contradiction_flags and report.breeding_sites):
                evidence.setdefault(report.ward_id, {})["field_vector_signal"] = True
        posterior = self.risk_estimator.evaluate_city_surveillance(
            self.city_state, save_artifacts=save_artifacts, additional_evidence=evidence)
        zone_risks = {zid: snap.alert_level for zid, snap in self.city_state.zone_snapshots.items()}
        weather_by_ward = {zid: "Rain" if snap.rainfall_mm >= HEAVY_RAIN_MM else "Clear"
                           for zid, snap in self.city_state.zone_snapshots.items()}
        current_weather = "Rain" if "Rain" in weather_by_ward.values() else "Clear"
        planning_monitor = {
            zid: self.monitor.assess_follow_up(
                self.city_state.zone_snapshots[zid].breteau_index, observations["follow_up_breteau_index"])
            for zid, observations in (ward_overrides or {}).items()
            if "follow_up_breteau_index" in observations
        }
        field_service = {zid for zid, assessment in planning_monitor.items()
                         if assessment["status"] == "reassessment_needed"}
        field_service.update(zid for zid, observations in evidence.items() if observations.get("field_vector_signal"))

        budgets = resource_override or {}
        avail_teams = budgets.get("teams", 5)

        csp_result: AllocationResult = self.csp_allocator.allocate_resources(
            zone_risks=zone_risks,
            available_teams=avail_teams,
            total_kits=budgets.get("kits"),
            total_beds=budgets.get("beds", 80),
            vehicles=budgets.get("vehicles", 5),
            spraying_units=budgets.get("spraying_units"),
            response_minutes=budgets.get("response_minutes", 30),
            field_service_zones=field_service,
            spraying_zones={zid for zid, risk in zone_risks.items()
                            if risk in {"RED", "ORANGE"} and weather_by_ward[zid] == "Clear"},
        )

        for zid, alloc in csp_result.allocation.items():
            if zid in self.city_state.zone_snapshots:
                self.city_state.zone_snapshots[zid].teams_active = alloc.get("teams", 0)
                self.city_state.zone_snapshots[zid].kits_remaining = alloc.get("kits", 0)

        hospital_ids = self.city_state.get_hospital_ids()
        base_hospital_beds = {
            hid: int(self.city_state.infra_graph.nodes[hid].get("available_beds", 0))
            for hid in hospital_ids
        }
        reserved_by_hospital: Dict[str, int] = {}
        for alloc in csp_result.allocation.values():
            for hid, count in alloc.get("hospital_beds", {}).items():
                reserved_by_hospital[hid] = reserved_by_hospital.get(hid, 0) + int(count)

        ward_routes: Dict[str, Dict[str, Any]] = {}
        try:
            for zid in self.city_state.get_zone_ids():
                ward_reserved = csp_result.allocation.get(zid, {}).get("hospital_beds", {})
                effective_beds = {
                    hid: max(0, base_hospital_beds[hid] - reserved_by_hospital.get(hid, 0)) + int(ward_reserved.get(hid, 0))
                    for hid in hospital_ids
                }
                if not any(beds_cnt >= REFERRAL_BEDS_REQUIRED for beds_cnt in effective_beds.values()):
                    effective_beds = base_hospital_beds
                for hid in hospital_ids:
                    self.city_state.infra_graph.nodes[hid]["available_beds"] = effective_beds[hid]
                route = self.search_evaluator.route_patient_to_best_hospital(
                    zid, min_beds_required=REFERRAL_BEDS_REQUIRED)
                if route.get("available_beds", 0) < REFERRAL_BEDS_REQUIRED:
                    route = {
                        "origin_zone": zid,
                        "error": "All reachable hospital beds are reserved by CSP for higher-priority wards.",
                    }
                ward_routes[zid] = route
        finally:
            for hid, beds_val in base_hospital_beds.items():
                self.city_state.infra_graph.nodes[hid]["available_beds"] = beds_val
        routing_actions = [ward_routes[zid] for zid, risk in zone_risks.items() if risk in {"RED", "ORANGE"}]

        goals_by_zone = {}
        for zid, snap in self.city_state.zone_snapshots.items():
            if snap.alert_level in ["RED", "ORANGE"]:
                goals_by_zone[zid] = {
                    f"surveillance_active_{zid}",
                    f"breeding_containers_cleared_{zid}",
                    f"adult_vectors_reduced_{zid}",
                    f"surge_beds_mobilized_{zid}", f"follow_up_recorded_{zid}",
                    f"community_cooperation_active_{zid}",
                }
            else:
                goals_by_zone[zid] = {f"surveillance_active_{zid}"}
            if zid in field_service:
                goals_by_zone[zid].add(f"breeding_sites_identified_{zid}")
            if zid in planning_monitor:
                goals_by_zone[zid].add(f"follow_up_recorded_{zid}")

        initial_state = {f"zone_active_{zid}" for zid in self.city_state.get_zone_ids()}

        multi_zone_plan = self.planner.build_multi_zone_plan(initial_state, goals_by_zone, weather_by_ward)
        for zid, assessment in planning_monitor.items():
            if assessment["status"] == "reassessment_needed":
                catalog = self.planner.catalogs[zid]
                inspection = catalog["field_inspection"]
                multi_zone_plan.extend([
                    replace(inspection, name=f"repeat_inspection_{zid}",
                            preconditions=inspection.preconditions | {f"follow_up_recorded_{zid}"}),
                    replace(catalog["mosquito_source_reduction"], name=f"repeat_source_reduction_{zid}"),
                ])

        available_for_plan = min(avail_teams, budgets.get("vehicles", 5))
        scheduled, deferred = [], []
        available_facts = set(initial_state)
        for action in multi_zone_plan:
            is_spray = action.name.startswith("chemical_spraying_")
            allocation = csp_result.allocation[action.zone]
            shortage = []
            if action.required_teams > allocation["teams"]:
                shortage.append("ward teams or vehicles")
            if is_spray and allocation["spraying_units"] == 0:
                shortage.append("spraying units")
            if action.required_kits > allocation["kits"]:
                shortage.append("diagnostic kits")
            if action.required_beds > allocation["beds"]:
                shortage.append("surge beds")
            if not action.preconditions.issubset(available_facts):
                shortage.append("prerequisite actions")
            if shortage:
                deferred.append({"zone": action.zone, "action": action.name.removesuffix(f"_{action.zone}"),
                                 "reason": "Insufficient " + ", ".join(shortage)})
            else:
                scheduled.append(action)
                available_facts = action.apply(available_facts)
        stages = self.planner.analyze_parallel_stages(scheduled, available_teams=available_for_plan)
        cpm_tasks, critical_path, project_duration = self.planner.build_cpm_schedule(scheduled, stages)

        rl_recommendations: Dict[str, Dict[str, Any]] = {}
        feasible_actions = {}
        for zid, snap in self.city_state.zone_snapshots.items():
            recent = (recent_interventions or {}).get(zid)
            state_tuple = self._snapshot_to_rl_state(snap, recent)
            allocation = csp_result.allocation[zid]
            allowed = {"issue_awareness_campaign", "monitor_area_further", "escalate_to_authorities"}
            if allocation["kits"]:
                allowed.add("allocate_extra_tests")
            if allocation["teams"]:
                allowed.update(("dispatch_surveillance_team", "inspect_breeding_sites"))
            if any(action.zone == zid and action.name.startswith(("source_reduction_", "chemical_spraying_"))
                   for action in scheduled):
                allowed.add("conduct_mosquito_control")
            if allocation["beds"] and "assigned_hospital" in ward_routes[zid]:
                allowed.add("increase_hospital_preparedness")
            feasible_actions[zid] = allowed
            action_name, q_val, policy_state = self.rl_agent.recommendation(state_tuple, allowed)
            rl_recommendations[zid] = {"state": state_tuple, "action": action_name,
                                      "q_value": round(q_val, 3), "recent_intervention": recent,
                                      "policy_state": policy_state}

        csp_kits = {zid: alloc.get("kits", 0) for zid, alloc in csp_result.allocation.items()}
        ma_plan = self.multi_agent_coordinator.coordinate_day(
            city_state=self.city_state,
            day=day,
            csp_kits=csp_kits,
            critical_path=critical_path,
            rl_recommendations=rl_recommendations,
            parsed_reports=parsed_reports,
            ward_routes=ward_routes,
            use_gemini=use_gemini,
            refine_advisories=refine_advisories,
            feasible_actions=feasible_actions,
        )

        report_addendum = ["", "### 4. Policy and agent proposals"]
        for zid, decision in ma_plan.ward_decisions.items():
            name = self.city_state.infra_graph.nodes[zid]["name"]
            action = decision["selected_action"].replace("_", " ").capitalize()
            policy = rl_recommendations[zid]["action"].replace("_", " ").capitalize()
            allocation = csp_result.allocation[zid]
            report_addendum.append(f"- **{name}:** {action}. Policy recommendation: {policy}. "
                                    f"Allocated {allocation['kits']} kits and {allocation['beds']} beds.")
        for zid, assessment in planning_monitor.items():
            name = self.city_state.infra_graph.nodes[zid]["name"]
            status = assessment["status"].replace("_", " ")
            report_addendum.append(f"- **{name}, follow-up:** Breteau index {assessment['observed']:g}; "
                                    f"target {assessment['target']:g} ({status}).")
        report_addendum.append(f"- **Field review:** {sum(report.needs_verification for report in parsed_reports)} "
                                "report(s) flagged for verification. Proposals require human review.")
        sitrep_text = generate_deterministic_sitrep(self.city_state, day, csp_result.status, critical_path)
        if ma_plan.engine_mode == "gemini_refined" and ma_plan.executive_brief:
            sitrep_text = sitrep_text.replace(
                "---\n### 1. Epidemiological Summary",
                f"---\n### Executive Summary (Gemini)\n{ma_plan.executive_brief}\n\n### 1. Epidemiological Summary",
                1,
            )
        sitrep_text += "\n".join(["", *report_addendum])

        daily_summary = {
            "day": day,
            "weather_mode": current_weather,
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
                "csp": csp_result.to_dict(),
                "allocations": csp_result.allocation,
                "allocation_requirements": csp_result.requirements,
                "ward_routes": ward_routes,
                "risk_clusters": self.search_evaluator.detect_high_risk_clusters(),
                "commuter_pathways": {zid: self.search_evaluator.trace_transmission_pathways(zid)
                                      for zid in self.city_state.get_zone_ids()},
                "planning_monitor": planning_monitor,
                "planning_deferred": deferred,
                "planning_stages": stages,
                "ward_weather": weather_by_ward,
                "planning_tasks": [task.to_dict() for task in cpm_tasks],
                "posteriors": posterior.astype(object).where(posterior.notna(), None).to_dict(orient="records"),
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
