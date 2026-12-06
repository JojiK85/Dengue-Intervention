"""Grounded public-health advisory drafts in English and Odia."""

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
WARD_DISPLAY_OR = {
    "ZONE_CENTRAL": "କେନ୍ଦ୍ରୀୟ ୱାର୍ଡ", "ZONE_NORTH": "ଉତ୍ତର ୱାର୍ଡ", "ZONE_SOUTH": "ଦକ୍ଷିଣ ୱାର୍ଡ",
    "ZONE_EAST": "ପୂର୍ବ ୱାର୍ଡ", "ZONE_WEST": "ପଶ୍ଚିମ ୱାର୍ଡ", "ZONE_SLUM_LAKE": "ହ୍ରଦ କୂଳ ୱାର୍ଡ",
}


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
        ward_name: str | None = None,
    ) -> Dict[str, str]:
        ward_en = ward_name or WARD_DISPLAY_EN.get(snap.zone_id, snap.zone_id)

        # Avoid stating an outbreak is confirmed when surveillance confidence is low
        ward_or = WARD_DISPLAY_OR.get(snap.zone_id, snap.zone_id)
        if snap.report_missing or snap.confidence_score < 0.65:
            status_en = (
                f"Routine surveillance update for {ward_en}: local mosquito conditions are under review. "
                "No confirmed surge is declared while field verification continues."
            )
            status_or = f"{ward_or}ରେ ମଶା ସମ୍ପର୍କିତ ସୂଚନା ଯାଞ୍ଚ ଚାଲିଛି। ରୋଗୀ ସଂଖ୍ୟା ବଢ଼ିଥିବା ଏପର୍ଯ୍ୟନ୍ତ ସ୍ଥିର ହୋଇନାହିଁ।"
        elif snap.risk_score >= 0.65 or snap.alert_level in {"RED", "ORANGE"}:
            status_en = (
                f"Preventive health notice for {ward_en}: surveillance data suggest elevated dengue risk. "
                f"The recorded Breteau index is {snap.breteau_index:.0f}."
            )
            status_or = f"{ward_or}ରେ ଡେଙ୍ଗୁ ଆଶଙ୍କା ଅଧିକ ବୋଲି ଆକଳନ କରାଯାଇଛି (ବ୍ରେଟୋ ସୂଚକାଙ୍କ {snap.breteau_index:.0f})।"
        else:
            status_en = (
                f"General prevention reminder for {ward_en}: dengue risk remains moderate to low. "
                "Continue weekly household water checks."
            )
            status_or = f"{ward_or}ରେ ଡେଙ୍ଗୁ ପ୍ରତିରୋଧ ପାଇଁ ପ୍ରତି ସପ୍ତାହରେ ଘର ଚାରିପାଖରେ ଜମା ପାଣି ଯାଞ୍ଚ କରନ୍ତୁ।"

        steps_en = (
            "1) Empty and scrub coolers, pots, and tyres once a week. "
            "2) Keep overhead tanks tightly covered. "
            "3) Use mosquito nets or repellents. Contact a local clinic for guidance if you feel unwell."
        )
        steps_or = ("୧) ପ୍ରତି ସପ୍ତାହରେ କୁଲର, ପାତ୍ର ଓ ଟାୟାରରୁ ପାଣି ଖାଲି କରି ସଫା କରନ୍ତୁ। "
                    "୨) ପାଣି ଟାଙ୍କି ଢାଙ୍କି ରଖନ୍ତୁ। ୩) ମଶାରି କିମ୍ବା ମଶା ଘଉଡ଼ାଇବା ଉପାୟ ବ୍ୟବହାର କରନ୍ତୁ। "
                    "ଅସୁସ୍ଥ ଲାଗିଲେ ସ୍ଥାନୀୟ ସ୍ୱାସ୍ଥ୍ୟକେନ୍ଦ୍ରର ପରାମର୍ଶ ନିଅନ୍ତୁ।")

        return {
            "ward_id": snap.zone_id,
            "english_advisory": self._sanitize_text(f"{status_en} Preventive steps: {steps_en}"),
            "odia_advisory": f"{status_or} {steps_or}",
            "provenance": f"Module3:risk={snap.risk_score:.2f},conf={snap.confidence_score:.2f};Module5:proposal={recommended_action}",
        }
