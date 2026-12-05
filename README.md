# Adaptive Dengue Surveillance & Intervention Coordinator

**Course:** CS4L002 Artificial Intelligence — IIT Bhubaneswar (Group 9)

## Directory Layout

- `main.py` — Master CLI (`--days`, `--scenarios`, `--benchmark`, `--plots`, `--all`)
- `src/city_state.py`, `src/data_generator.py` — Seeded (`seed=42`) 6-ward Bhubaneswar digital twin
- `src/module1_search.py`, `src/module1_csp.py` — Module 1: BFS/DFS/UCS/A*, AC-3 + MRV/LCV CSP + conflict repair
- `src/module2_planning.py` — Module 2: STRIPS planner, CPM schedule, online weather/surge replanning
- `src/module3_uncertainty.py` — Module 3: Bayesian Network, Variable Elimination, M-SDT under-reporting & entropy
- `src/rl/` — Module 4: `dengue_env.py`, `q_learning.py`, `rl_baselines.py`
- `src/agents/` — Module 5: `field_parser.py`, `specialist_agents.py`, `advisory_generator.py`, `multi_agent_coordinator.py`
- `src/coordinator.py`, `src/scenario_runner.py`, `src/visualizer.py` — Integrated 5-module coordinator, 8 stress scenarios, 8 plots
- `web/`, `src/dashboard_api.py` — React dashboard and its local FastAPI backend
- `ui/` — Legacy Streamlit dashboard
- `tests/` — `test_all.py` (24 tests, Modules 1–3) + `test_rl_and_agents.py` (5 tests, Modules 4–5)

## Run the React dashboard

From the repository root with Python 3.10+ and Node.js 20.19+ or 22.12+:

```powershell
python -m pip install -r requirements.txt
npm --prefix ./web ci
npm --prefix ./web run build
python -m uvicorn src.dashboard_api:app --host 127.0.0.1 --port 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). Select a scenario preset or enter ward observations and resource limits, then click **Run simulation**. The five module views show the route and allocation, critical-path schedule, Bayesian posterior, RL recommendation, and agent decisions for that run. The presets exercise the assignment's eight scenario types interactively.

For hot reload, run the same Python server and use `npm --prefix ./web run dev` in another terminal. Open the address Vite prints.

## Verify Gemini

Put `GEMINI_API_KEY` in the root `.env` or the backend process environment. The backend reads `GEMINI_MODEL` from the same sources and defaults to `gemini-3.6-flash`. Existing `gemini-2.0-flash` settings resolve to the new default.

Open **05 Generative AI**, then select **Check Gemini**. The backend requests a brief using fixed synthetic facts and reports whether Google returned text. To use Gemini for a simulation, open **Field report and model settings**, enable **Use Gemini for the executive brief**, and run again. Gemini receives the aggregate brief facts. The field report, agent decisions, and advisory stay in the rule-based path. Failed Gemini requests use the rule-based brief and show the provider status.

## Backend commands

```powershell
python -m pytest -q
python main.py --all
```
