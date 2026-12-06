# Adaptive Dengue Surveillance & Intervention Coordinator

**Course:** CS4L002 Artificial Intelligence - IIT Bhubaneswar (Group 9)

An end-to-end, 5-module AI decision-support system and interactive operations dashboard for urban dengue surveillance, hospital routing, resource allocation, intervention planning, reinforcement learning control, and multi-agent advisory generation.

---

## Team & Module Contributions (Group 9)

| Module / Track | Team Pair | Responsibilities |
|---|---|---|
| **Module 1: Search & CSP + Backend** | **K Joji Kumar (`23CS01029`) & E Vaibhav (`23CS01019`)** | FastAPI backend (`api/server.py`, `src/dashboard_api.py`), Spatial Search (BFS/DFS/UCS/A\*), AC-3/Max-Flow CSP allocation & hospital routing |
| **Module 2: Planning (CPM) + Demo Video** | **G Manikanta (`23CS01021`) & Parmeshwar (`23CS01024`)** | STRIPS action planning, CPM critical-path scheduling, multi-disruption online replanning, demo video recording & editing |
| **Module 3: Bayesian Uncertainty + Frontend** | **P Raghavendra (`23CS01049`) & Chakradhar (`23CS01009`)** | Bayesian Network Variable Elimination, Shannon confidence `C(X)`, under-reporting estimation, React/Vite dashboard & interactive map UI (`frontend/`) |
| **Module 4: Reinforcement Learning** | **M V V V S Raju (`22CS02003`) & K Aravind (`22CS02008`)** | Spatial SEIR-vector MDP (`src/rl/`), Q-Learning & SARSA saturation training, 3-bin uncertainty state encoding, nearest-state lookup & policy benchmarking |
| **Module 5: Multi-Agent AI + Testing** | **G S Siddhardha (`22CS02007`) & Ajay (`22CS02013`)** | 7-agent reconciliation (`src/agents/`), field report verification parser, Gemini & rule-based briefs/advisories, 8 stress scenarios & `pytest` suite |

---

## How to Run

### 1. Install Dependencies
With **Python 3.10+** and **Node.js 20.19+ / 22.12+**:

```powershell
python -m pip install -r requirements.txt
npm --prefix ./frontend ci
npm --prefix ./frontend run build
```

### 2. Start the Web Dashboard (2 Ways to Supply `GEMINI_API_KEY`)

1. **Using a `.env` file (recommended for local runs):**
   Copy `.env.example` to `.env`, set `GEMINI_API_KEY=your_key`, and run:
   ```powershell
   python main.py
   ```
   *(Automatically starts the server at `http://127.0.0.1:8000` and opens it in your browser.)*

2. **Passing the key directly in the command:**
   ```powershell
   python main.py --gemini-key "your_key"
   ```
   Or with `uvicorn`:
   ```powershell
   $env:GEMINI_API_KEY="your_key"; python -m uvicorn api.server:app --host 127.0.0.1 --port 8000
   ```

> **Offline / Zero-Key Mode:** If `GEMINI_API_KEY` is not set, all 5 modules-including rule-based executive briefs and English/Odia public advisories-still run deterministically without external API calls.

### 3. Optional CLI & Tests
```powershell
python main.py --days 30 --scenarios --benchmark   # Run batch simulation + 8 scenarios + benchmarks
python -m pytest tests -q                         # Run the full 60-test verification suite
npm --prefix ./frontend run dev                   # Vite hot-reload frontend dev server
```

---

## End-to-End 5-Module Architecture & Formulas

The system executes the 5 modules in sequence for each simulated day:

```
Module 3 (Bayes Net) -> Module 1 (Search & CSP) -> Module 2 (Planning / CPM) -> Module 4 (RL Policy) -> Module 5 (Field Agents)
```

