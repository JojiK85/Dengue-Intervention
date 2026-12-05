"""Unit and integration tests for Module 4 (RL) and Module 5 (Multi-Agent GenAI)."""

from src.agents import (
    CitizenCommunicationAgent,
    CoordinatorAgent,
    parse_field_report,
)
from src.city_state import ZoneSnapshot
from src.coordinator import AdaptiveDengueCoordinator
from src.rl import ACTIONS, SpatialDengueEnv, evaluate_all_policies, train_q_learning_and_sarsa


def test_mdp_environment_schema_and_step():
    env = SpatialDengueEnv(seed=7)
    states = env.reset(seed=7)
    assert len(states) == 6
    assert len(ACTIONS) == 8
    for state in states.values():
        assert len(state) == 7
        assert state[-1] == 0

    actions = {w: 0 for w in states}
    next_states, reward, done, info = env.step(actions)
    assert len(next_states) == 6
    assert all(state[-1] == 1 for state in next_states.values())
    assert isinstance(reward, float)
    assert done is False
    assert "ward_rewards" in info and "underreported_detected" in info


def test_q_learning_and_sarsa_outperform_no_intervention():
    res = train_q_learning_and_sarsa(episodes=120)
    df = evaluate_all_policies(res["q_agent"], res["sarsa_agent"])
    rewards = dict(zip(df["policy"], df["mean_reward"]))
    infections = dict(zip(df["policy"], df["mean_new_infections"]))

    assert rewards["Q-Learning (Trained)"] > rewards["No-Intervention"]
    assert rewards["SARSA (Trained)"] > rewards["No-Intervention"]
    assert infections["Q-Learning (Trained)"] < infections["No-Intervention"]


def test_field_parser_credibility_and_pii_redaction():
    rumor = parse_field_report(
        "WhatsApp forwarded message: hundreds dying! Call 9876543210",
        known_confirmed_cases=1,
    )
    assert "[REDACTED_ID]" in rumor.raw_text
    assert rumor.needs_verification is True
    assert "unverified_social_rumor_language" in rumor.contradiction_flags

    asha = parse_field_report(
        "ASHA health worker inspected open drain with stagnant water and fever cluster in Slum Lake.",
        known_breteau_index=28.0,
    )
    assert asha.ward_id == "ZONE_SLUM_LAKE"
    assert asha.credibility_score >= 0.70
    assert "stagnant water" in asha.breeding_sites


def test_advisory_safety_and_provenance():
    comms = CitizenCommunicationAgent()
    uncertain_snap = ZoneSnapshot(
        zone_id="ZONE_WEST",
        day=5,
        breteau_index=18.0,
        risk_score=0.52,
        confidence_score=0.45,
    )
    adv = comms.generate_ward_advisory(uncertain_snap, "dispatch_surveillance_team")
    assert "No confirmed surge is declared" in adv["english_advisory"]
    assert "Module3:" in adv["provenance"]


def test_end_to_end_coordinator_modules_1_to_5():
    coord = AdaptiveDengueCoordinator()
    day6 = coord.run_day(
        6,
        raw_reports=["ASHA health worker: stagnant water and fever in Slum Lake"],
    )
    assert day6["multi_agent_mode"] == "deterministic_grounded"
    assert "ZONE_SLUM_LAKE" in day6["rl_recommendations"]
    assert "ZONE_SLUM_LAKE" in day6["ward_decisions"]
    assert "ZONE_SLUM_LAKE" in day6["advisories"]
    assert len(day6["ward_decisions"]["ZONE_SLUM_LAKE"]["provenance_tags"]) >= 3
