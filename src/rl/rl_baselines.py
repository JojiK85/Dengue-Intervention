"""Baseline policies and multi-seed evaluation for Module 4 RL."""

from pathlib import Path
from typing import Callable, Dict, List, Optional
import numpy as np
import pandas as pd

from .dengue_env import ACTIONS, SpatialDengueEnv, StateTuple
from .q_learning import TabularRLAgent

ACTION_IDX = {name: i for i, name in enumerate(ACTIONS)}


def no_intervention_policy(env: SpatialDengueEnv, states: Dict[str, StateTuple], day: int) -> Dict[str, int]:
    return {z: ACTION_IDX["monitor_area_further"] for z in states}


def fixed_periodic_policy(env: SpatialDengueEnv, states: Dict[str, StateTuple], day: int) -> Dict[str, int]:
    schedule = [
        "inspect_breeding_sites",
        "allocate_extra_tests",
        "conduct_mosquito_control",
        "issue_awareness_campaign",
    ]
    chosen = schedule[(day - 1) % len(schedule)]
    return {z: ACTION_IDX[chosen] for z in states}


def greedy_risk_policy(env: SpatialDengueEnv, states: Dict[str, StateTuple], day: int) -> Dict[str, int]:
    actions: Dict[str, int] = {}
    for z in states:
        reported_cases = env.ward_state[z]["I"] * env.ward_state[z]["reported_ratio"]
        hosp_load = env.ward_state[z]["hospital_load"]
        if hosp_load >= 0.85:
            actions[z] = ACTION_IDX["increase_hospital_preparedness"]
        elif reported_cases >= 12.0:
            actions[z] = ACTION_IDX["escalate_to_authorities"]
        elif reported_cases >= 7.0:
            actions[z] = ACTION_IDX["conduct_mosquito_control"]
        else:
            actions[z] = ACTION_IDX["monitor_area_further"]
    return actions


def _evaluate_policy(
    name: str,
    policy_fn: Callable[[SpatialDengueEnv, Dict[str, StateTuple], int], Dict[str, int]],
    seeds: List[int],
) -> Dict[str, object]:
    rewards, infections, peaks, detections, costs = [], [], [], [], []

    for seed in seeds:
        env = SpatialDengueEnv(seed=seed)
        states = env.reset(seed=seed)
        ep_reward = 0.0
        ep_infections = 0.0
        ep_peak_load = 0.0
        ep_detections = 0
        ep_cost = 0.0
        done = False
        day = 1

        while not done:
            actions = policy_fn(env, states, day)
            states, reward, done, info = env.step(actions)
            ep_reward += reward
            ep_infections += info["new_infections"]
            ep_peak_load = max(ep_peak_load, info["peak_hospital_load"])
            ep_detections += info["underreported_detected"]
            ep_cost += info["action_cost"]
            day += 1

        rewards.append(ep_reward)
        infections.append(ep_infections)
        peaks.append(ep_peak_load)
        detections.append(ep_detections)
        costs.append(ep_cost)

    return {
        "policy": name,
        "mean_reward": round(float(np.mean(rewards)), 2),
        "std_reward": round(float(np.std(rewards)), 2),
        "mean_new_infections": round(float(np.mean(infections)), 2),
        "mean_peak_hospital_load": round(float(np.mean(peaks)), 3),
        "mean_underreported_detections": round(float(np.mean(detections)), 2),
        "mean_action_cost": round(float(np.mean(costs)), 2),
    }


def evaluate_all_policies(
    q_agent: TabularRLAgent,
    sarsa_agent: Optional[TabularRLAgent] = None,
    seeds: Optional[List[int]] = None,
    output_dir: Optional[Path] = None,
    *,
    save_artifacts: bool = True,
) -> pd.DataFrame:
    """Compare Q-Learning and SARSA against classical non-RL baselines."""
    eval_seeds = seeds or [101, 202, 303, 404, 505]
    out_dir = output_dir or (Path(__file__).resolve().parents[2] / "outputs" / "tables")

    rows = [
        _evaluate_policy("Q-Learning (Trained)", lambda env, s, d: q_agent.select_actions_for_city(s, explore=False), eval_seeds),
    ]
    if sarsa_agent is not None:
        rows.append(
            _evaluate_policy("SARSA (Trained)", lambda env, s, d: sarsa_agent.select_actions_for_city(s, explore=False), eval_seeds)
        )
    rows.extend([
        _evaluate_policy("Greedy Risk-Based", greedy_risk_policy, eval_seeds),
        _evaluate_policy("Fixed Periodic", fixed_periodic_policy, eval_seeds),
        _evaluate_policy("No-Intervention", no_intervention_policy, eval_seeds),
    ])

    df = pd.DataFrame(rows)
    if save_artifacts:
        out_dir.mkdir(parents=True, exist_ok=True)
        df.to_csv(out_dir / "rl_baseline_comparison.csv", index=False)
    return df
