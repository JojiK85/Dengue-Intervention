"""Deterministic parser and credibility scorer for noisy citizen/field reports."""

from dataclasses import dataclass, field
import re
from typing import Dict, List, Optional

WARD_KEYWORDS: Dict[str, List[str]] = {
    "ZONE_SLUM_LAKE": ["slum lake", "lake-side ward", "lakefront ward", "bindusagar"],
    "ZONE_CENTRAL": ["central ward", "unit-1", "unit 1", "master canteen", "bapuji"],
    "ZONE_NORTH": ["north ward", "patia", "chandrasekharpur", "kiit", "sailashree"],
    "ZONE_SOUTH": ["south ward", "old town", "lingaraj", "samantarapur"],
    "ZONE_EAST": ["east ward", "rasulgarh", "mancheswar", "palasuni"],
    "ZONE_WEST": ["west ward", "khandagiri", "baramunda", "nayapalli"],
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


def _detect_ward(text_lower: str, ward_names: Optional[Dict[str, str]]) -> tuple[str, bool]:
    if re.search(r"\b(?:north|south)[ -]?(?:east|west)(?:ern)? ward\b", text_lower):
        return "UNKNOWN", True
    wards = ward_names if ward_names is not None else dict.fromkeys(WARD_KEYWORDS, "")
    matches = []
    for ward_id, name in wards.items():
        aliases = [ward_id.lower(), *WARD_KEYWORDS.get(ward_id, ())]
        if name:
            aliases.append(name.lower())
        if any(re.search(rf"(?<!\w){re.escape(alias)}(?!\w)", text_lower) for alias in aliases):
            matches.append(ward_id)
    return (matches[0], False) if len(matches) == 1 else ("UNKNOWN", bool(matches))


def _scrub_pii(text: str) -> str:
    # Remove phone numbers, emails, and long numeric IDs before downstream logging
    cleaned = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[REDACTED_EMAIL]", text)
    cleaned = re.sub(r"(?<!\w)(?:\+91[\s-]?)?(?:\d{5}[\s-]\d{5}|\d{10,12})(?!\w)", "[REDACTED_ID]", cleaned)
    return cleaned


def parse_field_report(
    raw_text: str,
    known_confirmed_cases: Optional[int] = None,
    known_breteau_index: Optional[float] = None,
    ward_names: Optional[Dict[str, str]] = None,
) -> ParsedFieldReport:
    """Extract structured findings and reliability flags from noisy field/citizen text."""
    safe_text = _scrub_pii(raw_text.strip())
    text_lower = safe_text.lower()

    ward_id, ambiguous_location = _detect_ward(text_lower, ward_names)
    breeding = [kw for kw in BREEDING_KEYWORDS if kw in text_lower]
    symptoms = [kw for kw in SYMPTOM_KEYWORDS if kw in text_lower]
    rumor_hits = [kw for kw in RUMOR_MARKERS if kw in text_lower]

    flags: List[str] = []
    credibility = 0.65

    if ward_id == "UNKNOWN":
        flags.append("ambiguous_ward_location" if ambiguous_location else "missing_ward_location")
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

    if re.search(r"\b(?:asha|health worker|inspector)\b", text_lower):
        flags.append("trained_field_worker_source")
        credibility += 0.15

    if any(re.search(rf"\b(?:no|without|didn['’]t find|did not (?:find|see|observe))\s+(?:\w+\s+){{0,3}}{re.escape(site)}",
                     text_lower) for site in breeding):
        flags.append("negated_vector_observation")

    credibility = round(max(0.05, min(0.98, credibility)), 2)
    needs_verification = credibility < 0.55 or bool(set(flags) & {
        "ambiguous_ward_location", "missing_ward_location", "incomplete_clinical_or_vector_detail",
        "unverified_social_rumor_language", "contradicts_low_clinical_signal", "negated_vector_observation",
    })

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
