# FKAMS AI Engine

This folder contains a Python-based AI assessment and analytics engine for the FKAMS school system.

## Goals

- Generate assessment questions automatically from subject content and uploaded materials
- Generate questions at `easy`, `medium`, or `strong` difficulty from curriculum outcomes
- Support multiple question types: multiple choice, matching, fill-in-the-gap, drag-and-drop, reorder, and open question
- Score responses and produce analytics per student
- Identify students needing support
- Generate student reports and finance-related insights
- Work as a separate AI service connected to the main FKAMS system

## Structure

- `app/` - FastAPI application
- `data/` - sample datasets and contextual school data
- `data/curriculum_dataset.json` - initial curriculum-grounded question bank and learning outcomes
- `data/advanced_question_bank.json` - type-specific questions by subject, topic, and difficulty
- `data/knowledge_base.json` - approved imported reference material (created after ingestion)
- `data/offline_conversation_knowledge.json` - locally authored facts and guidance for provider-free replies
- `data/books/` - archived uploaded books (kept out of Git)
- `data/books_index.json` - uploaded-book metadata and page counts
- `requirements.txt` - Python dependencies

## Quick start (Windows)

Use these commands in Command Prompt or PowerShell:

```cmd
cd /d "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
python -m venv .venv
.venv\Scripts\python.exe -m pip install --upgrade pip
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

Before starting Uvicorn, check `http://127.0.0.1:8001/health`. If it responds, the AI Engine is already running; do not start a second copy. Keep the existing server terminal open while using the frontend or uploading books.

On Windows, double-click `start_ai_engine.cmd` to start the service using the existing `.venv`. It checks that `/health` reports offline conversation support before reusing a running service, and waits for a newly started service to become ready. If an older service is still responding on port `8001`, stop only that confirmed stale AI Engine process and run the script again. It does not install packages or download models.

If you are using PowerShell, the activation line can also be:

```powershell
cd "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

Calling the virtual environment's `python.exe` directly ensures Uvicorn and dependencies such as `pypdf` are loaded from `.venv`, even when PowerShell activation is disabled or another Python installation is first on `PATH`.

### Fix: `ModuleNotFoundError: No module named 'pypdf'`

This error usually means Uvicorn was launched by a different Python installation than the one containing the AI Engine dependencies. From the `AI Engine` folder, install the dependencies into `.venv` and run Uvicorn with that same interpreter:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

### Fix: `WinError 10013` when starting Uvicorn

This usually means another process already owns port `8001`, or Windows has reserved that port. First check whether the AI Engine is already working:

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health -TimeoutSec 5
```

If this returns the health status, leave the current server running and do not start another copy. If it does not respond, identify the listener before stopping anything:

```powershell
Get-NetTCPConnection -LocalPort 8001 -State Listen |
  Select-Object LocalAddress, LocalPort, OwningProcess
```

Stop only a confirmed stale AI Engine process, using its actual PID (or press `CTRL+C` in the terminal where it is running):

```powershell
Stop-Process -Id <PID>
```

Then start one development server from the `AI Engine` directory:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

Use `--host 0.0.0.0` only when other devices need to access the service over the network; changing the host does not allow a second server to reuse an occupied port.

## Fix: old virtual environment points to Python 3.14

If you replaced Python 3.14 with Python 3.12 and see an error mentioning:

```text
did not find executable at ...Python314\python.exe
```

the existing `.venv` was created with Python 3.14. Delete that environment and recreate it with Python 3.12.

Run these commands in Command Prompt:

```cmd
cd /d "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
deactivate
rmdir /s /q .venv
py -0p
py -3.12 -m venv .venv
.venv\Scripts\activate
python --version
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8001
```

The `python --version` command must show `Python 3.12.x` before installing packages.

If `py -3.12` is not recognized, locate the installed Python 3.12 executable first:

```cmd
where python
where py
```

Then create the environment using its full path, for example:

```cmd
"C:\Users\SCOVIA\AppData\Local\Programs\Python\Python312\python.exe" -m venv .venv
```

