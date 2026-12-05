from pathlib import Path
from typing import Optional

import pandas as pd

from src.city_state import CityState, get_outputs_dir
from src.coordinator import AdaptiveDengueCoordinator
from src.scenario_inputs import SimulationRequest, run_scenario, scenario_presets


class ScenarioRunner:
    def __init__(self, coordinator: Optional[AdaptiveDengueCoordinator] = None):
        self.coordinator = coordinator or AdaptiveDengueCoordinator()

    def run_all_scenarios(self, output_dir: Optional[Path] = None) -> pd.DataFrame:
        presets = scenario_presets(self.coordinator.city_state)

        def pair(name, baseline_adjustments=None):
            stress = SimulationRequest.model_validate(presets[name])
            baseline = SimulationRequest.model_validate({
                "day": stress.day, "ward": stress.ward, **(baseline_adjustments or {}),
            })
            results = []
            for request in (baseline, stress):
                coordinator = AdaptiveDengueCoordinator(CityState(), rl_agent=self.coordinator.rl_agent)
                results.append(run_scenario(request, coordinator))
            return stress, *results

        rows = []

        def record(name, trigger, criterion, checked, before, after):
            rows.append({
                "scenario_id": len(rows) + 1, "name": name, "trigger": trigger,
                "module_response": criterion, "system_status": "PASS" if checked else "REVIEW",
                "baseline_metric": str(before), "key_metric": str(after),
            })

        def ward_risk(result, ward):
            return next(row for row in result["posteriors"] if row["zone_id"] == ward)

        preset, baseline, surge = pair("Sudden case surge")
        before, after = ward_risk(baseline, preset.ward), ward_risk(surge, preset.ward)
        score = lambda row: row["P_Risk_Mod"] + row["P_Risk_High"]
        record("Sudden case surge", "65 confirmed cases in North Ward",
               "Moderate or high risk probability increases with confirmed evidence.",
               after["confirmed_cases"] == preset.observations.confirmed_cases and score(after) > score(before),
               f"{score(before):.1%} moderate or high risk", f"{score(after):.1%} moderate or high risk")

        preset, baseline, missed = pair("Possible under-reporting")
        before, after = ward_risk(baseline, preset.ward), ward_risk(missed, preset.ward)
        record("Possible under-reporting", "Two confirmations alongside elevated mosquito observations",
               "Flag potential under-reporting and estimate a burden above the observed count.",
               bool(after["underreporting_flag"] and after["estimated_true_cases"] > after["confirmed_cases"]),
               f"Under-reporting flag: {before['underreporting_flag']}",
               f"Flag: {after['underreporting_flag']}, {after['estimated_true_cases']:g} estimated")

        preset, baseline, vector = pair("Mosquito-density spike")
        before, after = ward_risk(baseline, preset.ward), ward_risk(vector, preset.ward)
        record("Mosquito-density spike", "Breteau index raised to 48 in East Ward",
               "High risk probability increases when mosquito evidence rises.",
               after["breteau_index"] == preset.observations.breteau_index and after["P_Risk_High"] > before["P_Risk_High"],
               f"{before['P_Risk_High']:.1%} high risk", f"{after['P_Risk_High']:.1%} high risk")

        _, baseline, rain = pair("Heavy rainfall", {
            "citywide_rainfall_mm": 10, "observations": presets["Heavy rainfall"]["observations"],
        })
        def task_count(result, action):
            return sum(item["action_type"] == action for item in result["planning_tasks"])
        dry_sprays, wet_sprays = (task_count(result, "chemical_spraying") for result in (baseline, rain))
        record("Heavy rainfall", "85 mm simulated rainfall",
               "The revised plan removes spraying and still schedules source reduction.",
               dry_sprays > 0 and wet_sprays == 0 and task_count(rain, "source_reduction") > 0,
               f"{dry_sprays} planned spraying tasks", f"{wet_sprays} planned spraying tasks")

        preset, baseline, kits = pair("Diagnostic-kit shortage")
        def allocated(result, resource):
            return sum(row[resource] for row in result["allocations"].values())
        record("Diagnostic-kit shortage", "Only 30 kits are available",
               "Stay within stock, retain ward coverage and explain unmet service targets.",
               allocated(kits, "kits") <= preset.kits and kits["csp_is_relaxed"]
               and all(row["kits"] > 0 for row in kits["allocations"].values()),
               f"{allocated(baseline, 'kits')} kits assigned", f"{allocated(kits, 'kits')} kits assigned")

        preset, baseline, teams = pair("Field-team outage")
        record("Field-team outage", "Only one team remains available",
               "Deploy at most one team and expose coverage shortfalls.",
               allocated(teams, "teams") <= preset.teams and allocated(baseline, "teams") > 1
               and any("dispatch unmet" in issue for issue in teams["csp_conflicts"]),
               f"{allocated(baseline, 'teams')} teams dispatched", f"{allocated(teams, 'teams')} team dispatched")

        preset, baseline, crowding = pair("Hospital crowding")
        central = preset.ward
        original = baseline["ward_routes"][central].get("assigned_hospital")
        diverted = crowding["ward_routes"][central].get("assigned_hospital")
        record("Hospital crowding", "The original referral hospital reaches capacity",
               "Route to a different hospital with sufficient free beds.",
               bool(original and diverted and original != diverted and crowding["ward_routes"][central]["available_beds"] >= 2),
               original or "No eligible hospital", diverted or "No eligible hospital")

        preset, baseline, report = pair("Misleading citizen report", {
            "observations": presets["Misleading citizen report"]["observations"],
        })
        west = preset.ward
        needs_verification = any(item["needs_verification"] for item in report["field_reports"])
        confirmed = ward_risk(report, west)["confirmed_cases"]
        record("Misleading citizen report", "Unverified forwarded claim in West Ward",
               "Flag for verification and retain the confirmed count.",
               needs_verification and confirmed == ward_risk(baseline, west)["confirmed_cases"],
               "1 confirmed case", f"{confirmed:g} confirmed, verification {'required' if needs_verification else 'not flagged'}")

        frame = pd.DataFrame(rows)
        folder = output_dir or get_outputs_dir()
        tables, reports = folder / "tables", folder / "reports"
        tables.mkdir(parents=True, exist_ok=True)
        reports.mkdir(parents=True, exist_ok=True)
        frame.to_csv(tables / "all_scenarios_summary.csv", index=False)
        report = ["# Scenario evaluation", "",
                  "| Scenario | Baseline | Stress run | Result | Criteria |", "|---|---|---|---|---|"]
        report.extend(f"| {row['name']} | {row['baseline_metric']} | {row['key_metric']} | "
                      f"{row['system_status']} | {row['module_response']} |" for row in rows)
        (reports / "scenario_evaluation_report.md").write_text("\n".join(report) + "\n", encoding="utf-8")
        return frame
