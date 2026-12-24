import json
import logging
import math
import re
from io import BytesIO
from uuid import uuid4

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from typing import Any, Dict

from app.config import APP_NAME, API_PORT, BASE_DIR, HF_TOKEN
from app.models import AssessmentRequest, GradeRequest
from app.services.analytics_service import AnalyticsService
from app.services.assessment_service import AssessmentService
from app.services.grading_service import GradingService
from app.services.report_service import ReportService
from app.services.knowledge_service import KnowledgeService
from app.services.book_service import BookService
from app.services.predictive_analytics_service import PredictiveAnalyticsService
from app.services.local_model_service import LocalModelService
from app.services.huggingface_model_service import HuggingFaceModelService
from app.services.offline_conversation_service import offline_conversation_reply
from app.services.prompt_service import SUBJECTS, parse_assessment_request
from app.services.audience_service import normalize_audience

app = FastAPI(title=APP_NAME)
logger = logging.getLogger(__name__)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

local_model_service = LocalModelService()
huggingface_model_service = HuggingFaceModelService()
generative_model_service = huggingface_model_service if HF_TOKEN else local_model_service
assessment_service = AssessmentService(generative_model_service)
grading_service = GradingService(generative_model_service)
analytics_service = AnalyticsService()
report_service = ReportService()
knowledge_service = KnowledgeService(BASE_DIR / "data")
book_service = BookService(BASE_DIR / "data", knowledge_service)
predictive_analytics_service = PredictiveAnalyticsService(local_model_service)


def assessment_context(payload: AssessmentRequest):
    query = " ".join(value for value in (payload.unit, payload.topic, payload.subject_name, payload.class_name) if value)
    if not payload.topic and not payload.unit:
        candidates = knowledge_service.search(
            query,
            payload.subject_name,
            None,
            20,
            class_name=payload.class_name,
            verified_only=True,
        )
        relevant = []
        for document in candidates:
            if assessment_service._is_table_of_contents_page(document):
                continue
            text = str(document.get("text") or "")
            lowered = text.lower()
            question_count = text.count("?")
            activity_count = sum(
                lowered.count(marker)
                for marker in ("activity", "exercise", "answer the following", "questions:")
            )
            score = question_count * 3 + activity_count
            if score:
                relevant.append((score, document))
        relevant.sort(key=lambda item: item[0], reverse=True)
        return [document for _, document in relevant[:payload.reference_limit]]

    searches = (
        (query, payload.subject_name, payload.topic, payload.unit, payload.class_name),
        (query, payload.subject_name, None, None, payload.class_name),
        (payload.unit or payload.topic or payload.subject_name or "curriculum", payload.subject_name, None, None, None),
    )
    for search_query, subject, topic, unit, class_name in searches:
        context = knowledge_service.search(
            search_query,
            subject,
            topic,
            payload.reference_limit,
            unit,
            class_name,
            verified_only=True,
        )
        context = [
            document for document in context
            if not assessment_service._is_table_of_contents_page(document)
        ]
        if context:
            return context
    return []


async def read_uploaded_image(file: UploadFile) -> bytes:
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(status_code=415, detail="Attach a JPEG, PNG, or WebP image.")
    raw_image = await file.read(8 * 1024 * 1024 + 1)
    if len(raw_image) > 8 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Image must be 8 MB or smaller.")
    try:
        with Image.open(BytesIO(raw_image)) as source:
            if source.width * source.height > 20_000_000:
                raise HTTPException(status_code=413, detail="Image dimensions are too large.")
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((1568, 1568), Image.Resampling.LANCZOS)
            normalized_image = BytesIO()
            image.save(normalized_image, format="JPEG", quality=88, optimize=True)
            return normalized_image.getvalue()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail="The uploaded file is not a readable image.") from error


@app.get("/health")
def health_check():
    model_status = local_model_service.status()
    generative_status = generative_model_service.status()
    return {
        "status": "ok",
        "service": APP_NAME,
        "port": API_PORT,
        "offline_conversation_enabled": True,
        "knowledge": knowledge_service.stats(),
        "local_model": model_status,
        "huggingface": huggingface_model_service.status(),
        "generative_ai": {
            "available": generative_status["available"],
            "provider": (
                generative_status["provider"]
                if generative_status["available"]
                else "local_templates"
            ),
            "text_model": generative_status.get("text_model", generative_status.get("model")),
            "vision_model": generative_status.get("vision_model"),
        },
        "training_data": {
            "approved_questions": len(assessment_service.trained),
            "method": "local_reviewed_question_bank",
            "fine_tuning": False,
        },
        "predictive_analytics": {"available": True, "provider": "local_rules"},
    }


@app.post("/api/knowledge/ingest")
def ingest_knowledge(payload: Dict[str, Any]):
    records = payload.get("documents", [])
    if not isinstance(records, list):
        raise HTTPException(status_code=400, detail="documents must be a list")
    added = knowledge_service.ingest(records, str(payload.get("source_type", "teacher")))
    return {"added": added, "knowledge": knowledge_service.stats()}


@app.get("/api/knowledge/search")
def search_knowledge(q: str, subject: str | None = None, topic: str | None = None, limit: int = 5):
    return {"results": knowledge_service.search(q, subject, topic, limit, verified_only=True)}


