"""Calm, grounded English public-health advisory builder."""

import re
from typing import Dict

from src.city_state import ZoneSnapshot

WARD_DISPLAY_EN = {
    "ZONE_CENTRAL": "Central Ward (Unit-1 / Master Canteen)",
    "ZONE_NORTH": "North Ward (Patia / Chandrasekharpur)",
    "ZONE_SOUTH": "South Ward (Old Town / Samantarapur)",
    "ZONE_EAST": "East Ward (Rasulgarh / Mancheswar)",
    "ZONE_WEST": "West Ward (Khandagiri / Baramunda)",
    "ZONE_SLUM_LAKE": "Lake-Side Ward (Bindusagar / Slum Belt)",
}

PANIC_TERMS = ("deadly", "catastrophe", "outbreak confirmed", "panic", "fatal epidemic")


class CitizenCommunicationAgent:
    """Generates calm, non-alarmist ward advisories without PII or unverified claims."""

    def _sanitize_text(self, text: str) -> str:
        cleaned = re.sub(r"\b\d{10,12}\b", "[REDACTED]", text)
        for term in PANIC_TERMS:
            cleaned = re.sub(term, "elevated health watch", cleaned, flags=re.IGNORECASE)
        return cleaned

    def generate_ward_advisory(
        self,
        snap: ZoneSnapshot,
        recommended_action: str,
    ) -> Dict[str, str]:
        ward_en = WARD_DISPLAY_EN.get(snap.zone_id, snap.zone_id)

        # Avoid stating an outbreak is confirmed when surveillance confidence is low
        if snap.confidence_score < 0.65:
            status_en = (
                f"Routine surveillance update for {ward_en}: local mosquito conditions are under review. "
                "No confirmed surge is declared while field verification continues."
            )
        elif snap.risk_score >= 0.65:
            status_en = (
                f"Preventive health notice for {ward_en}: higher mosquito breeding risk observed "
                f"(Breteau Index {snap.breteau_index:.0f}). The proposed municipal action is "
                f"to {recommended_action.replace('_', ' ')}."
            )
        else:
            status_en = (
                f"General prevention reminder for {ward_en}: dengue risk remains moderate to low. "
                "Continue weekly household water checks."
            )

        steps_en = (
            "1) Empty and scrub coolers, pots, and tyres once a week. "
            "2) Keep overhead tanks tightly covered. "
            "3) Use mosquito nets or repellents, and visit the nearest municipal clinic if fever lasts over 2 days."
        )

        return {
            "ward_id": snap.zone_id,
            "english_advisory": self._sanitize_text(f"{status_en} Preventive steps: {steps_en}"),
            "provenance": f"Module3:risk={snap.risk_score:.2f},conf={snap.confidence_score:.2f};Module4:{recommended_action}",
        }
