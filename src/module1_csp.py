import json
import math
from collections import deque
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Any, Optional, Tuple, Callable, Set

import networkx as nx

from src.city_state import CityState, get_outputs_dir, setup_logger

logger = setup_logger("module1_csp")

class Constraint:
    def __init__(self, variables: List[str], condition_fn: Callable[[Dict[str, Any]], bool], name: str = ""):
        self.variables = variables
        self.condition_fn = condition_fn
        self.name = name or "Constraint"

    def is_satisfied(self, assignment: Dict[str, Any]) -> bool:
        for v in self.variables:
            if v not in assignment:
                return True
        return self.condition_fn(assignment)

class CSP:
    def __init__(self, variables: List[str], domains: Dict[str, List[Any]]):
        self.variables = list(variables)
        self.domains = {v: list(d) for v, d in domains.items()}
        self.constraints: Dict[str, List[Constraint]] = {v: [] for v in self.variables}
        self.all_constraints: List[Constraint] = []

    def add_constraint(self, constraint: Constraint) -> None:
        self.all_constraints.append(constraint)
        for var in constraint.variables:
            if var in self.constraints:
                self.constraints[var].append(constraint)

    def is_consistent(self, var: str, value: Any, assignment: Dict[str, Any]) -> bool:
        temp_assignment = dict(assignment)
        temp_assignment[var] = value
        for c in self.constraints.get(var, []):
            if not c.is_satisfied(temp_assignment):
                return False
        return True

    def is_complete(self, assignment: Dict[str, Any]) -> bool:
        return len(assignment) == len(self.variables)

class CSPSolver:
    def __init__(self, csp: CSP):
        self.csp = csp

    def ac3(self, domains: Optional[Dict[str, List[Any]]] = None) -> Tuple[bool, Dict[str, List[Any]]]:
        curr_domains = {v: list(d) for v, d in (domains or self.csp.domains).items()}
        queue = deque()
        for c in self.csp.all_constraints:
            if len(c.variables) == 2:
                xi, xj = c.variables[0], c.variables[1]
                queue.append((xi, xj, c))
                queue.append((xj, xi, c))

        while queue:
            xi, xj, constraint = queue.popleft()
            revised, curr_domains = self._revise(curr_domains, xi, xj, constraint)
            if revised:
                if len(curr_domains[xi]) == 0:
                    return False, curr_domains
                for c2 in self.csp.constraints.get(xi, []):
                    if len(c2.variables) == 2:
                        xk = c2.variables[0] if c2.variables[1] == xi else c2.variables[1]
                        if xk != xj:
                            queue.append((xk, xi, c2))
        return True, curr_domains

    def _revise(self, domains: Dict[str, List[Any]], xi: str, xj: str, constraint: Constraint) -> Tuple[bool, Dict[str, List[Any]]]:
        revised = False
        new_d_xi = []
        for x in domains[xi]:
            satisfied = False
            for y in domains[xj]:
                if constraint.is_satisfied({xi: x, xj: y}):
                    satisfied = True
                    break
            if satisfied:
                new_d_xi.append(x)
            else:
                revised = True
        domains[xi] = new_d_xi
        return revised, domains

    def select_unassigned_variable_mrv(self, assignment: Dict[str, Any], domains: Dict[str, List[Any]]) -> str:
        unassigned = [v for v in self.csp.variables if v not in assignment]
        return min(unassigned, key=lambda v: (len(domains[v]), -len(self.csp.constraints.get(v, []))))

    def order_domain_values_lcv(self, var: str, assignment: Dict[str, Any], domains: Dict[str, List[Any]]) -> List[Any]:
        values = domains[var]
        if len(values) <= 1:
            return values

        def count_conflicts(val: Any) -> int:
            conflicts = 0
            temp_assign = dict(assignment)
            temp_assign[var] = val
            for nbr_var in self.csp.variables:
                if nbr_var not in assignment and nbr_var != var:
                    for nbr_val in domains[nbr_var]:
                        temp_assign[nbr_var] = nbr_val
                        for c in self.csp.constraints.get(var, []):
                            if nbr_var in c.variables and not c.is_satisfied(temp_assign):
                                conflicts += 1
                        del temp_assign[nbr_var]
            return conflicts

        return sorted(values, key=count_conflicts)

    def forward_check(self, var: str, val: Any, assignment: Dict[str, Any], domains: Dict[str, List[Any]]) -> Tuple[bool, Dict[str, List[Any]]]:
        new_domains = {v: list(d) for v, d in domains.items()}
        new_domains[var] = [val]
        temp_assign = dict(assignment)
        temp_assign[var] = val

        for c in self.csp.constraints.get(var, []):
            for neighbor in c.variables:
                if neighbor not in assignment and neighbor != var:
                    pruned_domain = []
                    for nbr_val in new_domains[neighbor]:
                        temp_assign[neighbor] = nbr_val
                        if c.is_satisfied(temp_assign):
                            pruned_domain.append(nbr_val)
                        del temp_assign[neighbor]
                    if len(pruned_domain) == 0:
                        return False, new_domains
                    new_domains[neighbor] = pruned_domain
        return True, new_domains

    def backtrack_search(self, use_ac3: bool = True, use_mrv: bool = True, use_lcv: bool = True) -> Optional[Dict[str, Any]]:
        domains = {v: list(d) for v, d in self.csp.domains.items()}
        if use_ac3:
            consistent, domains = self.ac3(domains)
            if not consistent:
                return None
        return self._backtrack({}, domains, use_mrv, use_lcv)

    def _backtrack(self, assignment: Dict[str, Any], domains: Dict[str, List[Any]], use_mrv: bool, use_lcv: bool) -> Optional[Dict[str, Any]]:
        if self.csp.is_complete(assignment):
            return assignment

        var = self.select_unassigned_variable_mrv(assignment, domains) if use_mrv else [v for v in self.csp.variables if v not in assignment][0]
        values = self.order_domain_values_lcv(var, assignment, domains) if use_lcv else domains[var]

        for val in values:
            if self.csp.is_consistent(var, val, assignment):
                assignment[var] = val
                fc_legal, new_domains = self.forward_check(var, val, assignment, domains)
                if fc_legal:
                    result = self._backtrack(assignment, new_domains, use_mrv, use_lcv)
                    if result is not None:
                        return result
                del assignment[var]
        return None

