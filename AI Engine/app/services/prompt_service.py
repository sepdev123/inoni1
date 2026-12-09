import re
from typing import Any, Dict


QUESTION_TYPE_PATTERNS = {
    "multiple_choice": r"\b(?:multiple[\s-]+choice|mcq|choose|select|hitamo|guhitamo)\b",
    "match": r"\b(?:matching|match)\b",
    "rearrange": r"\b(?:rearrang\w*|arrang\w*|put\s+.+?\s+in\s+order)\b",
    "fill_in_gap": r"\b(?:fill[\s-]+in(?:[\s-]+the)?[\s-]+(?:gap|blank)|fill[\s-]+gap|complete\s+the\s+sentence)\b",
    "drag_and_drop": r"\bdrag[\s-]+and[\s-]+drop\b",
    "open_question": r"\b(?:open[\s-]+(?:ended[\s-]+)?questions?|short[\s-]+answer|essay[\s-]+questions?|ibibazo\s+bisubizwa)\b",
}
QUESTION_TYPE_ORDER = tuple(QUESTION_TYPE_PATTERNS)
COUNT_PATTERNS = {
    "multiple_choice": r"\b(?:multiple[\s-]+choice|mcq|choose|select|hitamo|guhitamo)\b",
    "match": r"\b(?:matching|match)\b",
    "rearrange": r"\b(?:rearrang\w*|arrang\w*)\b",
    "fill_in_gap": r"\b(?:fill[\s-]+in(?:[\s-]+the)?[\s-]+(?:gap|blank)|fill[\s-]+gap)\b",
    "drag_and_drop": r"\bdrag[\s-]+and[\s-]+drop\b",
    "open_question": r"\b(?:open[\s-]+(?:ended[\s-]+)?questions?|short[\s-]+answer|essay[\s-]+questions?)\b",
}
SUBJECTS = (
    ("Social Studies and Religious Education", ("social studies and religious education", "religious education", "sre")),
    ("General Studies", ("general studies", "set")),
    ("Mathematics", ("mathematics", "maths", "math")),
    ("Kinyarwanda", ("kinyarwanda",)),
    ("English", ("english",)),
    ("Science", ("science",)),
    ("History", ("history",)),
    ("French", ("french",)),
    ("Kiswahili", ("kiswahili", "swahili")),
    ("General Knowledge", ("general knowledge",)),
)


