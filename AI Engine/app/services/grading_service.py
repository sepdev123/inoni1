from __future__ import annotations

from typing import Any, Dict, List


class GradingService:
    """Scores answers according to the assessment structure."""

    def __init__(self, model_service: Any = None) -> None:
        self.model_service = model_service

    def evaluate_open_answer(
        self,
        question: Dict[str, Any],
        student_answer: Any,
        class_name: str | None = None,
        subject: str | None = None,
    ) -> Dict[str, Any]:
        points = int(question.get("points", 1) or 1)
        response = "" if student_answer is None else str(student_answer).strip()
        reference = question.get("answer")
        metadata = question.get("metadata", {}) if isinstance(question.get("metadata"), dict) else {}
        rubric = metadata.get("rubric") or metadata.get("marking_scheme") or metadata.get("grading") or []
        if not isinstance(rubric, list):
            rubric = [str(rubric)]
        if not response:
            return self._open_result(0, points, "incorrect", "No answer was submitted.", ["Submit an answer and explain your reasoning."])

        if self.model_service and self.model_service.status().get("available"):
            instruction = (
                "Grade one school open-ended answer semantically. Use the question, reference answer, "
                "marking rubric, learner level, subject, and student answer supplied below. "
                "Reward the same meaning expressed with different words. Do not award full marks for "
                "an answer that only repeats a keyword without understanding. "
                "Return JSON exactly with score (integer), status (correct, partially_correct, or incorrect), "
                "feedback (one concise encouraging sentence), and improvements (an array of short strings). "
                "Score must be from zero to maximum_points. Respond in the language of the question unless "
                "the question includes a separate language instruction."
            )
            try:
                result = self.model_service.generate_json(instruction, {
                    "question": question.get("prompt", ""),
                    "reference_answer": reference,
                    "rubric": rubric,
                    "student_answer": response,
                    "maximum_points": points,
                    "subject": subject or metadata.get("subject"),
                    "class_name": class_name or metadata.get("class_name") or metadata.get("class"),
                })
                score = result.get("score")
                status = result.get("status")
                feedback = result.get("feedback")
                improvements = result.get("improvements")
                if isinstance(score, bool) or not isinstance(score, int):
                    raise RuntimeError("The AI grading result has an invalid score.")
                if status not in {"correct", "partially_correct", "incorrect"}:
                    raise RuntimeError("The AI grading result has an invalid status.")
                if not isinstance(feedback, str) or not feedback.strip():
                    raise RuntimeError("The AI grading result has no feedback.")
                if not isinstance(improvements, list):
                    improvements = []
                improvements = [
                    str(item).strip()[:300]
                    for item in improvements
                    if isinstance(item, str) and item.strip()
                ][:5]
                return self._open_result(
                    max(0, min(score, points)),
                    points,
                    status,
                    feedback.strip(),
                    improvements,
                    correction_provider=getattr(self.model_service, "provider_name", "ai"),
                )
            except RuntimeError:
                pass

        normalized_response = self._normalize_text(response)
        normalized_reference = self._normalize_text(reference)
        if normalized_response and normalized_reference and normalized_response == normalized_reference:
            ratio = 1.0
        elif rubric:
            return self._open_result(
                0,
                points,
                "teacher_review",
                "A teacher should review this answer because semantic AI grading is unavailable.",
                ["Compare the answer with the question and marking rubric."],
                correction_provider="local_fallback",
            )
        elif normalized_reference:
            reference_terms = set(normalized_reference.split())
            response_terms = set(normalized_response.split())
            overlap = reference_terms & response_terms
            ratio = len(overlap) / len(reference_terms) if reference_terms else 0
        else:
            ratio = 0
        earned = points if ratio >= 0.85 else round(points * ratio) if ratio >= 0.35 else 0
        status = "correct" if earned == points else "partially_correct" if earned > 0 else "incorrect"
        feedback = (
            "The answer matches the reference closely."
            if status == "correct"
            else "The answer contains some relevant ideas, but it needs more accuracy or explanation."
            if status == "partially_correct"
            else "The answer is not close enough to the reference or marking rubric."
        )
        return self._open_result(
            earned,
            points,
            status,
            feedback,
            ["Compare the answer with the reference answer.", "Add the missing reasoning or example."],
            correction_provider="local_fallback",
        )

    @staticmethod
    def _normalize_text(value: Any) -> str:
        import re
        return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", str(value or "").lower())).strip()

    @staticmethod
    def _open_result(
        earned: int | float,
        points: int,
        status: str,
        feedback: str,
        improvements: List[str],
        correction_provider: str = "none",
    ) -> Dict[str, Any]:
        return {
            "score": earned,
            "maximum_points": points,
            "status": status,
            "feedback": feedback,
            "improvements": improvements,
            "correction_provider": correction_provider,
        }

    def grade_assessment(self, assessment: Dict[str, Any], answers: List[Dict[str, Any]]) -> Dict[str, Any]:
        answer_map = {item["question_id"]: item for item in answers}
        total_points = 0
        earned_points = 0
        per_question: List[Dict[str, Any]] = []

        for question in assessment.get("questions", []):
            question_id = question["id"]
            correct_answer = question.get("answer")
            submitted = answer_map.get(question_id, {})
            student_answer = submitted.get("answer")
            points = int(question.get("points", 0))
            total_points += points
            per_question_correction = None

            metadata = question.get("metadata", {})
            rubric = metadata.get("marking_scheme") or metadata.get("grading") or metadata.get("rubric")
            is_manual_review = question.get("type") == "open_question" and rubric
            manual_score = submitted.get("score") if is_manual_review else None
            if manual_score is not None:
                earned = max(0.0, min(float(points), float(manual_score)))
                status = "correct" if earned == points else "partially_correct" if earned > 0 else "incorrect"
                is_correct = earned == points
            else:
                if question.get("type") == "open_question" and rubric:
                    correction = self.evaluate_open_answer(
                        question,
                        student_answer,
                        assessment.get("class_name"),
                        assessment.get("subject"),
                    )
                    earned = float(correction["score"])
                    is_correct = earned == points
                    status = correction["status"]
                    per_question_correction = correction
                else:
                    earned = 0 if is_manual_review else points if self._compare_answers(correct_answer, student_answer, question.get("metadata", {})) else 0
                    is_correct = earned == points and not is_manual_review
                    status = "teacher_review" if is_manual_review else "correct" if is_correct else "incorrect"
                    per_question_correction = None
                    partial_score = self._partial_structure_score(correct_answer, student_answer, question.get("metadata", {}), points)
                    if partial_score is not None:
                        earned = partial_score
                        is_correct = earned == points
                        status = "correct" if is_correct else "partially_correct" if earned > 0 else "incorrect"
            earned_points += earned

            per_question.append({
                "question_id": question_id,
                "type": question.get("type"),
                "points": points,
                "earned": earned,
                "correct": is_correct,
                "status": status,
                "feedback": submitted.get("feedback") or question.get("metadata", {}).get("explanation"),
                **({
                    "correction": per_question_correction,
                } if per_question_correction else {}),
            })

        percentage = (earned_points / total_points * 100) if total_points else 0
        return {
            "total_points": total_points,
            "earned_points": earned_points,
            "percentage": round(percentage, 2),
            "passed": percentage >= 50,
            "questions": per_question,
        }

    def _partial_structure_score(self, expected: Any, received: Any, metadata: Dict[str, Any], points: int) -> float | None:
        marking_scheme = metadata.get("marking_scheme") or {}
        if not isinstance(expected, dict) or not isinstance(received, dict):
            return None
        per_item = marking_scheme.get("each_correct_match") or marking_scheme.get("each_correct_placement")
        if not per_item:
            return None
        correct_items = 0
        total_items = 0
        for group, expected_items in expected.items():
            expected_values = expected_items if isinstance(expected_items, list) else [expected_items]
            received_values = received.get(group, [])
            received_values = received_values if isinstance(received_values, list) else [received_values]
            expected_normalized = {str(item).strip().lower() for item in expected_values}
            received_normalized = {str(item).strip().lower() for item in received_values}
            correct_items += len(expected_normalized & received_normalized)
            total_items += len(expected_normalized)
        if not total_items:
            return 0
        return min(float(points), correct_items * float(per_item))

    def _compare_answers(self, expected: Any, received: Any, metadata: Dict[str, Any] | None = None) -> bool:
        if expected is None:
            return False
        accepted_answers = (metadata or {}).get("accepted_answers", [])
        if accepted_answers and any(str(received).strip().lower() == str(answer).strip().lower() for answer in accepted_answers):
            return True
        if isinstance(expected, list) and isinstance(received, list):
            return [str(item).strip().lower() for item in expected] == [str(item).strip().lower() for item in received]
        if isinstance(expected, dict) and isinstance(received, dict):
            return {str(key).lower(): value for key, value in expected.items()} == {str(key).lower(): value for key, value in received.items()}
        return str(expected).strip().lower() == str(received).strip().lower() if received is not None else False
