# CS4L002 Artificial Intelligence — Final Project Report (Group 9)
**Project:** Adaptive Dengue Surveillance and Intervention Coordinator (Bhubaneswar Municipal Corporation)  
**Institution:** Indian Institute of Technology (IIT) Bhubaneswar

---

## 1. Executive Summary
This project delivers an end-to-end, 5-module Artificial Intelligence decision-support system for urban dengue surveillance and vector control across 6 Bhubaneswar municipal wards (`ZONE_CENTRAL`, `ZONE_NORTH`, `ZONE_SOUTH`, `ZONE_EAST`, `ZONE_WEST`, `ZONE_SLUM_LAKE`). Every module runs reproducibly (`seed=42`) with zero external credentials required out of the box, while supporting an optional `GEMINI_API_KEY` hook for executive brief refinement.

---

## 2. Research-Paper-Inspired Extensions
1. **DengueGNN (`3f9123fd-6ef9-49f8-af2f-13b753b53f0b.pdf`):** Motivated our spatial mobility-coupled ward graph (`mobility_graph` & `infra_graph`) in `city_state.py` and spatial contagion term (`0.18 * nbr_pressure`) in `dengue_env.py`.
2. **G-SEIR (`3774905.3793113.pdf`):** Inspired the host SEIR (`S, E, I, R`) + mosquito Breteau vector dynamics inside our discrete-time Module 4 MDP (`src/rl/dengue_env.py`).
3. **M-SDT (`2605.17975.pdf`):** Inspired the latent under-reporting multiplier correction in `module3_uncertainty.py` and `ZONE_SLUM_LAKE` early-detection reward shaping in `dengue_env.py`.

---

## 3. Verified Benchmark & Test Results

The figures below describe the archived course submission. The current application runs the expanded test suite with `python -m pytest -q` from the repository root. Use **Compare Scenarios** for live baseline/stress results and **Learning Policy** for the current policy benchmark.

### 3.1 Automated Test Suite (`pytest`)
- Command: `python -m pytest final_project/tests -o pythonpath=final_project -v`
- Result: **29 passed** (`test_all.py`: 24 tests for Modules 1–3; `test_rl_and_agents.py`: 5 tests for Modules 4–5).

### 3.2 Module 4 Reinforcement Learning vs Baselines (5 Evaluation Seeds)
From `final_project/outputs/tables/rl_baseline_comparison.csv`:

| Policy | Mean Reward | Std Reward | Mean New Infections | Peak Hospital Load | Under-Reported Detections | Action Cost |
|---|---:|---:|---:|---:|---:|---:|
| **Q-Learning (Trained)** | **400.63** | 21.05 | 222.00 | 0.570 | 13.6 | 105.72 |
| **SARSA (Trained)** | **392.83** | 32.92 | 200.61 | 0.570 | 23.8 | 189.74 |
| Greedy Risk-Based | 328.97 | 26.13 | 169.65 | 0.565 | 0.0 | 139.58 |
| Fixed Periodic | 323.05 | 14.40 | 160.22 | 0.567 | 8.0 | 235.80 |
| No-Intervention | 112.47 | 26.92 | 288.55 | 0.572 | 0.0 | 18.00 |

### 3.3 All 8 Mandatory Public-Health Stress Scenarios
The original eight-case run is preserved in `outputs/tables/all_scenarios_summary.csv`. The current runner compares isolated baseline and stress runs using shared preset inputs and reports whether each measured criterion passed. The dashboard also provides English and Odia advisory drafts.

### 3.4 Generated Artifacts
- **8 PNG Figures** in `final_project/outputs/plots/`: `search_comparison.png`, `csp_resource_distribution.png`, `critical_path_gantt.png`, `bayesian_posterior_risks.png`, `belief_updating_timeline.png`, `spatial_transmission_network.png`, `rl_training_and_baselines.png`, `end_to_end_pipeline_dashboard.png`.
- **30 Daily Snapshots** in `final_project/outputs/logs/city_state_day01.json` through `city_state_day30.json`.

---

## 4. Group 9 — 10-Member Contribution Breakdown

| Member | Assigned Module / File(s) | Key Responsibilities |
|---|---|---|
| Member 1 | `src/city_state.py`, `src/data_generator.py` | 6-ward Bhubaneswar digital twin, Haversine & mobility graphs, seeded CSV generation |
| Member 2 | `src/module1_search.py` | BFS, DFS, UCS, A* ambulance triage routing, multi-stop team routing, cluster detection |
| Member 3 | `src/module1_csp.py` | AC-3 arc consistency, MRV/LCV backtracking, shortage conflict diagnosis & relaxation |
| Member 4 | `src/module2_planning.py`, `pddl/` | 8 STRIPS schemas, PDDL export, parallel stage extraction, CPM critical path & replanning |
| Member 5 | `src/module3_uncertainty.py` | Bayesian Network DAG, Variable Elimination, M-SDT under-reporting & Shannon entropy |
| Member 6 | `src/rl/dengue_env.py` | Spatial G-SEIR 6-ward MDP, 6-tuple discrete state, 8 actions, multi-term reward |
| Member 7 | `src/rl/q_learning.py`, `src/rl/rl_baselines.py` | Tabular Q-Learning & SARSA solvers, 5-seed evaluation vs classical baselines |
| Member 8 | `src/agents/field_parser.py`, `src/agents/specialist_agents.py` | Citizen/ASHA report parser, PII scrubber, 5 provenance-tagged specialist agents |
| Member 9 | `src/agents/advisory_generator.py`, `src/agents/multi_agent_coordinator.py` | Calm English advisories, CoordinatorAgent, optional `GEMINI_API_KEY` hook |
| Member 10 | `ui/*.py`, `src/visualizer.py`, `tests/*.py` | 3-page Streamlit web UI, 8 Matplotlib plots, 29 unit & integration tests |
