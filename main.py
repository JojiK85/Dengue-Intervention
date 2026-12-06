import os
import sys
import argparse
import threading
import webbrowser
from pathlib import Path

root_dir = Path(__file__).resolve().parent
if str(root_dir) not in sys.path:
    sys.path.insert(0, str(root_dir))

from src.city_state import CityState, setup_logger
from src.data_generator import generate_all_synthetic_data
from src.module1_search import SearchEvaluator
from src.module3_uncertainty import ZoneRiskEstimator
from src.rl import evaluate_all_policies, train_q_learning_and_sarsa
from src.coordinator import AdaptiveDengueCoordinator
from src.scenario_runner import ScenarioRunner

logger = setup_logger("master_main")


def launch_dashboard(host: str, port: int, open_browser: bool = True) -> None:
    import uvicorn

    url = f"http://{host}:{port}"
    print(f"Starting Dengue Surveillance Dashboard at {url}")
    if open_browser and host in ("127.0.0.1", "localhost"):
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    uvicorn.run("api.server:app", host=host, port=port, log_level="warning")


def main():
    parser = argparse.ArgumentParser(description="Adaptive Dengue Surveillance Dashboard & Runner")
    parser.add_argument("--gemini-key", type=str, default=None, help="Optional Gemini API key (overrides GEMINI_API_KEY env/.env)")
    parser.add_argument("--host", type=str, default="0.0.0.0" if os.getenv("PORT") else "127.0.0.1", help="Dashboard bind host")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT", "8000")), help="Dashboard port")
    parser.add_argument("--no-browser", action="store_true", help="Do not auto-open the web browser")
    parser.add_argument("--days", type=int, default=None, help="Run CLI simulation for N days instead of opening the website")
    parser.add_argument("--scenarios", action="store_true", help="Execute all 8 mandatory public health stress scenarios in CLI")
    parser.add_argument("--benchmark", action="store_true", help="Execute algorithm benchmarks in CLI")
    parser.add_argument("--all", action="store_true", help="Execute full CLI pipeline instead of opening the website")

    args = parser.parse_args()
    if args.gemini_key:
        os.environ["GEMINI_API_KEY"] = args.gemini_key.strip()

    cli_mode = any([args.all, args.scenarios, args.benchmark, args.days is not None])
    if not cli_mode:
        launch_dashboard(args.host, args.port, open_browser=not args.no_browser and not os.getenv("PORT"))
        return

    generate_all_synthetic_data(overwrite=False)
    city = CityState()
    coordinator = AdaptiveDengueCoordinator(city)

    run_days = 30 if args.all else (args.days or 30)
    coordinator.run_simulation_pipeline(num_days=run_days)
    logger.info(f"Day {run_days} reached. Latest status: {city.get_summary_snapshot()}")

    if args.scenarios or args.all:
        runner = ScenarioRunner(coordinator)
        scenarios_df = runner.run_all_scenarios()
        print("\n--- Scenario Evaluation Summary ---")
        print(scenarios_df[["scenario_id", "name", "system_status", "key_metric"]].to_string(index=False))

    if args.benchmark or args.all:
        SearchEvaluator(city).run_benchmark_comparison()
        ZoneRiskEstimator().demonstrate_dynamic_belief_updating()
        rl_res = train_q_learning_and_sarsa()
        rl_df = evaluate_all_policies(rl_res["q_agent"], rl_res["sarsa_agent"])
        logger.info(f"RL baseline comparison completed:\n{rl_df.to_string(index=False)}")


if __name__ == "__main__":
    main()