### Module 1: Spatial Search & Constraint Satisfaction (`src/module1_search.py`, `src/module1_csp.py`)
- **Algorithms & Why Chosen:**
  - **BFS / DFS / UCS / A\*** on the 6-ward, 5-facility road network (`data/city_infrastructure.csv`, `data/zones_demographics.csv`).
  - **Why A\* / UCS:** A\* uses an admissible **Haversine great-circle travel-time heuristic** at `v_max = 60 km/h`:
    - `h(u, g) = (d_Haversine(u, g) / 60) × 60 min`
    - Because `h(u, g) <= h*(u, g)`, A\* guarantees optimal shortest travel time while expanding fewer nodes than UCS, BFS, or DFS.
  - **Hospital Referral & CSP Reservation Coupling:** Only hospitals where a ward has CSP-reserved beds **or** where unreserved capacity remains (`unreserved + ward_reserved >= 1`) are eligible for ambulance routing (with base-capacity fallback if all citywide surge beds are reserved).
  - **CSP Resource Allocation (AC-3 + MRV + LCV + Min-Cost Max-Flow):**
    - Total citywide diagnostic kits are computed dynamically from facility inventory (`1,900` kits across hospitals, depot, and PCR lab).
    - Per-ward kit demand scales with alert level, population (`pop_k = population / 1000`), and estimated caseload:
      - `kits(z) = max(15, round(pop_k × r_alert), ceil(1.5 × caseload(z)))`
      - where `r_alert = 1.0` for `ORANGE`/`RED`, `0.5` for `YELLOW`, and `0.2` for `GREEN`.
    - When demand exceeds supply, `ConflictExplainer` relaxes soft targets and reports exact per-ward deficits (`Why targets were missed`).

### Module 2: Classical Planning & CPM Scheduling (`src/module2_planning.py`)
- **Algorithms & Why Chosen:**
  - **STRIPS-style Action Schemas + Critical Path Method (CPM) + Online Execution Monitor.**
  - **Why CPM:** Interventions have strict causal dependencies (`Surveillance → Field inspection → Source reduction → Follow-up assessment`) and resource/weather constraints (`Chemical spraying` is skipped during heavy rain). Grouping actions into concurrent **Stages** exposes both parallelizable work and the **Critical Path** (`Slack = LS - ES = 0`):
    - `EF = ES + duration`, `LS = LF - duration`, `Slack = LS - ES`
  - **Online Replanning:** Supports queuing multiple disruptions across stages (heavy rain, case surge, team shortage, failed follow-up) and recomputes the remaining schedule dynamically.

### Module 3: Reasoning Under Uncertainty (`src/module3_uncertainty.py`)
- **Algorithms & Why Chosen:**
  - **Discrete Bayesian Network with Exact Variable Elimination** (`ZoneRiskEstimator`).
  - **Why Bayesian Network + Variable Elimination:** Dengue reports suffer from reporting delays and under-reporting multipliers (`2.1x-4.8x` in `zones_demographics.csv`). Exact Variable Elimination computes the posterior distribution `P(TrueRisk | Evidence)` across `Low`, `Moderate`, and `High` without sampling noise, even when confirmed case reports are missing.
  - **Confidence Score (Normalized Shannon Entropy):**
    - `H(P) = -Σ p_i · log₂(p_i)`, `C(X) = 1 - H(P) / log₂(3)`
    - Distinguishes high-certainty predictions from ambiguous or missing-report situations, and **True Burden Estimate** scales observed cases by each ward's under-reporting factor.

### Module 4: Reinforcement Learning Control (`src/rl/dengue_env.py`, `src/rl/q_learning.py`, `src/rl/rl_baselines.py`)
- **Algorithms & Why Chosen:**
  - **Tabular Q-Learning (off-policy) & SARSA (on-policy)** trained until **reward saturation** (`episodes <= 2000`, `min_episodes = 400`, rolling window `100`, `tol = 1.5`, `alpha = 0.20`, `gamma = 0.92`, `epsilon_decay = 0.992`).
  - **Bellman Updates:**
    - Q-Learning: `Q(s, a) ← Q(s, a) + α [ r + γ max_a' Q(s', a') - Q(s, a) ]`
    - SARSA: `Q(s, a) ← Q(s, a) + α [ r + γ Q(s', a') - Q(s, a) ]`
  - **7-Dimensional Discrete State Space (`6,561` states):**
    `Risk` (3 bins: `<0.35`, `0.35–0.64`, `≥0.65`), `Breteau index` (3 bins: `<15`, `15–29`, `≥30`), `Hospital load` (3 bins: `<60%`, `60–84%`, `≥85%`), `Kits` (3 bins: `<15`, `15–39`, `≥40`), `Rainfall` (3 bins: `<15`, `15–39`, `≥40`), **3-bin `Uncertainty`** (`<30%`, `30–59%`, `≥60%` - benchmarked against 2-bin and selected for higher reward and lower action cost), and `Recent action` (`9` categories).
  - **Nearest-Trained-State Fallback:** For unseen dashboard bin combinations, `TabularRLAgent.recommendation` computes Manhattan distance on the 6 numeric bins plus categorical match on recent action to average the closest learned Q-states.
  - **Automatic Best-Policy Selection:** `best_policy_name()` benchmarks both trained agents on 5 held-out seeds against `Greedy Risk-Based`, `Fixed Periodic`, and `No-Intervention` and automatically defaults to whichever RL policy achieves the highest mean reward.

