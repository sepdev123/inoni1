from __future__ import annotations

from datetime import date
from typing import Any, Dict, List

from app.services.local_model_service import LocalModelService


class PredictiveAnalyticsService:
    """Runs predictive analytics locally and uses the model for math explanations."""

    def __init__(self, model_service: LocalModelService):
        self.model_service = model_service

    def attendance_risks(self, records: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        output = []
        for index, record in enumerate(records, start=1):
            observed = int(record["observed_days"])
            absent = int(record["absent_days"])
            if observed < 5:
                continue
            absence_rate = absent / observed
            if absence_rate < 0.2:
                continue
            level = "high" if absence_rate >= 0.35 else "watch"
            confidence = "low" if observed < 10 else "medium" if observed < 20 else "high"
            percentage = round(absence_rate * 100)
            output.append({
                "student_ref": f"student_{index}",
                "risk_level": level,
                "absence_rate": round(absence_rate, 3),
                "absent_days": absent,
                "observed_days": observed,
                "confidence": confidence,
                "reason_rw": (
                    f"Yabuze iminsi {absent} kuri {observed} yanditswe mu minsi 30 ishize "
                    f"({percentage}%). Iri suzuma rikoresha igipimo cy'ubwitabire gusa."
                ),
                "parent_message_rw": (
                    "Muraho, twifuza kuganira namwe ku kwitabira ishuri k'umwana no kureba niba hari "
                    "ubufasha akeneye. Iyi ni intangiriro y'ikiganiro, si umwanzuro."
                ),
                "staff_message_rw": (
                    "Musuzume amakuru y'ubwitabire kandi muganire n'umunyeshuri n'umuryango mu buryo "
                    "bumutera inkunga mbere yo gufata umwanzuro."
                ),
                "actions_rw": [
                    "Emeza ko amakuru y'ubwitabire yanditswe neza.",
                    "Ganira n'umunyeshuri n'umuryango kugira ngo umenye niba akeneye ubufasha.",
                ],
            })
        return output

    def cashflow_forecast(self, months: List[Dict[str, Any]], periods: int = 3) -> Dict[str, Any]:
        ordered = sorted(months, key=lambda item: item["month"])
        recorded_months = [item for item in ordered if item.get("has_data", True)]
        observed_months = len(recorded_months)
        if observed_months < 3:
            return {
                "available": False,
                "reason": "Hakenewe nibura amezi 3 afite amakuru y'amafaranga kugira ngo hakorwe igereranya.",
                "method": "local rule-based three-month moving average",
                "confidence": "low",
                "months_of_history": observed_months,
                "forecasts": [],
                "caveat": "Ibihe bidafite amakuru ntibifatwa nk'aho amafaranga yinjiye cyangwa yasohotse ari zeru.",
            }
        recent_months = recorded_months[-3:]
        average_income = sum(float(item["income"]) for item in recent_months) / len(recent_months)
        average_expenses = sum(float(item["expenses"]) for item in recent_months) / len(recent_months)
        average_income = round(average_income, 2)
        average_expenses = round(average_expenses, 2)
        if average_expenses > average_income:
            risk = "high"
            actions = [
                "Ongera usuzume amafaranga ateganyijwe kwinjira n'ayateganyijwe gusohoka.",
                "Teganya uko hazishyurwa ibikenewe mbere yo kongera amafaranga adakenewe.",
            ]
        elif average_income == 0 or (average_income - average_expenses) / average_income <= 0.1:
            risk = "medium"
            actions = [
                "Komeza gukurikirana amafaranga yinjiye n'asohotse buri kwezi.",
                "Suzuma niba hari uburyo bwo kongera amafaranga asigara nyuma y'ibyakoreshejwe.",
            ]
        else:
            risk = "low"
            actions = ["Komeza gukurikirana amafaranga yinjiye n'asohotse buri kwezi."]

        forecast_income = round(average_income, 2)
        forecast_expenses = round(average_expenses, 2)
        reason = (
            "Iri gereranya rikoresha impuzandengo y'amezi 3 aheruka afite amakuru: "
            f"RWF {forecast_income:,.2f} yinjira na RWF {forecast_expenses:,.2f} asohoka buri kwezi."
        )
        confidence = "low" if observed_months < 6 else "medium" if observed_months < 12 else "high"
        forecasts = []
        for month in self._future_months(ordered[-1]["month"], periods):
            forecasts.append({
                "month": month,
                "income": forecast_income,
                "expenses": forecast_expenses,
                "net": round(forecast_income - forecast_expenses, 2),
                "shortfall_risk": risk,
                "reason_rw": reason,
                "actions_rw": actions,
            })
        return {
            "available": True,
            "reason": None,
            "method": "local rule-based three-month moving average",
            "confidence": confidence,
            "months_of_history": observed_months,
            "forecasts": forecasts,
            "caveat": (
                "Iri gereranya rifata ko impuzandengo y'amezi 3 aheruka izakomeza. Ntirigaragaza amafaranga "
                "ari kuri konti kandi ntirimenya impinduka cyangwa ibihe byinjiza amafaranga."
            ),
        }

    def analyze_math_attempt(self, questions: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        references = {question["question_ref"] for question in questions}
        analysis = self.model_service.generate_json(
            "You are a patient mathematics tutor. Analyze every answered question independently. Decide "
            "correctness by mathematical reasoning, not exact string comparison. If incorrect, identify only an "
            "error supported by the learner's shown work; if no working is available, say the exact mistaken "
            "step cannot be known. Explain the correct method in simple Kinyarwanda and give one practice "
            "question. Handle equivalent forms, units, signs, decimal separators, and ordered structures "
            "according to the question. Do not shame or diagnose the learner. Return JSON exactly shaped as "
            '{"questions":[{"question_ref":"question_1","correct":false,"mistake_rw":"...",'
            '"explanation_rw":"...","correct_method_rw":"...","practice_question_rw":"...",'
            '"confidence":"low|medium|high"}]}. Return one result per question_ref.',
            {"questions": questions},
        )
        results = analysis.get("questions")
        if not isinstance(results, list):
            raise RuntimeError("The local AI model did not return a mathematics attempt analysis.")
        normalized = []
        seen = set()
        for item in results:
            if not isinstance(item, dict) or item.get("question_ref") not in references or item["question_ref"] in seen:
                continue
            if not isinstance(item.get("correct"), bool):
                raise RuntimeError("The local AI model returned invalid mathematics correctness.")
            seen.add(item["question_ref"])
            confidence = item.get("confidence")
            normalized.append({
                **item,
                "explanation": self._required_text(item, "explanation_rw"),
                "confidence": confidence if confidence in {"low", "medium", "high"} else "low",
                "needs_teacher_review": confidence != "high",
                "provider": "local",
            })
        if seen != references:
            raise RuntimeError("The local AI model did not analyze every answered mathematics question.")
        return normalized

    @staticmethod
    def _required_text(value: Dict[str, Any], key: str) -> str:
        text = value.get(key)
        if not isinstance(text, str) or not text.strip():
            raise RuntimeError(f"The local AI model omitted required analysis field '{key}'.")
        return text.strip()

    @staticmethod
    def _future_months(last_month: str, periods: int) -> List[str]:
        year, month = (int(part) for part in last_month.split("-"))
        result = []
        for offset in range(1, periods + 1):
            future_month = month + offset
            future_year = year + (future_month - 1) // 12
            future_month = (future_month - 1) % 12 + 1
            result.append(date(future_year, future_month, 1).strftime("%Y-%m"))
        return result