class ConflictExplainer:
    @staticmethod
    def diagnose_unsatisfiability(
        zone_risks: Dict[str, str],
        demands: Dict[str, Dict[str, int]],
        available_resources: Dict[str, int]
    ) -> List[str]:
        reasons = []
        total_team_demand = sum(d.get("teams", 0) for d in demands.values())
        total_kit_demand = sum(d.get("kits", 0) for d in demands.values())
        total_bed_demand = sum(d.get("beds", 0) for d in demands.values())

        avail_teams = available_resources.get("teams", 0)
        avail_kits = available_resources.get("kits", 0)
        avail_beds = available_resources.get("beds", 0)

        if total_team_demand > avail_teams:
            reasons.append(
                f"Global Team Shortage: Wards demand {total_team_demand} field inspection teams, "
                f"but only {avail_teams} squads are available (deficit: {total_team_demand - avail_teams})."
            )
        if total_kit_demand > avail_kits:
            reasons.append(
                f"Diagnostic Kit Stockout: Total municipal requirement of {total_kit_demand} test kits "
                f"exceeds inventory of {avail_kits} kits (deficit: {total_kit_demand - avail_kits})."
            )
        if total_bed_demand > avail_beds:
            reasons.append(
                f"Requested surge capacity of {total_bed_demand} beds "
                f"exceeds the citywide allocation budget of {avail_beds} (deficit: {total_bed_demand - avail_beds})."
            )

        high_risk_zones = [z for z, r in zone_risks.items() if r in ["High", "Critical", "ORANGE", "RED"]]
        if len(high_risk_zones) > avail_teams:
            reasons.append(
                f"Coverage Infeasibility: {len(high_risk_zones)} wards are High/Critical risk, "
                f"but only {avail_teams} teams exist, making 100% high-risk coverage mathematically impossible."
            )
        return reasons

    @staticmethod
    def solve_relaxed_best_effort(
        zone_risks: Dict[str, str],
        available_teams: int,
        total_kits: int,
        total_beds: int
    ) -> Dict[str, Dict[str, int]]:
        priority_weights = {"RED": 4, "Critical": 4, "ORANGE": 3, "High": 3, "YELLOW": 2, "Medium": 2, "GREEN": 1, "Low": 1}
        sorted_zones = sorted(zone_risks.keys(), key=lambda z: priority_weights.get(zone_risks[z], 1), reverse=True)

        rem_teams = max(0, available_teams)
        rem_kits = max(0, total_kits)
        rem_beds = max(0, total_beds)
        allocation: Dict[str, Dict[str, int]] = {}

        for z in sorted_zones:
            weight = priority_weights.get(zone_risks[z], 1)
            t_alloc = 1 if (weight >= 3 and rem_teams > 0) else 0
            if t_alloc:
                rem_teams -= 1

            k_alloc = 0
            if rem_kits > 0:
                target_k = 50 if weight >= 3 else 20
                k_alloc = min(rem_kits, target_k)
                rem_kits -= k_alloc

            b_alloc = 0
            if rem_beds > 0 and weight >= 3:
                target_b = 10 if weight >= 4 else 5
                b_alloc = min(rem_beds, target_b)
                rem_beds -= b_alloc

            allocation[z] = {"teams": t_alloc, "kits": k_alloc, "beds": b_alloc}
        return allocation

