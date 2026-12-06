"""Discrete-time spatial SEIR-vector MDP environment for Bhubaneswar wards."""

from dataclasses import dataclass, replace
from typing import Dict, List, Optional, Tuple
import numpy as np

from src.city_state import CityState

ACTIONS: List[str] = [
    "allocate_extra_tests",
    "dispatch_surveillance_team",
    "inspect_breeding_sites",
    "conduct_mosquito_control",
    "issue_awareness_campaign",
    "increase_hospital_preparedness",
    "monitor_area_further",
    "escalate_to_authorities",
]

ACTION_COSTS: Dict[str, float] = {
    "allocate_extra_tests": 1.2,
    "dispatch_surveillance_team": 1.5,
    "inspect_breeding_sites": 1.0,
    "conduct_mosquito_control": 2.4,
    "issue_awareness_campaign": 0.7,
    "increase_hospital_preparedness": 1.8,
    "monitor_area_further": 0.1,
    "escalate_to_authorities": 3.0,
}

StateTuple = Tuple[int, int, int, int, int, int, int]
REPORTING_RECOVERY_THRESHOLD = 0.75
MONITOR_ACTION = ACTIONS.index("monitor_area_further")


def encode_ward_state(risk: float, breteau: float, hospital_load: float, kits: float,
                      rainfall: float, uncertainty: float, recent_action: Optional[str]) -> StateTuple:
    return (
        2 if risk >= .65 else 1 if risk >= .35 else 0,
        2 if breteau >= 30 else 1 if breteau >= 15 else 0,
        2 if hospital_load >= .85 else 1 if hospital_load >= .60 else 0,
        0 if kits < 15 else 1 if kits < 40 else 2,
        2 if rainfall >= 40 else 1 if rainfall >= 15 else 0,
        2 if uncertainty >= .60 else 1 if uncertainty >= .30 else 0,
        ACTIONS.index(recent_action) + 1 if recent_action else 0,
    )


@dataclass
class DengueMDPConfig:
    horizon_days: int = 30
    underreported_ward: Optional[str] = None
    base_transmission: float = 0.085
    recovery_rate: float = 0.14