After installing Python, reopen Command Prompt so the updated PATH is loaded.

## Generative AI and predictive analytics

Generative features can use Hugging Face Inference Providers or fall back to a model served by local Ollama. Hugging Face is optional; without `HF_TOKEN`, the engine uses Ollama when available and otherwise reports `local_templates`. Install Ollama on the same server as FKAMS and download the configured model if you want local inference:

```powershell
winget install --id Ollama.Ollama --exact
ollama pull qwen2.5:1.5b
```

Ollama serves the model locally at `http://127.0.0.1:11434`. Set `LOCAL_MODEL_URL`, `LOCAL_MODEL_NAME`, and `LOCAL_MODEL_TIMEOUT_SECONDS` in `.env` only if you need to override the defaults.

### Optional Hugging Face generation and image questions

Create a Hugging Face access token with permission to make calls to Inference Providers. Store it only in `AI Engine/.env` (never in frontend variables or source control):

```dotenv
HF_TOKEN=hf_your_new_token_here
HF_TEXT_MODEL=meta-llama/Llama-3.1-8B-Instruct
HF_VISION_MODEL=Qwen/Qwen3-VL-8B-Instruct
HF_TIMEOUT_SECONDS=90
```

Restart the AI Engine after changing `.env`. Greetings, thanks, jokes, preferences, common small talk, selected facts, and everyday life guidance are handled from the source files without calling a provider or training a model. Edit `data/offline_conversation_knowledge.json` to add supported facts and phrases; answers are rule-matched, not generated, so only topics included in that file can be answered this way. When `HF_TOKEN` is configured, the engine uses Hugging Face for generative assessments and Teacher Q&A. If a knowledge question's provider fails, it tries another configured model; if no model is available, it returns relevant approved material or clearly labelled offline guidance instead of a provider error. Assessment generation falls back to its local curriculum templates and identifies them as `local_templates`. When semantic marking is unavailable, exact answers may still be marked automatically, while rubric-based answers are held for teacher review. Image questions require Hugging Face vision; if that provider is unavailable, the assistant asks the user to type the visible question rather than pretending it inspected the image. Attach a JPEG, PNG, or WebP image in Teacher Q&A and ask it to read, explain, or solve the exercise. Uploaded images are validated, resized, and sent to the configured vision model; they are not saved by this endpoint. Hugging Face model access and provider availability depend on the account and model.

Prompts, approved excerpts from uploaded books, and images submitted to Teacher Q&A or image-based assessment generation are sent to Hugging Face when this provider is enabled. Teacher-uploaded assessment images are kept in the AI Engine's local book-image store so the question image remains available when a test is created. Do not include sensitive student details in prompts or images. Attendance, cashflow, student analytics, and their underlying records remain on this server. The frontend displays which provider is active. Hugging Face answers and generated questions require teacher review and are not automatically considered verified.

The AI Learning Assistant is available to students and parents as a Q&A-only experience; its assessment builder, teacher training bank, and staff analytics are not shown to those roles. The caller's role selects a response style: learner-friendly step-by-step tutoring for students, supportive learning guidance for parents, and structured curriculum/assessment assistance for school staff. Role is used for wording, not authorization to view records. The assistant cannot see an individual child's marks, attendance, or fees unless approved context is explicitly provided; do not send those details in a prompt. This role-aware prompt design is not model fine-tuning and cannot guarantee correctness for every possible prompt. New approved books, checked teacher-reviewed questions, and focused evaluations improve grounding; generated answers still need review.

### Teacher review for new answers

Text Q&A uses approved curriculum and teacher-approved school answers first. When no approved source matches, the configured AI answers from general knowledge instead of returning a “no content” response. If providers fail, it tries another configured model, then uses relevant approved or explicitly unverified learned material where available; without either, it returns safe offline guidance rather than a provider error. Safe, non-personal question/answer pairs are stored automatically as **learned** items scoped to that school, without waiting for teacher review. Similar later questions may receive the earlier AI answer as an explicitly unverified hint; approved curriculum always takes priority. Automatically learned answers are never marked approved, are not promoted into curriculum, are not shared across schools, and are capped at the latest 500 per school. Personal/sensitive prompts are excluded from this shared school learning store but remain subject to the private account-memory behavior below. Teachers can still review older pending items using **Review AI answers**. This is school-scoped retrieval, not model-weight fine-tuning; automatically learned AI answers can be wrong.