### Module 5: Multi-Agent Reconciliation & Advisories (`src/agents/`)
- **7-Agent Architecture (per Project Specification):**
  - `HospitalAgent`, `LaboratoryAgent`, `FieldWorkerAgent`, `MosquitoControlAgent`, and `PublicHealthAgent` evaluate Modules 1–4 outputs with explicit numeric evidence.
  - `CoordinatorAgent` ranks feasible proposals by priority and generates a citywide **Executive brief** (refined by Gemini `gemini-3.5-flash-lite` when `GEMINI_API_KEY` is configured, or deterministic rule-based otherwise).
  - `CitizenCommunicationAgent` produces calm, non-alarmist **English & Odia public advisories** (also refined by Gemini when active, then passed through `_sanitize_text()` to redact PII and strip panic terms).

---

## Dashboard Features (`frontend/`)

- **Overview (`CityRouteSimulation` + `SpatialCityMap`):**
  - Clickable **System workflow** bar (`1. Bayes Net → 5. Field Agents`)
  - Interactive city schematic with **Roads** & **Commuter flow** layers, clickable wards, and clickable facilities (**Hospitals** showing occupied/CSP-reserved/free beds & reserved-by-ward breakdown; **Depot** showing stock & citywide CSP allocated/required/remaining; **PCR Lab**)
  - **Ambulance routing** with CSP-coupled usable beds, stop-by-stop **Route path**, and **Play route / Reset** animation
- **Search & CSP:** Alert-level targets guide, color-coded ward alert badges in **Resource allocation**, **Why targets were missed**, **Field dispatch & mobility**, and **Compare road search algorithms** (BFS/DFS/UCS/A\*).
- **Planning:** **What each planning action does** guide, stage-by-stage CPM explorer, **Deferred interventions**, and **Test a planning disruption** with multi-disruption queueing.
- **Bayes Net:** Confidence & true burden summary, color-coded posterior risk cards, interactive **Bayesian Network DAG**, and **Test different ward observations** simulator.
- **Learning Policy:** Recommended action, Q-value, 6 ward state bins + **What the state bin numbers mean** guide, and live 5-policy benchmark table.
- **Field Agents:** Gemini connection checker, **Switch to Gemini / Switch to Rule-based** toggle, 5 specialist agent evidence table, field report verification audit, and English/Odia public advisory draft.
- **Daily Report & Compare Scenarios Popups:** Formatted print/PDF/Markdown SITREP dialogs; all 8 mandatory stress scenarios are clickable to inspect their full Baseline vs. Stress comparison and Gemini/rule-based SITREP.

---

## References

1. **Chou, Cheng-Ru et al. (2026).** *"G-SEIR: A Graph-Enhanced Epidemic Forecasting System for Dengue Intervention"*. In: *Companion Proceedings of the ACM Web Conference 2026*, pp. 108-111.
2. **GulMohamed, Rasitha Banu et al. (2026).** *"DengueGNN: Graph-based deep learning for modeling disease spread dynamics and prediction"*. In: *Scientific Reports*.
3. **Roy, Sourav et al. (2026).** *"M-SDT: A modelling framework for dengue transmission, forecasting, and intervention strategies in Ahmedabad Municipal Corporation"*. In: *arXiv preprint arXiv:2605.17975*.