class SpatialDengueEnv:
    """Spatial SEIR + mosquito vector MDP coupled with Bhubaneswar's 6 wards."""

    def __init__(self, city_state: Optional[CityState] = None, config: Optional[DengueMDPConfig] = None, seed: int = 42):
        self.city_state = city_state or CityState()
        self.config = config or DengueMDPConfig()
        if self.config.underreported_ward is None:
            demographics = self.city_state.zones
            if not demographics.empty and "underreporting_factor" in demographics:
                ward = demographics.loc[demographics["underreporting_factor"].idxmax(), "zone_id"]
                self.config = replace(self.config, underreported_ward=ward)
        self.rng = np.random.default_rng(seed)
        self.zone_ids = sorted(self.city_state.get_zone_ids())
        self.neighbors = self._build_neighbor_map()
        self.day = 1
        self.ward_state: Dict[str, Dict[str, float]] = {}
        self.action_history: Dict[str, List[str]] = {}
        self.reset(seed=seed)

    def _build_neighbor_map(self) -> Dict[str, List[Tuple[str, float]]]:
        adj: Dict[str, List[Tuple[str, float]]] = {z: [] for z in self.zone_ids}
        for origin, destination, flux in self.city_state.mobility_graph.edges(data="weight"):
            if origin != destination and origin in adj and destination in adj and flux > 0:
                adj[destination].append((origin, flux))
        return adj

    def _zone_population(self, z: str) -> float:
        df = self.city_state.zones
        if not df.empty and "zone_id" in df.columns and "population" in df.columns:
            match = df.loc[df["zone_id"] == z, "population"]
            if not match.empty:
                return float(match.iloc[0])
        return 85000.0

    def reset(self, seed: Optional[int] = None) -> Dict[str, StateTuple]:
        if seed is not None:
            self.rng = np.random.default_rng(seed)
        self.day = 1
        self.ward_state = {}
        self.action_history = {z: [] for z in self.zone_ids}

        for z in self.zone_ids:
            pop = self._zone_population(z)
            base_inf = 18.0 if z == self.config.underreported_ward else float(self.rng.integers(6, 16))
            exposed = base_inf * 0.7
            bi_base = 28.0 if z == self.config.underreported_ward else float(self.rng.uniform(12.0, 24.0))
            self.ward_state[z] = {
                "S": pop - base_inf - exposed,
                "E": exposed,
                "I": base_inf,
                "R": 0.0,
                "breteau_index": bi_base,
                "hospital_load": min(0.95, 0.32 + base_inf / 75.0),
                "kits": 35.0 if z != self.config.underreported_ward else 18.0,
                "rainfall": 22.0 + float(self.rng.uniform(-6.0, 14.0)),
                "uncertainty": 0.62 if z == self.config.underreported_ward else 0.30,
                "reported_ratio": 0.42 if z == self.config.underreported_ward else 0.80,
                "posterior_risk": 0.58 if z == self.config.underreported_ward else 0.34,
            }
        return self.get_all_states()

    def _discretize_ward(self, z: str) -> StateTuple:
        s = self.ward_state[z]
        history = self.action_history[z]
        return encode_ward_state(s["posterior_risk"], s["breteau_index"], s["hospital_load"],
                                 s["kits"], s["rainfall"], s["uncertainty"], history[-1] if history else None)

    def get_all_states(self) -> Dict[str, StateTuple]:
        return {z: self._discretize_ward(z) for z in self.zone_ids}

    def _apply_action_effect(self, z: str, action_name: str) -> Tuple[float, float]:
        s = self.ward_state[z]
        bonus = 0.0

        if action_name == "allocate_extra_tests":
            s["kits"] = min(80.0, s["kits"] + 22.0)
            if s["uncertainty"] >= 0.45 or (z == self.config.underreported_ward
                                          and s["reported_ratio"] < REPORTING_RECOVERY_THRESHOLD):
                bonus += 4.5
            s["uncertainty"] = max(0.12, s["uncertainty"] - 0.18)
            s["reported_ratio"] = min(0.95, s["reported_ratio"] + 0.14)
        elif action_name == "dispatch_surveillance_team":
            if s["uncertainty"] >= 0.45 or (z == self.config.underreported_ward
                                          and s["reported_ratio"] < REPORTING_RECOVERY_THRESHOLD):
                bonus += 3.8
            s["uncertainty"] = max(0.10, s["uncertainty"] - 0.15)
            s["reported_ratio"] = min(0.95, s["reported_ratio"] + 0.10)
            s["breteau_index"] = max(4.0, s["breteau_index"] - 2.0)
        elif action_name == "inspect_breeding_sites":
            s["breteau_index"] = max(4.0, s["breteau_index"] - 5.5)
            s["uncertainty"] = max(0.15, s["uncertainty"] - 0.06)
        elif action_name == "conduct_mosquito_control":
            s["breteau_index"] = max(3.0, s["breteau_index"] * 0.68)
            if s["breteau_index"] >= 20.0:
                bonus += 3.5
        elif action_name == "issue_awareness_campaign":
            s["breteau_index"] = max(4.0, s["breteau_index"] - 2.5)
            s["reported_ratio"] = min(0.95, s["reported_ratio"] + 0.06)
        elif action_name == "increase_hospital_preparedness":
            if s["hospital_load"] >= 0.65:
                bonus += 4.0
            s["hospital_load"] = max(0.20, s["hospital_load"] - 0.14)
        elif action_name == "escalate_to_authorities":
            s["kits"] = min(80.0, s["kits"] + 15.0)
            s["breteau_index"] = max(4.0, s["breteau_index"] * 0.78)
            s["hospital_load"] = max(0.20, s["hospital_load"] - 0.10)
            if s["posterior_risk"] < 0.55:
                bonus -= 2.5
        elif action_name == "monitor_area_further":
            if s["posterior_risk"] < 0.35 and s["breteau_index"] < 15.0:
                bonus += 1.5

        self.action_history[z].append(action_name)
        return bonus, ACTION_COSTS[action_name]

    def step(self, actions_by_ward: Dict[str, int]) -> Tuple[Dict[str, StateTuple], float, bool, Dict]:
        total_reward = 0.0
        ward_rewards: Dict[str, float] = {}
        total_new_infections = 0.0
        total_cost = 0.0
        overload_wards = 0
        underreported_detected = 0

        # Coupled spatial SEIR-vector transition across all 6 wards
        prev_I = {z: self.ward_state[z]["I"] for z in self.zone_ids}
        for z in self.zone_ids:
            action_idx = int(actions_by_ward.get(z, MONITOR_ACTION))
            action_name = ACTIONS[action_idx]
            s = self.ward_state[z]
            prior_reporting = s["reported_ratio"]
            action_bonus, cost = self._apply_action_effect(z, action_name)
            total_cost += cost

            if z == self.config.underreported_ward and prior_reporting < REPORTING_RECOVERY_THRESHOLD <= s["reported_ratio"]:
                underreported_detected += 1

            # Update rainfall stochastically with monsoon pattern
            s["rainfall"] = float(np.clip(18.0 + 18.0 * np.sin(self.day / 4.5) + self.rng.normal(0, 8.0), 0.0, 95.0))
            vector_growth = 0.055 * s["rainfall"] - 0.8
            s["breteau_index"] = float(np.clip(s["breteau_index"] + vector_growth, 3.0, 65.0))

            # Mobility-coupled force of infection
            incoming = self.neighbors[z]
            total_flux = sum(flux for _, flux in incoming)
            nbr_pressure = (sum(prev_I[origin] * flux for origin, flux in incoming) / total_flux
                            if total_flux else 0.0)
            pop = s["S"] + s["E"] + s["I"] + s["R"]
            vector_factor = s["breteau_index"] / 25.0
            eff_beta = self.config.base_transmission * (0.65 + 0.55 * vector_factor)
            new_exposed = eff_beta * (s["I"] + 0.18 * nbr_pressure) * (s["S"] / max(1.0, pop))
            new_infected = 0.28 * s["E"]
            new_recovered = self.config.recovery_rate * s["I"]

            s["S"] = max(0.0, s["S"] - new_exposed)
            s["E"] = max(0.0, s["E"] + new_exposed - new_infected)
            s["I"] = max(0.0, s["I"] + new_infected - new_recovered)
            s["R"] += new_recovered
            s["kits"] = max(0.0, s["kits"] - 0.35 * max(1.0, s["I"] * s["reported_ratio"]))
            s["hospital_load"] = float(np.clip(0.28 + s["I"] / 68.0 - (0.08 if action_name == "increase_hospital_preparedness" else 0.0), 0.15, 1.20))
            s["posterior_risk"] = float(np.clip(0.35 * (s["I"] / 35.0) + 0.35 * (s["breteau_index"] / 45.0) + 0.30 * (s["rainfall"] / 70.0), 0.05, 0.99))

            total_new_infections += new_infected
            overload_penalty = -10.0 if s["hospital_load"] >= 0.75 else 0.0
            if s["hospital_load"] >= 0.75:
                overload_wards += 1

            # Reward infection suppression, reporting recovery, and a mix of recent interventions.
            infection_term = 2.5 - 1.15 * new_infected
            equity_bonus = 0.8 if len(set(self.action_history[z][-3:])) >= 2 else 0.0
            ward_reward = infection_term + action_bonus + equity_bonus + overload_penalty - 0.50 * cost
            ward_rewards[z] = round(ward_reward, 3)
            total_reward += ward_reward

        self.day += 1
        done = self.day > self.config.horizon_days
        info = {
            "day": self.day - 1,
            "ward_rewards": ward_rewards,
            "new_infections": round(total_new_infections, 2),
            "total_active_cases": round(sum(self.ward_state[z]["I"] for z in self.zone_ids), 2),
            "peak_hospital_load": round(max(self.ward_state[z]["hospital_load"] for z in self.zone_ids), 3),
            "overload_wards": overload_wards,
            "underreported_detected": underreported_detected,
            "action_cost": round(total_cost, 2),
        }
        return self.get_all_states(), round(total_reward, 3), done, info
