from pathlib import Path
from typing import Optional

import pandas as pd

from src.city_state import REFERRAL_BEDS_REQUIRED, CityState, get_outputs_dir
from src.coordinator import AdaptiveDengueCoordinator
from src.scenario_inputs import SimulationRequest, run_scenario, scenario_presets


class ScenarioRunner:
    def __init__(self, coordinator: Optional[AdaptiveDengueCoordinator] = None):
        self.coordinator = coordinator or AdaptiveDengueCoordinator()

    def run_all_scenarios(self, output_dir: Optional[Path] = None) -> pd.DataFrame:
        presets = scenario_presets(self.coordinator.city_state)

        last_pair = {}

        def pair(name, baseline_adjustments=None):
            stress = SimulationRequest.model_validate(presets[name])
            baseline = SimulationRequest.model_validate({
                "day": stress.day, "ward": stress.ward, "use_gemini": False, **(baseline_adjustments or {}),
            })
            results = []
            for idx, request in enumerate((baseline, stress)):
                coordinator = AdaptiveDengueCoordinator(
                    CityState(self.coordinator.city_state.data_dir), rl_agent=self.coordinator.rl_agent,
                )
                results.append(run_scenario(request, coordinator, refine_advisories=False))
            last_pair.clear()
            last_pair.update({
                "day": stress.day,
                "ward": stress.ward,
                "baseline": results[0],
                "stress": results[1],
            })
            return stress, *results

        rows = []

        def record(name, trigger, criterion, checked, before, after):
            base_res = last_pair.get("baseline", {})
            stress_res = last_pair.get("stress", {})
            rows.append({
                "scenario_id": len(rows) + 1, "name": name, "trigger": trigger,
                "module_response": criterion, "system_status": "PASS" if checked else "REVIEW",
                "baseline_metric": str(before), "key_metric": str(after),
                "day": last_pair.get("day"),
                "ward": last_pair.get("ward"),
                "baseline_csp_status": base_res.get("csp_status", ""),
                "stress_csp_status": stress_res.get("csp_status", ""),
                "stress_brief": stress_res.get("multi_agent_brief", ""),
                "stress_sitrep": stress_res.get("sitrep", ""),
            })

        def ward_risk(result, ward):
            return next(row for row in result["posteriors"] if row["zone_id"] == ward)

        preset, baseline, surge = pair("Sudden case surge")
        before, after = ward_risk(baseline, preset.ward), ward_risk(surge, preset.ward)
        score = lambda row: row["P_Risk_Mod"] + row["P_Risk_High"]
        record("Sudden case surge", f"{preset.observations.confirmed_cases} confirmed cases in {preset.ward}",
               "Moderate or high risk probability increases with confirmed evidence.",
               after["confirmed_cases"] == preset.observations.confirmed_cases and score(after) > score(before),
               f"{score(before):.1%} moderate or high risk", f"{score(after):.1%} moderate or high risk")

        underreporting = presets["Possible under-reporting"]["observations"]
        preset, baseline, missed = pair("Possible under-reporting", {
            "observations": {**underreporting, "confirmed_cases": 8},
        })
        before, after = ward_risk(baseline, preset.ward), ward_risk(missed, preset.ward)
        record("Possible under-reporting", f"{after['confirmed_cases']:g} confirmations at Breteau {after['breteau_index']:g}",
               "With the same mosquito and weather observations, flag unusually low reporting and estimate a larger burden.",
               not before["underreporting_flag"] and after["underreporting_flag"]
               and after["estimated_true_cases"] > after["confirmed_cases"],
               f"{before['confirmed_cases']:g} confirmed, flag: {before['underreporting_flag']}",
               f"Flag: {after['underreporting_flag']}, {after['estimated_true_cases']:g} estimated")

        preset, baseline, vector = pair("Mosquito-density spike")
        before, after = ward_risk(baseline, preset.ward), ward_risk(vector, preset.ward)
        record("Mosquito-density spike", f"Breteau index raised to {preset.observations.breteau_index:g} in {preset.ward}",
               "High risk probability increases when mosquito evidence rises.",
               after["breteau_index"] == preset.observations.breteau_index and after["P_Risk_High"] > before["P_Risk_High"],
               f"{before['P_Risk_High']:.1%} high risk", f"{after['P_Risk_High']:.1%} high risk")

        preset, baseline, rain = pair("Heavy rainfall", {
            "citywide_rainfall_mm": 10, "observations": presets["Heavy rainfall"]["observations"],
        })
        def task_count(result, action):
            return sum(item["action_type"] == action for item in result["planning_tasks"])
        dry_sprays, wet_sprays = (task_count(result, "chemical_spraying") for result in (baseline, rain))
        record("Heavy rainfall", f"{preset.citywide_rainfall_mm:g} mm simulated rainfall",
               "The revised plan removes spraying and still schedules source reduction.",
               dry_sprays > 0 and wet_sprays == 0 and task_count(rain, "source_reduction") > 0,
               f"{dry_sprays} planned spraying tasks", f"{wet_sprays} planned spraying tasks")

        preset, baseline, kits = pair("Diagnostic-kit shortage")
        def allocated(result, resource):
            return sum(row[resource] for row in result["allocations"].values())
        record("Diagnostic-kit shortage", f"{preset.kits} diagnostic kits available",
               "Stay within stock, retain ward coverage and explain unmet service targets.",
               allocated(kits, "kits") <= preset.kits and kits["csp_is_relaxed"]
               and all(row["kits"] > 0 for row in kits["allocations"].values()),
               f"{allocated(baseline, 'kits')} kits assigned", f"{allocated(kits, 'kits')} kits assigned")

        preset, baseline, teams = pair("Field-team outage")
        record("Field-team outage", f"{preset.teams} team(s) remain available",
               "Deploy at most one team and expose coverage shortfalls.",
               allocated(teams, "teams") <= preset.teams and allocated(baseline, "teams") > 1
               and any("dispatch unmet" in issue for issue in teams["csp_conflicts"]),
               f"{allocated(baseline, 'teams')} teams dispatched", f"{allocated(teams, 'teams')} team dispatched")

        preset, baseline, crowding = pair("Hospital crowding")
        central = preset.ward
        original = baseline["ward_routes"][central].get("assigned_hospital")
        diverted = crowding["ward_routes"][central].get("assigned_hospital")
        record("Hospital crowding", f"{preset.unavailable_hospital or 'No eligible hospital'} reaches capacity",
               "Route to a different hospital with sufficient free beds.",
               bool(original and diverted and original != diverted
                    and crowding["ward_routes"][central]["available_beds"] >= REFERRAL_BEDS_REQUIRED),
               original or "No eligible hospital", diverted or "No eligible hospital")

        preset, baseline, report = pair("Misleading citizen report", {
            "observations": presets["Misleading citizen report"]["observations"],
        })
        west = preset.ward
        needs_verification = any(item["needs_verification"] for item in report["field_reports"])
        original_risk, reported_risk = ward_risk(baseline, west), ward_risk(report, west)
        confirmed = reported_risk["confirmed_cases"]
        record("Misleading citizen report", "Unverified forwarded claim in West Ward",
               "Flag for verification and preserve the confirmed count and Bayesian evidence.",
               needs_verification and confirmed == original_risk["confirmed_cases"]
               and reported_risk["evidence"] == original_risk["evidence"],
               f"{original_risk['confirmed_cases']:g} confirmed",
               f"{confirmed:g} confirmed, verification {'required' if needs_verification else 'not flagged'}")

        frame = pd.DataFrame(rows)
        folder = output_dir or get_outputs_dir()
        tables, reports = folder / "tables", folder / "reports"
        tables.mkdir(parents=True, exist_ok=True)
        reports.mkdir(parents=True, exist_ok=True)
        summary_cols = [
            "scenario_id", "name", "trigger", "module_response",
            "system_status", "baseline_metric", "key_metric",
        ]
        frame[summary_cols].to_csv(tables / "all_scenarios_summary.csv", index=False)
        report = ["# Scenario evaluation", "",
                  "| Scenario | Baseline | Stress run | Result | Criteria |", "|---|---|---|---|---|"]
        report.extend(f"| {row['name']} | {row['baseline_metric']} | {row['key_metric']} | "
                      f"{row['system_status']} | {row['module_response']} |" for row in rows)
        (reports / "scenario_evaluation_report.md").write_text("\n".join(report) + "\n", encoding="utf-8")
        return frame
