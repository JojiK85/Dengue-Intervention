import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Set, Dict, List, Any, Optional, Tuple
import pandas as pd

from src.city_state import get_outputs_dir, get_project_root, setup_logger

logger = setup_logger("module2_planning")

@dataclass
class ActionSchema:
    name: str
    zone: str
    preconditions: Set[str] = field(default_factory=set)
    add_effects: Set[str] = field(default_factory=set)
    delete_effects: Set[str] = field(default_factory=set)
    duration_days: int = 1
    required_teams: int = 0
    required_kits: int = 0
    required_beds: int = 0
    cost_inr: float = 2000.0
    weather_constraint: Optional[str] = None

    def is_applicable(self, current_state: Set[str], current_weather: str = "Clear") -> bool:
        if not self.preconditions.issubset(current_state):
            return False
        if self.weather_constraint == "Dry" and current_weather.lower() in ["rain", "heavy_rain", "monsoon"]:
            return False
        return True

    def apply(self, current_state: Set[str]) -> Set[str]:
        return (current_state - self.delete_effects) | self.add_effects

    def to_dict(self) -> Dict[str, Any]:
        return {
            "name": self.name,
            "zone": self.zone,
            "preconditions": sorted(list(self.preconditions)),
            "add_effects": sorted(list(self.add_effects)),
            "delete_effects": sorted(list(self.delete_effects)),
            "duration_days": self.duration_days,
            "required_teams": self.required_teams,
            "required_kits": self.required_kits,
            "required_beds": self.required_beds,
            "cost_inr": self.cost_inr,
            "weather_constraint": self.weather_constraint
        }

def create_dengue_action_catalog(zone: str) -> Dict[str, ActionSchema]:
    return {
        "surveillance": ActionSchema(
            name=f"surveillance_{zone}", zone=zone,
            preconditions={f"zone_active_{zone}"},
            add_effects={f"surveillance_active_{zone}", f"fever_cases_monitored_{zone}"},
            duration_days=1, cost_inr=1500.0
        ),
        "field_inspection": ActionSchema(
            name=f"field_inspection_{zone}", zone=zone,
            preconditions={f"surveillance_active_{zone}"},
            add_effects={f"breeding_sites_identified_{zone}", f"vector_density_confirmed_{zone}"},
            duration_days=1, required_teams=1, cost_inr=4500.0
        ),
        "mosquito_source_reduction": ActionSchema(
            name=f"source_reduction_{zone}", zone=zone,
            preconditions={f"breeding_sites_identified_{zone}"},
            add_effects={f"breeding_containers_cleared_{zone}"},
            delete_effects={f"breeding_sites_identified_{zone}"},
            duration_days=2, required_teams=1, cost_inr=6000.0
        ),
        "spraying": ActionSchema(
            name=f"chemical_spraying_{zone}", zone=zone,
            preconditions={f"vector_density_confirmed_{zone}"},
            add_effects={f"adult_vectors_reduced_{zone}"},
            delete_effects={f"vector_density_confirmed_{zone}"},
            duration_days=1, required_teams=1, cost_inr=8500.0,
            weather_constraint="Dry"
        ),
        "laboratory_testing": ActionSchema(
            name=f"laboratory_testing_{zone}", zone=zone,
            preconditions={f"fever_cases_monitored_{zone}"},
            add_effects={f"lab_evidence_available_{zone}"},
            duration_days=1, required_kits=25, cost_inr=7000.0
        ),
        "public_awareness": ActionSchema(
            name=f"public_awareness_{zone}", zone=zone,
            preconditions={f"zone_active_{zone}"},
            add_effects={f"community_cooperation_active_{zone}"},
            duration_days=1, cost_inr=3000.0
        ),
        "hospital_preparation": ActionSchema(
            name=f"hospital_preparation_{zone}", zone=zone,
            preconditions={f"lab_evidence_available_{zone}"},
            add_effects={f"surge_beds_mobilized_{zone}", f"triage_active_{zone}"},
            duration_days=1, required_beds=10, cost_inr=12000.0
        ),
        "follow_up_assessment": ActionSchema(
            name=f"follow_up_assessment_{zone}", zone=zone,
            preconditions={f"breeding_containers_cleared_{zone}"},
            add_effects={f"follow_up_recorded_{zone}"},
            duration_days=1, required_teams=1, cost_inr=3500.0
        )
    }