The Q&A assistant also keeps a private account memory of prompts and answers, including generated assessments and image-question text answers. Explicit statements such as “my name is Pacifique” and volunteered school, grade/class, or location details can be stored as account facts so the same signed-in user can receive personalized examples and ask “what is my name?” later. Relevant conversation context is sent only with that account's subsequent Q&A request; it is kept separate from approved curriculum evidence and is never shared with another account. If Hugging Face is the active provider, relevant memory is sent to Hugging Face together with the new question. The **Forget my AI memory** control deletes that account's saved Q&A history, remembered facts, and current tutoring step. The backend retains at most the latest 500 interactions per account.

For a personalized study request, the assistant asks which subject to start with if none is specified. After the learner selects a subject, it suggests two level-appropriate subtopics and waits for a choice. The tutoring step is retained per account so a short answer such as “1” or “go ahead” continues the right lesson. Lessons use a worked example; practice requests provide questions and invite the learner to answer; “more questions” and “explain more deeply” continue from the current topic. After a lesson, it offers two related next topics. This is conversation-state and retrieval support, not autonomous model training; AI-generated teaching content can still be wrong and should be checked.

Check `http://localhost:8001/health`: `generative_ai.provider` reports the selected provider, `generative_ai.available` reports whether it is configured, `training_data.approved_questions` reports the locally indexed reviewed bank, and `predictive_analytics.available` reports the local analytics engine. If neither a configured Hugging Face token nor an available Ollama model exists, assessment creation explicitly reports `local_templates`; it does not claim those template questions were generated by AI.

The authenticated FKAMS backend sends school-scoped AI requests to this AI Engine:

- Assessment generation uses the selected provider with the requested class, subject, unit, difficulty, reviewed question examples, and verified uploaded sources. Without relevant sources, Hugging Face may use general curriculum knowledge; generated answers are not claimed to be textbook-verified. The engine validates question types and answer shapes. AI-generated questions are marked for teacher review and are not treated as trusted training data automatically.
- “Add to training bank” stores teacher-reviewed questions for local retrieval and future generation examples. This improves the school's reviewed content bank; it does **not** fine-tune or change the Ollama model's weights. Do not add a question until its prompt and answer have been checked.
- Curriculum Q&A uses approved locally indexed excerpts and teacher-approved school answers first. If neither matches, the selected model answers from general knowledge and may save a safe answer for similar questions at the same school. These saved answers remain unverified, are kept separate from curriculum sources, and are not a model fine-tune. Hugging Face prompts and relevant prior AI answers are sent to its provider when selected; Ollama stays local.
- Attendance support uses recorded absences only: fewer than five observed days are skipped, 20% absence triggers a check-in, and 35% triggers prompt support. It does not use behavior records or estimate dropout probability. The thresholds are advisory rules, not a validated prediction.
- Cashflow uses the average income and expenses of the last three months with recorded transactions. At least three such months are required. The flat forecast does not model seasonality, future events, or a bank balance.
- Mathematics analysis sends answered questions from the authorized attempt to the local model. The model explains only evidence in the saved question, answer key, response, and any saved work; it must not invent unseen working steps.

These predictive analytics use explicit statistical/rule-based methods and do not train themselves from student records. A real trained prediction model needs representative, accurately labelled historical examples and evaluation by the school; automatically learning from student records or unreviewed model output is intentionally disabled. All outputs are advisory and should be reviewed by school staff. Local model quality and speed depend on server hardware; generated guidance is not a validated diagnosis or prediction of a student's future.

## Test the API

After the server starts, test it with:

```cmd
curl http://localhost:8001/health
```

Or in PowerShell:

```powershell
Invoke-RestMethod http://localhost:8001/health
```

### Windows CMD without curl

