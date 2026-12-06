"""Page 3: 8 stress scenarios, citizen report parser tester, and public advisories."""

from pathlib import Path
from typing import Any, Dict

import pandas as pd
import streamlit as st

from src.agents import parse_field_report
from src.scenario_runner import ScenarioRunner


def render_scenarios_agents_page(coordinator: Any, daily_result: Dict[str, Any], root_dir: Path) -> None:
    st.subheader("Mandatory 8 Stress Scenarios")
    summary_csv = root_dir / "outputs" / "tables" / "all_scenarios_summary.csv"

    if st.button("Run All 8 Stress Scenarios Now"):
        with st.spinner("Running all 8 scenarios across Modules 1-5..."):
            df_scenarios = ScenarioRunner(coordinator).run_all_scenarios()
            passed = (df_scenarios["system_status"] == "PASS").sum()
            st.write(f"{passed} of {len(df_scenarios)} scenario checks passed.")
            st.dataframe(df_scenarios, use_container_width=True, hide_index=True)
    elif summary_csv.exists():
        st.caption("Saved scenario report. Run the checks above for current results.")
        st.dataframe(pd.read_csv(summary_csv), use_container_width=True, hide_index=True)
    else:
        st.info("Click the button above or run `python final_project/main.py --scenarios` to generate scenario results.")

    st.divider()
    st.subheader("Module 5: Interactive Citizen & Field Report Tester")
    sample_text = st.text_area(
        "Enter an unstructured citizen or ASHA field report",
        value="ASHA health worker note: stagnant water in open drain near Slum Lake with 4 fever cases.",
        height=90,
    )
    if st.button("Parse & Verify Report"):
        parsed = parse_field_report(sample_text)
        c1, c2, c3 = st.columns(3)
        c1.metric("Detected Ward", parsed.ward_id)
        c2.metric("Credibility Score", parsed.credibility_score)
        c3.metric("Needs Field Verification", "Yes" if parsed.needs_verification else "No")
        st.write("**Contradiction / Reliability Flags:**", parsed.contradiction_flags or ["None"])
        st.write("**Extracted Breeding Sites:**", parsed.breeding_sites or ["None"])
        st.write("**Extracted Symptom Mentions:**", parsed.symptom_mentions or ["None"])

    st.divider()
    st.subheader(f"Grounded Public Advisories (Engine: {daily_result.get('multi_agent_mode', 'deterministic_grounded')})")
    st.caption(daily_result.get("multi_agent_brief", ""))

    advisories = daily_result.get("advisories", {})
    decisions = daily_result.get("ward_decisions", {})
    if not advisories:
        st.info("No advisories generated for the current day.")
        return

    chosen_ward = st.selectbox("Select ward advisory", sorted(advisories.keys()))
    adv = advisories[chosen_ward]
    dec = decisions.get(chosen_ward, {})

    st.write(f"**Lead Agent:** {dec.get('lead_agent', 'N/A')} | **Priority:** {dec.get('priority', 'N/A')} | **Action:** `{dec.get('selected_action', 'N/A')}`")
    st.info(f"**Public Health Advisory:**\n\n{adv['english_advisory']}")
    st.caption(f"Provenance: {adv['provenance']}")