@dataclass
class CPMTask:
    task_id: str
    duration: float
    dependencies: List[str] = field(default_factory=list)
    zone: str = ""
    action_type: str = ""
    es: float = 0.0
    ef: float = 0.0
    ls: float = 0.0
    lf: float = 0.0
    slack: float = 0.0
    is_critical: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return {
            "task_id": self.task_id, "zone": self.zone, "action_type": self.action_type,
            "duration": self.duration, "dependencies": self.dependencies,
            "ES": round(self.es, 1), "EF": round(self.ef, 1),
            "LS": round(self.ls, 1), "LF": round(self.lf, 1),
            "slack": round(self.slack, 1), "is_critical": self.is_critical
        }

class CriticalPathAnalyzer:
    @staticmethod
    def compute_critical_path(tasks: List[CPMTask]) -> Tuple[List[CPMTask], List[str], float]:
        if not tasks:
            return [], [], 0.0
        task_dict = {t.task_id: t for t in tasks}
        successors = {t.task_id: [] for t in tasks}
        for t in tasks:
            for dep in t.dependencies:
                if dep in successors:
                    successors[dep].append(t.task_id)

        in_degree = {t.task_id: len([d for d in t.dependencies if d in task_dict]) for t in tasks}
        queue = [tid for tid, deg in in_degree.items() if deg == 0]
        topo_order = []

        while queue:
            curr_id = queue.pop(0)
            topo_order.append(curr_id)
            curr_task = task_dict[curr_id]
            if not curr_task.dependencies:
                curr_task.es = 0.0
            else:
                pred_efs = [task_dict[d].ef for d in curr_task.dependencies if d in task_dict]
                curr_task.es = max(pred_efs) if pred_efs else 0.0
            curr_task.ef = curr_task.es + curr_task.duration

            for succ_id in successors[curr_id]:
                in_degree[succ_id] -= 1
                if in_degree[succ_id] == 0:
                    queue.append(succ_id)

        project_duration = max((t.ef for t in tasks), default=0.0)

        for tid in reversed(topo_order):
            curr_task = task_dict[tid]
            succ_ids = successors[tid]
            if not succ_ids:
                curr_task.lf = project_duration
            else:
                succ_lss = [task_dict[s].ls for s in succ_ids]
                curr_task.lf = min(succ_lss) if succ_lss else project_duration

            curr_task.ls = curr_task.lf - curr_task.duration
            curr_task.slack = max(0.0, curr_task.ls - curr_task.es)
            curr_task.is_critical = abs(curr_task.slack) < 1e-4

        critical_path = [t.task_id for t in tasks if t.is_critical]
        return tasks, critical_path, project_duration

