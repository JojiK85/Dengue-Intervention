from src.agents import CoordinatorAgent, parse_field_report
from src.city_state import CityState
from src.rl import ACTIONS, SpatialDengueEnv, TabularRLAgent


def test_policy_uses_trained_states_and_respects_feasible_actions():
    agent = TabularRLAgent()
    trained = (1, 2, 0, 1, 1, 1, 0)
    unseen = (1, 2, 0, 0, 1, 1, 0)
    tests = "allocate_extra_tests"
    monitor = "monitor_area_further"
    assert agent.recommendation(unseen) == (monitor, 0.0, "untrained_policy")

    agent.update(trained, ACTIONS.index(tests), 10, trained, done=True)
    agent.update(trained, ACTIONS.index(monitor), -5, trained, done=True)
    assert agent.recommendation(trained) == (tests, 2.0, "trained_state")
    assert agent.recommendation(unseen) == (tests, 2.0, "nearest_trained_state")
    assert agent.recommendation(unseen, {monitor}) == (monitor, -1.0, "nearest_trained_state")
    assert agent.select_action(unseen, explore=False) == ACTIONS.index(tests)
    assert set(agent.q_table) == {trained}


def test_reporting_recovery_is_counted_once():
    city = CityState()
    city.zones.loc[city.zones["zone_id"] == "ZONE_EAST", "underreporting_factor"] = 8.0
    env = SpatialDengueEnv(city)
    ward = env.config.underreported_ward
    assert ward == "ZONE_EAST"
    action = ACTIONS.index("allocate_extra_tests")
    detections = [env.step({ward: action})[3]["underreported_detected"] for _ in range(8)]
    assert sum(detections) == 1


def test_rl_neighbors_use_incoming_weighted_commuter_data():
    city = CityState()
    city.mobility_graph.clear_edges()
    city.mobility_graph.add_weighted_edges_from([
        ("ZONE_NORTH", "ZONE_CENTRAL", 0.75),
        ("ZONE_EAST", "ZONE_CENTRAL", 0.25),
        ("ZONE_CENTRAL", "ZONE_WEST", 1.0),
        ("ZONE_CENTRAL", "ZONE_CENTRAL", 2.0),
    ])
    env = SpatialDengueEnv(city)
    assert dict(env.neighbors["ZONE_CENTRAL"]) == {"ZONE_NORTH": 0.75, "ZONE_EAST": 0.25}
    assert not env.neighbors["ZONE_NORTH"]


def test_unverified_reports_cannot_be_promoted_by_corroborating_values_or_attribution():
    report = parse_field_report(
        "North Ward inspector: WhatsApp forwarded message about larvae in an open drain. Call +91 98765 43210.",
        known_breteau_index=30,
    )
    assert report.needs_verification
    assert "+91" not in report.raw_text and "43210" not in report.raw_text

    ambiguous = parse_field_report("Stagnant water reported in North Ward and West Ward.")
    assert ambiguous.ward_id == "UNKNOWN" and ambiguous.needs_verification
    assert parse_field_report("North West Ward reported fever.").ward_id == "UNKNOWN"
    negated = parse_field_report("North Ward inspector found no larvae in the open drain.")
    assert negated.needs_verification
    assert parse_field_report("Fever near a northeastern community by the canal.").ward_id == "UNKNOWN"


def test_agent_defers_an_infeasible_proposal_and_keeps_that_explanation():
    city = CityState()
    ward = "ZONE_NORTH"
    snap = city.zone_snapshots[ward]
    snap.confidence_score = 0.1
    snap.kits_remaining = 100
    result = CoordinatorAgent().coordinate_day(
        city, 1, {ward: 100}, [], {}, use_gemini=False,
        feasible_actions={ward: {"monitor_area_further"}},
    )
    decision = result.ward_decisions[ward]
    assert decision["selected_action"] == "monitor_area_further"
    assert "dispatch surveillance team is pending" in decision["rationale"]
    assert any(rec.recommended_action == "dispatch_surveillance_team" and rec.ward_id == ward
               for rec in result.recommendations)
