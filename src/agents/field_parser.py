"""Deterministic parser and credibility scorer for noisy citizen/field reports."""

from dataclasses import dataclass, field
import re
from typing import Dict, List, Optional

WARD_KEYWORDS: Dict[str, List[str]] = {
    "ZONE_SLUM_LAKE": ["slum", "lake", "bindusagar", "jhopdi", "canal", "low-lying", "zone_slum_lake"],
    "ZONE_CENTRAL": ["central", "unit-1", "unit 1", "master canteen", "bapuji", "zone_central"],
    "ZONE_NORTH": ["north", "patia", "chandrasekharpur", "kiit", "sailashree", "zone_north"],
    "ZONE_SOUTH": ["south", "old town", "lingaraj", "samantarapur", "zone_south"],
    "ZONE_EAST": ["east", "rasulgarh", "mancheswar", "palasuni", "zone_east"],
    "ZONE_WEST": ["west", "khandagiri", "baramunda", "nayapalli", "zone_west"],
}

BREEDING_KEYWORDS = [
    "stagnant water",
    "open drain",
    "waterlogging",
    "tyre",
    "cooler",
    "overhead tank",
    "construction pit",
    "puddle",
    "larvae",
    "mosquitoes",
]

SYMPTOM_KEYWORDS = [
    "fever",
    "high temperature",
    "joint pain",
    "headache",
    "rash",
    "platelet",
    "sick",
    "hospitalized",
    "dengue",
]

RUMOR_MARKERS = [
    "whatsapp",
    "forwarded",
    "heard from",
    "someone said",
    "hundreds dying",
    "lockdown",
    "media hiding",
    "rumor",
    "fake",
]


@dataclass
class ParsedFieldReport:
    raw_text: str
    ward_id: str
    breeding_sites: List[str] = field(default_factory=list)
    symptom_mentions: List[str] = field(default_factory=list)
    credibility_score: float = 0.5
    contradiction_flags: List[str] = field(default_factory=list)
    needs_verification: bool = False
    summary: str = ""


def _detect_ward(text_lower: str) -> str:
    for ward_id, keywords in WARD_KEYWORDS.items():
        if any(kw in text_lower for kw in keywords):
            return ward_id
    return "UNKNOWN"


def _scrub_pii(text: str) -> str:
    # Remove phone numbers, emails, and long numeric IDs before downstream logging
    cleaned = re.sub(r"\b\d{10,12}\b", "[REDACTED_ID]", text)
    cleaned = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[REDACTED_EMAIL]", cleaned)
    return cleaned


def parse_field_report(
    raw_text: str,
    known_confirmed_cases: Optional[int] = None,
    known_breteau_index: Optional[float] = None,
) -> ParsedFieldReport:
    """Extract structured findings and reliability flags from noisy field/citizen text."""
    safe_text = _scrub_pii(raw_text.strip())
    text_lower = safe_text.lower()

    ward_id = _detect_ward(text_lower)
    breeding = [kw for kw in BREEDING_KEYWORDS if kw in text_lower]
    symptoms = [kw for kw in SYMPTOM_KEYWORDS if kw in text_lower]
    rumor_hits = [kw for kw in RUMOR_MARKERS if kw in text_lower]

    flags: List[str] = []
    credibility = 0.65

    if ward_id == "UNKNOWN":
        flags.append("missing_ward_location")
        credibility -= 0.25

    if not breeding and not symptoms:
        flags.append("incomplete_clinical_or_vector_detail")
        credibility -= 0.20

    if rumor_hits:
        flags.append("unverified_social_rumor_language")
        credibility -= 0.30

    if ("hundreds" in text_lower or "everyone" in text_lower) and known_confirmed_cases is not None:
        if known_confirmed_cases < 10:
            flags.append("contradicts_low_clinical_signal")
            credibility -= 0.20

    if breeding and known_breteau_index is not None and known_breteau_index >= 20.0:
        flags.append("corroborated_high_vector_index")
        credibility += 0.15

    if "asha" in text_lower or "health worker" in text_lower or "inspector" in text_lower:
        flags.append("trained_field_worker_source")
        credibility += 0.15

    credibility = round(max(0.05, min(0.98, credibility)), 2)
    needs_verification = credibility < 0.55 or "contradicts_low_clinical_signal" in flags

    summary = (
        f"Ward={ward_id}, breeding={breeding or ['none']}, "
        f"symptoms={symptoms or ['none']}, credibility={credibility}"
    )

    return ParsedFieldReport(
        raw_text=safe_text,
        ward_id=ward_id,
        breeding_sites=breeding,
        symptom_mentions=symptoms,
        credibility_score=credibility,
        contradiction_flags=flags,
        needs_verification=needs_verification,
        summary=summary,
    )
