import unittest
import json
import io
import asyncio
import urllib.error
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from app.services.predictive_analytics_service import PredictiveAnalyticsService
from app.services.local_model_service import LocalModelService
from app.services.huggingface_model_service import HuggingFaceModelService
from app.services.audience_service import ACCOUNT_MEMORY_INSTRUCTIONS, PROMPT_UNDERSTANDING_INSTRUCTIONS, audience_instruction, normalize_audience
from app.services.assessment_service import AssessmentService
from app.services.knowledge_service import KnowledgeService
from app.services.book_service import BookService
from app.services.grading_service import GradingService
from app.services.prompt_service import parse_assessment_request
from app import main as ai_main
from app.models import QuestionModel
from PIL import Image
from starlette.datastructures import Headers
from quiz_correction_engine import LocalAIGrader


class FakeLocalModel:
    def __init__(self, responses=None):
        self.responses = list(responses or [])
        self.calls = []

    def generate_json(self, instruction, data):
        self.calls.append((instruction, data))
        return self.responses.pop(0)


class FakeHTTPResponse:
    def __init__(self, payload):
        self.payload = json.dumps(payload).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, traceback):
        return False

    def read(self):
        return self.payload


class PredictiveAnalyticsTests(unittest.TestCase):
    def setUp(self):
        self.model = FakeLocalModel()
        self.service = PredictiveAnalyticsService(self.model)

    def test_open_answer_exact_fallback_awards_full_marks(self):
        grader = GradingService()
        result = grader.evaluate_open_answer(
            {
                "prompt": "What is 2 + 2?",
                "answer": "4",
                "points": 5,
                "metadata": {"rubric": ["correct answer"], "class_name": "P1"},
            },
            "4",
            "P1",
            "Mathematics",
        )
        self.assertEqual(result["score"], 5)
        self.assertEqual(result["status"], "correct")
        self.assertEqual(result["correction_provider"], "local_fallback")

    def test_open_answer_model_result_is_semantic_and_bounded(self):
        class AvailableModel(FakeLocalModel):
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

        model = AvailableModel([{
            "score": 7,
            "status": "partially_correct",
            "feedback": "Good reasoning, but explain the final step.",
            "improvements": ["Add the final calculation"],
        }])
        grader = GradingService(model)
        result = grader.evaluate_open_answer(
            {
                "prompt": "Explain why plants need sunlight.",
                "answer": "Plants use sunlight for photosynthesis.",
                "points": 5,
                "metadata": {"rubric": ["photosynthesis", "sunlight"], "class_name": "P4"},
            },
            "Plants need light to make food.",
            "P4",
            "Science",
        )
        self.assertEqual(result["score"], 5)
        self.assertEqual(result["status"], "partially_correct")
        self.assertEqual(result["correction_provider"], "huggingface")
        self.assertIn("student_answer", model.calls[0][1])

    def test_prompt_request_parses_all_supported_school_levels(self):
        cases = {
            "Generate 3 Mathematics questions for nursery": "Nursery",
            "Generate 3 Mathematics questions for P4": "P4",
            "Generate 3 Mathematics questions for Senior 5": "S5",
            "Generate 3 Mathematics questions for university": "University",
        }
        for prompt, expected_level in cases.items():
            with self.subTest(prompt=prompt):
                request = parse_assessment_request(prompt)
                self.assertEqual(request["class_name"], expected_level)

    def test_prompt_request_parses_all_types_class_and_subject(self):
        request = parse_assessment_request(
            "give questions on English P1 which include match, open question, choose, rearrange, and other"
        )

        self.assertEqual(request["subject_name"], "English")
        self.assertEqual(request["class_name"], "P1")
        self.assertIsNone(request["topic"])
        self.assertEqual(
            request["question_types"],
            ["multiple_choice", "match", "rearrange", "fill_in_gap", "drag_and_drop", "open_question"],
        )
        self.assertEqual(request["counts"], {
            "multiple_choice": 1,
            "match": 1,
            "rearrange": 1,
            "fill_in_gap": 1,
            "drag_and_drop": 1,
            "open_question": 1,
        })

    def test_prompt_request_parses_per_type_counts_and_topic(self):
        request = parse_assessment_request(
            "Generate 8 English questions for P1 about family including 2 matching, 2 open questions, choose and rearrange"
        )

        self.assertEqual(request["topic"], "family")
        self.assertEqual(request["counts"], {
            "multiple_choice": 2,
            "match": 2,
            "rearrange": 2,
            "open_question": 2,
        })
        self.assertEqual(sum(request["counts"].values()), 8)

    def test_prompt_request_defaults_one_question_per_requested_type(self):
        request = parse_assessment_request("Give one matching and one open question in English for P1")

        self.assertEqual(request["question_types"], ["match", "open_question"])
        self.assertEqual(request["counts"], {"match": 1, "open_question": 1})

    def test_prompt_request_preserves_requested_count_before_subject_name(self):
        request = parse_assessment_request("Create 2 science questions about this picture.")

        self.assertEqual(request["total_requested"], 2)
        self.assertEqual(request["counts"], {"multiple_choice": 2})

    def test_prompt_request_does_not_silently_reduce_large_question_count(self):
        request = parse_assessment_request("Generate 51 questions about astronomy.")

        self.assertEqual(request["total_requested"], 51)
        with self.assertRaises(ai_main.HTTPException) as error:
            ai_main.generate_from_teacher_request({"request": "Generate 51 questions about astronomy."})
        self.assertEqual(error.exception.status_code, 400)

    def test_prompt_request_detects_subject_and_output_language(self):
        request = parse_assessment_request(
            "Tanga ibibazo 4 muri Social Studies and Religious Education P1 mu Kinyarwanda harimo match na open question"
        )

        self.assertEqual(request["subject_name"], "Social Studies and Religious Education")
        self.assertEqual(request["class_name"], "P1")
        self.assertEqual(request["output_language"], "Kinyarwanda")
        self.assertEqual(sum(request["counts"].values()), 4)

    def test_local_model_rejects_non_loopback_endpoints(self):
        with self.assertRaisesRegex(ValueError, "loopback interface"):
            LocalModelService("https://example.com")

    def test_huggingface_generates_json_without_exposing_token_in_status(self):
        token = "hf-unit-test-secret"
        model = HuggingFaceModelService(token=token)

        def fake_urlopen(request, timeout):
            self.assertEqual(request.get_header("Authorization"), f"Bearer {token}")
            self.assertEqual(timeout, model.timeout_seconds)
            self.assertEqual(json.loads(request.data)["model"], model.text_model)
            return FakeHTTPResponse({
                "choices": [{"message": {"content": '{"questions": []}'}}],
            })

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            result = model.generate_json("Return questions.", {"topic": "fractions"})

        self.assertEqual(result, {"questions": []})
        self.assertNotIn(token, str(model.status()))
        self.assertEqual(model.status()["provider"], "huggingface")

    def test_huggingface_vision_sends_image_and_returns_answer(self):
        model = HuggingFaceModelService(token="test-token")

        def fake_urlopen(request, timeout):
            body = json.loads(request.data)
            self.assertEqual(body["model"], model.vision_model)
            image_part = body["messages"][1]["content"][1]
            self.assertEqual(image_part["type"], "image_url")
            self.assertTrue(image_part["image_url"]["url"].startswith("data:image/jpeg;base64,"))
            return FakeHTTPResponse({
                "choices": [{"message": {"content": "The answer is 4."}}],
            })

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            answer = model.generate_image_text("Solve this.", {"question": "What is shown?"}, b"image")

        self.assertEqual(answer, "The answer is 4.")

    def test_audience_roles_select_distinct_safe_tutoring_guidance(self):
        self.assertEqual(normalize_audience("student"), "student")
        self.assertEqual(normalize_audience("parent"), "parent")
        self.assertEqual(normalize_audience("school_director"), "teacher")
        self.assertEqual(normalize_audience("unexpected-role"), "general")
        self.assertIn("Break explanations into small steps", audience_instruction("student"))
        self.assertIn("Do not diagnose a child", audience_instruction("parent"))
        self.assertIn("curriculum-aware", audience_instruction("teacher"))
        self.assertIn("ask one concise clarifying question", PROMPT_UNDERSTANDING_INSTRUCTIONS)
        self.assertIn("private context", ACCOUNT_MEMORY_INSTRUCTIONS)

    def test_huggingface_text_request_includes_selected_audience_in_system_prompt(self):
        model = HuggingFaceModelService(token="test-token")

        def fake_urlopen(request, timeout):
            body = json.loads(request.data)
            self.assertIn("school learner", body["messages"][0]["content"])
            self.assertIn("small steps", body["messages"][0]["content"])
            self.assertIn("actual intent", body["messages"][0]["content"])
            self.assertIn("signed-in account's past prompts", body["messages"][0]["content"])
            return FakeHTTPResponse({
                "choices": [{"message": {"content": "Here is a simple explanation."}}],
            })

        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            answer = model.generate_text("Explain fractions.", {}, audience="student")

        self.assertEqual(answer, "Here is a simple explanation.")

    def test_huggingface_retries_transient_provider_500(self):
        model = HuggingFaceModelService(token="test-token")
        attempts = []

        def fake_urlopen(request, timeout):
            attempts.append(request)
            if len(attempts) < 3:
                raise urllib.error.HTTPError(
                    model.router_url,
                    500,
                    "provider error",
                    {},
                    io.BytesIO(b'{"error":"temporary provider failure"}'),
                )
            return FakeHTTPResponse({
                "choices": [{"message": {"content": "Recovered answer."}}],
            })

        with patch("urllib.request.urlopen", side_effect=fake_urlopen), patch("time.sleep"):
            answer = model.generate_text("Answer.", {})

        self.assertEqual(answer, "Recovered answer.")
        self.assertEqual(len(attempts), 3)

    def test_huggingface_402_is_reported_without_exposing_provider_payload(self):
        model = HuggingFaceModelService(token="test-token")
        provider_error = urllib.error.HTTPError(
            model.router_url,
            402,
            "payment required",
            {},
            io.BytesIO(b'{"error":"Purchase pre-paid credits to continue."}'),
        )

        with patch("urllib.request.urlopen", side_effect=provider_error):
            with self.assertRaisesRegex(RuntimeError, "no available credits") as error:
                model.generate_text("Answer.", {})

        self.assertNotIn("Purchase pre-paid credits", str(error.exception))

    def test_reference_passes_private_account_memory_separately_from_approved_sources(self):
        class CapturingModel:
            provider_name = "test"

            def generate_text(self, instruction, data, audience="general"):
                self.instruction = instruction
                self.data = data
                self.audience = audience
                return "You told me your name is Pacifique."

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        model = CapturingModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", model), \
                patch.object(ai_main, "local_model_service", object()):
            response = ai_main.local_reference({
                "prompt": "What is my name?",
                "provider": "local",
                "audience": "student",
                "account_memory": {
                    "facts": [{"key": "preferred_name", "value": "Pacifique"}],
                    "recent_interactions": [],
                },
                "tutoring_session": {
                    "stage": "teach_requested_topic",
                    "subject": "English",
                    "topic": "family",
                    "activity": "lesson",
                    "learner_profile": [{"key": "class", "value": "P1"}],
                },
            })

        self.assertEqual(response["answer"], "You told me your name is Pacifique.")
        self.assertEqual(response["source_grounded"], False)
        self.assertEqual(model.data["approved_sources"], [])
        self.assertEqual(model.data["account_memory"]["facts"][0]["value"], "Pacifique")
        self.assertEqual(model.data["tutoring_session"]["topic"], "family")
        self.assertEqual(model.data["tutoring_session"]["learner_profile"][0]["value"], "P1")
        self.assertIn("teach that topic now", model.instruction.lower())
        self.assertEqual(model.audience, "student")

    def test_reference_uses_general_knowledge_when_no_approved_source_matches(self):
        class GeneralKnowledgeModel:
            provider_name = "local"

            def generate_text(self, instruction, data, audience="general"):
                self.instruction = instruction
                self.data = data
                return "A banana is an edible fruit that grows in clusters."

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        model = GeneralKnowledgeModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", model), \
                patch.object(ai_main, "local_model_service", model):
            response = ai_main.local_reference({
                "prompt": "What is a banana?",
                "provider": "local",
            })

        self.assertEqual(response["answer"], "A banana is an edible fruit that grows in clusters.")
        self.assertFalse(response["source_grounded"])
        self.assertFalse(response["verified"])
        self.assertEqual(response["sources"], [])
        self.assertIn("Do not refuse", model.instruction)
        self.assertEqual(model.data["approved_sources"], [])

    def test_reference_keeps_learned_answers_separate_and_unverified(self):
        class CapturingModel:
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

            def generate_text(self, instruction, data, audience="general"):
                self.instruction = instruction
                self.data = data
                return "A banana is a fruit."

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        model = CapturingModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", model), \
                patch.object(ai_main, "huggingface_model_service", model):
            response = ai_main.local_reference({
                "prompt": "What is a banana?",
                "provider": "huggingface",
                "learned_context": [{
                    "title": "Previously generated AI answer (not curriculum-verified)",
                    "subject": "Science",
                    "topic": "Fruits",
                    "text": "Earlier question: What is a banana?\nUnverified AI answer: A banana is a fruit.",
                }],
            })

        self.assertEqual(model.data["approved_sources"], [])
        self.assertEqual(len(model.data["earlier_ai_answers"]), 1)
        self.assertIn("unverified hints", model.instruction)
        self.assertFalse(response["source_grounded"])
        self.assertTrue(response["learned_context_available"])
        self.assertFalse(response["verified"])

    def test_reference_prioritizes_approved_curriculum_over_learned_answers(self):
        class CapturingModel:
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

            def generate_text(self, instruction, data, audience="general"):
                self.data = data
                return "Curriculum answer."

        class ApprovedKnowledge:
            def search(self, *args, **kwargs):
                return [{
                    "title": "Approved science textbook",
                    "subject": "Science",
                    "topic": "Plants",
                    "text": "A banana is a fruit.",
                    "verified": True,
                }]

        model = CapturingModel()
        with patch.object(ai_main, "knowledge_service", ApprovedKnowledge()), \
                patch.object(ai_main, "generative_model_service", model), \
                patch.object(ai_main, "huggingface_model_service", model):
            response = ai_main.local_reference({
                "prompt": "What is a banana?",
                "provider": "huggingface",
                "learned_context": [{
                    "title": "Earlier AI answer",
                    "text": "An unverified previous answer.",
                }],
            })

        self.assertEqual(model.data["approved_sources"][0]["title"], "Approved science textbook")
        self.assertEqual(model.data["earlier_ai_answers"], [])
        self.assertTrue(response["source_grounded"])
        self.assertFalse(response["learned_context_available"])

    def test_reference_rejects_unbounded_account_memory(self):
        with self.assertRaises(ai_main.HTTPException):
            ai_main.local_reference({
                "prompt": "What is my name?",
                "provider": "local",
                "account_memory": {"facts": [{"key": "name", "value": "x" * 301}]},
            })

    def test_reference_falls_back_to_available_local_model_after_huggingface_500(self):
        class FailingHuggingFace:
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

            def generate_text(self, *args, **kwargs):
                raise RuntimeError("Hugging Face inference failed with HTTP 500. Temporary provider error.")

        class AvailableLocalModel:
            provider_name = "local"

            def status(self):
                return {"available": True}

            def generate_text(self, instruction, data, audience="general"):
                self.data = data
                return "Local fallback answer."

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        failing_model = FailingHuggingFace()
        local_model = AvailableLocalModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", failing_model), \
                patch.object(ai_main, "huggingface_model_service", failing_model), \
                patch.object(ai_main, "local_model_service", local_model):
            response = ai_main.local_reference({"prompt": "Explain addition.", "provider": "huggingface"})

        self.assertEqual(response["answer"], "Local fallback answer.")
        self.assertEqual(response["provider"], "local")
        self.assertTrue(response["fallback_used"])

    def test_reference_falls_back_to_approved_material_when_all_models_fail(self):
        class FailingModel:
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

            def generate_text(self, *args, **kwargs):
                raise RuntimeError("Hugging Face rejected the token (HTTP 401).")

        class UnavailableModel:
            def status(self):
                return {"available": False}

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        failing_model = FailingModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", failing_model), \
                patch.object(ai_main, "huggingface_model_service", failing_model), \
                patch.object(ai_main, "local_model_service", UnavailableModel()):
            response = ai_main.local_reference({
                "prompt": "Explain addition.",
                "provider": "huggingface",
                "approved_context": [{
                    "title": "Mathematics textbook",
                    "subject": "Mathematics",
                    "topic": "Addition",
                    "text": "Addition combines two or more numbers to find their total.",
                }],
            })

        self.assertEqual(response["provider"], "approved_sources")
        self.assertIn("Addition combines two or more numbers", response["answer"])
        self.assertTrue(response["source_grounded"])
        self.assertTrue(response["fallback_used"])

    def test_reference_returns_offline_guidance_when_huggingface_credits_are_exhausted(self):
        class PaymentRequiredModel:
            provider_name = "huggingface"

            def status(self):
                return {"available": True}

            def generate_text(self, *args, **kwargs):
                raise RuntimeError("Hugging Face Inference Providers has no available credits (HTTP 402).")

        class UnavailableModel:
            def status(self):
                return {"available": False}

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        model = PaymentRequiredModel()
        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "generative_model_service", model), \
                patch.object(ai_main, "huggingface_model_service", model), \
                patch.object(ai_main, "local_model_service", UnavailableModel()):
            response = ai_main.local_reference({
                "prompt": "Explain how bicycle gears work.",
                "provider": "huggingface",
            })

        self.assertEqual(response["provider"], "offline_guidance")
        self.assertTrue(response["fallback_used"])
        self.assertNotIn("HTTP 402", response["answer"])
        self.assertNotIn("pre-paid credits", response["answer"])

    def test_small_talk_responds_without_calling_an_ai_provider(self):
        class ProviderMustNotRun:
            def generate_text(self, *args, **kwargs):
                raise AssertionError("Small talk should not wait for an AI provider.")

        with patch.object(ai_main, "knowledge_service", type("EmptyKnowledge", (), {
            "search": lambda self, *args, **kwargs: [],
        })()), patch.object(ai_main, "generative_model_service", ProviderMustNotRun()):
            responses = [
                ai_main.local_reference({"prompt": prompt})
                for prompt in ("Muraho!", "yes hello", "See you later")
            ]

        self.assertEqual([response["provider"] for response in responses], [
            "offline_conversation",
            "offline_conversation",
            "offline_conversation",
        ])
        self.assertIn("Muraho", responses[0]["answer"])
        self.assertIn("How are you", responses[1]["answer"])
        self.assertIn("Goodbye", responses[2]["answer"])
        self.assertTrue(all(response["fallback_used"] for response in responses))

    def test_offline_conversation_handles_common_small_talk_and_memory(self):
        from app.services.offline_conversation_service import offline_conversation_reply

        self.assertIn("How are you", offline_conversation_reply("Hello") or "")
        self.assertIn("soccer", offline_conversation_reply("I like soccer") or "")
        self.assertIn("last thing you asked", offline_conversation_reply(
            "What did we talk about?",
            [{"question": "Can you help me study?", "answer": "Sure."}],
        ) or "")

    def test_offline_conversation_answers_from_local_knowledge_without_a_provider(self):
        class ProviderMustNotRun:
            def generate_text(self, *args, **kwargs):
                raise AssertionError("Curated offline knowledge should not call a provider.")

        with patch.object(ai_main, "knowledge_service", type("EmptyKnowledge", (), {
            "search": lambda self, *args, **kwargs: [],
        })()), patch.object(ai_main, "generative_model_service", ProviderMustNotRun()):
            response = ai_main.local_reference({"prompt": "What is photosynthesis?"})

        self.assertEqual(response["provider"], "offline_conversation")
        self.assertIn("green plants use light energy", response["answer"])
        self.assertEqual(response["sources"], [])

    def test_offline_knowledge_matches_kinyarwanda_and_french_prompts(self):
        from app.services.offline_conversation_service import offline_conversation_reply

        self.assertIn("Gerageza kwiga", offline_conversation_reply("Nakwiga neza nte?") or "")
        self.assertIn("Étudiez", offline_conversation_reply("Comment mieux étudier ?") or "")
        self.assertIn("password", offline_conversation_reply("How can I stay safe online?") or "")
        self.assertIn("Funga robine", offline_conversation_reply("Nakora iki ngo nizigame amazi?") or "")
        self.assertIn("Use a marked crossing", offline_conversation_reply(
            "How can I cross the road safely?"
        ) or "")
        self.assertIn("Guma ahantu", offline_conversation_reply("Nkoze iki nimbura abanjye?") or "")
        self.assertIn("Consultez votre emploi du temps", offline_conversation_reply(
            "Comment préparer mon sac d'école ?"
        ) or "")

    def test_assessment_uses_local_templates_when_ai_provider_fails(self):
        class FailingModel:
            def status(self):
                return {"available": True}

            def generate_json(self, *args, **kwargs):
                raise RuntimeError("The configured provider is unavailable.")

        result = AssessmentService(FailingModel()).generate_assessment({
            "subject_name": "Mathematics",
            "unit": "Unit 1",
            "topic": "Addition",
            "class_name": "P1",
            "question_types": ["multiple_choice"],
            "counts": {"multiple_choice": 1},
        })

        self.assertEqual(result.generation_provider, "local_templates")
        self.assertEqual(result.total_questions, 1)

    def test_image_requests_return_guidance_when_vision_provider_is_unavailable(self):
        image_file = ai_main.UploadFile(
            file=io.BytesIO(b"image"),
            filename="lesson.png",
            headers=Headers({"content-type": "image/png"}),
        )

        class EmptyKnowledge:
            def search(self, *args, **kwargs):
                return []

        with patch.object(ai_main, "knowledge_service", EmptyKnowledge()), \
                patch.object(ai_main, "read_uploaded_image", return_value=b"image"), \
                patch.object(ai_main.huggingface_model_service, "status", return_value={"available": False}):
            reference = asyncio.run(ai_main.image_reference(
                prompt="Explain this exercise.",
                file=image_file,
                subject=None,
                topic=None,
                audience="general",
            ))
            assessment = asyncio.run(ai_main.generate_from_teacher_image(
                request="Create 2 science questions about this picture.",
                file=image_file,
                subject="Science",
                unit="",
                class_name="",
                difficulty="medium",
            ))

        self.assertTrue(reference["fallback_used"])
        self.assertIn("type the visible question", reference["answer"])
        self.assertTrue(assessment["fallback_used"])
        self.assertNotIn("assessment", assessment)

    def test_book_images_resolve_legacy_absolute_paths_under_current_book_directory(self):
        with TemporaryDirectory() as directory:
            book_id = "a" * 32
            image_directory = Path(directory) / "books" / book_id
            image_directory.mkdir(parents=True)
            image_path = image_directory / "page-9-image-1-Im0.jpg"
            image_path.write_bytes(b"image")

            class ImageKnowledge:
                documents = [{
                    "source_book_id": book_id,
                    "page": 9,
                    "verified": True,
                    "image_refs": [
                        r"C:\old-machine\AI Engine\data\books\{0}\page-9-image-1-Im0.jpg".format(book_id)
                    ],
                }]

            service = BookService(Path(directory), ImageKnowledge())

            resolved = service.page_image(book_id, 9, 0)

            self.assertEqual(resolved, (image_path.resolve(), "image/jpeg"))

    def test_teacher_uploaded_assessment_image_is_kept_for_the_saved_test(self):
        with TemporaryDirectory() as directory:
            class ImageKnowledge:
                def __init__(self):
                    self.documents = []

                def ingest(self, documents, source_type):
                    self.documents.extend({**document, "source_type": source_type} for document in documents)

            knowledge = ImageKnowledge()
            service = BookService(Path(directory), knowledge)
            document = service.ingest_image(
                "banana.png",
                b"normalized jpeg",
                "Science",
                "Fruits",
                "P3",
                "A yellow banana.",
            )

            image = service.page_image(document["source_book_id"], 1, 0)

            self.assertIsNotNone(image)
            self.assertEqual(image[1], "image/jpeg")
            self.assertFalse(knowledge.documents[0]["verified"])
            self.assertEqual(knowledge.documents[0]["source_type"], "teacher_image")

    def test_image_assessment_uses_vision_context_and_attaches_uploaded_image(self):
        png = io.BytesIO()
        Image.new("RGB", (12, 12), "yellow").save(png, format="PNG")
        image_file = ai_main.UploadFile(
            file=io.BytesIO(png.getvalue()),
            filename="banana.png",
            headers=Headers({"content-type": "image/png"}),
        )
        captured = {}

        class FakeAssessment:
            def model_dump(self):
                return {
                    "total_questions": 2,
                    "questions": [
                        {"prompt": "What fruit is shown?", "metadata": {}},
                        {"prompt": "What color is the fruit?", "metadata": {}},
                    ],
                }

        def generate_assessment(request):
            captured.update(request)
            return FakeAssessment()

        with patch.object(ai_main.huggingface_model_service, "status", return_value={"available": True}), \
                patch.object(ai_main.huggingface_model_service, "generate_image_text", return_value="A yellow banana is shown."), \
                patch.object(ai_main, "assessment_context", return_value=[]), \
                patch.object(ai_main.assessment_service, "generate_assessment", side_effect=generate_assessment), \
                patch.object(ai_main.book_service, "ingest_image", return_value={
                    "source_book_id": "a" * 32,
                    "source_file": "banana.png",
                    "page": 1,
                    "image_refs": ["uploaded-image.jpg"],
                }):
            result = asyncio.run(ai_main.generate_from_teacher_image(
                request="Create 2 science questions about this picture.",
                file=image_file,
                subject="Science",
                unit="Fruits",
                class_name="P3",
                difficulty="easy",
            ))

        self.assertEqual(sum(captured["counts"].values()), 2)
        self.assertEqual(captured["subject_name"], "Science")
        self.assertEqual(captured["visual_context"], "A yellow banana is shown.")
        self.assertEqual(
            result["assessment"]["questions"][0]["metadata"]["image_url"],
            f"/api/books/{'a' * 32}/pages/1/images/0",
        )
        self.assertEqual(len(result["assessment"]["questions"]), 2)

    def test_teacher_answer_suggestions_require_review_and_preserve_question_ids(self):
        model = FakeLocalModel([{
            "answers": [
                {"id": 31, "answer": "A", "explanation": "A is the matching option."},
                {"id": 32, "answer": "photosynthesis", "explanation": "It is the process described."},
            ],
        }])
        model.status = lambda: {"available": True}
        questions = [
            {"id": 31, "prompt": "Choose the correct option.", "questionType": "choice", "options": ["A", "B"]},
            {"id": 32, "prompt": "Name the process.", "questionType": "open", "options": []},
        ]
        with patch.object(ai_main, "generative_model_service", model):
            result = ai_main.generate_assessment_answers({"questions": questions})
        self.assertTrue(result["reviewRequired"])
        self.assertEqual([answer["id"] for answer in result["answers"]], [31, 32])
        self.assertEqual(result["answers"][1]["answer"], ["photosynthesis"])
        self.assertEqual(model.calls[0][1]["questions"][0]["prompt"], questions[0]["prompt"])

    def test_teacher_answer_suggestions_reject_answers_outside_choice_options(self):
        model = FakeLocalModel([{
            "answers": [{"id": 31, "answer": "C", "explanation": "Unsupported option."}],
        }])
        model.status = lambda: {"available": True}
        with patch.object(ai_main, "generative_model_service", model):
            with self.assertRaises(ai_main.HTTPException) as error:
                ai_main.generate_assessment_answers({
                    "questions": [{"id": 31, "prompt": "Choose.", "questionType": "choice", "options": ["A", "B"]}],
                })
        self.assertEqual(error.exception.status_code, 502)

    def test_assessment_request_allows_topics_outside_curriculum_map(self):
        class FakeAssessment:
            def model_dump(self):
                return {"total_questions": 3, "questions": []}

        with patch.object(ai_main, "assessment_context", return_value=[]), \
                patch.object(ai_main.assessment_service, "generate_assessment", return_value=FakeAssessment()):
            result = ai_main.generate_from_teacher_request({
                "request": "Give me 3 questions about astronomy for P5."
            })

        self.assertEqual(result["request"]["total_requested"], 3)
        self.assertEqual(result["request"]["topic"], "astronomy")

    def test_assessment_generation_uses_configured_huggingface_provider(self):
        model = HuggingFaceModelService(token="test-token")
        generated = {
            "questions": [{
                "type": "multiple_choice",
                "prompt": "What is 2 + 2?",
                "options": ["4", "5"],
                "answer": 0,
                "points": 1,
                "metadata": {},
            }],
        }
        with patch.object(model, "generate_json", return_value=generated):
            result = AssessmentService(model).generate_assessment({
                "subject_name": "Mathematics",
                "unit": "Unit 1",
                "topic": "Addition",
                "class_name": "P1",
                "question_types": ["multiple_choice"],
                "counts": {"multiple_choice": 1},
                "book_context": [],
            })

        self.assertEqual(result.generation_provider, "huggingface")
        self.assertEqual(result.questions[0].metadata["generated_by"], "huggingface")

    def test_open_question_with_ai_rubric_is_not_automatically_marked_wrong(self):
        result = GradingService().grade_assessment(
            {
                "questions": [{
                    "id": "open-1",
                    "type": "open_question",
                    "prompt": "Explain your answer.",
                    "answer": "A sample reference answer.",
                    "points": 5,
                    "metadata": {"rubric": ["accuracy", "reasoning"]},
                }],
            },
            [{"question_id": "open-1", "answer": "A reasonable student response."}],
        )

        self.assertEqual(result["questions"][0]["status"], "teacher_review")
        self.assertEqual(result["questions"][0]["earned"], 0)

    def test_local_model_generates_validated_assessment_and_marks_review_required(self):
        model = FakeLocalModel([{
            "questions": [{
                "type": "multiple_choice",
                "prompt": "Which number is even?",
                "options": ["3", "4", "5"],
                "answer": 1,
                "points": 1,
                "metadata": {"rubric": ["Select the even number."], "source": "unverified", "subject": "Other"},
            }],
        }])
        service = object.__new__(AssessmentService)
        service.model_service = model
        template = QuestionModel(
            id="multiple_choice-1",
            type="multiple_choice",
            prompt="Template question",
            options=["one", "two"],
            answer=0,
            points=1,
            difficulty="easy",
            metadata={
                "subject": "Mathematics",
                "source": "teacher_review",
                "image_url": "/api/books/" + "a" * 32 + "/pages/12/images/0",
                "image_alt": "Family diagram from page 12",
                "image_page": 12,
            },
        )

        generated = service._generate_with_local_model([template], {
            "subject_name": "Mathematics",
            "output_language": "English",
            "book_context": [
                {"title": "Verified", "text": "Approved content", "verified": True},
                {"title": "Unverified", "text": "Unapproved content", "verified": False},
            ],
        })

        self.assertEqual(generated[0].prompt, "Which number is even?")
        self.assertEqual(generated[0].answer, 1)
        self.assertEqual(generated[0].metadata["source"], "teacher_review")
        self.assertEqual(generated[0].metadata["subject"], "Mathematics")
        self.assertEqual(generated[0].metadata["image_page"], 12)
        self.assertIn("/pages/12/images/0", generated[0].metadata["image_url"])
        self.assertTrue(generated[0].metadata["needs_teacher_review"])
        self.assertEqual(generated[0].metadata["generated_by"], "local_model")
        supplied_data = model.calls[0][1]
        self.assertEqual([item["title"] for item in supplied_data["approved_sources"]], ["Verified"])

    def test_local_model_rejects_invalid_generated_answer(self):
        service = object.__new__(AssessmentService)
        with self.assertRaisesRegex(RuntimeError, "invalid multiple-choice"):
            service._validate_generated_answer(
                "multiple_choice",
                ["Duplicate", " duplicate "],
                0,
                {},
            )

    def test_rearrangement_generation_repairs_mismatched_word_options(self):
        options, answer = AssessmentService._normalize_rearrangement(
            ["I am", "My name is", "wrong words"],
            ["My name is", "Amina."],
        )

        self.assertEqual(answer, ["My", "name", "is", "Amina."])
        self.assertCountEqual(options, answer)
        self.assertNotEqual(options, answer)
        AssessmentService._validate_generated_answer("rearrange", options, answer, {})

    def test_drag_and_drop_generation_removes_unassigned_items(self):
        options, answer, metadata = AssessmentService._normalize_drag_and_drop(
            ["inside", "outside", "uncategorized"],
            {"Inside": ["inside"], "Outside": ["outside"]},
            {
                "items": ["inside", "outside", "uncategorized"],
                "groups": ["Inside", "Outside"],
            },
        )

        self.assertEqual(options, ["inside", "outside"])
        self.assertEqual(metadata["items"], ["inside", "outside"])
        self.assertEqual(answer, {"inside": "Inside", "outside": "Outside"})
        AssessmentService._validate_generated_answer("drag_and_drop", options, answer, metadata)

    def test_generated_assessments_use_only_verified_sources(self):
        sources = [
            {"title": "Unverified", "text": "Unit 1: What is the unreviewed answer?", "verified": False},
            {"title": "Verified", "text": "Unit 1: What is the reviewed answer?", "verified": True},
        ]

        questions = AssessmentService._evaluate_book(sources, "English", "Unit 1", "P1")

        self.assertEqual(len(questions), 1)
        self.assertEqual(questions[0]["metadata"]["book_title"], "Verified")

    def test_table_of_contents_entries_are_not_used_as_assessment_questions(self):
        contents = {
            "verified": True,
            "text": "\n".join(
                f"UNIT {index}: SCHOOL TOPIC {'.' * 40} {index * 10}"
                for index in range(1, 10)
            ),
            "page": 7,
        }
        exercise = {
            "verified": True,
            "text": "1. What is the relationship between Jabo and Ganza?",
            "page": 15,
            "source_book_id": "a" * 32,
            "image_refs": ["page-15-image.jpg"],
            "title": "SRE P1.pdf - page 15",
        }

        sources = AssessmentService._evaluate_book(
            [contents, exercise],
            "Social Studies and Religious Education",
            "",
            "P1",
        )

        self.assertEqual([source["metadata"]["page"] for source in sources], [15])
        self.assertNotIn("UNIT 1", sources[0]["prompt"])

    def test_question_uses_matching_verified_book_illustration(self):
        question = QuestionModel(
            type="open_question",
            prompt="Describe how the family keeps the home clean.",
            answer=None,
            metadata={"source_book_id": "a" * 32, "page": 12},
        )
        documents = [
            {
                "source_book_id": "b" * 32,
                "source_file": "SRE P1.pdf",
                "page": 11,
                "title": "Home environment",
                "text": "The family keeps the home clean and safe in the house.",
                "image_refs": ["page-12-image-1.jpg"],
                "verified": True,
            },
            {
                "source_book_id": "a" * 32,
                "source_file": "SRE P1.pdf",
                "page": 12,
                "title": "Family relationships",
                "text": "Family relationship diagram.",
                "image_refs": ["page-12-image-1.jpg", "page-12-image-2.jpg"],
                "verified": True,
            },
            {
                "source_book_id": "c" * 32,
                "page": 20,
                "text": "Family cleaning at home.",
                "image_refs": ["unverified.jpg"],
                "verified": False,
            },
        ]
        with TemporaryDirectory() as directory:
            image_directory = Path(directory) / ("a" * 32)
            image_directory.mkdir()
            (image_directory / "page-12-image-1.jpg").write_bytes(b"image")
            with patch("app.services.assessment_service.BOOKS_DIR", Path(directory)):
                selected = AssessmentService._select_book_illustration(question, documents)
                self.assertEqual(selected["image_url"], f"/api/books/{'a' * 32}/pages/12/images/0")
                (image_directory / "page-12-image-1.jpg").unlink()
                self.assertEqual(AssessmentService._select_book_illustration(question, documents), {})

        self.assertEqual(selected["image_page"], 12)

    def test_unrelated_question_does_not_get_a_book_illustration(self):
        question = QuestionModel(
            type="open_question",
            prompt="Explain how rainfall affects the harvest.",
            answer=None,
            metadata={},
        )

        selected = AssessmentService._select_book_illustration(question, [{
            "source_book_id": "a" * 32,
            "page": 12,
            "text": "A family tree with parents and children.",
            "image_refs": ["page-12-image.jpg"],
            "verified": True,
        }])

        self.assertEqual(selected, {})

    def test_teacher_training_preserves_the_book_image_reference(self):
        with TemporaryDirectory() as directory:
            service = object.__new__(AssessmentService)
            service.trained = []
            service.trained_path = Path(directory) / "trained_questions.json"
            image_url = f"/api/books/{'a' * 32}/pages/12/images/0"

            result = service.train([{
                "type": "multiple_choice",
                "prompt": "Which picture shows a family?",
                "options": ["A family", "A classroom"],
                "answer": 0,
                "metadata": {
                    "subject": "Social Studies and Religious Education",
                    "class_name": "P1",
                    "unit": "Family",
                    "image_url": image_url,
                    "image_page": 12,
                },
            }])

            self.assertEqual(result["added"], 1)
            self.assertEqual(service.trained[0]["metadata"]["image_url"], image_url)

    def test_local_model_generates_large_assessments_in_small_batches(self):
        def generated_question(index):
            return {
                "type": "multiple_choice",
                "prompt": f"Question {index}?",
                "options": ["A", "B", "C"],
                "answer": 0,
                "points": 1,
                "metadata": {},
            }

        model = FakeLocalModel([
            {"questions": [generated_question(index) for index in range(1, 6)]},
            {"questions": [generated_question(6)]},
        ])
        service = object.__new__(AssessmentService)
        service.model_service = model
        templates = [
            QuestionModel(
                type="multiple_choice",
                prompt=f"Example {index}?",
                options=["A", "B"],
                answer=0,
                points=1,
                difficulty="easy",
            )
            for index in range(6)
        ]

        generated = service._generate_with_local_model(templates, {"output_language": "English"})

        self.assertEqual(len(generated), 6)
        self.assertEqual([question.id for question in generated], [f"multiple_choice-{index}" for index in range(1, 7)])
        self.assertEqual(len(model.calls), 2)
        self.assertEqual(len(model.calls[0][1]["question_specs"]), 5)

    def test_knowledge_search_can_restrict_to_verified_documents(self):
        with TemporaryDirectory() as directory:
            knowledge = KnowledgeService(Path(directory))
            knowledge.ingest([
                {"id": "draft", "title": "Fractions draft", "text": "Fractions are parts.", "verified": False},
                {"id": "approved", "title": "Fractions lesson", "text": "Fractions are equal parts.", "verified": True},
            ])

            results = knowledge.search("fractions", verified_only=True)

        self.assertEqual([item["id"] for item in results], ["approved"])

    def test_knowledge_search_ignores_small_talk_words(self):
        with TemporaryDirectory() as directory:
            knowledge = KnowledgeService(Path(directory))
            knowledge.ingest([{
                "id": "greetings",
                "title": "English greetings",
                "text": "Hello, how are you? See you later.",
                "verified": True,
            }])

            results = knowledge.search("yes hello")

        self.assertEqual(results, [])

    def test_knowledge_search_matches_level_class_aliases(self):
        with TemporaryDirectory() as directory:
            knowledge = KnowledgeService(Path(directory))
            knowledge.ingest([{
                "id": "p3-science",
                "subject": "Science",
                "class_name": "P3",
                "title": "Plants",
                "text": "Parts of a banana plant",
                "verified": True,
            }], "book")

            results = knowledge.search("banana plant", "Science", class_name="Level 3", verified_only=True)

        self.assertEqual([item["id"] for item in results], ["p3-science"])

    def test_open_ended_grading_uses_the_local_model(self):
        self.model.responses.append({"score": 3, "feedback": "Good explanation with one missing detail."})
        grader = LocalAIGrader(self.model)

        score, feedback = grader.grade_open_ended(
            {"prompt": "Explain evaporation.", "points": 4, "rubric": {"criteria": []}},
            "Water changes into vapor.",
        )

        self.assertEqual(score, 3)
        self.assertEqual(feedback, "Good explanation with one missing detail.")
        self.assertEqual(self.model.calls[0][1]["student_answer"], "Water changes into vapor.")

    def test_attendance_rules_flag_absence_rate_without_calling_model(self):
        result = self.service.attendance_risks([
            {"observed_days": 10, "absent_days": 2, "behavior_incidents": 0},
            {"observed_days": 10, "absent_days": 4, "behavior_incidents": 0},
            {"observed_days": 10, "absent_days": 8, "behavior_incidents": 5},
            {"observed_days": 4, "absent_days": 4, "behavior_incidents": 0},
        ])

        self.assertEqual([risk["student_ref"] for risk in result], ["student_1", "student_2", "student_3"])
        self.assertEqual([risk["risk_level"] for risk in result], ["watch", "high", "high"])
        self.assertEqual(result[0]["absence_rate"], 0.2)
        self.assertEqual(result[0]["confidence"], "medium")
        self.assertIn("igipimo cy'ubwitabire gusa", result[0]["reason_rw"])
        self.assertEqual(self.model.calls, [])

    def test_empty_attendance_does_not_call_model(self):
        self.assertEqual(self.service.attendance_risks([]), [])
        self.assertEqual(self.model.calls, [])

    def test_cashflow_uses_local_three_month_average_without_model(self):
        result = self.service.cashflow_forecast([
            {"month": "2026-01", "income": 100, "expenses": 50, "has_data": True},
            {"month": "2026-02", "income": 90, "expenses": 70, "has_data": True},
            {"month": "2026-03", "income": 80, "expenses": 75, "has_data": True},
            {"month": "2026-04", "income": 1000, "expenses": 900, "has_data": False},
        ], periods=2)

        self.assertTrue(result["available"])
        self.assertEqual(result["method"], "local rule-based three-month moving average")
        self.assertEqual(result["months_of_history"], 3)
        self.assertEqual([item["month"] for item in result["forecasts"]], ["2026-05", "2026-06"])
        self.assertEqual(result["forecasts"][0]["income"], 90)
        self.assertEqual(result["forecasts"][0]["expenses"], 65)
        self.assertEqual(result["forecasts"][0]["shortfall_risk"], "low")
        self.assertEqual(result["forecasts"][0]["net"], 25)
        self.assertEqual(self.model.calls, [])

    def test_cashflow_requires_three_months_with_recorded_data(self):
        result = self.service.cashflow_forecast([
            {"month": "2026-01", "income": 0, "expenses": 0, "has_data": False},
            {"month": "2026-02", "income": 100, "expenses": 50, "has_data": True},
            {"month": "2026-03", "income": 0, "expenses": 0, "has_data": False},
        ])

        self.assertFalse(result["available"])
        self.assertEqual(result["forecasts"], [])
        self.assertEqual(result["months_of_history"], 1)
        self.assertEqual(self.model.calls, [])

    def test_math_explanation_comes_from_model_for_full_attempt_questions(self):
        self.model.responses.append({
            "questions": [{
                "question_ref": "question_1",
                "correct": False,
                "mistake_rw": "Igisubizo ntigihuye n'ibiteganyijwe.",
                "explanation_rw": "Ongera urebe uko wongereye imibare.",
                "correct_method_rw": "Tangira uhuza imibare iri ku mwanya umwe.",
                "practice_question_rw": "12 + 8 = ?",
                "confidence": "medium",
            }],
        })

        result = self.service.analyze_math_attempt([{
            "question_ref": "question_1",
            "question": "2 + 2",
            "student_answer": "5",
            "correct_answer": "4",
            "student_work": "",
        }])

        self.assertFalse(result[0]["correct"])
        self.assertEqual(result[0]["explanation"], "Ongera urebe uko wongereye imibare.")
        self.assertEqual(result[0]["provider"], "local")

    def test_math_analysis_rejects_incomplete_model_response(self):
        self.model.responses.append({"questions": []})
        with self.assertRaisesRegex(RuntimeError, "every answered"):
            self.service.analyze_math_attempt([{
                "question_ref": "question_1",
                "question": "2 + 2",
                "student_answer": "5",
                "correct_answer": "4",
                "student_work": "",
            }])


if __name__ == "__main__":
    unittest.main()