@dataclass
class AllocationResult:
    status: str
    allocation: Dict[str, Dict[str, Any]]
    conflicts: List[str]
    is_relaxed: bool
    requirements: Dict[str, Dict[str, int]] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "status": self.status,
            "allocation": self.allocation,
            "requirements": self.requirements,
            "conflicts": self.conflicts,
            "is_relaxed": self.is_relaxed
        }

class DengueResourceAllocator:
    def __init__(self, city_state: CityState):
        self.city_state = city_state

    def allocate_resources(
        self,
        zone_risks: Optional[Dict[str, str]] = None,
        available_teams: int = 5,
        total_kits: Optional[int] = None,
        total_beds: int = 80,
        *,
        vehicles: int = 5,
        spraying_units: Optional[int] = None,
        response_minutes: int = 30,
        field_service_zones: Optional[Set[str]] = None,
        spraying_zones: Optional[Set[str]] = None,
    ) -> AllocationResult:
        graph = self.city_state.infra_graph
        if total_kits is None:
            total_kits = sum(
                int(data.get("diagnostic_kits", 0))
                for _, data in graph.nodes(data=True)
                if data.get("node_type") in {"hospital", "depot", "testing_lab"}
            )
        risks = {zone: (zone_risks or {}).get(zone, self.city_state.zone_snapshots[zone].alert_level)
                 for zone in self.city_state.get_zone_ids()}
        risk_rank = {"RED": 4, "Critical": 4, "ORANGE": 3, "High": 3, "YELLOW": 2, "Medium": 2}
        vulnerability = {"Very High": 3, "High": 2, "Medium": 1}
        zones = sorted(risks, key=lambda zone: (
            -risk_rank.get(risks[zone], 1), -vulnerability.get(graph.nodes[zone].get("vulnerability"), 0), zone
        ))
        priority = {zone: index for index, zone in enumerate(zones)}
        demands = {}
        field_service_zones = field_service_zones or set()
        for zone in zones:
            rank = risk_rank.get(risks[zone], 1)
            teams, beds = (1, 15) if rank >= 3 else (0, 5) if rank == 2 else (0, 0)
            pop_k = float(graph.nodes[zone].get("population", 50000)) / 1000.0
            rate = 1.0 if rank >= 3 else 0.5 if rank == 2 else 0.2
            snap = self.city_state.zone_snapshots.get(zone)
            caseload = max(
                float(getattr(snap, "estimated_true_cases", 0.0) or 0.0),
                float(getattr(snap, "confirmed_cases", 0.0) or 0.0),
                float(getattr(snap, "suspected_cases", 0) or 0.0),
            ) if snap is not None else 0.0
            kits = max(15, round(pop_k * rate), math.ceil(caseload * 1.5))
            demands[zone] = {"teams": int(teams or zone in field_service_zones), "kits": kits, "beds": beds}

        depots = {node: int(data.get("inspection_teams", 0))
                  for node, data in graph.nodes(data=True) if data.get("node_type") == "depot"}
        paths = dict(nx.all_pairs_dijkstra_path_length(graph, weight="travel_time_min"))
        staffing_limit = min(available_teams, vehicles, sum(depots.values()))
        staffing = {}
        dispatch = sorted((zone for zone in zones if demands[zone]["teams"]),
                          key=lambda zone: zone not in field_service_zones)
        options = {zone: sorted(
            (depot for depot, limit in depots.items() if limit > 0
             and paths[depot].get(zone, float("inf")) <= response_minutes),
            key=lambda depot: paths[depot][zone],
        ) for zone in dispatch}
        for zone in dispatch:
            if len(staffing) >= staffing_limit or not options[zone]:
                continue
            assigned = [*staffing, zone]
            csp = CSP(assigned, {ward: options[ward] for ward in assigned})
            for depot, limit in depots.items():
                csp.add_constraint(Constraint(assigned,
                    lambda values, depot=depot, limit=limit: list(values.values()).count(depot) <= limit,
                    f"Dispatch limit at {depot}"))
            solution = CSPSolver(csp).backtrack_search()
            if solution is not None:
                staffing = solution

        if spraying_zones is None:
            spraying_zones = {zone for zone in dispatch if risk_rank.get(risks[zone], 1) >= 3}
        for zone, demand in demands.items():
            demand["vehicles"] = demand["teams"]
            demand["spraying_units"] = int(zone in spraying_zones)
        depot_sprayers = {depot: int(graph.nodes[depot].get("spraying_units", 0)) for depot in depots}
        remaining_sprayers = spraying_units if spraying_units is not None else sum(depot_sprayers.values())
        equipped = set()
        for zone in zones:
            depot = staffing.get(zone)
            if zone in spraying_zones and depot is not None and depot_sprayers[depot] and remaining_sprayers:
                equipped.add(zone)
                depot_sprayers[depot] -= 1
                remaining_sprayers -= 1

        # Give every ward its first 15 kits where possible, then allocate remaining stock by priority.
        kits = dict.fromkeys(zones, 0)
        remaining = total_kits
        for floor in range(15):
            for zone in zones:
                if remaining > 0:
                    kits[zone] += 1
                    remaining -= 1
        for zone in zones:
            extra = min(remaining, demands[zone]["kits"] - kits[zone])
            kits[zone] += extra
            remaining -= extra

        hospital_graph = nx.DiGraph()
        hospital_graph.add_edge("bed_budget", "sink", capacity=total_beds, weight=0)
        hospitals = self.city_state.get_hospital_ids()
        for hospital in hospitals:
            hospital_graph.add_edge(hospital, "bed_budget",
                capacity=int(graph.nodes[hospital].get("available_beds", 0)), weight=0)
        for zone in zones:
            hospital_graph.add_edge("source", zone, capacity=demands[zone]["beds"], weight=0)
            for hospital in hospitals:
                travel = paths[zone].get(hospital, float("inf"))
                if travel <= response_minutes:
                    hospital_graph.add_edge(zone, hospital, capacity=demands[zone]["beds"],
                        weight=priority[zone] * 10000 + round(travel * 10))
        beds = nx.max_flow_min_cost(hospital_graph, "source", "sink")

        allocation = {}
        conflicts = ConflictExplainer.diagnose_unsatisfiability(
            risks, demands, {"teams": available_teams, "kits": total_kits, "beds": total_beds})
        for zone in zones:
            depot = staffing.get(zone)
            destinations = {hospital: count for hospital, count in beds[zone].items() if count}
            assigned = int(depot is not None)
            allocation[zone] = {
                "teams": assigned, "vehicles": assigned, "spraying_units": int(zone in equipped),
                "kits": kits[zone], "beds": sum(destinations.values()), "hospital_beds": destinations,
                "field_travel_time_min": round(paths[depot][zone], 1) if depot is not None else None,
                "field_path": nx.shortest_path(graph, depot, zone, weight="travel_time_min") if depot else [],
            }
            if demands[zone]["teams"] and not assigned:
                if not options[zone]:
                    cause = f"no staffed depot reachable within the {response_minutes}-minute response deadline"
                else:
                    limits = [label for count, label in (
                        (available_teams, "city team limit"), (vehicles, "vehicle limit"),
                        (sum(depots.values()), "depot staffing limit"),
                    ) if count == len(staffing)]
                    cause = " and ".join(limits) + " reached" if limits else "reachable depot staffing was assigned to higher-priority wards"
                conflicts.append(f"{zone}: field dispatch unmet (1 team and 1 vehicle needed; {cause}).")
            if zone in spraying_zones and zone not in equipped:
                cause = ("requires a field dispatch" if not assigned else
                         "citywide spraying stock was exhausted" if not remaining_sprayers else
                         "assigned depot had no remaining spraying units")
                conflicts.append(f"{zone}: spraying unit target unmet (0 of 1 assigned; {cause}).")
            for resource in ("kits", "beds"):
                minimum = demands[zone][resource]
                actual = allocation[zone][resource]
                if actual < minimum:
                    if resource == "kits":
                        cause = "available stock ran out under the coverage and priority rules"
                    else:
                        reachable = sum(graph.nodes[hospital]["available_beds"]
                                        for hospital in hospitals if hospital in hospital_graph[zone])
                        if reachable == 0:
                            cause = f"no free beds reachable within {response_minutes} minutes"
                        else:
                            capacity = f"{reachable} free beds reachable before reservations"
                            cause = (f"citywide bed budget exhausted; {capacity}" if beds["bed_budget"]["sink"] == total_beds
                                     else f"{capacity}; reachable capacity was insufficient after ward reservations")
                    conflicts.append(f"{zone}: {resource} target unmet ({actual} of {minimum} assigned; {cause}).")
        if conflicts:
            return AllocationResult("INFEASIBLE_RELAXED", allocation, conflicts, True, demands)
        return AllocationResult("FEASIBLE", allocation, conflicts, False, demands)

    def save_allocation_results(self, res: AllocationResult, filename: str = "csp_allocation.json") -> Path:
        output_dir = get_outputs_dir() / "tables"
        output_dir.mkdir(parents=True, exist_ok=True)
        file_path = output_dir / filename
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(res.to_dict(), f, indent=2)
        return file_path