def parse_assessment_request(text: str) -> Dict[str, Any]:
    request = str(text or "").strip()
    lowered = request.lower()
    class_match = re.search(
        r"\b(?:nursery\s*(?:class\s*)?([0-9]+)?|(?:primary\s*|p\s*)([0-9]+)|(?:secondary\s*|senior\s*|s\s*)([0-9]+)|(?:university|college|tertiary))\b",
        lowered,
    )
    unit_match = re.search(r"\bunit\s*([0-9]+)\b", request, re.I)
    difficulty = next((value for value in ("easy", "medium", "strong") if re.search(rf"\b{value}\b", lowered)), "medium")

    selected_types = [
        question_type
        for question_type, pattern in QUESTION_TYPE_PATTERNS.items()
        if re.search(pattern, lowered)
    ]
    all_types_requested = bool(re.search(
        r"\b(?:all\s+(?:question\s+)?types|every\s+(?:question\s+)?type|and\s+other(?:\s+types)?|all\s+the\s+others)\b",
        lowered,
    ))
    if all_types_requested:
        selected_types = list(QUESTION_TYPE_ORDER)
    elif not selected_types:
        selected_types = ["multiple_choice"]

    total_match = re.search(
        r"\b(\d+)\s+(?:(?:[a-z][a-z0-9&-]*\s+){0,3})questions?\b"
        r"|\b(\d+)\s+ibibazo\b|\bibibazo\s+(\d+)\b",
        lowered,
    )
    total = int(next(value for value in total_match.groups() if value)) if total_match else None
    explicit_counts: Dict[str, int] = {}
    for question_type, pattern in COUNT_PATTERNS.items():
        count_match = re.search(rf"\b(\d+)\s*{pattern}", lowered)
        if count_match:
            explicit_counts[question_type] = max(1, int(count_match.group(1)))

    unspecified = [question_type for question_type in selected_types if question_type not in explicit_counts]
    counts = dict(explicit_counts)
    if total is not None:
        total = max(1, total)
        remaining = max(0, total - sum(counts.values()))
        distribute_to = unspecified or selected_types
        if remaining and distribute_to:
            quotient, remainder = divmod(remaining, len(distribute_to))
            counts.update({
                question_type: counts.get(question_type, 0) + quotient + (1 if index < remainder else 0)
                for index, question_type in enumerate(distribute_to)
            })
    else:
        counts.update({question_type: 1 for question_type in unspecified})
    counts = {question_type: counts[question_type] for question_type in selected_types if counts.get(question_type, 0) > 0}
    if not counts:
        counts = {"multiple_choice": 1}
    selected_types = list(counts)

    subjects_lower = lowered
    subject = "English"
    matched_subject = None
    for subject_name, aliases in SUBJECTS:
        alias = next((alias for alias in aliases if re.search(rf"\b{re.escape(alias)}\b", subjects_lower)), None)
        if alias:
            subject = subject_name
            matched_subject = alias
            break

    output_language = "English"
    for language, aliases in (
        ("Kinyarwanda", ("kinyarwanda",)),
        ("French", ("in french", "en français", "en francais")),
        ("Kiswahili", ("in kiswahili", "in swahili", "kwa kiswahili")),
    ):
        if any(alias in lowered for alias in aliases):
            output_language = language
            break

    topic_match = re.search(r"\b(?:about|on|kuri|topic(?:\s+is)?)\s+(.+)", request, re.I)
    topic = topic_match.group(1) if topic_match else None
    if topic:
        topic = re.split(
            r"\b(?:include|includes|including|with|which|that|and\s+other|all\s+types|"
            r"multiple[\s-]+choice|mcq|choose|select|matching|match|rearrang\w*|arrang\w*|"
            r"open[\s-]+(?:ended[\s-]+)?questions?|short[\s-]+answer|fill[\s-]+gap|"
            r"drag[\s-]+and[\s-]+drop|unit\s*\d+|primary\s*\d+|p\s*\d+)\b",
            topic,
            maxsplit=1,
            flags=re.I,
        )[0]
        topic = re.sub(r"\s+for\s+(?:primary\s*|p\s*)\d+\b.*$", "", topic, flags=re.I)
        if matched_subject:
            topic = re.sub(rf"\b{re.escape(matched_subject)}\b", "", topic, flags=re.I)
        topic = re.sub(r"\s+for\s*$", "", topic, flags=re.I)
        topic = re.sub(r"[,;:\-\s]+$", "", topic).strip(" ,;:-")
        topic = topic or None

    count_total = sum(counts.values())

    return {
        "subject_name": subject,
        "unit": f"Unit {unit_match.group(1)}" if unit_match else None,
        "topic": topic,
        "class_name": (
            (f"Nursery {class_match.group(1)}" if class_match.group(1) else "Nursery")
            if class_match and class_match.group(2) is None and class_match.group(3) is None
            and "university" not in class_match.group(0) and "college" not in class_match.group(0)
            and "tertiary" not in class_match.group(0)
            else (
                f"P{class_match.group(2)}"
                if class_match and class_match.group(2)
                else (
                    f"S{class_match.group(3)}"
                    if class_match and class_match.group(3)
                    else "University"
                    if class_match
                    else None
                )
            )
        ),
        "output_language": output_language,
        "difficulty": difficulty,
        "provider": "local",
        "question_types": selected_types,
        "counts": counts,
        "total_requested": count_total,
    }
