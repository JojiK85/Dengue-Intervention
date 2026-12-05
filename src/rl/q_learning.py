"""Tabular Q-Learning and SARSA algorithms for ward-level dengue control."""

from collections import defaultdict
import json
from pathlib import Path
from typing import Dict, List, Optional, Tuple
import numpy as np
import pandas as pd

from .dengue_env import ACTIONS, SpatialDengueEnv, StateTuple


class TabularRLAgent:
    """Explicit tabular TD control agent supporting Q-Learning and SARSA."""

    def __init__(
        self,
        algorithm: str = "q_learning",
        alpha: float = 0.20,
        gamma: float = 0.92,
        epsilon_start: float = 0.90,
        epsilon_min: float = 0.05,
        epsilon_decay: float = 0.975,
        seed: int = 42,
    ):
        if algorithm not in ("q_learning", "sarsa"):
            raise ValueError(f"Unsupported algorithm: {algorithm}")
        self.algorithm = algorithm
        self.alpha = alpha
        self.gamma = gamma
        self.epsilon = epsilon_start
        self.epsilon_min = epsilon_min
        self.epsilon_decay = epsilon_decay
        self.rng = np.random.default_rng(seed)
        self.q_table: Dict[StateTuple, np.ndarray] = defaultdict(lambda: np.zeros(len(ACTIONS), dtype=float))

    def select_action(self, state: StateTuple, explore: bool = True) -> int:
        if explore and self.rng.random() < self.epsilon:
            return int(self.rng.integers(0, len(ACTIONS)))
        q_vals = self.q_table[state]
        max_q = np.max(q_vals)
        best_actions = np.flatnonzero(np.isclose(q_vals, max_q))
        return int(self.rng.choice(best_actions))

    def select_actions_for_city(self, states_by_ward: Dict[str, StateTuple], explore: bool = True) -> Dict[str, int]:
        return {ward: self.select_action(state, explore=explore) for ward, state in states_by_ward.items()}

    def update(
        self,
        state: StateTuple,
        action: int,
        reward: float,
        next_state: StateTuple,
        done: bool,
        next_action: Optional[int] = None,
    ) -> None:
        current_q = self.q_table[state][action]
        if done:
            target = reward
        elif self.algorithm == "q_learning":
            target = reward + self.gamma * float(np.max(self.q_table[next_state]))
        else:
            if next_action is None:
                next_action = self.select_action(next_state, explore=True)
            target = reward + self.gamma * float(self.q_table[next_state][next_action])
        self.q_table[state][action] = current_q + self.alpha * (target - current_q)

    def decay_epsilon(self) -> None:
        self.epsilon = max(self.epsilon_min, self.epsilon * self.epsilon_decay)

    def recommend_ward_action(self, state: StateTuple) -> Tuple[str, float]:
        q_vals = self.q_table[state]
        best_idx = int(np.argmax(q_vals))
        return ACTIONS[best_idx], float(q_vals[best_idx])

    def save_q_table(self, filepath: Path) -> None:
        filepath.parent.mkdir(parents=True, exist_ok=True)
        serializable = {str(state): [round(float(x), 4) for x in vals] for state, vals in self.q_table.items()}
        with open(filepath, "w", encoding="utf-8") as f:
            json.dump({"algorithm": self.algorithm, "actions": ACTIONS, "q_table": serializable}, f, indent=2)


def train_agent(
    algorithm: str = "q_learning",
    episodes: int = 250,
    seed: int = 42,
) -> Tuple[TabularRLAgent, List[float]]:
    env = SpatialDengueEnv(seed=seed)
    agent = TabularRLAgent(algorithm=algorithm, seed=seed)
    episode_rewards: List[float] = []

    for ep in range(episodes):
        states = env.reset(seed=seed + ep)
        actions = agent.select_actions_for_city(states, explore=True)
        ep_reward = 0.0
        done = False

        while not done:
            next_states, reward, done, info = env.step(actions)
            ep_reward += reward
            ward_rewards = info.get("ward_rewards", {})

            if algorithm == "sarsa":
                next_actions = agent.select_actions_for_city(next_states, explore=True)
                for ward in states:
                    w_r = float(ward_rewards.get(ward, reward / max(1, len(states))))
                    agent.update(states[ward], actions[ward], w_r, next_states[ward], done, next_actions[ward])
                actions = next_actions
            else:
                for ward in states:
                    w_r = float(ward_rewards.get(ward, reward / max(1, len(states))))
                    agent.update(states[ward], actions[ward], w_r, next_states[ward], done)
                actions = agent.select_actions_for_city(next_states, explore=True)

            states = next_states

        agent.decay_epsilon()
        episode_rewards.append(round(ep_reward, 3))

    return agent, episode_rewards


def train_q_learning_and_sarsa(
    episodes: int = 250,
    output_dir: Optional[Path] = None,
) -> Dict[str, object]:
    """Train both Tabular Q-Learning and SARSA agents and save artifacts."""
    out_dir = output_dir or (Path(__file__).resolve().parents[2] / "outputs" / "tables")
    out_dir.mkdir(parents=True, exist_ok=True)

    q_agent, q_rewards = train_agent(algorithm="q_learning", episodes=episodes, seed=42)
    sarsa_agent, sarsa_rewards = train_agent(algorithm="sarsa", episodes=episodes, seed=43)

    q_agent.save_q_table(out_dir / "q_learning_table.json")
    sarsa_agent.save_q_table(out_dir / "sarsa_table.json")

    rewards_df = pd.DataFrame({
        "episode": list(range(1, episodes + 1)),
        "q_learning_reward": q_rewards,
        "sarsa_reward": sarsa_rewards,
    })
    rewards_df.to_csv(out_dir / "rl_training_rewards.csv", index=False)

    return {
        "q_agent": q_agent,
        "sarsa_agent": sarsa_agent,
        "rewards_df": rewards_df,
    }
