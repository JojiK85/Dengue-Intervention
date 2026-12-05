"""Page 2: Interactive views for Modules 1-4 (Search/CSP, Planning, Bayes, RL)."""

from pathlib import Path
from typing import Any, Dict

import pandas as pd
import streamlit as st


def render_ai_modules_page(coordinator: Any, daily_result: Dict[str, Any], root_dir: Path) -> None:
    tabs = st.tabs([
        "Module 1: Search & CSP",
        "Module 2: Planning & CPM",
        "Module 3: Bayesian Updater",
        "Module 4: RL Policy & Baselines",
    ])

    with tabs[0]:
        st.subheader("Patient Triage Routing & CSP Resource Allocation")
        selected_ward = st.selectbox("Select source ward for ambulance routing", sorted(coordinator.city_state.get_zone_ids()))
        route = coordinator.search_evaluator.route_patient_to_best_hospital(selected_ward, min_beds_required=1)
        st.json(route)

        if daily_result.get("csp_conflicts"):
            st.warning("CSP Conflict Log: " + " | ".join(daily_result["csp_conflicts"]))
        else:
            st.success(f"CSP Allocation satisfied cleanly (Status: {daily_result.get('csp_status')}).")

    with tabs[1]:
        st.subheader("Parallel Intervention Schedule & Critical Path (CPM)")
        c1, c2 = st.columns(2)
        c1.metric("Parallel Plan Stages", int(daily_result.get("planning_stages_count", 0)))
        c2.metric("Critical Path Duration (days)", round(float(daily_result.get("project_duration_days", 0.0)), 2))
        st.write("**Critical Path Tasks:**", daily_result.get("critical_path", []))

        gantt_img = root_dir / "outputs" / "plots" / "critical_path_gantt.png"
        if gantt_img.exists():
            st.image(str(gantt_img), caption="Module 2 Critical Path Gantt Chart", use_container_width=True)
        else:
            st.info("Generate plots via CLI (`python final_project/main.py --plots`) to view the Gantt chart.")

    with tabs[2]:
        st.subheader("Live Bayesian Belief Updater (Variable Elimination)")
        c1, c2, c3 = st.columns(3)
        rain = c1.slider("Rainfall (mm)", 0.0, 90.0, 35.0, key="bayes_rain")
        bi = c2.slider("Breteau Index", 2.0, 50.0, 26.0, key="bayes_bi")
        cases = c3.slider("Daily Reported Cases", 0.0, 40.0, 6.0, key="bayes_cases")

        est = coordinator.risk_estimator.estimate_zone_risk("ZONE_SLUM_LAKE", {
            "rainfall_mm": rain,
            "temperature_c": 29.5,
            "humidity_pct": 78.0,
            "breteau_index": bi,
            "daily_reported_cases": cases,
            "citizen_fever_calls": 12,
        })
        m1, m2, m3 = st.columns(3)
        m1.metric("Posterior High-Risk Probability", f"{est.get('posterior_high_risk', est.get('risk_score', 0.0)):.3f}")
        m2.metric("Surveillance Confidence", f"{est.get('confidence_score', 0.0):.3f}")
        m3.metric("Derived Alert Level", str(est.get("alert_level", "YELLOW")))

    with tabs[3]:
        st.subheader("Module 4: Tabular Q-Learning & SARSA Ward Policy")
        rl_recs = daily_result.get("rl_recommendations", {})
        if rl_recs:
            rl_rows = [
                {"Ward": w, "Discrete State": str(info["state"]), "Recommended Action": info["action"], "Q-Value": info["q_value"]}
                for w, info in sorted(rl_recs.items())
            ]
            st.dataframe(pd.DataFrame(rl_rows), use_container_width=True, hide_index=True)

        comp_csv = root_dir / "outputs" / "tables" / "rl_baseline_comparison.csv"
        if comp_csv.exists():
            st.markdown("#### Multi-Seed Policy Comparison")
            st.dataframe(pd.read_csv(comp_csv), use_container_width=True, hide_index=True)
        else:
            st.info("Run `python final_project/main.py --benchmark` to generate RL baseline comparison metrics.")

        rl_img = root_dir / "outputs" / "plots" / "rl_training_and_baselines.png"
        if rl_img.exists():
            st.image(str(rl_img), caption="Module 4 RL Training Convergence & Baseline Comparison", use_container_width=True)
