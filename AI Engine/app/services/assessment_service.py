from __future__ import annotations

import logging
import json
import random
import re
from pathlib import Path
from typing import Any, Dict, List

from app.models import AssessmentGenerationResult, QuestionModel
from app.services.local_model_service import LocalModelService

BOOKS_DIR = Path(__file__).resolve().parents[2] / "data" / "books"
logger = logging.getLogger(__name__)


class AssessmentService:
    """Generates structured assessment questions from curriculum context."""

    def __init__(self, model_service: LocalModelService | None = None):
        self.model_service = model_service
        dataset_path = Path(__file__).resolve().parents[2] / "data" / "curriculum_dataset.json"
        advanced_path = Path(__file__).resolve().parents[2] / "data" / "advanced_question_bank.json"
        trained_path = Path(__file__).resolve().parents[2] / "data" / "trained_question_bank.json"
        curriculum_map_path = Path(__file__).resolve().parents[2] / "data" / "dataset" / "curriculum_map.json"
        self.curriculum = json.loads(dataset_path.read_text(encoding="utf-8"))
        self.advanced = json.loads(advanced_path.read_text(encoding="utf-8")) if advanced_path.exists() else {}
        self.curriculum_map = json.loads(curriculum_map_path.read_text(encoding="utf-8")) if curriculum_map_path.exists() else {}
        self.trained_path = trained_path
        self.trained = json.loads(trained_path.read_text(encoding="utf-8")) if trained_path.exists() else []
        self.training_source_path = Path(__file__).resolve().parents[2] / "data" / "dataset" / "question_generation.jsonl"
        self._enrich_trained_scope()
        self.type_templates = {
            "multiple_choice": self._generate_multiple_choice,
            "match": self._generate_match,
            "fill_in_gap": self._generate_fill_in_gap,
            "rearrange": self._generate_rearrange,
            "drag_and_drop": self._generate_drag_and_drop,
            "open_question": self._generate_open_question,
        }

    def curriculum_topics(self, class_name: str | None, subject: str | None, unit: str | None = None) -> List[str]:
        if not class_name or not subject:
            return []
        normalized_class = self.normalize_class_name(class_name)
        class_map = self.curriculum_map.get("primary", {}).get(normalized_class, {})
        subject_map = class_map.get(subject, {})
        if unit and unit in subject_map and isinstance(subject_map[unit], dict):
            return list(subject_map[unit].get("topics", []))
        if isinstance(subject_map, dict):
            topics = subject_map.get("topics")
            if isinstance(topics, list):
                return topics
        return []

    def generate_assessment(self, request: Dict[str, Any]) -> AssessmentGenerationResult:
        subject = request.get("subject_name") or "General Subject"
        unit = request.get("unit") or ""
        class_name = self.normalize_class_name(request.get("class_name")) or request.get("class_name")
        topic = request.get("topic") or f"{unit or 'selected unit'} activities"
        book_context = request.get("book_context") or []
        book_sources = self._evaluate_book(book_context, subject, unit, class_name)
        question_types = request.get("question_types", [])
        counts = request.get("counts", {})
        difficulty = request.get("difficulty", "medium")
        if difficulty not in {"easy", "medium", "strong"}:
            difficulty = "medium"
        questions: List[QuestionModel] = []
        seen_prompts = set()
        for question_type in question_types:
            generator = self.type_templates.get(question_type)
            if not generator:
                continue
            for index in range(int(counts.get(question_type, 0))):
                dataset_bank = self._bank_for(subject, unit, topic, difficulty, question_type)
                source_bank = book_sources if question_type == "open_question" and book_sources else dataset_bank
                question = generator(subject, topic, unit, class_name, index, difficulty, source_bank)
                if question_type == "multiple_choice":
                    self._vary_options(question, index)
                if question.prompt.lower() in seen_prompts:
                    question.prompt = f"{question.prompt} Use a different example from {unit or topic} (variant {index + 1})."
                seen_prompts.add(question.prompt.lower())
                question.id = f"{question_type}-{len(questions) + 1}"
                question.metadata = {**question.metadata, "subject": subject, "unit": unit, "topic": topic, "source": "uploaded_book" if book_sources else question.metadata.get("source", "curriculum_dataset"), "book_evaluated": bool(book_sources)}
                illustration = self._select_book_illustration(question, book_context)
                if illustration:
                    question.metadata.update(illustration)
                if str(request.get("output_language", "English")).lower() == "kinyarwanda":
                    question.metadata = self._localize_metadata(question.metadata)
                questions.append(question)

        generation_provider = "local_templates"
        if questions and self.model_service and self.model_service.status().get("available"):
            try:
                questions = self._generate_with_local_model(questions, request)
                generation_provider = getattr(self.model_service, "provider_name", "local_model")
            except RuntimeError as error:
                logger.warning("AI assessment generation failed; using curriculum templates: %s", error)

        total_points = sum(question.points for question in questions)
        return AssessmentGenerationResult(
            subject=subject,
            unit=unit,
            topic=topic,
            class_name=class_name,
            difficulty=difficulty,
            book_evaluated=bool(book_sources),
            generation_provider=generation_provider,
            total_questions=len(questions),
            total_points=total_points,
            questions=questions,
        )

    def _generate_with_local_model(self, templates: List[QuestionModel], request: Dict[str, Any]) -> List[QuestionModel]:
        approved_sources = [
            {
                "title": str(source.get("title") or "Approved curriculum source")[:200],
                "subject": str(source.get("subject") or "")[:100],
                "topic": str(source.get("topic") or "")[:100],
                "text": str(source.get("text") or "")[:1200],
            }
            for source in request.get("book_context", [])
            if source.get("verified") is True
        ]
        questions = []
        seen_prompts = set()
        for offset in range(0, len(templates), 5):
            batch = templates[offset:offset + 5]
            examples = [
                {
                    "type": question.type,
                    "prompt": question.prompt,
                    "options": question.options,
                    "answer": question.answer,
                    "points": question.points,
                    "source": question.metadata.get("source"),
                    "learning_outcome": question.metadata.get("learning_outcome"),
                }
                for question in batch
            ]
            instruction = (
                "Create new age-appropriate, curriculum-aligned school assessment questions in "
                f"{request.get('output_language', 'English')}. Use approved sources and teacher-reviewed examples when supplied. "
                "If visual_context is supplied, create questions from the visible image details, avoid guessing unclear details, "
                "and use the provided image as the question stimulus. "
                "If no relevant source is supplied, use general curriculum knowledge and do not claim the result is textbook-verified. "
                "Do not copy example questions verbatim. "
                "Return JSON with exactly one top-level field, questions, containing exactly the requested number "
                "of items in the same order and with the same types as question_specs. Each item must have type, "
                "prompt, options (a string list or null), answer, points (positive integer), and metadata (object). "
                "For multiple_choice, options must have 2-6 distinct choices and answer must be the zero-based integer "
                "index of exactly one correct choice. For match, metadata must include left and right string lists, and "
                "answer must map every left item to one right item. For rearrange, options must be individual words or "
                "punctuation tokens, and answer must contain every option exactly once in the correct order. For "
                "fill_in_gap, answer must be a non-empty string. For drag_and_drop, metadata must include items and "
                "groups lists, and answer must map each item to a valid group. For open_question, include a concise "
                "sample/reference answer when the question permits one, and a marking rubric in metadata.rubric. "
                "If no single correct answer exists, set answer to null. Keep points and difficulty appropriate for "
                "the class. Generated questions are unverified and require teacher review."
            )
            generation_data = {
                "scope": {
                    "subject": request.get("subject_name"),
                    "unit": request.get("unit"),
                    "topic": request.get("topic"),
                    "class_name": request.get("class_name"),
                    "difficulty": request.get("difficulty"),
                },
                "question_specs": [{"type": question.type, "points": question.points} for question in batch],
                "approved_sources": approved_sources,
                "visual_context": str(request.get("visual_context") or "")[:2000],
                "teacher_reviewed_examples": examples,
            }
            last_validation_error = None
            for attempt in range(2):
                if attempt:
                    generation_data["validation_feedback"] = (
                        f"The previous response failed validation: {last_validation_error}. "
                        "Regenerate the whole batch, strictly correcting every answer/options shape. "
                        "For rearrange, answer must contain each options token exactly once."
                    )
                analysis = self.model_service.generate_json(instruction, generation_data)
                generated = analysis.get("questions")
                if not isinstance(generated, list) or len(generated) != len(batch):
                    last_validation_error = "wrong number of questions"
                    continue

                batch_questions = []
                batch_prompts = set()
                try:
                    for batch_index, (item, template) in enumerate(zip(generated, batch)):
                        if not isinstance(item, dict) or item.get("type") != template.type:
                            raise RuntimeError("unexpected assessment question type")
                        prompt = item.get("prompt")
                        points = item.get("points")
                        metadata = item.get("metadata", {})
                        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 2000:
                            raise RuntimeError("empty or invalid assessment question")
                        normalized_prompt = re.sub(r"\s+", " ", prompt).strip().casefold()
                        if normalized_prompt in seen_prompts or normalized_prompt in batch_prompts:
                            raise RuntimeError("duplicate assessment questions")
                        batch_prompts.add(normalized_prompt)
                        if isinstance(points, bool) or not isinstance(points, int) or not 1 <= points <= 100:
                            raise RuntimeError("invalid assessment points")
                        if not isinstance(metadata, dict):
                            raise RuntimeError("invalid assessment metadata")
                        options = item.get("options")
                        answer = item.get("answer")
                        if template.type == "rearrange":
                            options, answer = self._normalize_rearrangement(options, answer)
                        elif template.type == "drag_and_drop":
                            options, answer, metadata = self._normalize_drag_and_drop(options, answer, metadata)
                        elif template.type == "open_question" and (
                            not isinstance(metadata.get("rubric"), list)
                            or not metadata["rubric"]
                            or any(not isinstance(item, str) or not item.strip() for item in metadata["rubric"])
                        ):
                            metadata["rubric"] = ["accuracy", "reasoning", "use of relevant examples"]
                        self._validate_generated_answer(template.type, options, answer, metadata)
                        batch_questions.append(QuestionModel(
                            id=f"{template.type}-{offset + batch_index + 1}",
                            type=template.type,
                            prompt=prompt.strip(),
                            options=options,
                            answer=answer,
                            points=points,
                            difficulty=template.difficulty,
                            metadata={
                                **metadata,
                                **{
                                    key: template.metadata[key]
                                    for key in ("subject", "unit", "topic", "class_name", "source", "book_evaluated", "learning_outcome", "image_url", "image_alt", "image_page")
                                    if key in template.metadata
                                },
                                "generated_by": getattr(self.model_service, "provider_name", "local_model"),
                                "needs_teacher_review": True,
                            },
                        ))
                except RuntimeError as error:
                    last_validation_error = str(error)
                    continue

                questions.extend(batch_questions)
                seen_prompts.update(batch_prompts)
                last_validation_error = None
                break

            if last_validation_error:
                raise RuntimeError(
                    f"The AI provider returned questions that failed answer validation after one retry: {last_validation_error}."
                )
        return questions

    @staticmethod
    def _normalize_rearrangement(options: Any, answer: Any) -> tuple[Any, Any]:
        if not isinstance(answer, list) or any(not isinstance(token, str) for token in answer):
            return options, answer
        if len(answer) > 1 and all(token.rstrip().endswith((".", "?", "!")) for token in answer):
            answer = answer[:1]
        tokens = re.findall(
            r"\w+(?:['’]\w+)*[.,!?;:]?|[^\w\s]",
            " ".join(answer).strip(),
            flags=re.UNICODE,
        )
        if len(tokens) < 2:
            return options, answer
        shuffled = tokens.copy()
        random.shuffle(shuffled)
        if shuffled == tokens:
            shuffled = shuffled[1:] + shuffled[:1]
        return shuffled, tokens

    @staticmethod
    def _normalize_drag_and_drop(
        options: Any,
        answer: Any,
        metadata: Dict[str, Any],
    ) -> tuple[Any, Any, Dict[str, Any]]:
        items = metadata.get("items")
        groups = metadata.get("groups")
        if (
            not isinstance(items, list)
            or not isinstance(groups, list)
            or not isinstance(answer, dict)
            or any(not isinstance(item, str) for item in items)
            or any(not isinstance(group, str) for group in groups)
        ):
            return options, answer, metadata
        if all(group in groups and isinstance(group_items, list) for group, group_items in answer.items()):
            answer = {
                item: group
                for group, group_items in answer.items()
                for item in group_items
                if isinstance(item, str)
            }
        valid_assignments = {
            item: group
            for item, group in answer.items()
            if item in items and group in groups
        }
        covered_items = [item for item in items if item in valid_assignments]
        if len(covered_items) < 2:
            return options, answer, metadata
        normalized_answer = {item: valid_assignments[item] for item in covered_items}
        used_groups = list(dict.fromkeys(normalized_answer.values()))
        metadata = {**metadata, "items": covered_items, "groups": used_groups}
        if isinstance(options, list):
            options = covered_items
        return options, normalized_answer, metadata

    @staticmethod
    def _validate_generated_answer(question_type: str, options: Any, answer: Any, metadata: Dict[str, Any]) -> None:
        if question_type == "multiple_choice":
            if (
                not isinstance(options, list)
                or not 2 <= len(options) <= 6
                or any(not isinstance(option, str) or not option.strip() for option in options)
                or len({option.strip().casefold() for option in options}) != len(options)
                or isinstance(answer, bool)
                or not isinstance(answer, int)
                or not 0 <= answer < len(options)
            ):
                raise RuntimeError("The local model returned an invalid multiple-choice question.")
        elif question_type == "match":
            left = metadata.get("left")
            right = metadata.get("right")
            if (
                not isinstance(left, list)
                or not left
                or any(not isinstance(item, str) or not item.strip() for item in left)
                or len(set(left)) != len(left)
                or not isinstance(right, list)
                or not right
                or any(not isinstance(item, str) or not item.strip() for item in right)
                or len(set(right)) != len(right)
                or not isinstance(answer, dict)
                or set(answer) != set(left)
                or any(value not in right for value in answer.values())
            ):
                raise RuntimeError("The local model returned an invalid matching question.")
        elif question_type == "fill_in_gap":
            if not isinstance(answer, str) or not answer.strip():
                raise RuntimeError("The local model returned a fill-in question without an answer.")
        elif question_type == "rearrange":
            if (
                not isinstance(options, list)
                or len(options) < 2
                or any(not isinstance(item, str) or not item.strip() for item in options)
                or len(set(options)) != len(options)
                or not isinstance(answer, list)
                or any(not isinstance(item, str) for item in answer)
                or sorted(answer) != sorted(options)
            ):
                raise RuntimeError("The local model returned an invalid rearrangement question.")
        elif question_type == "drag_and_drop":
            items = metadata.get("items")
            groups = metadata.get("groups")
            if (
                not isinstance(items, list)
                or not items
                or any(not isinstance(item, str) or not item.strip() for item in items)
                or len(set(items)) != len(items)
                or not isinstance(groups, list)
                or not groups
                or any(not isinstance(group, str) or not group.strip() for group in groups)
                or len(set(groups)) != len(groups)
                or not isinstance(answer, dict)
                or set(answer) != set(items)
                or any(value not in groups for value in answer.values())
            ):
                raise RuntimeError("The local model returned an invalid drag-and-drop question.")
        elif question_type == "open_question":
            rubric = metadata.get("rubric")
            if not isinstance(rubric, list) or not rubric or any(not isinstance(item, str) or not item.strip() for item in rubric):
                raise RuntimeError("The local model returned an open question without a valid marking rubric.")

    @staticmethod
    def _is_table_of_contents_page(document: Dict[str, Any]) -> bool:
        text = str(document.get("text") or "")
        leaders = len(re.findall(r"(?:\.{3,}|…{2,})\s*\d+", text))
        return leaders >= 8 and leaders / max(len(text), 1) >= 0.007

    @staticmethod
    def _evaluate_book(documents: List[Dict[str, Any]], subject: str, unit: str, class_name: str | None) -> List[Dict[str, Any]]:
        """Turn matched textbook pages into safe, reviewable question sources."""
        sources = []
        unit_terms = {term for term in re.findall(r"[a-z0-9]+", unit.lower()) if term != "unit"}
        for document in documents:
            if document.get("verified") is not True or AssessmentService._is_table_of_contents_page(document):
                continue
            text = str(document.get("text", ""))
            lower_text = text.lower()
            if unit_terms and not any(term in lower_text for term in unit_terms):
                continue
            lines = [re.sub(r"\s+", " ", line).strip(" -") for line in text.splitlines()]
            candidates = []
            for line in lines:
                question_sentences = [
                    sentence.strip(" -")
                    for sentence in re.split(r"(?<=[.!?])\s+", line)
                    if sentence.strip().endswith("?")
                ]
                if question_sentences:
                    candidates.extend(question for question in question_sentences if len(question) >= 8)
                elif len(line) >= 8 and re.match(
                    r"^(?:\d+[.)]\s*)?(?:name|identify|explain|describe|give|list|compare|"
                    r"write|tell|who|what|where|when|why|how|which|nomin|sobanura|"
                    r"garagaza|tanga|andika|qui|quel|quelle|quels|quelles|comment|"
                    r"pourquoi)\b",
                    line,
                    re.I,
                ):
                    candidates.append(line)
            for line in candidates[:20]:
                sources.append({
                    "prompt": line,
                    "answer": None,
                    "points": 2,
                    "metadata": {
                        "source": "uploaded_book",
                        "subject": subject,
                        "unit": unit,
                        "class_name": class_name,
                        "book_title": document.get("title"),
                        "page": document.get("page"),
                        "source_book_id": document.get("source_book_id"),
                    },
                })
        return sources

    @staticmethod
    def _select_book_illustration(question: QuestionModel, documents: List[Dict[str, Any]]) -> Dict[str, Any]:
        source_book_id = question.metadata.get("source_book_id")
        source_page = question.metadata.get("page")
        for document in documents:
            if (
                document.get("verified") is True
                and document.get("source_book_id") == source_book_id
                and document.get("page") == source_page
            ):
                illustration = AssessmentService._available_book_illustration(document)
                if illustration:
                    return illustration

        stop_words = {
            "about", "after", "again", "among", "and", "are", "correct", "describe",
            "from", "into", "which", "what", "where", "when", "with", "your",
            "the", "this", "that", "them", "then", "their", "there", "these",
            "les", "des", "une", "dans", "pour", "avec", "est", "sont",
            "activity", "introduction", "primary", "question", "selected", "unit",
        }
        terms = {
            term for term in re.findall(r"[a-z0-9]+", question.prompt.lower())
            if len(term) > 2 and term not in stop_words
        }
        ranked = []
        for document in documents:
            if document.get("verified") is not True:
                continue
            image_refs = document.get("image_refs")
            if not isinstance(image_refs, list) or not image_refs:
                continue
            if not AssessmentService._available_book_illustration(document):
                continue
            if AssessmentService._is_table_of_contents_page(document):
                continue
            text = str(document.get("text") or "").lower()
            page_terms = set(re.findall(r"[a-z0-9]+", text))
            score = len(terms & page_terms)
            if score >= 2:
                ranked.append((score, document))
        if not ranked:
            return {}
        ranked.sort(key=lambda item: item[0], reverse=True)
        document = ranked[0][1]
        return AssessmentService._book_illustration(document, 0)

    @staticmethod
    def _book_illustration(document: Dict[str, Any], image_number: int) -> Dict[str, Any]:
        book_id = str(document.get("source_book_id") or "")
        page_number = document.get("page")
        image_refs = document.get("image_refs")
        if (
            not re.fullmatch(r"[a-f0-9]{32}", book_id)
            or not isinstance(page_number, int)
            or page_number < 1
            or not isinstance(image_refs, list)
            or not 0 <= image_number < len(image_refs)
        ):
            return {}
        return {
            "image_url": f"/api/books/{book_id}/pages/{page_number}/images/{image_number}",
            "image_alt": f"Illustration from {document.get('source_file') or document.get('title')}, page {page_number}",
            "image_page": page_number,
        }

    @staticmethod
    def _available_book_illustration(document: Dict[str, Any]) -> Dict[str, Any]:
        image_refs = document.get("image_refs")
        if not isinstance(image_refs, list) or not image_refs:
            return {}
        book_image_dir = BOOKS_DIR / str(document["source_book_id"])
        for image_number, image_ref in enumerate(image_refs):
            illustration = AssessmentService._book_illustration(document, image_number)
            image_path = (book_image_dir / Path(str(image_ref)).name).resolve()
            if illustration and image_path.is_relative_to(book_image_dir.resolve()) and image_path.is_file():
                return illustration
        return {}

    def train(self, questions: List[Dict[str, Any]]) -> Dict[str, int]:
        existing = {str(item.get("prompt", "")).strip().lower() for item in self.trained}
        added = 0
        skipped = 0
        for raw_question in questions:
            question = self._normalize_training_question(raw_question)
            prompt = str(question.get("prompt", "")).strip()
            if not prompt or prompt.lower() in existing or not self._has_valid_answer(question):
                skipped += 1
                continue
            self.trained.append({**question, "trained": True, "training_status": "teacher_approved"})
            existing.add(prompt.lower())
            added += 1
        self.trained_path.write_text(json.dumps(self.trained, indent=2, ensure_ascii=True), encoding="utf-8")
        return {"added": added, "skipped": skipped}

    def trained_questions(self, subject: str, class_name: str, unit: str, difficulty: str | None = None, limit: int = 50) -> List[Dict[str, Any]]:
        requested_subject = self._scope_value(subject)
        requested_class = self.normalize_class_name(class_name)
        requested_unit = self._scope_value(unit)
        matches = []
        for item in self.trained:
            metadata = item.get("metadata") if isinstance(item.get("metadata"), dict) else {}
            if not self._same_scope(metadata.get("subject"), requested_subject):
                continue
            if not self._same_scope(metadata.get("class_name"), requested_class):
                continue
            if not self._same_scope(metadata.get("unit"), requested_unit) and str(metadata.get("unit", "")).lower() != "all units":
                continue
            if difficulty and str(item.get("difficulty", "")).lower() != difficulty.lower():
                continue
            matches.append(item)
        return matches[:max(1, min(limit, 100))]

    def _enrich_trained_scope(self) -> None:
        source_by_prompt = {}
        if self.training_source_path.exists():
            for line in self.training_source_path.read_text(encoding="utf-8").splitlines():
                try:
                    source = json.loads(line)
                except json.JSONDecodeError:
                    continue
                source_by_prompt[self._normalize_prompt(source.get("question", ""))] = source

        changed = False
        existing_prompts = {self._normalize_prompt(item.get("prompt", "")) for item in self.trained}
        for source in source_by_prompt.values():
            normalized = self._normalize_training_question(source)
            prompt = self._normalize_prompt(normalized.get("prompt", ""))
            if not prompt or prompt in existing_prompts or not self._has_valid_answer(normalized):
                continue
            self.trained.append({**normalized, "trained": True, "training_status": "teacher_approved"})
            existing_prompts.add(prompt)
            changed = True

        for item in self.trained:
            metadata = dict(item.get("metadata") or {})
            source = source_by_prompt.get(self._normalize_prompt(item.get("prompt", "")), {})
            fallback_math = str(item.get("id", "")).lower().startswith("q") and str(item.get("id", ""))[1:].isdigit()
            scope = {
                "subject": metadata.get("subject") or item.get("subject") or source.get("subject") or ("Mathematics" if fallback_math else "General Subject"),
                "class_name": metadata.get("class_name") or item.get("class_name") or source.get("class") or ("P1" if fallback_math else "Unknown"),
                "unit": metadata.get("unit") or item.get("unit") or source.get("unit") or ("Unit 1" if fallback_math else "Unassigned"),
            }
            scope["class_name"] = self.normalize_class_name(scope["class_name"]) or scope["class_name"]
            for key, value in scope.items():
                if metadata.get(key) != value or item.get(key) != value:
                    changed = True
                metadata[key] = value
                item[key] = value
            item["metadata"] = metadata
        if changed:
            self.trained_path.write_text(json.dumps(self.trained, indent=2, ensure_ascii=True), encoding="utf-8")

    @staticmethod
    def _scope_value(value: Any) -> str:
        return str(value or "").strip()

    @staticmethod
    def normalize_class_name(value: Any) -> str:
        text = re.sub(r"[^a-z0-9]", "", str(value or "").lower())
        primary = re.fullmatch(r"(?:p|primary|level)(\d+)", text)
        if primary:
            return f"P{primary.group(1)}"
        secondary = re.fullmatch(r"(?:s|secondary|senior)(\d+)", text)
        if secondary:
            return f"S{secondary.group(1)}"
        nursery = re.fullmatch(r"(?:nursery|preprimary|preprimary)(\d*)", text)
        if nursery:
            return f"Nursery {nursery.group(1)}".strip()
        university = re.fullmatch(r"(?:university|college|tertiary|undergraduate)", text)
        if university:
            return "University"
        return str(value or "").strip()

    @classmethod
    def _same_scope(cls, actual: Any, requested: str) -> bool:
        actual_str = cls._scope_value(actual).lower()
        requested_str = requested.lower()
        if actual_str == requested_str:
            return True
        if actual_str and requested_str:
            if actual_str in requested_str or requested_str in actual_str:
                return True
        return False

    @staticmethod
    def _normalize_training_question(question: Dict[str, Any]) -> Dict[str, Any]:
        item = dict(question)
        item["prompt"] = str(item.get("question") or item.get("prompt") or "").strip()
        item["type"] = str(item.get("type") or item.get("question_type") or "open_question")
        if not item.get("points") and item.get("total_points"):
            item["points"] = item["total_points"]
        if item.get("answer") is None:
            item["answer"] = item.get("correct_answer") or item.get("expected_answer")
        if item["type"] == "multiple_choice" and isinstance(item.get("answer"), str) and isinstance(item.get("options"), list):
            answer_text = item["answer"].strip().lower()
            for position, option in enumerate(item["options"]):
                if answer_text == str(option).strip().lower():
                    item["answer"] = position
                    break
        if item["type"] == "match" and item.get("answer") is None:
            item["answer"] = item.get("correct_matches")
        if item["type"] == "rearrange" and item.get("answer") is None:
            item["answer"] = item.get("correct_order")
        if item["type"] == "drag_and_drop" and item.get("answer") is None:
            item["answer"] = item.get("correct_answer")
        metadata = dict(item.get("metadata") or {})
        for key in ("country", "curriculum", "level", "class", "class_name", "subject", "unit", "topic", "subtopic", "learning_outcome", "language", "accepted_answers", "marking_scheme", "grading", "grading_method", "correction_engine", "source", "left", "right", "items", "groups", "instruction", "explanation", "total_points"):
            if key in item and key not in metadata:
                metadata["class_name" if key == "class" else key] = item[key]
        item["metadata"] = metadata
        item.pop("question", None)
        item.pop("question_type", None)
        item.pop("correct_answer", None)
        item.pop("expected_answer", None)
        item.pop("correct_matches", None)
        item.pop("correct_order", None)
        return item

    @staticmethod
    def _normalize_prompt(text: str) -> str:
        return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", str(text).lower())).strip()

    def find_trained_answer(self, prompt: str, subject: str | None = None, class_name: str | None = None) -> Dict[str, Any] | None:
        query = str(prompt or "").strip()
        if not query:
            return None

        normalized_query = self._normalize_prompt(query)
        best_match: Dict[str, Any] | None = None
        best_score = -1.0
        for item in self.trained:
            item_prompt = str(item.get("prompt", "")).strip()
            if not item_prompt:
                continue
            item_subject = str(item.get("metadata", {}).get("subject") or item.get("subject") or "").strip()
            item_class = self.normalize_class_name(item.get("metadata", {}).get("class_name") or item.get("class_name"))
            if subject and item_subject and item_subject.lower() != str(subject).lower():
                continue
            if class_name and item_class and item_class.lower() != self.normalize_class_name(class_name).lower():
                continue

            normalized_item = self._normalize_prompt(item_prompt)
            if not normalized_item:
                continue

            if normalized_query == normalized_item:
                score = 1.0
            else:
                query_tokens = set(normalized_query.split())
                item_tokens = set(normalized_item.split())
                if not query_tokens or not item_tokens:
                    score = 0.0
                else:
                    overlap = len(query_tokens & item_tokens) / len(query_tokens | item_tokens)
                    score = overlap

            if score > best_score and score >= 0.75:
                best_score = score
                best_match = item

        if not best_match:
            return None

        answer = best_match.get("answer")
        if answer is None and isinstance(best_match.get("options"), list) and isinstance(best_match.get("correct_index"), int):
            options = best_match.get("options")
            answer = options[best_match["correct_index"]] if 0 <= best_match["correct_index"] < len(options) else None
        if answer is None:
            return None

        metadata = best_match.get("metadata", {}) if isinstance(best_match.get("metadata"), dict) else {}
        return {
            "provider": "trained_dataset",
            "answer": str(answer),
            "sources": [{
                "title": metadata.get("source") or "Teacher-reviewed Q&A",
                "text": best_match.get("prompt"),
                "source_type": "teacher_review",
                "subject": metadata.get("subject") or best_match.get("subject"),
                "unit": metadata.get("unit") or best_match.get("unit"),
            }],
            "verified": True,
            "confidence": "high",
            "matched_prompt": best_match.get("prompt"),
        }

    def train_document(self, text: str, subject: str, unit: str, class_name: str) -> Dict[str, Any]:
        questions = self._parse_question_document(text, subject, unit, class_name)
        result = self.train(questions)
        return {**result, "questions": questions}

    @staticmethod
    def _parse_question_document(text: str, subject: str, unit: str, class_name: str) -> List[Dict[str, Any]]:
        lines = []
        for raw_line in text.splitlines():
            line = re.sub(r"\s+", " ", raw_line).strip()
            if not line:
                continue
            if "|" in line:
                cells = [cell.strip() for cell in line.split("|") if cell.strip()]
                if len(cells) > 1 and re.match(r"^\d+$", cells[0]):
                    lines.append(f"{cells[0]}. {cells[1]}")
                    lines.extend(cells[2:])
                else:
                    lines.extend(cells)
            else:
                lines.append(line)
        parsed = []
        answer_key = {}
        in_answer_key = False
        current = None
        options = []

        def finish():
            nonlocal current, options
            if not current:
                return
            answer = current.get("answer")
            if isinstance(answer, str) and options:
                answer_text = answer.strip().lower()
                if len(answer_text) == 1 and answer_text.isalpha():
                    position = ord(answer_text.upper()) - ord("A")
                    answer = position if 0 <= position < len(options) else answer
                else:
                    for position, option in enumerate(options):
                        if answer_text == option.lower():
                            answer = position
                            break
            current["options"] = options or None
            current["answer"] = answer
            if current.get("prompt"):
                parsed.append(current)
            current = None
            options = []

        for line in lines:
            inline_key = re.match(r"^(?:answer\s*key|answers|ibisubizo)\s*:\s*(.+)$", line, re.I)
            if inline_key:
                for key_number, key_answer in re.findall(r"(\d+)\s*[.):\-]?\s*([A-H])\b", inline_key.group(1), re.I):
                    answer_key[int(key_number)] = key_answer.upper()
                in_answer_key = True
                continue
            if re.match(r"^(answer\s*key|answers|answer|ibisubizo)\s*:?$", line, re.I):
                in_answer_key = True
                continue
            if in_answer_key:
                key_match = re.match(r"^(\d+)\s*[.):\-]?\s*([A-H])\b", line, re.I)
                if key_match:
                    answer_key[int(key_match.group(1))] = key_match.group(2).upper()
                    continue
                if not re.match(r"^\d+\s*[.):\-]", line):
                    in_answer_key = False
            question_match = re.match(r"^(?:question|ikibazo)?\s*(?:q\s*)?(\d+)(?:[.):\-]\s+|\s+)(.+)$", line, re.I)
            labelled_question = re.match(r"^(?:question|ikibazo|q)\s*:\s*(.+)$", line, re.I)
            answer_match = re.match(r"^(?:answer|ans|correct answer|igisubizo(?: nyacyo)?)\s*(?:[:\-]\s*|\s+)(.+)$", line, re.I)
            option_match = re.match(r"^([A-H])[.)\-:]\s*(.+)$", line, re.I)
            if question_match or labelled_question:
                finish()
                current = {"prompt": (question_match or labelled_question).group(2 if question_match else 1), "answer": None, "type": "multiple_choice" if options else "open_question", "points": 1, "difficulty": "medium", "metadata": {"source": "teacher_question_document", "subject": subject, "unit": unit, "class_name": class_name, "training_status": "teacher_approved"}}
            elif answer_match and current:
                current["answer"] = answer_match.group(1).strip()
            elif option_match and current:
                options.append(option_match.group(2).strip())
                current["type"] = "multiple_choice"
            elif current and current.get("answer") is None and len(line) > 2 and line.lower().startswith(("correct:", "solution:")):
                current["answer"] = line.split(":", 1)[1].strip()
        finish()
        for position, question in enumerate(parsed, 1):
            answer = answer_key.get(position)
            if answer and isinstance(question.get("options"), list):
                question["answer"] = ord(answer) - ord("A")
        return parsed

    @staticmethod
    def _has_valid_answer(question: Dict[str, Any]) -> bool:
        answer = question.get("answer")
        if answer is None or answer == "":
            if question.get("type") == "open_question" and (question.get("marking_scheme") or question.get("grading") or question.get("correction_engine")):
                return True
            return False
        options = question.get("options")
        if question.get("type") == "multiple_choice":
            return isinstance(options, list) and len(options) >= 2 and isinstance(answer, int) and 0 <= answer < len(options)
        return True

    @staticmethod
    def _vary_options(question: QuestionModel, index: int) -> None:
        if not isinstance(question.options, list) or len(question.options) < 2:
            return
        original_options = list(question.options)
        order = list(range(len(original_options)))
        random.Random(f"{question.prompt}-{index}").shuffle(order)
        question.options = [original_options[item] for item in order]
        if isinstance(question.answer, int) and 0 <= question.answer < len(original_options):
            question.answer = order.index(question.answer)

    def _bank_for(self, subject: str, unit: str, topic: str, difficulty: str, question_type: str) -> List[Dict[str, Any]]:
        requested_subject = str(subject or "").lower()
        requested_unit = self._scope_value(unit)
        trained = [
            item for item in self.trained
            if item.get("type") == question_type
            and str(item.get("difficulty", difficulty)).lower() == difficulty.lower()
            and str(item.get("metadata", {}).get("subject", subject)).lower() == requested_subject
            and (
                not unit
                or not str(item.get("metadata", {}).get("unit", "")).strip()
                or str(item.get("metadata", {}).get("unit", "")).lower() == "all units"
                or self._same_scope(item.get("metadata", {}).get("unit"), requested_unit)
            )
            and (
                not topic
                or topic.endswith(" activities")
                or not str(item.get("metadata", {}).get("topic", "")).strip()
                or str(item.get("metadata", {}).get("topic", "")).lower() == topic.lower()
            )
        ]
        if trained:
            return trained
        if isinstance(self.advanced, dict):
            advanced_subject = str(self.advanced.get("subject", "")).lower()
            if not advanced_subject or advanced_subject == requested_subject:
                unit_bank = self.advanced.get("units", {}).get(unit, {}).get("assessment_matrix", {}).get(difficulty, {}).get(question_type, [])
                if not unit_bank and unit:
                    for bank_unit, bank_data in self.advanced.get("units", {}).items():
                        if self._same_scope(bank_unit, requested_unit):
                            unit_bank = bank_data.get("assessment_matrix", {}).get(difficulty, {}).get(question_type, [])
                            break
                if unit_bank:
                    return unit_bank
            unit_bank = self.advanced.get(subject, {}).get(topic, {}).get("units", {}).get(unit, {}).get(difficulty, {}).get(question_type, [])
            if unit_bank:
                return unit_bank
            advanced_bank = self.advanced.get(subject, {}).get(topic, {}).get(difficulty, {}).get(question_type, [])
            if advanced_bank:
                return advanced_bank
        level_bank = self.curriculum.get(subject, {}).get(topic, {}).get("levels", {}).get(difficulty, [])
        return level_bank if isinstance(level_bank, list) and question_type == "multiple_choice" else []

    @staticmethod
    def _source(bank: List[Dict[str, Any]], index: int) -> Dict[str, Any]:
        return bank[index % len(bank)] if bank else {}

    @staticmethod
    def _source_metadata(source: Dict[str, Any], default_source: str = "curriculum_dataset") -> Dict[str, Any]:
        metadata = source.get("metadata", {})
        return {"source": metadata.get("source", default_source), **metadata}

    @staticmethod
    def _localize_metadata(metadata: Dict[str, Any]) -> Dict[str, Any]:
        localized = dict(metadata)
        if localized.get("explanation_rw"):
            localized["explanation"] = localized["explanation_rw"]
        if localized.get("instruction_rw"):
            localized["instruction"] = localized["instruction_rw"]
        localized["output_language"] = "Kinyarwanda"
        return localized

    def _generate_multiple_choice(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        prompt = source.get("prompt", f"{subject}, {unit or 'selected unit'}: Which statement best explains {topic}?")
        return QuestionModel(
            id=f"mc-{index + 1}",
            type="multiple_choice",
            prompt=prompt,
            options=source.get("options", ["Correct explanation", "Common misconception", "Unrelated idea", "Incomplete idea"]),
            answer=source.get("answer", 0),
            points=source.get("points", 2),
            difficulty=difficulty,
            metadata={**self._source_metadata(source), "learning_outcome": self._outcome(subject, topic, index)},
        )

    def _generate_match(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        return QuestionModel(
            id=f"match-{index + 1}",
            type="match",
            prompt=source.get("prompt", f"Match the correct terms related to {topic} in {unit or 'the selected unit'} of {subject}."),
            options=source.get("options", ["Term A", "Term B", "Term C", "Term D"]),
            answer=source.get("answer", {"left": ["Concept", "Definition"], "right": ["Definition", "Concept"]}),
            points=source.get("points", 2),
            difficulty=difficulty,
            metadata={**self._source_metadata(source), "learning_outcome": self._outcome(subject, topic, index)},
        )

    def _generate_fill_in_gap(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        return QuestionModel(
            id=f"fill-{index + 1}",
            type="fill_in_gap",
            prompt=source.get("prompt", f"Complete the sentence about {topic} in {unit or 'the selected unit'}: ________."),
            answer=source.get("answer", "key concept"),
            points=source.get("points", 2),
            difficulty=difficulty,
            metadata={"blank_count": 1, **self._source_metadata(source), "learning_outcome": self._outcome(subject, topic, index)},
        )

    def _generate_rearrange(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        return QuestionModel(
            id=f"rearrange-{index + 1}",
            type="rearrange",
            prompt=source.get("prompt", f"Arrange the steps in the correct order for {topic} in {unit or 'the selected unit'}."),
            options=source.get("options", ["Step 1", "Step 2", "Step 3", "Step 4"]),
            answer=source.get("answer", ["Step 1", "Step 2", "Step 3", "Step 4"]),
            points=source.get("points", 3),
            difficulty=difficulty,
            metadata=self._source_metadata(source),
        )

    def _generate_drag_and_drop(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        return QuestionModel(
            id=f"drag-{index + 1}",
            type="drag_and_drop",
            prompt=source.get("prompt", f"Drag the correct item to the matching concept for {topic} in {unit or 'the selected unit'}."),
            options=source.get("options", ["Item A", "Item B", "Item C"]),
            answer=source.get("answer", {"target": "Item A", "items": ["Item A", "Item B", "Item C"]}),
            points=source.get("points", 3),
            difficulty=difficulty,
            metadata=self._source_metadata(source),
        )

    def _generate_open_question(self, subject: str, topic: str, unit: str, class_name: str | None, index: int, difficulty: str, bank: List[Dict[str, Any]]) -> QuestionModel:
        source = self._source(bank, index)
        default_prompt = (
            f"Write two sentences using words you have learned in {subject}. Give an example."
            if not unit and topic.endswith(" activities")
            else f"Explain how {topic} applies in {unit or 'the selected unit'} of {subject}. Provide examples and justify your answer."
        )
        return QuestionModel(
            id=f"open-{index + 1}",
            type="open_question",
            prompt=source.get("prompt", default_prompt),
            answer=source.get("answer"),
            points=source.get("points", 5),
            difficulty=difficulty,
            metadata={"rubric": ["accuracy", "reasoning", "use of examples"], **self._source_metadata(source)},
        )

    def _outcome(self, subject: str, topic: str, index: int) -> str | None:
        outcomes = self.curriculum.get(subject, {}).get(topic, {}).get("learning_outcomes", [])
        return outcomes[index % len(outcomes)] if outcomes else None
