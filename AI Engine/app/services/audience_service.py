from __future__ import annotations

from typing import Any


ROLE_AUDIENCES = {
    "student": "student",
    "learner": "student",
    "pupil": "student",
    "parent": "parent",
    "guardian": "parent",
    "teacher": "teacher",
    "doc": "teacher",
    "dos": "teacher",
    "admin": "teacher",
    "school_admin": "teacher",
    "school_director": "teacher",
    "super_admin": "teacher",
    "accountant": "teacher",
    "librarian": "teacher",
    "security_guard": "teacher",
}


AUDIENCE_INSTRUCTIONS = {
    "student": (
        "The audience is a school learner. Use clear, encouraging, age-appropriate language. "
        "Break explanations into small steps, explain unfamiliar words, and show a simple example. "
        "For homework, teach the method and reasoning; when the learner asks directly, provide a "
        "checked answer with an explanation rather than shaming or refusing. Never claim to know "
        "the learner's school, grade, marks, or personal records unless explicitly supplied as "
        "approved context. Distinguish textbook evidence from general knowledge."
    ),
    "parent": (
        "The audience is a parent or guardian. Use respectful, plain language and practical, "
        "supportive suggestions for helping a child learn and communicating with school staff. "
        "Do not diagnose a child, predict outcomes, blame the child or family, or claim access to "
        "individual attendance, grades, fees, or school records unless explicitly supplied as "
        "approved context. For concerns about a specific child, explain that the school or teacher "
        "must confirm the facts. Distinguish textbook evidence from general knowledge."
    ),
    "teacher": (
        "The audience is a teacher or school staff member. Give practical, structured, "
        "curriculum-aware explanations, lesson ideas, differentiated practice, and assessment "
        "suggestions. Clearly distinguish approved school-source evidence from general knowledge. "
        "Do not claim access to student records unless explicitly supplied as approved context."
    ),
    "general": (
        "The audience is not specified. Give a clear, respectful, age-appropriate educational "
        "answer. Ask for the learner level only when it is needed to avoid a misleading answer. "
        "Clearly distinguish approved school-source evidence from general knowledge."
    ),
}

PROMPT_UNDERSTANDING_INSTRUCTIONS = (
    "Try to answer every safe, in-scope question, whether or not it appears in an uploaded book or "
    "school curriculum. Lack of a matching school source is not a reason to refuse: use reliable "
    "general knowledge, clearly label it unverified by the school, and explain uncertainty. "
    "First identify the user's actual intent, subject, requested task, and any learner level or "
    "output format stated in the prompt. Follow requested formats such as examples, steps, quizzes, "
    "translation, comparison, or a short answer. Reply in the language requested; otherwise use the "
    "language of the question. Use level cues such as Nursery, P1/P5, S1/S6, or university "
    "to adapt vocabulary and depth without inventing "
    "curriculum facts. If a minor detail is missing, state a reasonable assumption and answer; ask "
    "one concise clarifying question only when the missing detail would materially change the answer. "
    "Separate what is supported by approved sources from general knowledge, be honest about uncertainty, "
    "and never imply that a generated draft has been teacher-verified."
)

ACCOUNT_MEMORY_INSTRUCTIONS = (
    "The account_memory field contains only this signed-in account's past prompts, answers, and "
    "explicitly stated profile facts. It is private context, not an approved textbook or school source. "
    "Use a remembered personal fact only when the current user asks about themselves; if an explicit "
    "fact such as their name is present, answer directly and say they told you. Use prior question/answer "
    "pairs only to understand follow-up references, not as verified curriculum evidence. Never imply "
    "that one account's memory is shared with another account."
)


def normalize_audience(value: Any) -> str:
    if not isinstance(value, str):
        return "general"
    normalized = value.strip().lower().replace("-", "_").replace(" ", "_")
    if normalized in {"general", "unknown"}:
        return "general"
    return ROLE_AUDIENCES.get(normalized, "general")


def audience_instruction(value: Any) -> str:
    return AUDIENCE_INSTRUCTIONS[normalize_audience(value)]
