"""Main Streamlit entry point for Bhubaneswar Adaptive Dengue Coordinator."""

from pathlib import Path
import sys

import streamlit as st

ROOT_DIR = Path(__file__).resolve().parents[1]
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from src.coordinator import AdaptiveDengueCoordinator
from ui.page_ai_modules import render_ai_modules_page
from ui.page_overview import render_overview_page
from ui.page_scenarios_agents import render_scenarios_agents_page

st.set_page_config(
    page_title="Bhubaneswar Dengue Surveillance Coordinator",
    layout="wide",
    initial_sidebar_state="expanded",
)

CUSTOM_CSS = """
<style>
.stApp {
    background-color: #f8fafc;
    color: #0f172a;
}
.header-banner {
    background: linear-gradient(90deg, #0f172a 0%, #0f766e 100%);
    color: #ffffff;
    padding: 1.15rem 1.4rem;
    border-radius: 10px;
    margin-bottom: 1rem;
}
.header-banner h2 {
    margin: 0 0 0.25rem 0;
    font-size: 1.45rem;
    color: #ffffff;
}
.header-banner p {
    margin: 0;
    font-size: 0.92rem;
    color: #e2e8f0;
}
.kpi-card {
    background-color: #ffffff;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    padding: 0.9rem 1rem;
}
.kpi-label {
    font-size: 0.8rem;
    font-weight: 600;
    color: #475569;
    text-transform: uppercase;
    letter-spacing: 0.03em;
}
.kpi-value {
    font-size: 1.55rem;
    font-weight: 700;
    color: #0f172a;
    margin-top: 0.2rem;
}
.badge {
    display: inline-block;
    padding: 0.18rem 0.55rem;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 700;
}
.badge-RED { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.badge-ORANGE { background: #ffedd5; color: #9a3412; border: 1px solid #fdba74; }
.badge-YELLOW { background: #fef9c3; color: #854d0e; border: 1px solid #fde047; }
.badge-GREEN { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
</style>
"""


@st.cache_resource
def get_coordinator() -> AdaptiveDengueCoordinator:
    return AdaptiveDengueCoordinator()


def main() -> None:
    st.markdown(CUSTOM_CSS, unsafe_allow_html=True)
    st.markdown(
        """
        <div class="header-banner">
            <h2>Adaptive Dengue Surveillance & Intervention Coordinator</h2>
            <p>CS4L002 Artificial Intelligence (Group 9, IIT Bhubaneswar) | 6 Municipal Wards | Modules 1-5 Integrated Pipeline</p>
        </div>
        """,
        unsafe_allow_html=True,
    )

    with st.sidebar:
        st.subheader("Workspace View")
        page = st.radio(
            "Select page",
            [
                "1. Live Input Simulator & Ward Overview",
                "2. AI Modules (Search, CSP, Plan, Bayes, RL)",
                "3. Stress Scenarios & Public Advisories",
            ],
            label_visibility="collapsed",
        )
        st.divider()
        st.subheader("Citywide Controls")
        preset = st.selectbox(
            "Load Quick Scenario Preset",
            ["Normal Baseline", "Monsoon Heavy Rain", "Diagnostic Kit Shortage", "Hospital & Team Crunch"],
        )
        default_rain = 68 if preset == "Monsoon Heavy Rain" else 22
        default_kits = 70 if preset == "Diagnostic Kit Shortage" else 300
        default_teams = 2 if preset == "Hospital & Team Crunch" else 5

        selected_day = st.slider("Simulation Day", min_value=1, max_value=30, value=6)
        rain_override = st.slider("Citywide Rainfall (mm)", min_value=0, max_value=100, value=default_rain)
        available_kits = st.slider("Available Diagnostic Kits", min_value=20, max_value=400, value=default_kits, step=10)
        available_teams = st.slider("Available Inspection Teams", min_value=1, max_value=8, value=default_teams)

    try:
        coordinator = get_coordinator()
        weather_override = {"rainfall_mm": float(rain_override)}
        resource_override = {"kits": int(available_kits), "teams": int(available_teams), "beds": 80}
        daily_result = coordinator.run_day(
            day=selected_day,
            weather_override=weather_override,
            resource_override=resource_override,
            save_artifacts=False,
        )
    except Exception as exc:
        st.error(f"Simulation step failed: {exc}")
        return

    if page.startswith("1."):
        render_overview_page(coordinator, daily_result, ROOT_DIR, weather_override, resource_override)
    elif page.startswith("2."):
        render_ai_modules_page(coordinator, daily_result, ROOT_DIR)
    else:
        render_scenarios_agents_page(coordinator, daily_result, ROOT_DIR)


if __name__ == "__main__":
    main()
