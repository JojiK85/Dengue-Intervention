# Adaptive Dengue Surveillance & Intervention Coordinator (`final_project/`)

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
- `ui/` — Streamlit dashboard (`app.py`, `page_overview.py`, `page_ai_modules.py`, `page_scenarios_agents.py`)
- `tests/` — `test_all.py` (24 tests, Modules 1–3) + `test_rl_and_agents.py` (5 tests, Modules 4–5)

## Zero-Credential Execution & Optional Gemini API Hook

Module 5 runs **100% deterministically with zero API keys** by default (`engine_mode = "deterministic_grounded"`). If you want optional LLM executive brief refinement using Google Gemini, set:

```powershell
$env:GEMINI_API_KEY = "your_gemini_api_key"
```

## Commands

```powershell
python -m pytest final_project/tests -o pythonpath=final_project -v
python final_project/main.py --all
streamlit run final_project/ui/app.py
```