Some older Windows installations do not include `curl`. Use PowerShell commands from a new terminal instead:

```cmd
powershell -Command "Invoke-RestMethod http://localhost:8001/health"
```

To open the interactive API documentation, do not type the URL as a command. Open this address in your web browser:

```text
http://localhost:8001/docs
```

From Command Prompt, you can open it automatically with:

```cmd
start http://localhost:8001/docs
```

To generate a sample assessment from Command Prompt:

```cmd
powershell -Command "$body = @{ subject_name = 'Mathematics'; topic = 'Algebra'; class_name = 'Level 3'; counts = @{ multiple_choice = 6; match = 5; rearrange = 5; fill_in_gap = 5; drag_and_drop = 3; open_question = 5 } } | ConvertTo-Json; Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/assessments/generate -ContentType 'application/json' -Body $body"
```

To print the same assessment as readable JSON:

```cmd
powershell -Command "$body = @{ subject_name = 'Mathematics'; topic = 'Algebra'; class_name = 'Level 3'; counts = @{ multiple_choice = 6; match = 5; rearrange = 5; fill_in_gap = 5; drag_and_drop = 3; open_question = 5 } } | ConvertTo-Json; (Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/assessments/generate -ContentType 'application/json' -Body $body) | ConvertTo-Json -Depth 10"
```

### Test generation and correction together

Keep the Uvicorn terminal running and open a second Command Prompt:

```cmd
cd /d "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
.venv\Scripts\activate
python test_engine.py
```

Expected result:

```text
PASS health: FKAMS AI Engine
PASS generation: 6 questions
PASS grading: 31/31 (100%)
```

