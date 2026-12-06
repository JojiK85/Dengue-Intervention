import networkx as nx
import pytest

from src.city_state import CityState
from src.module1_csp import DengueResourceAllocator
from src.module1_search import SearchEvaluator, a_star_search
from src.module2_planning import InterventionPlanner, OnlineExecutionMonitor


def test_astar_uses_costs_from_the_supplied_network():
    graph = nx.Graph()
    graph.add_node("source", lat=0, lon=0)
    graph.add_node("via", lat=0, lon=0.4)
    graph.add_node("destination", lat=0, lon=0.01)
    graph.add_edge("source", "destination", travel_time_min=2)
    graph.add_edge("source", "via", travel_time_min=0.3)
    graph.add_edge("via", "destination", travel_time_min=0.4)

    assert a_star_search(graph, "source", "destination").cost == pytest.approx(0.7)


def test_route_records_sum_of_road_distances():
    city = CityState()
    city.infra_graph["ZONE_CENTRAL"]["HOSP_CIVIL_CENTRAL"]["distance_km"] = 0.37
    result = SearchEvaluator(city).route_patient_to_best_hospital("ZONE_CENTRAL")
    assert result["assigned_hospital"] == "HOSP_CIVIL_CENTRAL"
    assert city.routing_results[-1].distance_km == 0.37


def test_field_team_route_reports_unreachable_wards():
    city = CityState()
    isolated = "ZONE_NORTH"
    city.infra_graph.remove_edges_from(list(city.infra_graph.edges(isolated)))
    result = SearchEvaluator(city).route_field_team("DEPOT_CENTRAL_VECTOR", ["ZONE_CENTRAL", isolated])
    assert result["complete_route"][-1] == "ZONE_CENTRAL"
    assert result["unreachable_zones"] == [isolated]


def test_inspection_teams_do_not_require_spray_equipment():
    city = CityState()
    allocation = DengueResourceAllocator(city).allocate_resources(
        zone_risks={"ZONE_NORTH": "RED"}, available_teams=2, spraying_units=0
    )
    north = allocation.allocation["ZONE_NORTH"]
    assert (north["teams"], north["vehicles"], north["spraying_units"]) == (1, 1, 0)


def test_planner_applies_local_weather_and_shared_equipment_limits():
    zones = ["North", "South", "West"]
    planner = InterventionPlanner(zones)
    initial = {f"zone_active_{zone}" for zone in zones}
    goals = {zone: {f"adult_vectors_reduced_{zone}"} for zone in zones}
    plan = planner.build_multi_zone_plan(initial, goals, {"North": "Rain", "South": "Clear", "West": "Clear"})
    sprays = [item for item in plan if item.weather_constraint == "Dry"]
    assert [item.zone for item in sprays] == ["South", "West"]
    stages = planner.analyze_parallel_stages(plan, available_spraying_units=1)
    assert all(sum(item["weather_constraint"] == "Dry" for item in stage["actions"]) <= 1 for stage in stages)


def test_surge_does_not_execute_actions_before_prerequisites():
    zone = "North"
    planner = InterventionPlanner([zone])
    initial = {f"zone_active_{zone}"}
    plan = planner.generate_plan_for_zone(zone, initial, {f"surge_beds_mobilized_{zone}", f"adult_vectors_reduced_{zone}"})
    stages = planner.analyze_parallel_stages(plan)
    trace = OnlineExecutionMonitor([zone]).execute_with_monitoring(
        stages, disruptions=[{"stage_id": 1, "type": "surge", "zone": zone}]
    )
    facts = set(initial)
    for stage in trace["final_execution_trace"]:
        for act in stage["executed_actions"]:
            assert set(act["preconditions"]).issubset(facts)
        for act in stage["executed_actions"]:
            facts.difference_update(act["delete_effects"])
            facts.update(act["add_effects"])


def test_rain_disruption_preserves_dry_ward_actions():
    zones = ["North", "South"]
    planner = InterventionPlanner(zones)
    initial = {f"zone_active_{zone}" for zone in zones}
    goals = {zone: {f"adult_vectors_reduced_{zone}"} for zone in zones}
    stages = planner.analyze_parallel_stages(planner.build_multi_zone_plan(initial, goals))
    trace = OnlineExecutionMonitor(zones).execute_with_monitoring(
        stages, disruptions=[{"stage_id": 1, "type": "heavy_rainfall", "zone": "North"}]
    )
    spray_zones = [action["zone"] for stage in trace["final_execution_trace"]
                   for action in stage["executed_actions"] if action["weather_constraint"] == "Dry"]
    assert spray_zones == ["South"]
def test_allocation_exposes_targets_and_distinguishes_reachable_beds_from_budget():
    from src.city_state import CityState
    from src.module1_csp import DengueResourceAllocator

    city = CityState()
    for hospital in city.get_hospital_ids():
        city.infra_graph.nodes[hospital]["available_beds"] = 0
    ward = "ZONE_CENTRAL"
    result = DengueResourceAllocator(city).allocate_resources(
        zone_risks={ward: "RED"}, total_beds=80, total_kits=20, vehicles=0,
    )
    assert result.requirements[ward] == {"teams": 1, "kits": 95, "beds": 15, "vehicles": 1, "spraying_units": 1}
    assert result.allocation[ward]["beds"] == result.allocation[ward]["vehicles"] == 0
    assert any("no free beds reachable" in reason for reason in result.conflicts)
    assert any("vehicle limit" in reason for reason in result.conflicts)
    assert not any("citywide allocation budget" in reason for reason in result.conflicts)


def test_allocation_scales_kits_with_caseload_and_uses_facility_inventory():
    city = CityState()
    ward = "ZONE_NORTH"
    city.zone_snapshots[ward].confirmed_cases = 65
    city.zone_snapshots[ward].estimated_true_cases = 240
    result = DengueResourceAllocator(city).allocate_resources(zone_risks={ward: "RED"})
    assert result.requirements[ward]["kits"] == 360
    assert result.allocation[ward]["kits"] == 360
    assert sum(row["kits"] for row in result.allocation.values()) <= 1900