class InterventionPlanner:
    def __init__(self, target_zones: List[str]):
        self.target_zones = target_zones
        self.catalogs: Dict[str, Dict[str, ActionSchema]] = {
            z: create_dengue_action_catalog(z) for z in target_zones
        }

    def generate_plan_for_zone(
        self,
        zone: str,
        initial_state: Set[str],
        goal_state: Set[str],
        weather: str = "Clear"
    ) -> List[ActionSchema]:
        catalog = self.catalogs.get(zone, {})
        current_state = set(initial_state)
        plan: List[ActionSchema] = []
        action_order = [
            "surveillance", "laboratory_testing", "field_inspection", "public_awareness",
            "mosquito_source_reduction", "spraying", "hospital_preparation", "follow_up_assessment"
        ]
        needed = goal_state - initial_state
        relevant = set()
        for key in reversed(action_order):
            action = catalog.get(key)
            if action and action.add_effects & needed and action.is_applicable(action.preconditions, weather):
                relevant.add(key)
                needed = (needed - action.add_effects) | (action.preconditions - initial_state)
        for act_key in action_order:
            if act_key in relevant and catalog[act_key].is_applicable(current_state, weather):
                action = catalog[act_key]
                current_state = action.apply(current_state)
                plan.append(action)
        return plan

    def build_multi_zone_plan(
        self,
        initial_state: Set[str],
        goals_by_zone: Dict[str, Set[str]],
        weather: str | Dict[str, str] = "Clear"
    ) -> List[ActionSchema]:
        full_plan: List[ActionSchema] = []
        for z in self.target_zones:
            zone_goals = goals_by_zone.get(z, set())
            zone_weather = weather if isinstance(weather, str) else weather[z]
            zone_plan = self.generate_plan_for_zone(z, initial_state, zone_goals, zone_weather)
            full_plan.extend(zone_plan)
        return full_plan

    def analyze_parallel_stages(
        self, plan: List[ActionSchema], available_teams: int = 4,
        available_spraying_units: Optional[int] = None,
    ) -> List[Dict[str, Any]]:
        stages: List[List[ActionSchema]] = []
        produced_at: Dict[str, int] = {}
        for action in plan:
            stage = max((produced_at.get(pre, -1) + 1 for pre in action.preconditions), default=0)
            spray = action.name.startswith("chemical_spraying_")
            if action.required_teams > available_teams or (spray and available_spraying_units == 0):
                raise ValueError(f"Insufficient resources to schedule {action.name}.")
            while stage < len(stages):
                concurrent = stages[stage]
                teams_fit = sum(a.required_teams for a in concurrent) + action.required_teams <= available_teams
                equipment_fits = (not spray or available_spraying_units is None
                                  or sum(a.name.startswith("chemical_spraying_") for a in concurrent) < available_spraying_units)
                if teams_fit and equipment_fits:
                    break
                stage += 1
            if stage == len(stages):
                stages.append([])
            stages[stage].append(action)
            for fact in action.delete_effects:
                produced_at.pop(fact, None)
            produced_at.update(dict.fromkeys(action.add_effects, stage))

        formatted_stages = []
        for i, stage in enumerate(stages, 1):
            formatted_stages.append({
                "stage_id": i,
                "concurrent_actions_count": len(stage),
                "total_teams_required": sum(a.required_teams for a in stage),
                "total_kits_required": sum(a.required_kits for a in stage),
                "total_cost_inr": sum(a.cost_inr for a in stage),
                "actions": [a.to_dict() for a in stage]
            })
        return formatted_stages

    def build_cpm_schedule(
        self, plan: List[ActionSchema], stages: Optional[List[Dict[str, Any]]] = None
    ) -> Tuple[List[CPMTask], List[str], float]:
        tasks: List[CPMTask] = []
        action_producers: Dict[str, str] = {}
        for i, act in enumerate(plan, 1):
            tid = f"T{i}_{act.name}"
            deps = sorted({action_producers[pre] for pre in act.preconditions if pre in action_producers})
            tasks.append(CPMTask(
                task_id=tid, duration=float(act.duration_days), dependencies=deps,
                zone=act.zone, action_type=act.name.removesuffix(f"_{act.zone}")
            ))
            action_producers.update(dict.fromkeys(act.add_effects, tid))
        if stages:
            tasks_by_name = {action.name: task for action, task in zip(plan, tasks)}
            previous_tasks = []
            for stage in stages:
                current_tasks = [tasks_by_name[action["name"]] for action in stage["actions"]]
                for task in current_tasks:
                    task.dependencies = sorted(set(task.dependencies) | set(previous_tasks))
                previous_tasks = [task.task_id for task in current_tasks]
        return CriticalPathAnalyzer.compute_critical_path(tasks)

    def export_plan_artifacts(
        self,
        stages: List[Dict[str, Any]],
        cpm_tasks: List[CPMTask],
        critical_path: List[str],
        output_dir: Optional[Path] = None
    ) -> Dict[str, Path]:
        if output_dir is None:
            output_dir = get_outputs_dir() / "tables"
        output_dir.mkdir(parents=True, exist_ok=True)

        stages_json = output_dir / "planning_initial_stages.json"
        with open(stages_json, "w", encoding="utf-8") as f:
            json.dump(stages, f, indent=2)

        cpm_records = [t.to_dict() for t in cpm_tasks]
        cpm_df = pd.DataFrame(cpm_records)
        cpm_csv = output_dir / "cpm_schedule_table.csv"
        cpm_df.to_csv(cpm_csv, index=False)

        cpm_json = output_dir / "cpm_critical_path.json"
        with open(cpm_json, "w", encoding="utf-8") as f:
            json.dump({
                "critical_path_tasks": critical_path,
                "total_tasks": len(cpm_tasks),
                "tasks": cpm_records
            }, f, indent=2)
        return {"stages": stages_json, "cpm_csv": cpm_csv, "cpm_json": cpm_json}

