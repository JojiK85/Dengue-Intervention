"""Page 1: Interactive custom ward input simulator, risk table, gauges, and network."""

from pathlib import Path
from typing import Any, Dict

import pandas as pd
import streamlit as st


def _kpi_card(col: Any, label: str, value: str) -> None:
    col.markdown(
        f"""
        <div class="kpi-card">
            <div class="kpi-label">{label}</div>
            <div class="kpi-value">{value}</div>
        </div>
        """,
        unsafe_allow_html=True,
    )


def render_overview_page(coordinator: Any, daily_result: Dict[str, Any], root_dir: Path) -> None:
    summary = daily_result["city_summary"]
    c1, c2, c3, c4 = st.columns(4)
    _kpi_card(c1, "Confirmed Cases (City)", str(int(summary.get("total_confirmed_cases", 0))))
    _kpi_card(c2, "Est. True Cases (M-SDT)", str(int(summary.get("total_estimated_true_cases", 0))))
    _kpi_card(c3, "High-Alert Wards", str(int(summary.get("red_alert_zones", 0))))
    _kpi_card(c4, "CSP Resource Status", str(daily_result.get("csp_status", "UNKNOWN")))

    st.markdown("---")
    with st.expander("Test Your Own Inputs: Custom Ward Surveillance Simulator", expanded=True):
        st.caption(
            "Enter your own ward observations below and click Run Pipeline to see how Modules 1-5 react."
        )
        in1, in2, in3, in4 = st.columns(4)
        target_ward = in1.selectbox("Target Ward", sorted(coordinator.city_state.get_zone_ids()))
        custom_cases = in2.number_input("Reported Cases", min_value=0, max_value=100, value=8)
        custom_bi = in3.number_input("Breteau Index (Vector)", min_value=0.0, max_value=80.0, value=28.0, step=1.0)
        custom_rain = in4.number_input("Local Rainfall (mm)", min_value=0.0, max_value=120.0, value=45.0, step=5.0)

        in5, in6 = st.columns([1, 2])
        custom_beds_occ = in5.slider("Hospital Beds Occupied (%)", min_value=10, max_value=100, value=78)
        custom_report = in6.text_input(
            "Citizen / ASHA Field Report",
            value="ASHA health worker: stagnant water in open drain near Slum Lake with fever cluster.",
        )

        if st.button("Run 5-Module AI Pipeline on My Inputs", type="primary"):
            snap = coordinator.city_state.zone_snapshots[target_ward]
            snap.confirmed_cases = float(custom_cases)
            snap.breteau_index = float(custom_bi)
            snap.rainfall_mm = float(custom_rain)
            snap.beds_occupied = int(round(snap.beds_capacity * (custom_beds_occ / 100.0)))

            est = coordinator.risk_estimator.estimate_zone_risk(
                target_ward,
                {
                    "rainfall_mm": float(custom_rain),
                    "temperature_c": snap.temp_c,
                    "humidity_pct": snap.humidity_pct,
                    "breteau_index": float(custom_bi),
                    "daily_reported_cases": float(custom_cases),
                    "citizen_fever_calls": 18 if "fever" in custom_report.lower() else 4,
                },
            )
            snap.risk_score = float(est.get("posterior_high_risk", est.get("risk_score", snap.risk_score)))
            snap.confidence_score = float(est.get("confidence_score", snap.confidence_score))
            snap.alert_level = str(est.get("alert_level", snap.alert_level))

            rl_state = coordinator._snapshot_to_rl_state(snap)
            rl_action, rl_q = coordinator.rl_agent.recommend_ward_action(rl_state)
            route = coordinator.search_evaluator.route_patient_to_best_hospital(target_ward, min_beds_required=1)
            ma_plan = coordinator.multi_agent_coordinator.coordinate_day(
                city_state=coordinator.city_state,
                day=daily_result["day"],
                csp_kits={target_ward: int(snap.kits_remaining)},
                critical_path=daily_result.get("critical_path", []),
                rl_recommendations={target_ward: {"action": rl_action, "q_value": rl_q}},
                raw_reports=[custom_report],
            )
            dec = ma_plan.ward_decisions[target_ward]
            adv = ma_plan.advisories[target_ward]

            r1, r2, r3, r4 = st.columns(4)
            r1.metric("Module 3: Posterior Risk", f"{snap.risk_score:.3f}", f"Alert: {snap.alert_level}")
            r2.metric("Module 3: Confidence", f"{snap.confidence_score:.3f}")
            r3.metric("Module 1: Nearest Hospital", str(route.get("assigned_hospital", "N/A")))
            r4.metric("Module 4: RL Action", rl_action, f"Q={rl_q:.2f}")

            st.success(
                f"**Module 5 Reconciled Decision ({dec['lead_agent']}, {dec['priority']}):** "
                f"`{dec['selected_action']}` — {dec['rationale']}"
            )
            st.info(f"**Public Advisory:** {adv['english_advisory']}")

    st.markdown("### Ward Risk & Under-Reporting Comparison")
    rows = []
    for zid, snap in sorted(coordinator.city_state.zone_snapshots.items()):
        occ_pct = round(100.0 * snap.beds_occupied / max(1, snap.beds_capacity), 1)
        rows.append({
            "Ward": zid,
            "Alert": snap.alert_level,
            "Posterior Risk": round(snap.risk_score, 3),
            "Confidence": round(snap.confidence_score, 3),
            "Confirmed": int(snap.confirmed_cases),
            "Est. True Cases": int(snap.estimated_true_cases),
            "Breteau Index": round(snap.breteau_index, 1),
            "Under-Reported": "Yes" if snap.underreporting_flag else "No",
            "Hospital Load (%)": occ_pct,
            "Kits Left": int(snap.kits_remaining),
        })

    df_wards = pd.DataFrame(rows)
    st.dataframe(df_wards, use_container_width=True, hide_index=True)

    col_chart, col_gauges = st.columns([1.2, 1.0])
    with col_chart:
        st.markdown("### Risk vs Surveillance Confidence by Ward")
        chart_df = df_wards.set_index("Ward")[["Posterior Risk", "Confidence"]]
        st.bar_chart(chart_df, height=290)

    with col_gauges:
        st.markdown("### Hospital Bed Occupancy Gauges")
        for row in rows:
            occ_ratio = min(1.0, max(0.0, float(row["Hospital Load (%)"]) / 100.0))
            badge_cls = f"badge-{row['Alert']}"
            st.markdown(
                f"**{row['Ward']}** &nbsp;<span class='badge {badge_cls}'>{row['Alert']}</span> — {row['Hospital Load (%)']}%",
                unsafe_allow_html=True,
            )
            st.progress(occ_ratio)

    st.markdown("### Spatial Contagion & Healthcare Infrastructure Network")
    net_img = root_dir / "outputs" / "plots" / "spatial_transmission_network.png"
    if net_img.exists():
        st.image(str(net_img), caption="Bhubaneswar 6-Ward & 5-Facility Graph (G_t)", use_container_width=True)
    else:
        st.info("Run `python final_project/main.py --plots` to generate the network diagram.")