@app.post("/api/books/upload")
async def upload_book(
    file: UploadFile = File(...),
    subject: str = Form(...),
    topic: str = Form(""),
    class_name: str = Form(""),
    verified: bool = Form(False),
):
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The uploaded book is empty.")
    try:
        book = book_service.ingest_file(file.filename or "book", content, subject.strip(), topic.strip(), class_name.strip(), verified)
    except (ValueError, OSError, KeyError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except Exception as error:
        raise HTTPException(status_code=500, detail="Book processing failed. Check the AI Engine terminal for the PDF error.") from error
    return {"book": book, "knowledge": knowledge_service.stats()}


@app.get("/api/books")
def list_books():
    return {"books": book_service.list_books()}


@app.get("/api/books/{book_id}/pages/{page_number}/images/{image_number}")
def get_book_page_image(book_id: str, page_number: int, image_number: int):
    image = book_service.page_image(book_id, page_number, image_number)
    if not image:
        raise HTTPException(status_code=404, detail="Verified book illustration not found.")
    path, media_type = image
    return FileResponse(path, media_type=media_type)


@app.post("/api/ai/reference")
def local_reference(payload: Dict[str, Any]):
    prompt = payload.get("prompt")
    if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 2000:
        raise HTTPException(status_code=400, detail="prompt must be a non-empty string of at most 2,000 characters")
    if payload.get("provider", "local") not in {"local", "huggingface"}:
        raise HTTPException(status_code=400, detail="The selected AI provider is not supported.")

    limit = payload.get("limit", 5)
    if isinstance(limit, bool) or not isinstance(limit, int) or not 1 <= limit <= 5:
        raise HTTPException(status_code=400, detail="limit must be an integer from 1 to 5")
    subject = payload.get("subject")
    topic = payload.get("topic")
    audience = normalize_audience(payload.get("audience"))
    if any(value is not None and (not isinstance(value, str) or len(value) > 100) for value in (subject, topic)):
        raise HTTPException(status_code=400, detail="subject and topic must be strings of at most 100 characters")
    context = knowledge_service.search(prompt.strip(), subject, topic, limit, verified_only=True)
    submitted_context = payload.get("approved_context", [])
    if not isinstance(submitted_context, list) or len(submitted_context) > 3:
        raise HTTPException(status_code=400, detail="approved_context must be a list of at most 3 school-reviewed sources.")
    for source in submitted_context:
        if not isinstance(source, dict) or any(
            not isinstance(source.get(field, ""), str) or len(source.get(field, "")) > max_length
            for field, max_length in (("title", 200), ("subject", 100), ("topic", 100), ("text", 1200))
        ) or not source.get("text", "").strip():
            raise HTTPException(status_code=400, detail="Each approved_context source must contain bounded text fields.")
    context.extend(submitted_context)
    learned_context = payload.get("learned_context", [])
    if not isinstance(learned_context, list) or len(learned_context) > 3:
        raise HTTPException(status_code=400, detail="learned_context must be a list of at most 3 earlier AI answers.")
    for source in learned_context:
        if not isinstance(source, dict) or any(
            not isinstance(source.get(field, ""), str) or len(source.get(field, "")) > max_length
            for field, max_length in (("title", 200), ("subject", 100), ("topic", 100), ("text", 1200))
        ) or not source.get("text", "").strip():
            raise HTTPException(status_code=400, detail="Each learned_context item must contain bounded text fields.")
    account_memory = payload.get("account_memory", {})
    if not isinstance(account_memory, dict):
        raise HTTPException(status_code=400, detail="account_memory must be an object.")
    memory_facts = account_memory.get("facts", [])
    recent_interactions = account_memory.get("recent_interactions", [])
    if not isinstance(memory_facts, list) or len(memory_facts) > 20:
        raise HTTPException(status_code=400, detail="account_memory.facts must be a list of at most 20 facts.")
    if not isinstance(recent_interactions, list) or len(recent_interactions) > 10:
        raise HTTPException(status_code=400, detail="account_memory.recent_interactions must be a list of at most 10 entries.")
    for fact in memory_facts:
        if not isinstance(fact, dict) or not isinstance(fact.get("key"), str) or len(fact["key"]) > 80 \
                or not isinstance(fact.get("value"), str) or len(fact["value"]) > 300:
            raise HTTPException(status_code=400, detail="Each account memory fact must contain bounded key and value strings.")
    for interaction in recent_interactions:
        if not isinstance(interaction, dict) or any(
            not isinstance(interaction.get(field), str) or len(interaction[field]) > maximum
            for field, maximum in (("question", 2000), ("answer", 1800))
        ):
            raise HTTPException(status_code=400, detail="Each account memory interaction must contain bounded question and answer strings.")
    tutoring_session = payload.get("tutoring_session", {})
    if not isinstance(tutoring_session, dict):
        raise HTTPException(status_code=400, detail="tutoring_session must be an object.")
    allowed_tutoring_stages = {
        "general", "suggest_topics", "suggest_related", "selected_topic", "teach_requested_topic",
        "more_questions", "deeper_explanation", "answer_question_request", "check_quiz_answer",
    }
    stage = tutoring_session.get("stage", "general")
    if not isinstance(stage, str) or stage not in allowed_tutoring_stages:
        raise HTTPException(status_code=400, detail="The tutoring stage is not supported.")
    for field in ("subject", "topic"):
        value = tutoring_session.get(field)
        if value is not None and (not isinstance(value, str) or len(value) > 150):
            raise HTTPException(status_code=400, detail=f"tutoring_session.{field} must be a string of at most 150 characters.")
    activity = tutoring_session.get("activity", "lesson")
    if not isinstance(activity, str) or activity not in {"lesson", "questions"}:
        raise HTTPException(status_code=400, detail="tutoring_session.activity must be lesson or questions.")
    learner_profile = tutoring_session.get("learner_profile", [])
    if not isinstance(learner_profile, list) or len(learner_profile) > 10:
        raise HTTPException(status_code=400, detail="tutoring_session.learner_profile must contain at most 10 facts.")
    for fact in learner_profile:
        if not isinstance(fact, dict) or not isinstance(fact.get("key"), str) or len(fact["key"]) > 80 \
                or not isinstance(fact.get("value"), str) or len(fact["value"]) > 150:
            raise HTTPException(status_code=400, detail="Each learner profile fact must contain bounded key and value strings.")
    context = [
        {
            "title": str(source.get("title") or "Untitled source")[:200],
            "subject": str(source.get("subject") or "")[:100],
            "topic": str(source.get("topic") or "")[:100],
            "text": str(source.get("text") or "")[:1200],
        }
        for source in context
    ]
    if context:
        learned_context = []
    conversation_reply = offline_conversation_reply(
        prompt,
        recent_interactions,
    )
    if conversation_reply:
        return {
            "provider": "offline_conversation",
            "audience": audience,
            "answer": conversation_reply,
            "sources": [],
            "source_grounded": False,
            "learned_context_available": False,
            "verified": False,
            "confidence": "low",
            "fallback_used": True,
        }
    try:
        tutoring_instructions = {
            "suggest_topics": (
                "The learner selected a subject but not a topic. Suggest exactly two short, distinct "
                "subtopics that fit the requested subject and the learner's stated class/grade. Number "
                "them 1 and 2, explain each in one short phrase, then ask the learner to choose 1 or 2. "
                "Do not start a full lesson or quiz yet."
            ),
            "suggest_related": (
                "Continue from the immediately preceding lesson or quiz. Suggest exactly two useful, "
                "related next topics numbered 1 and 2, briefly describe each, and ask the learner to "
                "choose one. If they asked to continue with the current topic instead, continue it."
            ),
            "selected_topic": (
                "The learner is responding to the numbered topic suggestions immediately above. "
                "Resolve a number or short phrase to the matching topic. If the choice is unclear, ask "
                "one concise clarification instead of guessing. If activity is lesson, teach the chosen "
                "topic clearly with a simple example adapted to the learner's level. If activity is "
                "questions, give three practice questions without answers, invite the learner to answer, "
                "and explain that you will check their work. For a lesson, finish by asking whether "
                "they want to continue and offering exactly two related next topics; mention that "
                "they may type next/go ahead or request a deeper explanation."
            ),
            "teach_requested_topic": (
                "The learner has already named the topic. Teach that topic now at the requested "
                "subject and stated learner level, using clear steps and one relatable worked example. "
                "If activity is questions, give three practice questions without answers and invite "
                "the learner to answer. For a lesson, end by asking whether they want to continue and "
                "offering exactly two related next topics; mention next/go ahead and deeper explanation."
            ),
            "more_questions": (
                "Continue with the same recent topic and give three new practice questions, without "
                "repeating the previous questions or revealing answers. Invite the learner to answer "
                "and offer to check their work. After that, invite them to type next/go ahead or ask "
                "for a deeper explanation."
            ),
            "deeper_explanation": (
                "Continue the same recent topic. Explain it more deeply and accurately, adding a new "
                "worked example or analogy appropriate to the learner's level. Do not repeat the earlier "
                "answer verbatim. End by asking whether they want to continue and offer exactly two "
                "related next topics, more questions, or an even deeper explanation."
            ),
            "answer_question_request": (
                "The learner asks for practice questions on the stated topic. Give three age-appropriate "
                "questions without answers, then invite them to answer so you can give feedback."
            ),
            "check_quiz_answer": (
                "The learner is answering the practice activity shown immediately above. Check their "
                "response against the question, kindly explain what is correct and how to improve, then "
                "ask whether they want another question or a deeper explanation. Do not invent a prior "
                "answer key if none was established. Offer exactly two related next topics and explain "
                "that they can type next/go ahead, ask for more questions, or request a deeper explanation."
            ),
        }
        tutoring_instruction = tutoring_instructions.get(stage, "")
        answer = generative_model_service.generate_text(
            "Answer the user's question helpfully, including general questions outside the uploaded curriculum. "
            "Do not refuse or claim you cannot answer only because no school source or curriculum match was found. "
            "Use reliable general knowledge where appropriate, label it as general knowledge rather than verified "
            "school content, explain important uncertainty, and ask one concise clarification only when essential. "
            "Cite approved source titles when provided. Use earlier_ai_answers only as unverified hints for "
            "related follow-up questions; prefer approved_sources whenever they cover the question, verify "
            "earlier AI claims using your knowledge, and do not call earlier answers school-approved. "
            "Use account_memory only as private conversational context, never as approved school evidence. "
            "Use tutoring_session to guide a step-by-step personalized learning conversation. "
            "Personal profile details are private context for adapting examples; never repeat a school "
            "or location unless it is relevant, and do not claim to know that school's actual curriculum. "
            f"{tutoring_instruction} "
            "Reply in the language used in the question.",
            {
                "question": prompt,
                "approved_sources": context,
                "earlier_ai_answers": learned_context,
                "account_memory": account_memory,
                "tutoring_session": {
                    "stage": stage,
                    "subject": tutoring_session.get("subject"),
                    "topic": tutoring_session.get("topic"),
                    "activity": activity,
                    "learner_profile": learner_profile,
                },
            },
            audience=audience,
        )
        return {
            "provider": getattr(generative_model_service, "provider_name", "local"),
            "audience": audience,
            "answer": answer,
            "sources": context,
            "source_grounded": bool(context),
            "learned_context_available": bool(learned_context),
            "verified": False,
            "confidence": "requires_teacher_review",
        }
    except RuntimeError as error:
        logger.warning("Primary AI text provider failed; trying configured fallback providers: %s", error)
        fallback_models = [local_model_service, huggingface_model_service]
        for fallback_model in fallback_models:
            if fallback_model is generative_model_service:
                continue
            try:
                if not fallback_model.status().get("available"):
                    continue
                answer = fallback_model.generate_text(
                    "Answer the user's question clearly. Cite approved source titles when provided. "
                    "Use account_memory only as private conversational context, never as approved school evidence. "
                    "Use tutoring_session to guide a step-by-step personalized learning conversation. "
                    "Reply in the language used in the question.",
                    {
                        "question": prompt,
                        "approved_sources": context,
                        "earlier_ai_answers": learned_context,
                        "account_memory": account_memory,
                        "tutoring_session": {
                            "stage": stage,
                            "subject": tutoring_session.get("subject"),
                            "topic": tutoring_session.get("topic"),
                            "activity": activity,
                            "learner_profile": learner_profile,
                        },
                    },
                    audience=audience,
                )
                return {
                    "provider": getattr(fallback_model, "provider_name", "local"),
                    "audience": audience,
                    "answer": answer,
                    "sources": context,
                    "source_grounded": bool(context),
                    "learned_context_available": bool(learned_context),
                    "verified": False,
                    "confidence": "requires_teacher_review",
                    "fallback_used": True,
                }
            except RuntimeError as fallback_error:
                logger.warning("Fallback AI provider failed: %s", fallback_error)

        if context:
            answer = (
                "The AI provider is temporarily unavailable. Here is the relevant approved source material "
                "so you can still continue:\n\n"
                + "\n\n".join(f"{source['title']}: {source['text']}" for source in context)
            )
            fallback_provider = "approved_sources"
        elif learned_context:
            answer = (
                "The AI provider is temporarily unavailable. An earlier, unverified AI answer may help; "
                "please check it with a teacher:\n\n"
                + "\n\n".join(f"{source['title']}: {source['text']}" for source in learned_context)
            )
            fallback_provider = "learned_context"
        elif re.search(r"\b(ni|iki|gute|kuki|ese|ndabaza|nsobanurira)\b", prompt, re.IGNORECASE):
            answer = (
                "AI iri kugerageza gusubiza ariko provider ntiri kuboneka, kandi nta nyandiko yizewe ijyanye "
                "n'iki kibazo mfite ubu. Gerageza kongera kohereza ikibazo mu kanya, cyangwa wongereho igice "
                "cy'igitabo/inyandiko ushaka ko nsobanuraho."
            )
            fallback_provider = "offline_guidance"
        elif re.search(r"\b(comment|pourquoi|qu'est-ce|quelle|explique|définis)\b", prompt, re.IGNORECASE):
            answer = (
                "Le service d'IA est temporairement indisponible et aucune source vérifiée sur cette question "
                "n'est disponible hors ligne. Réessayez dans un moment ou ajoutez un extrait du cours à expliquer."
            )
            fallback_provider = "offline_guidance"
        else:
            answer = (
                "The AI service is temporarily unavailable, and no verified offline source matches this question. "
                "Please try again shortly or provide a textbook excerpt to work from."
            )
            fallback_provider = "offline_guidance"
        return {
            "provider": fallback_provider,
            "audience": audience,
            "answer": answer,
            "sources": context,
            "source_grounded": bool(context),
            "learned_context_available": bool(learned_context),
            "verified": False,
            "confidence": "low" if not context else "requires_teacher_review",
            "fallback_used": True,
        }


@app.post("/api/ai/reference/image")
async def image_reference(
    prompt: str = Form(...),
    file: UploadFile = File(...),
    subject: str | None = Form(None),
    topic: str | None = Form(None),
    audience: str = Form("general"),
):
    if not prompt.strip() or len(prompt) > 2000:
        raise HTTPException(status_code=400, detail="prompt must be a non-empty string of at most 2,000 characters")
    if any(value is not None and len(value) > 100 for value in (subject, topic)):
        raise HTTPException(status_code=400, detail="subject and topic must be strings of at most 100 characters")
    image_bytes = await read_uploaded_image(file)

    context = knowledge_service.search(prompt.strip(), subject, topic, 5, verified_only=True)
    safe_context = [
        {
            "title": str(source.get("title") or "Untitled source")[:200],
            "subject": str(source.get("subject") or "")[:100],
            "topic": str(source.get("topic") or "")[:100],
            "text": str(source.get("text") or "")[:1200],
        }
        for source in context
    ]
    if not huggingface_model_service.status()["available"]:
        return {
            "provider": "offline_guidance",
            "audience": normalize_audience(audience),
            "answer": (
                "I can't inspect this image right now because the image AI provider is unavailable. "
                "Please type the visible question or try again later."
            ),
            "sources": safe_context,
            "source_grounded": False,
            "verified": False,
            "confidence": "low",
            "fallback_used": True,
        }
    try:
        answer = huggingface_model_service.generate_image_text(
            "Read or explain the educational content shown, solve the visible exercise if possible, "
            "and show the reasoning in clear steps.",
            {"question": prompt.strip(), "approved_sources": safe_context},
            image_bytes,
            audience=normalize_audience(audience),
        )
    except RuntimeError as error:
        logger.warning("AI image question failed; returning offline guidance: %s", error)
        return {
            "provider": "offline_guidance",
            "audience": normalize_audience(audience),
            "answer": (
                "I couldn't inspect this image because the image AI provider failed. "
                "Please type the visible question or try again later."
            ),
            "sources": safe_context,
            "source_grounded": False,
            "verified": False,
            "confidence": "low",
            "fallback_used": True,
        }
    return {
        "provider": "huggingface",
        "audience": normalize_audience(audience),
        "answer": answer,
        "sources": safe_context,
        "source_grounded": bool(safe_context),
        "verified": False,
        "confidence": "requires_teacher_review",
    }


@app.post("/api/assessments/image-request")
async def generate_from_teacher_image(
    request: str = Form(...),
    file: UploadFile = File(...),
    subject: str = Form(...),
    unit: str = Form(""),
    class_name: str = Form(""),
    difficulty: str = Form("medium"),
):
    if not request.strip() or len(request) > 2000:
        raise HTTPException(status_code=400, detail="request must be a non-empty string of at most 2,000 characters")
    parsed_request = parse_assessment_request(request)
    parsed_request.update({
        "subject_name": subject.strip()[:100] or parsed_request["subject_name"],
        "unit": unit.strip()[:100] or parsed_request.get("unit"),
        "class_name": class_name.strip()[:100] or parsed_request.get("class_name"),
        "difficulty": difficulty if difficulty in {"easy", "medium", "strong"} else "medium",
    })
    requested_total = sum(parsed_request["counts"].values())
    if not 1 <= requested_total <= 50:
        raise HTTPException(status_code=400, detail="Request between 1 and 50 image-based questions.")
    image_bytes = await read_uploaded_image(file)
    if not huggingface_model_service.status()["available"]:
        return {
            "request": parsed_request,
            "answer": (
                "I can't read the image right now because the image AI provider is unavailable. "
                "Please type the question or upload it again later; I won't generate questions that "
                "pretend to be based on an image I couldn't inspect."
            ),
            "provider": "offline_guidance",
            "fallback_used": True,
        }
    try:
        visual_context = huggingface_model_service.generate_image_text(
            "Describe only the visible educational content and objects in this image. "
            "Be specific enough to write questions about them; say when a detail is unclear.",
            {"subject": parsed_request["subject_name"], "topic": parsed_request.get("topic") or parsed_request.get("unit")},
            image_bytes,
            audience="teacher",
        )
        assessment_request = AssessmentRequest(**parsed_request)
        context = assessment_context(assessment_request)
        result = assessment_service.generate_assessment({
            **parsed_request,
            "book_context": context,
            "visual_context": visual_context,
        })
    except RuntimeError as error:
        logger.warning("Image-based assessment failed; returning offline guidance: %s", error)
        return {
            "request": parsed_request,
            "answer": (
                "I couldn't read the image because the image AI provider failed. Please type the "
                "question or try again later; I won't generate questions that pretend to be based "
                "on an image I couldn't inspect."
            ),
            "provider": "offline_guidance",
            "fallback_used": True,
        }

    image_document = book_service.ingest_image(
        file.filename or "teacher-image.jpg",
        image_bytes,
        parsed_request["subject_name"],
        parsed_request.get("topic") or parsed_request.get("unit") or "",
        parsed_request.get("class_name") or "",
        visual_context,
    )
    image_reference = AssessmentService._book_illustration(image_document, 0)
    assessment = result.model_dump()
    for question in assessment["questions"]:
        question["metadata"].update(image_reference)
        question["metadata"]["image_source"] = "teacher_upload"
    return {"request": parsed_request, "assessment": assessment}


@app.post("/api/assessments/request")
def generate_from_teacher_request(payload: Dict[str, Any]):
    text = str(payload.get("request", "")).strip()
    if not text or len(text) > 2000:
        raise HTTPException(status_code=400, detail="request must be non-empty and at most 2,000 characters")
    request = parse_assessment_request(text)
    requested_total = sum(request["counts"].values())
    if not 1 <= requested_total <= 50:
        raise HTTPException(status_code=400, detail="Request between 1 and 50 questions.")
    if payload.get("subject") and not any(
        re.search(rf"\b{re.escape(alias)}\b", text, re.I)
        for _, aliases in SUBJECTS
        for alias in aliases
    ):
        request["subject_name"] = str(payload["subject"])[:100]
    if payload.get("unit") and not re.search(r"\bunit\s*\d+\b", text, re.I):
        request["unit"] = str(payload["unit"])[:100]
    if payload.get("class_name") and not re.search(r"\b(?:primary\s*|p\s*)\d+\b", text, re.I):
        request["class_name"] = str(payload["class_name"])[:100]
    if payload.get("difficulty") in {"easy", "medium", "strong"}:
        request["difficulty"] = payload["difficulty"]
    context = assessment_context(AssessmentRequest(**request))
    try:
        result = assessment_service.generate_assessment({**request, "book_context": context})
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    assessment = result.model_dump()
    assessment["output_language"] = request["output_language"]
    return {"request": request, "assessment": assessment}


@app.post("/api/assessments/generate")
def generate_assessment(payload: AssessmentRequest):
    context = assessment_context(payload)
    requested_total = sum(payload.counts.get(question_type, 0) for question_type in payload.question_types)
    if not 1 <= requested_total <= 50:
        raise HTTPException(status_code=400, detail="Request between 1 and 50 questions.")
    unsupported_types = set(payload.question_types) - set(assessment_service.type_templates)
    if unsupported_types:
        raise HTTPException(status_code=400, detail=f"Unsupported question types: {', '.join(sorted(unsupported_types))}.")
    if payload.provider in {"openai", "gemini"}:
        raise HTTPException(status_code=400, detail="External AI providers are disabled to keep school data on this server.")
    try:
        result = assessment_service.generate_assessment({**payload.model_dump(), "book_context": context})
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    return {"assessment": result.model_dump()}


@app.post("/api/assessments/answers")
def generate_assessment_answers(payload: Dict[str, Any]):
    questions = payload.get("questions")
    supported_types = {"choice", "fill", "match", "drag", "rearrange", "open"}
    if not isinstance(questions, list) or not 1 <= len(questions) <= 50:
        raise HTTPException(status_code=400, detail="Provide between 1 and 50 questions.")

    normalized_questions = []
    for question in questions:
        if not isinstance(question, dict):
            raise HTTPException(status_code=400, detail="Each question must be an object.")
        question_id = question.get("id")
        prompt = question.get("prompt")
        question_type = question.get("questionType")
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 5000:
            raise HTTPException(status_code=400, detail="Each question needs a prompt of 1 to 5000 characters.")
        if question_type not in supported_types:
            raise HTTPException(status_code=400, detail="A question has an unsupported type.")
        if not isinstance(question_id, (str, int)) or isinstance(question_id, bool):
            raise HTTPException(status_code=400, detail="Each question needs a valid id.")
        options = question.get("options", [])
        if not isinstance(options, (list, dict)):
            raise HTTPException(status_code=400, detail="Question options must be a list or object.")
        normalized_questions.append({
            "id": question_id,
            "prompt": prompt.strip(),
            "questionType": question_type,
            "options": options,
            "points": question.get("points", 1),
        })
    if len({str(question["id"]) for question in normalized_questions}) != len(normalized_questions):
        raise HTTPException(status_code=400, detail="Question ids must be unique.")

    model_status = generative_model_service.status()
    if not model_status.get("available"):
        raise HTTPException(status_code=503, detail="The configured AI model is unavailable. Start or configure an AI model, then retry.")

    instruction = (
        "Suggest an answer key for each supplied educational assessment question. Use only the supplied question, "
        "options, and points. Do not alter or invent options. For choice questions return the exact text of one "
        "provided option. For fill and open questions return a concise reference answer as a one-item string array. "
        "For match and rearrange questions return an ordered string array that follows the question's provided "
        "left-item/order structure. For drag questions return an object mapping each supplied group to its items. "
        "For every answer also provide a brief explanation. Return exactly {\"answers\":[{\"id\":...,\"answer\":...,"
        "\"explanation\":\"...\"}]} with one entry per input question and preserve each input id. Suggestions must "
        "be reviewed by the teacher before they are saved; do not claim an answer is certain when the question is ambiguous."
    )
    try:
        generated = generative_model_service.generate_json(instruction, {"questions": normalized_questions})
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    answers = generated.get("answers")
    if not isinstance(answers, list) or len(answers) != len(normalized_questions):
        raise HTTPException(status_code=502, detail="The AI model did not return one answer suggestion per question.")
    expected_ids = {str(question["id"]) for question in normalized_questions}
    normalized_answers = []
    returned_ids = set()
    for answer in answers:
        answer_id = str(answer.get("id")) if isinstance(answer, dict) else ""
        if not isinstance(answer, dict) or answer_id not in expected_ids or answer_id in returned_ids:
            raise HTTPException(status_code=502, detail="The AI model returned an invalid question reference.")
        returned_ids.add(answer_id)
        question = next(item for item in normalized_questions if str(item["id"]) == answer_id)
        suggested = answer.get("answer")
        if question["questionType"] in {"fill", "open"} and isinstance(suggested, str):
            suggested = [suggested]
        if question["questionType"] == "choice":
            options = question["options"]
            if not isinstance(suggested, str) or suggested not in options:
                raise HTTPException(status_code=502, detail="The AI model suggested a choice that is not one of the provided options.")
        elif question["questionType"] in {"fill", "open", "match", "rearrange"}:
            if not isinstance(suggested, list) or not suggested or not all(isinstance(item, str) and item.strip() for item in suggested):
                raise HTTPException(status_code=502, detail="The AI model returned an invalid answer format.")
        elif question["questionType"] == "drag" and not isinstance(suggested, dict):
            raise HTTPException(status_code=502, detail="The AI model returned an invalid drag-and-drop answer format.")
        normalized_answers.append({
            "id": question["id"],
            "answer": suggested,
            "explanation": str(answer.get("explanation") or "").strip(),
        })
    if returned_ids != expected_ids:
        raise HTTPException(status_code=502, detail="The AI model omitted one or more question answers.")
    return {"answers": normalized_answers, "reviewRequired": True}


@app.get("/api/assessments/trained")
def get_trained_questions(subject: str, class_name: str, unit: str, difficulty: str | None = None, limit: int = 50):
    questions = assessment_service.trained_questions(subject, class_name, unit, difficulty, limit)
    return {
        "subject": subject,
        "class_name": class_name,
        "unit": unit,
        "difficulty": difficulty,
        "total_questions": len(questions),
        "questions": questions,
    }


@app.post("/api/assessments/train")
def train_assessment(payload: Dict[str, Any]):
    questions = payload.get("questions", [])
    if not isinstance(questions, list) or not questions:
        raise HTTPException(status_code=400, detail="At least one reviewed question is required")
    result = assessment_service.train(questions)
    return {**result, "message": "Only questions with validated answers were added to the local question bank."}


@app.post("/api/assessments/train-document")
async def train_question_document(
    file: UploadFile = File(...),
    subject: str = Form(...),
    unit: str = Form(...),
    class_name: str = Form(...),
):
    filename = file.filename or "questions"
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else "txt"
    if extension not in {"doc", "docx", "pdf", "txt", "md"}:
        raise HTTPException(status_code=400, detail="Use DOC, DOCX, PDF, TXT, or MD.")
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="The question document is empty.")
    try:
        pages = BookService._extract_pages(f".{extension}", content, f"training-{uuid4().hex}")
        text = "\n".join(page.get("text", "") for page in pages)
        result = assessment_service.train_document(text, subject.strip(), unit.strip(), class_name.strip())
    except (ValueError, OSError, KeyError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    message = "Question-and-answer document evaluated and approved items saved to the local training bank."
    if not result["questions"] or not result["added"]:
        message = "Document was read, but no validated answer key was found. Questions were skipped to protect accuracy."
    return {**result, "message": message}


@app.post("/api/answers/evaluate")
def evaluate_answer(payload: Dict[str, Any]):
    question_text = payload.get("question")
    student_answer = payload.get("student_answer")
    if not isinstance(question_text, str) or not question_text.strip() or len(question_text) > 5000:
        raise HTTPException(status_code=400, detail="question must be a non-empty string of at most 5,000 characters.")
    if not isinstance(student_answer, str) or len(student_answer) > 5000:
        raise HTTPException(status_code=400, detail="student_answer must be a string of at most 5,000 characters.")

    maximum_points = payload.get("maximum_points", 5)
    if isinstance(maximum_points, bool) or not isinstance(maximum_points, int) or not 1 <= maximum_points <= 100:
        raise HTTPException(status_code=400, detail="maximum_points must be an integer from 1 to 100.")

    reference_answer = payload.get("reference_answer")
    if reference_answer is not None and (
        not isinstance(reference_answer, str) or len(reference_answer) > 5000
    ):
        raise HTTPException(status_code=400, detail="reference_answer must be a string of at most 5,000 characters.")

    rubric = payload.get("rubric", [])
    if not isinstance(rubric, list) or len(rubric) > 20:
        raise HTTPException(status_code=400, detail="rubric must be a list of at most 20 marking criteria.")
    if any(not isinstance(item, str) or not item.strip() or len(item) > 500 for item in rubric):
        raise HTTPException(status_code=400, detail="Every rubric item must be a non-empty string of at most 500 characters.")

    class_name = payload.get("class_name")
    subject = payload.get("subject")
    for field, value in (("class_name", class_name), ("subject", subject)):
        if value is not None and (not isinstance(value, str) or len(value) > 100):
            raise HTTPException(status_code=400, detail=f"{field} must be a string of at most 100 characters.")

    correction = grading_service.evaluate_open_answer(
        {
            "prompt": question_text.strip(),
            "answer": reference_answer,
            "points": maximum_points,
            "metadata": {
                "rubric": rubric,
                "class_name": class_name,
                "subject": subject,
            },
        },
        student_answer,
        class_name,
        subject,
    )
    return {"correction": correction}


@app.post("/api/assessments/grade")
def grade_assessment(payload: GradeRequest):
    score = grading_service.grade_assessment(
        payload.assessment.model_dump(),
        [answer.model_dump() for answer in payload.answers],
    )
    return {"score": score}


@app.get("/api/analytics/student-performance")
def student_performance():
    mock_scores = [
        {"student_id": 101, "percentage": 88},
        {"student_id": 102, "percentage": 52},
        {"student_id": 103, "percentage": 92},
    ]
    return analytics_service.summarize_student_results(mock_scores)


@app.get("/api/analytics/students-needing-support")
def students_needing_support():
    mock_scores = [
        {"student_id": 101, "percentage": 88},
        {"student_id": 102, "percentage": 52},
        {"student_id": 103, "percentage": 92},
    ]
    return {"students": analytics_service.student_support_recommendations(mock_scores)}


@app.post("/api/analytics/attendance-risk")
def attendance_risk(payload: Dict[str, Any]):
    records = payload.get("students")
    if not isinstance(records, list) or len(records) > 10000:
        raise HTTPException(status_code=400, detail="students must be a list of at most 10,000 records")
    normalized = []
    seen_refs = set()
    for record in records:
        if not isinstance(record, dict):
            raise HTTPException(status_code=400, detail="Each student record must be an object")
        try:
            student_ref = record["student_ref"]
            observed_days = int(record["observed_days"])
            absent_days = int(record["absent_days"])
        except (KeyError, TypeError, ValueError) as error:
            raise HTTPException(status_code=400, detail="Each record needs student_ref, observed_days, and absent_days") from error
        if not isinstance(student_ref, str) or not re.fullmatch(r"student_\d+", student_ref) or student_ref in seen_refs:
            raise HTTPException(status_code=400, detail="Each student_ref must be unique and anonymous")
        if observed_days < 0 or absent_days < 0 or absent_days > observed_days:
            raise HTTPException(status_code=400, detail="Attendance counts are outside the supported range")
        seen_refs.add(student_ref)
        normalized.append({"student_ref": student_ref, "observed_days": observed_days, "absent_days": absent_days})
    try:
        return {"risks": predictive_analytics_service.attendance_risks(normalized), "analysis_provider": "local_rules"}
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/analytics/cashflow-forecast")
def cashflow_forecast(payload: Dict[str, Any]):
    months = payload.get("months")
    periods = payload.get("periods", 3)
    if not isinstance(months, list) or len(months) > 36:
        raise HTTPException(status_code=400, detail="months must be a list of at most 36 records")
    if not isinstance(periods, int) or not 1 <= periods <= 6:
        raise HTTPException(status_code=400, detail="periods must be an integer from 1 to 6")
    seen_months = set()
    normalized = []
    for item in months:
        if not isinstance(item, dict) or not isinstance(item.get("month"), str) or len(item["month"]) != 7:
            raise HTTPException(status_code=400, detail="Each month needs a YYYY-MM value")
        month = item["month"]
        try:
            year, month_number = (int(part) for part in month.split("-"))
            income, expenses = float(item["income"]), float(item["expenses"])
        except (ValueError, TypeError, KeyError) as error:
            raise HTTPException(status_code=400, detail="Month and financial totals are invalid") from error
        if not 1 <= month_number <= 12 or year < 2000 or month in seen_months or income < 0 or expenses < 0 or not math.isfinite(income) or not math.isfinite(expenses):
            raise HTTPException(status_code=400, detail="Months must be unique valid dates with non-negative totals")
        has_data = item.get("has_data", True)
        if not isinstance(has_data, bool):
            raise HTTPException(status_code=400, detail="has_data must be a boolean")
        seen_months.add(month)
        normalized.append({"month": month, "income": income, "expenses": expenses, "has_data": has_data})
    ordered_months = sorted(seen_months)
    for previous, current in zip(ordered_months, ordered_months[1:]):
        previous_year, previous_month = (int(part) for part in previous.split("-"))
        current_year, current_month = (int(part) for part in current.split("-"))
        if current_year * 12 + current_month - (previous_year * 12 + previous_month) != 1:
            raise HTTPException(status_code=400, detail="Monthly records must be consecutive to calculate a trend")
    try:
        return {
            **predictive_analytics_service.cashflow_forecast(normalized, periods),
            "analysis_provider": "local_rules",
        }
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.post("/api/analytics/math-explanation")
def math_explanation(payload: Dict[str, Any]):
    questions = payload.get("questions")
    if not isinstance(questions, list) or not questions or len(questions) > 50:
        raise HTTPException(status_code=400, detail="questions must contain 1 to 50 answered items")
    normalized = []
    seen_refs = set()
    for item in questions:
        if not isinstance(item, dict):
            raise HTTPException(status_code=400, detail="Each question analysis must be an object")
        reference = item.get("question_ref")
        if not isinstance(reference, str) or not re.fullmatch(r"question_\d+", reference) or reference in seen_refs:
            raise HTTPException(status_code=400, detail="Each question_ref must be unique and anonymous")
        values = {"question_ref": reference}
        for field in ("question", "student_answer", "correct_answer"):
            value = item.get(field)
            if not isinstance(value, str) or not value.strip() or len(value) > 4000:
                raise HTTPException(status_code=400, detail=f"{field} must be a non-empty string of at most 4,000 characters")
            values[field] = value.strip()
        student_work = item.get("student_work", "")
        if not isinstance(student_work, str) or len(student_work) > 4000:
            raise HTTPException(status_code=400, detail="student_work must be a string of at most 4,000 characters")
        values["student_work"] = student_work.strip()
        seen_refs.add(reference)
        normalized.append(values)
    try:
        return {
            "questions": predictive_analytics_service.analyze_math_attempt(normalized),
            "analysis_provider": "local",
        }
    except RuntimeError as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@app.get("/api/reports/student/{student_id}")
def student_report(student_id: int):
    mock_score = {"percentage": 72, "earned_points": 28, "total_points": 40}
    return report_service.build_student_report(student_id, mock_score)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=API_PORT, reload=True)
