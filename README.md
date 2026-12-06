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
- `frontend/`, `api/server.py` — React operations dashboard and FastAPI server for the city simulation and module tools
- `web/`, `src/dashboard_api.py` — Standalone simulation worksheet and shared simulation endpoints
- `ui/` — Legacy Streamlit dashboard
- `tests/` — Coverage for the five modules and both dashboard API entry points

## Run the React dashboard

From the repository root with Python 3.10+ and Node.js 20.19+ or 22.12+:

```powershell
python -m pip install -r requirements.txt
npm --prefix ./frontend ci
npm --prefix ./frontend run build
python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000). In **Overview**, click a ward on the synthetic city map or use the ward selector. The road network supports ambulance routing and hospital diversion. **Commuter flow** shows the modeled share of commuters leaving the selected ward for each destination. The other tabs keep the selected day and ward and show the corresponding module results.

**Run scenario** opens editable evidence, resource limits, follow-up observations, and policy inputs. A successful run updates all five modules. **Planning** shows the work and resources for each stage. Its optional disruption exercise previews a separate schedule. **Daily report** opens the report for the current integrated run.

**Compare Scenarios** runs eight isolated baseline/stress pairs and shows the measured result and criterion for each one. The Bayesian probabilities, response deadline, dispatch fleet, and follow-up threshold are parameters of the synthetic exercise.

The command center and standalone worksheet load scenario presets, defaults, and numeric limits from the API. The stress runner uses the same preset definitions. Its paired baselines hold other conditions constant where needed, for example comparing a dry and a wet day with the same ward evidence. Existing input CSVs are preserved at startup. Run `python -m src.data_generator` explicitly to regenerate the synthetic inputs.

The bundled CSVs represent 30 simulated days across six wards. Ward weather, case counts, and mosquito observations come from the daily surveillance CSV. The Bayesian model uses commuter influx derived from the mobility CSV and distinguishes a missing confirmation from a reported zero. The scenario checks and five-policy benchmark measure behavior in this synthetic dataset.

For hot reload, run the same Python server and use `npm --prefix ./frontend run dev` in another terminal. Open the address Vite prints.

## Verify Gemini

Put `GEMINI_API_KEY` in the root `.env` or the backend process environment. `.env.example` is a template tracked by Git. Keep its placeholder in place. The backend reads `GEMINI_MODEL` from the same sources and defaults to `gemini-3.6-flash`. Existing `gemini-2.0-flash` settings resolve to the new default.

In the inspector, open **Field Agents** and select **Check Gemini**. To use Gemini in a scenario, open **Run scenario**, expand **Edit scenario details**, and enable **Use Gemini for the executive brief**. Gemini receives aggregate brief facts. The local specialist agents use routed hospital capacity, resource allocations, the plan, Bayesian evidence, and policy recommendations. English and Odia public advisory drafts use local templates. If Gemini is unavailable, the inspector shows the rule-based brief and provider status.

## Backend commands

```powershell
python -m pytest -q
python main.py --all
```
