from __future__ import annotations

import json
import mimetypes
import os
import re
import tempfile
import zipfile
from pathlib import Path
from typing import Any, Dict, List
from uuid import uuid4

from pypdf import PdfReader


class BookService:
    """Archives books and creates page-level knowledge records for retrieval."""

    def __init__(self, data_dir: Path, knowledge_service):
        self.data_dir = data_dir
        self.books_dir = data_dir / "books"
        self.index_path = data_dir / "books_index.json"
        self.knowledge_service = knowledge_service
        self.books_dir.mkdir(parents=True, exist_ok=True)

    def ingest_file(self, filename: str, content: bytes, subject: str, topic: str, class_name: str, verified: bool) -> Dict[str, Any]:
        extension = Path(filename).suffix.lower()
        if extension not in {".doc", ".pdf", ".txt", ".md", ".docx"}:
            raise ValueError("Supported book formats are DOC, DOCX, PDF, TXT, and MD.")
        book_id = uuid4().hex
        safe_name = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(filename).name)
        book_path = self.books_dir / f"{book_id}_{safe_name}"
        book_path.write_bytes(content)
        pages = self._extract_pages(extension, content, book_id)
        if not pages:
            raise ValueError("No readable text was found in this book.")

        documents = []
        for page_number, page in enumerate(pages, 1):
            text = page["text"].strip()
            if not text:
                continue
            documents.append({
                "id": f"{book_id}-page-{page_number}",
                "subject": subject,
                "topic": topic,
                "class_name": class_name,
                "title": f"{filename} - page {page_number}",
                "text": text,
                "source_type": "book",
                "source_book_id": book_id,
                "source_file": filename,
                "page": page_number,
                "has_images": page.get("has_images", False),
                "image_refs": page.get("image_refs", []),
                "verified": verified,
            })
        self.knowledge_service.ingest(documents, "book")
        index = self._load_index()
        record = {"id": book_id, "filename": filename, "stored_file": str(book_path), "subject": subject, "topic": topic, "class_name": class_name, "pages": len(pages), "indexed_pages": len(documents), "has_images": any(page.get("has_images") for page in pages), "verified": verified}
        index.append(record)
        self.index_path.write_text(json.dumps(index, indent=2, ensure_ascii=True), encoding="utf-8")
        return record

    def list_books(self) -> List[Dict[str, Any]]:
        return self._load_index()

    def ingest_image(
        self,
        filename: str,
        content: bytes,
        subject: str,
        topic: str,
        class_name: str,
        description: str,
    ) -> Dict[str, Any]:
        book_id = uuid4().hex
        image_dir = self.books_dir / book_id
        image_dir.mkdir(parents=True, exist_ok=False)
        image_name = "uploaded-image.jpg"
        (image_dir / image_name).write_bytes(content)
        document = {
            "id": f"{book_id}-page-1",
            "subject": subject,
            "topic": topic,
            "class_name": class_name,
            "title": f"Teacher image: {Path(filename).name}",
            "text": description[:2000],
            "source_type": "teacher_image",
            "source_book_id": book_id,
            "source_file": Path(filename).name,
            "page": 1,
            "has_images": True,
            "image_refs": [image_name],
            "verified": False,
        }
        self.knowledge_service.ingest([document], "teacher_image")
        index = self._load_index()
        record = {
            "id": book_id,
            "filename": Path(filename).name,
            "stored_file": str(image_dir / image_name),
            "subject": subject,
            "topic": topic,
            "class_name": class_name,
            "pages": 1,
            "indexed_pages": 1,
            "has_images": True,
            "verified": False,
        }
        index.append(record)
        self.index_path.write_text(json.dumps(index, indent=2, ensure_ascii=True), encoding="utf-8")
        return document

    def page_image(self, book_id: str, page_number: int, image_number: int) -> tuple[Path, str] | None:
        if not re.fullmatch(r"[a-f0-9]{32}", book_id) or page_number < 1 or image_number < 0:
            return None
        document = next((
            item for item in self.knowledge_service.documents
            if item.get("source_book_id") == book_id
            and item.get("page") == page_number
            and (item.get("verified") is True or item.get("source_type") == "teacher_image")
        ), None)
        if not document:
            return None
        image_refs = document.get("image_refs")
        if not isinstance(image_refs, list) or image_number >= len(image_refs):
            return None
        book_image_dir = (self.books_dir / book_id).resolve()
        image_name = Path(str(image_refs[image_number])).name
        image_path = (book_image_dir / image_name).resolve()
        if not image_path.is_relative_to(book_image_dir) or not image_path.is_file():
            return None
        media_type = mimetypes.guess_type(image_path.name)[0]
        if not media_type or not media_type.startswith("image/") or media_type == "image/svg+xml":
            return None
        return image_path, media_type

    def _load_index(self) -> List[Dict[str, Any]]:
        if not self.index_path.exists():
            return []
        try:
            value = json.loads(self.index_path.read_text(encoding="utf-8"))
            return value if isinstance(value, list) else []
        except (OSError, json.JSONDecodeError):
            return []

    @staticmethod
    def _extract_pages(extension: str, content: bytes, book_id: str) -> List[Dict[str, Any]]:
        if extension == ".doc":
            temporary_path = None
            word = None
            document = None
            try:
                import win32com.client
                with tempfile.NamedTemporaryFile(suffix=".doc", delete=False) as temporary_file:
                    temporary_file.write(content)
                    temporary_path = temporary_file.name
                word = win32com.client.Dispatch("Word.Application")
                word.Visible = False
                document = word.Documents.Open(os.path.abspath(temporary_path), ReadOnly=True)
                text = "\n".join(paragraph.Range.Text for paragraph in document.Paragraphs)
                return [{"text": text, "has_images": False, "image_refs": []}]
            except ImportError as error:
                raise ValueError("Legacy DOC files require Microsoft Word and pywin32. Save the file as DOCX if Word is unavailable.") from error
            except Exception as error:
                raise ValueError("Legacy DOC extraction failed. Make sure Microsoft Word is installed, closed, and pywin32 is installed; otherwise save the file as DOCX.") from error
            finally:
                if document is not None:
                    document.Close(False)
                if word is not None:
                    word.Quit()
                if temporary_path:
                    try:
                        os.unlink(temporary_path)
                    except OSError:
                        pass
        if extension == ".pdf":
            reader = PdfReader(__import__("io").BytesIO(content))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception as error:
                    raise ValueError("This PDF is password-protected and cannot be read without its password.") from error
            pages = []
            image_dir = Path(__file__).resolve().parents[2] / "data" / "books" / book_id
            image_dir.mkdir(parents=True, exist_ok=True)
            for page_number, page in enumerate(reader.pages, 1):
                image_refs = []
                try:
                    images = getattr(page, "images", [])
                    for image_number, image in enumerate(images, 1):
                        image_name = re.sub(r"[^A-Za-z0-9._-]+", "_", str(getattr(image, "name", f"image-{image_number}.bin")))
                        image_path = image_dir / f"page-{page_number}-image-{image_number}-{image_name}"
                        image_path.write_bytes(image.data)
                        image_refs.append(image_path.name)
                except Exception:
                    image_refs = []
                try:
                    text = page.extract_text() or ""
                except Exception:
                    text = ""
                pages.append({"text": text, "has_images": bool(image_refs), "image_refs": image_refs})
            return pages
        if extension == ".docx":
            try:
                from docx import Document
                import io
                document = Document(io.BytesIO(content))
                paragraphs = [paragraph.text for paragraph in document.paragraphs if paragraph.text.strip()]
                table_rows = [" | ".join(cell.text.strip() for cell in row.cells) for table in document.tables for row in table.rows if any(cell.text.strip() for cell in row.cells)]
                text = "\n".join(paragraphs + table_rows)
                return [{"text": text, "has_images": bool(document.inline_shapes), "image_refs": []}]
            except ImportError:
                pass
            with zipfile.ZipFile(__import__("io").BytesIO(content)) as archive:
                xml = archive.read("word/document.xml").decode("utf-8", errors="ignore")
                image_dir = Path(__file__).resolve().parents[2] / "data" / "books" / book_id
                image_dir.mkdir(parents=True, exist_ok=True)
                image_refs = []
                for name in archive.namelist():
                    if name.startswith("word/media/") and not name.endswith("/"):
                        image_path = image_dir / Path(name).name
                        image_path.write_bytes(archive.read(name))
                        image_refs.append(image_path.name)
            text = re.sub(r"</w:p>", "\n", xml)
            text = re.sub(r"<[^>]+>", "", text)
            return [{"text": text, "has_images": bool(image_refs), "image_refs": image_refs}]
        return [{"text": content.decode("utf-8", errors="ignore"), "has_images": False}]
