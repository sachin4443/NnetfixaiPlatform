"""PaddleOCR HTTP service for the NETFIX n8n gateway.

Receives the base64 PDF that NETFIX dispatches to `/webhook/bank-upload`,
renders every page to an image, runs PaddleOCR over it, and returns the text in
reading order. n8n then parses that text into statement lines and posts them
back to `/api/n8n/callback`.

The service is internal: docker-compose does not publish its port, and every
request must carry `X-OCR-Key`.
"""

from __future__ import annotations

import base64
import binascii
import io
import os
from contextlib import asynccontextmanager

import numpy as np
import pypdfium2 as pdfium
from fastapi import FastAPI, Header, HTTPException
from PIL import Image
from pydantic import BaseModel, Field

API_KEY = os.environ.get("OCR_API_KEY", "")
LANG = os.environ.get("OCR_LANG", "en")
MAX_BYTES = int(os.environ.get("OCR_MAX_BYTES", str(25 * 1024 * 1024)))
MAX_PAGES = int(os.environ.get("OCR_MAX_PAGES", "40"))
# 2.8 x 72dpi ~= 200dpi. Bank statement digits need this much to separate
# reliably; going higher mostly adds latency.
RENDER_SCALE = float(os.environ.get("OCR_RENDER_SCALE", "2.8"))
MIN_SCORE = float(os.environ.get("OCR_MIN_SCORE", "0.5"))

_engine = None


def engine():
    """Build the PaddleOCR pipeline once, at boot, so the first job is fast."""
    global _engine
    if _engine is None:
        from paddleocr import PaddleOCR

        _engine = PaddleOCR(
            lang=LANG,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=True,
        )
    return _engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    engine()
    yield


app = FastAPI(title="NETFIX PaddleOCR", version="1.0.0", lifespan=lifespan)


class OcrRequest(BaseModel):
    fileBase64: str = Field(min_length=1)


def _field(result, name: str, default):
    """PaddleOCR 3.x results are dict-like; older builds are objects."""
    try:
        value = result[name]
    except Exception:
        value = getattr(result, name, default)
    return default if value is None else value


def _render_pages(raw: bytes) -> list[np.ndarray]:
    """Return one BGR uint8 array per page, the format PaddleOCR expects."""
    if raw[:5] == b"%PDF-":
        document = pdfium.PdfDocument(raw)
        try:
            pages = []
            for index in range(min(len(document), MAX_PAGES)):
                bitmap = document[index].render(scale=RENDER_SCALE)
                rgb = np.asarray(bitmap.to_pil().convert("RGB"))
                pages.append(rgb[:, :, ::-1].copy())
            return pages
        finally:
            document.close()

    image = Image.open(io.BytesIO(raw)).convert("RGB")
    return [np.asarray(image)[:, :, ::-1].copy()]


def _blocks(result) -> list[dict]:
    """Flatten one PaddleOCR page result into positioned text fragments."""
    texts = _field(result, "rec_texts", []) or []
    scores = _field(result, "rec_scores", []) or []
    polys = _field(result, "rec_polys", None) or _field(result, "dt_polys", []) or []

    blocks = []
    for index, text in enumerate(texts):
        text = str(text).strip()
        if not text:
            continue
        score = float(scores[index]) if index < len(scores) else 1.0
        if score < MIN_SCORE:
            continue
        if index >= len(polys) or polys[index] is None or len(polys[index]) < 4:
            continue
        xs = [float(point[0]) for point in polys[index]]
        ys = [float(point[1]) for point in polys[index]]
        blocks.append(
            {
                "text": text,
                "score": round(score, 4),
                "x": min(xs),
                "y": (min(ys) + max(ys)) / 2.0,
                "h": max(ys) - min(ys),
            }
        )
    return blocks


def _lines(blocks: list[dict]) -> list[str]:
    """Regroup OCR fragments into reading-order lines.

    PaddleOCR detects each text box separately, so one statement row arrives as
    three or four fragments (date, narration, debit, credit). Grouping by
    vertical centre and sorting left-to-right rebuilds the row, which is what
    the n8n parser regex expects.
    """
    if not blocks:
        return []

    rows: list[list[dict]] = []
    for block in sorted(blocks, key=lambda b: (b["y"], b["x"])):
        for row in rows:
            if abs(row[0]["y"] - block["y"]) <= max(12.0, block["h"] * 0.6):
                row.append(block)
                break
        else:
            rows.append([block])

    lines = []
    for row in rows:
        row.sort(key=lambda b: b["x"])
        text = " ".join(block["text"] for block in row).strip()
        if text:
            lines.append(text)
    return lines


@app.get("/healthz")
def healthz():
    return {"ok": True, "engine": "paddleocr", "lang": LANG, "ready": _engine is not None}


@app.post("/ocr")
def ocr(payload: OcrRequest, x_ocr_key: str = Header(default="")):
    if API_KEY and x_ocr_key != API_KEY:
        raise HTTPException(status_code=403, detail="Invalid or missing X-OCR-Key.")

    try:
        raw = base64.b64decode(payload.fileBase64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="fileBase64 is not valid base64.")
    if not raw:
        raise HTTPException(status_code=400, detail="fileBase64 decoded to zero bytes.")
    if len(raw) > MAX_BYTES:
        raise HTTPException(status_code=413, detail=f"Document exceeds {MAX_BYTES} bytes.")

    try:
        images = _render_pages(raw)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not render the document: {exc}")
    if not images:
        raise HTTPException(status_code=422, detail="The document has no renderable page.")

    pages = []
    all_lines: list[str] = []
    for number, image in enumerate(images, start=1):
        blocks = []
        for result in engine().predict(image) or []:
            blocks.extend(_blocks(result))
        page_lines = _lines(blocks)
        all_lines.extend(page_lines)
        pages.append(
            {
                "page": number,
                "lines": page_lines,
                "text": "\n".join(page_lines),
                "blocks": blocks,
            }
        )

    return {
        "ok": True,
        "lang": LANG,
        "pageCount": len(pages),
        "pages": pages,
        "text": "\n".join(all_lines),
    }