The grading request must include both `assessment` (the generated questions and answer keys) and `answers` (the student's responses). Open questions are currently marked correct for this smoke test because their final evaluation will later use teacher/AI review.

If `python test_engine.py` reports that the service did not respond, the Uvicorn server is not running correctly. Stop the server with `CTRL+C`, start it again in the first terminal, wait for `Application startup complete.`, then run the test in a second terminal:

```cmd
python -m uvicorn app.main:app --host 127.0.0.1 --port 8001
```

In the second terminal:

```cmd
python test_engine.py
```

### Difficulty and curriculum training data

The generator accepts:

```json
{
	"subject_name": "Mathematics",
	"topic": "Algebra",
	"difficulty": "strong"
}
```

Supported difficulty values are `easy`, `medium`, and `strong`. The current seed dataset is in `data/curriculum_dataset.json`; add verified curriculum questions there as training/reference data. Each generated question records its source and learning outcome in `metadata`.

### Building a stronger dataset

Use verified curriculum sources only: official syllabi, teacher-approved notes, textbooks that the school is licensed to use, marking schemes, and reviewed past papers. Kaggle datasets can be imported only after checking their licence, subject alignment, accuracy, and duplicate/unsafe content. Kaggle is a source of data, not automatic training truth.

You can import approved documents through the API:

```cmd
powershell -Command "$body = @{ source_type = 'teacher'; documents = @(@{ id = 'algebra-notes-01'; subject = 'Mathematics'; topic = 'Algebra'; title = 'Teacher approved algebra notes'; text = 'Add the verified lesson content here.'; verified = $true }) } | ConvertTo-Json -Depth 10; Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/knowledge/ingest -ContentType 'application/json' -Body $body"
```

### Upload a complete book

The book uploader archives the original PDF/DOCX/TXT/MD file, extracts readable text page by page, and indexes each page with class, subject, topic, source book, and image metadata. This lets retrieval use the relevant pages instead of treating the whole book as one undifferentiated paragraph.
Generated questions search verified pages across all uploaded books, matching the selected subject/class/topic instead of being tied to P1 English. Class names such as `P3`, `Primary 3`, and `Level 3` are treated equivalently for book retrieval. If a topic is outside the curriculum map, the teacher may still request questions; Hugging Face uses general knowledge when available sources do not cover it, and the questions remain unverified until reviewed. Relevant textbook illustrations are attached when available. Image references are stored relative to each book's local image directory so moving the project does not leave machine-specific paths behind. Books uploaded before this change may refer to images that were not copied with the project; re-upload those books to extract their images locally. Questions omit missing illustrations rather than showing broken-image icons, and the UI explains when a saved test references an unavailable image. Table-of-contents pages are excluded from assessment sources, and a source-page illustration is preferred over a loose keyword match. Teachers can also attach a JPEG, PNG, or WebP image to an assessment request: Hugging Face vision describes the visible content, generates the requested number of questions from it, and the uploaded image is kept with the questions so it appears in the generated assessment and saved test. The image is an uploaded source, not an AI-generated picture. When a question is added to a test, its local illustration link is saved with the question, and students see it during the test.

From PowerShell 7:

```cmd
powershell -Command "$form = @{ subject = 'English'; topic = 'Greetings'; class_name = 'P1'; verified = 'true'; file = Get-Item 'C:\path\to\english-p1.pdf' }; Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/books/upload -Form $form | ConvertTo-Json -Depth 10"
```

If your prompt starts with `C:\...>` you are in Command Prompt. In that terminal, use the one-line command above exactly as written. Do not type `Invoke-RestMethod`, `-Method`, or PowerShell backticks as separate CMD commands.

The `-Form` option is not available in the older Windows PowerShell 5.1. For your Windows CMD, use the Python uploader instead. First find the real file path:

```cmd
dir "%USERPROFILE%\Downloads\*.pdf" /s /b
dir "%USERPROFILE%\Desktop\*.pdf" /s /b
```

Then upload using the path returned by `dir`:

```cmd
cd /d "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
.venv\Scripts\activate
python upload_book.py "C:\Users\SCOVIA\Downloads\English-P1.pdf" English Greetings P1
```

Replace the PDF path with the real path. Do not type the path by itself as a command; it must be inside `python upload_book.py "..."`.

### Upload all school books automatically

The folder also includes `upload_school_books.cmd`. Double-click that `.cmd` file; it starts the AI Engine automatically if it is not already running, waits for the health check, uploads the educational books found in Downloads, and trains the question documents. It assigns class and subject metadata, skips unrelated files, and skips filenames already indexed. No repeated CMD commands are required.

The same script also trains the local model from these Kinyarwanda question documents when they are in Downloads: `IBIBAZO BYISUZUMA P1.docx`, `IBIBAZO BYISUZUMA P3.docx`, and `IBIBAZO BYISUZUMA P4.docx`. It also trains Mathematics from `P1 Maths  Model Questions.doc`, `P2 Maths Model Questions.doc`, `P3 Maths Model  Questions.doc 18_04_2018.doc`, and `P5 Maths MODEL QUESTIONS.doc 19_04_2018.doc`, General Studies from the P1-P5 SET model-question documents, and Social Studies from `PRIMARY 4.1 SOCIAL STUDIES MDEL QUESTIONS.docx` and `PRIMARY 5.1 SOCIAL STUDIESMODEL QUESTIONS.docx`. They are stored for their class and `All units`, so approved answers can be reused when generating questions for a selected unit. A document without an answer key is reported as `skipped`, not as a failed upload, because the system will not invent an answer.

You can also run it from Command Prompt:

```cmd
cd /d "C:\Users\SCOVIA\Desktop\FKAMS\AI Engine"
upload_school_books.cmd
```

The script intentionally does not upload legal documents, IDs, CVs, contracts, or unrelated PDFs from Downloads.

List uploaded books:

```cmd
powershell -Command "Invoke-RestMethod http://localhost:8001/api/books | ConvertTo-Json -Depth 10"
```

PowerShell users may run the commands directly. Command Prompt users must prefix them with `powershell -Command` as shown above.

PDF text is indexed automatically. Pages containing images are marked with `has_images`; the configured Qwen model is text-only and cannot interpret diagrams or pictures. Add image descriptions from a teacher-reviewed source; do not treat the text model as having read unseen images.

PDF image extraction requires Pillow. Install all upload dependencies before starting the server:

```cmd
python -m pip install -r requirements.txt
```

Search imported sources before generating or reviewing a question:

```cmd
powershell -Command "Invoke-RestMethod 'http://localhost:8001/api/knowledge/search?q=quadratic%20equations&subject=Mathematics&topic=Algebra' | ConvertTo-Json -Depth 10"
```

### Local AI reference

```cmd
powershell -Command "$body = @{ provider = 'local'; prompt = 'Explain the discriminant in quadratic equations'; subject = 'Mathematics'; topic = 'Algebra' } | ConvertTo-Json; Invoke-RestMethod -Method Post -Uri http://localhost:8001/api/ai/reference -ContentType 'application/json' -Body $body | ConvertTo-Json -Depth 10"
```

The reference endpoint prefers the configured AI provider, falls back to another available local provider, and uses approved source material or safe offline guidance if no model responds.

### Train from a question-and-answer document

In the AI Engine page, enter `Subject`, `Unit`, and `Class`, choose a `.docx`, `.pdf`, `.txt`, or `.md` question document, then click `Evaluate and train document`. The parser accepts formats such as:

```text
Question 1: What is a noun?
A. A naming word
B. An action word
Answer: A

Question 2: Explain a sentence.
Answer: A group of words that expresses a complete idea.
```

The parsed questions and answers are shown in the generated-question panel. DOCX paragraphs and Word table cells are both supported, including answer-key sections such as `Answers: 1. A, 2. C` and `Ibisubizo`. Only questions with a non-empty, valid answer are saved to `data/trained_question_bank.json`; question-only documents are reported as skipped instead of receiving invented answers. Legacy `.doc` files are supported on Windows when Microsoft Word and `pywin32` are installed; extraction failures now return a clear upload error; otherwise save the file as `.docx` first.

The assessment generation endpoint accepts `provider` for compatibility, but only `local` is allowed:

```json
{
	"subject_name": "Mathematics",
	"topic": "Algebra",
	"difficulty": "strong",
	"provider": "local",
	"question_types": ["multiple_choice", "open_question"],
	"counts": {"multiple_choice": 3, "open_question": 2}
}
```

Requests selecting OpenAI or Gemini are rejected so school data cannot be sent off-server. Assessment questions are generated from the approved local curriculum/question bank and should be reviewed by a teacher before use.

The larger type-specific bank is in `data/advanced_question_bank.json`. Add verified questions under this shape:

```json
{
	"Subject": {
		"Topic": {
			"strong": {
				"multiple_choice": [
					{
						"prompt": "A curriculum-verified question",
						"options": ["Option A", "Option B", "Option C", "Option D"],
						"answer": 1,
						"points": 5
					}
				],
				"open_question": [
					{"prompt": "A question requiring reasoning", "answer": null, "points": 8}
				]
			}
		}
	}
}
```

Use verified textbook content, learning outcomes, marking schemes, and teacher-approved answer keys. Do not treat unverified generated questions as training truth. The engine cycles through the bank for repeated requests and records `source`, `difficulty`, and learning outcome metadata for review.

Keep the terminal running Uvicorn open. Its message `Application startup complete.` is a server log, not a command to type into another terminal.
Do not copy the displayed response rows such as `status`, `ok`, or `assessment` back into Command Prompt; they are results, not commands.

## Sample endpoints

- `GET /health`
- `GET /api/assessments/trained?subject=English&class_name=P1&unit=Unit%201`
- `POST /api/assessments/generate`
- `POST /api/assessments/answers` (teacher-reviewed suggested answer keys for saved questions)
- `POST /api/assessments/grade`
- `GET /api/analytics/student-performance`
- `GET /api/analytics/students-needing-support`
- `GET /api/reports/student/{student_id}`

The AI Engine enriches trained questions with `subject`, `class_name`, and `unit` metadata. The frontend uses the trained-question endpoint for local assessments, so selecting `English`, `P1`, and `Unit 1` returns only questions matching those three values and the selected difficulty. Valid curriculum records from `data/dataset/question_generation.jsonl` are added to the local trained bank when the service starts.

## Notes

This is the initial architecture and can be linked to the Node/Express backend through REST calls or database query integration later.