class OnlineExecutionMonitor:
    def __init__(self, target_zones: List[str]):
        self.target_zones = target_zones
        self.catalogs = {z: create_dengue_action_catalog(z) for z in target_zones}

    def assess_follow_up(self, baseline: float, follow_up: float) -> Dict[str, Any]:
        # These thresholds are evaluation criteria for the synthetic exercise.
        target = min(20.0, baseline * 0.80)
        return {"baseline": baseline, "observed": follow_up, "target": round(target, 2),
                "status": "target_met" if follow_up <= target else "reassessment_needed"}

    def execute_with_monitoring(
        self,
        initial_stages: List[Dict[str, Any]],
        disruptions: Optional[List[Dict[str, Any]]] = None
    ) -> Dict[str, Any]:
        disruptions = disruptions or []
        disruption_map = {d.get("stage_id", -1): d for d in disruptions}
        execution_trace = []
        replanning_events = []
        active_stages = list(initial_stages)
        facts = {f"zone_active_{zone}" for zone in self.target_zones}
        stage_idx = 0

        while stage_idx < len(active_stages):
            current_stage = active_stages[stage_idx]
            current_id = current_stage["stage_id"]

            if current_id in disruption_map:
                event = disruption_map.pop(current_id)
                event_type = event.get("type", "unknown")
                target_zone = event.get("zone", self.target_zones[0])
                logger.info(f"Disruption detected at stage {current_id}: {event_type} in {target_zone}")

                replan_action, reason, repaired_stages = self._replan(
                    event_type, target_zone, active_stages[stage_idx:], facts
                )
                replanning_events.append({
                    "stage_id": current_id, "event_type": event_type,
                    "target_zone": target_zone, "reason": reason,
                    "remedial_action": replan_action
                })
                active_stages = active_stages[:stage_idx] + repaired_stages
                if stage_idx >= len(active_stages):
                    break
                current_stage = active_stages[stage_idx]

            executed_actions = []
            deferred_actions = []
            for act in current_stage["actions"]:
                act_record = dict(act)
                missing = set(act["preconditions"]) - facts
                if missing:
                    deferred_actions.append({**act, "status": "DEFERRED", "missing_preconditions": sorted(missing)})
                else:
                    act_record["status"] = "COMPLETED"
                    executed_actions.append(act_record)
            for act in executed_actions:
                facts.difference_update(act["delete_effects"])
                facts.update(act["add_effects"])

            execution_trace.append({"stage_id": current_stage["stage_id"], "executed_actions": executed_actions,
                                    "deferred_actions": deferred_actions})
            stage_idx += 1

        return {
            "total_stages_executed": len(execution_trace),
            "replanning_events_count": len(replanning_events),
            "replanning_events": replanning_events,
            "final_execution_trace": execution_trace
        }

    def _replan(
        self,
        event_type: str,
        zone: str,
        remaining_stages: List[Dict[str, Any]],
        facts: Set[str],
    ) -> Tuple[str, str, List[Dict[str, Any]]]:
        catalog = self.catalogs.get(zone, {})

        if event_type == "surge":
            reason = f"Sudden surge in clinical fever reports in {zone} requires urgent capacity expansion."
            if not catalog:
                return "No action taken", reason, remaining_stages
            candidates = {catalog["laboratory_testing"].name, catalog["hospital_preparation"].name}
            priority_actions = [
                action for stage in remaining_stages for action in stage["actions"]
                if action["name"] in candidates and set(action["preconditions"]).issubset(facts)
            ]
            if not priority_actions:
                return "Retained prerequisite work before capacity expansion.", reason, remaining_stages
            names = {action["name"] for action in priority_actions}
            follow_on = [[action for action in stage["actions"] if action["name"] not in names] for stage in remaining_stages]
            return (f"Prioritized ready case assessment and capacity work for {zone}.", reason,
                    self._rebuild_stages(remaining_stages[0]["stage_id"], [priority_actions, *follow_on]))

        elif event_type == "heavy_rainfall":
            reason = f"Heavy rainfall in {zone} blocks actions that need dry weather."
            actions = [[action for action in stage["actions"]
                        if action["zone"] != zone or action["weather_constraint"] != "Dry"] for stage in remaining_stages]
            if sum(map(len, actions)) == sum(len(stage["actions"]) for stage in remaining_stages):
                return "No pending outdoor spraying to suspend.", reason, remaining_stages
            remedy = "Suspended outdoor actions that require dry weather in the affected ward."
            return remedy, reason, self._rebuild_stages(remaining_stages[0]["stage_id"], actions)

        elif event_type == "team_unavailable":
            reason = f"Inspection team vehicle breakdown in {zone} reduced available workforce."
            remedy = f"Sequentialized parallel inspection tasks across consecutive stages to match available squads."
            actions = []
            for s in remaining_stages:
                serial = [[action] for action in s["actions"] if action["required_teams"]]
                parallel = [action for action in s["actions"] if not action["required_teams"]]
                if parallel:
                    serial.insert(0, parallel)
                actions.extend(serial)
            return remedy, reason, self._rebuild_stages(remaining_stages[0]["stage_id"], actions)

        elif event_type == "weak_efficacy":
            reason = f"The follow-up observation in {zone} indicates the intervention missed its target."
            if not catalog:
                return "No action taken", reason, remaining_stages
            remedy = f"Scheduled another inspection before repeating source reduction in {zone}."
            actions = [[catalog[key].to_dict()] for key in ("field_inspection", "mosquito_source_reduction")]
            return remedy, reason, list(remaining_stages) + self._rebuild_stages(remaining_stages[-1]["stage_id"] + 1, actions)

        return "No action taken", "Unknown event type", remaining_stages

    @staticmethod
    def _rebuild_stages(start: int, groups: List[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
        return [
            {
                "stage_id": start + index, "actions": actions, "concurrent_actions_count": len(actions),
                "total_teams_required": sum(action["required_teams"] for action in actions),
                "total_kits_required": sum(action["required_kits"] for action in actions),
                "total_cost_inr": sum(action["cost_inr"] for action in actions),
            }
            for index, actions in enumerate(group for group in groups if group)
        ]

    def save_replan_log(self, trace_result: Dict[str, Any], filename: str = "planning_replan_log.json") -> Path:
        output_dir = get_outputs_dir() / "logs"
        output_dir.mkdir(parents=True, exist_ok=True)
        file_path = output_dir / filename
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(trace_result, f, indent=2)
        return file_path

def generate_pddl_domain() -> str:
    return """;;; Adaptive Dengue Surveillance and Intervention Coordinator
;;; Course Project: CS4L002 Artificial Intelligence, IIT Bhubaneswar
;;; Formal STRIPS / PDDL Domain Definition

(define (domain dengue-intervention)
  (:requirements :strips :typing)
  (:types zone)

  (:predicates
    (zone-active ?z - zone)
    (surveillance-active ?z - zone)
    (breeding-sites-identified ?z - zone)
    (breeding-containers-cleared ?z - zone)
    (vector-density-confirmed ?z - zone)
    (adult-vectors-reduced ?z - zone)
    (lab-evidence-available ?z - zone)
    (surge-beds-mobilized ?z - zone)
    (community-cooperation-active ?z - zone)
    (follow-up-recorded ?z - zone)
  )

  (:action surveillance
    :parameters (?z - zone)
    :precondition (zone-active ?z)
    :effect (surveillance-active ?z)
  )

  (:action field-inspection
    :parameters (?z - zone)
    :precondition (surveillance-active ?z)
    :effect (and (breeding-sites-identified ?z)
                 (vector-density-confirmed ?z))
  )

  (:action source-reduction
    :parameters (?z - zone)
    :precondition (breeding-sites-identified ?z)
    :effect (and (breeding-containers-cleared ?z)
                 (not (breeding-sites-identified ?z)))
  )

  (:action chemical-spraying
    :parameters (?z - zone)
    :precondition (vector-density-confirmed ?z)
    :effect (and (adult-vectors-reduced ?z)
                 (not (vector-density-confirmed ?z)))
  )

  (:action laboratory-testing
    :parameters (?z - zone)
    :precondition (surveillance-active ?z)
    :effect (lab-evidence-available ?z)
  )

  (:action hospital-preparation
    :parameters (?z - zone)
    :precondition (lab-evidence-available ?z)
    :effect (surge-beds-mobilized ?z)
  )

  (:action public-awareness
    :parameters (?z - zone)
    :precondition (zone-active ?z)
    :effect (community-cooperation-active ?z)
  )

  (:action follow-up-assessment
    :parameters (?z - zone)
    :precondition (breeding-containers-cleared ?z)
    :effect (follow-up-recorded ?z)
  )
)
"""

def generate_pddl_problem(zones: List[str]) -> str:
    zone_objs = " ".join(f"{z} - zone" for z in zones)
    inits = "\n    ".join(f"(zone-active {z})" for z in zones)
    goals = "\n    ".join(f"(follow-up-recorded {z})" for z in zones)
    return f""";;; Dengue Intervention Problem Instance
;;; Target Wards: {', '.join(zones)}

(define (problem dengue-outbreak-containment)
  (:domain dengue-intervention)
  (:objects
    {zone_objs}
  )

  (:init
    {inits}
  )

  (:goal
    (and
      {goals}
    )
  )
)
"""

def export_pddl_files(target_zones: List[str], pddl_dir: Optional[Path] = None) -> Dict[str, Path]:
    if pddl_dir is None:
        pddl_dir = get_project_root() / "pddl"
    pddl_dir.mkdir(parents=True, exist_ok=True)
    domain_path = pddl_dir / "domain.pddl"
    problem_path = pddl_dir / "problem.pddl"
    with open(domain_path, "w", encoding="utf-8") as f:
        f.write(generate_pddl_domain())
    with open(problem_path, "w", encoding="utf-8") as f:
        f.write(generate_pddl_problem(target_zones))
    return {"domain": domain_path, "problem": problem_path}
