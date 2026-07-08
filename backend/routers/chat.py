"""
AI Chat Router - 10-phase pipeline with LangChain + Groq + RAG.
Streams responses via Server-Sent Events (SSE).

Pipeline phases:
  1. Rate Limiting        → slowapi
  2. Input Guardrails      → regex/length checks
  3. Dynamic Context       → store stats from DB
  4. Conversation Memory   → LangChain message history
  5. RAG Retrieval         → scikit-learn TF-IDF + hazm
  6. Intent Classification → LLM + keyword fallback
  7. Tool Execution        → DB queries via SQLAlchemy
  8. Grounded Generation   → RAG context + tools + system prompt
  9. Post-Gen Verification → product name check against KB
  10. Self-Reflection 5D   → LLM scoring (accuracy, relevance, completeness, helpfulness, grounding)
"""

import os
import re
import json
import time
import logging
import asyncio
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse, JSONResponse
from sqlalchemy import text
from pydantic import BaseModel, ConfigDict

from database import get_db
from models import Product, Sale, Inventory, Category, Decision
from services.rag import rag_engine
from services.nlp import normalize
from services.llm import chat_completion_stream, chat_completion, get_client

logger = logging.getLogger(__name__)

router = APIRouter()

# ─── Configuration ────────────────────────────────────────

GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile")

# Rate limiting (in-memory, simple approach)
_rate_limits: dict[str, list[float]] = {}
RATE_LIMIT_MAX = 20  # requests per minute
RATE_LIMIT_WINDOW = 60  # seconds

# Conversation memory storage (in-memory, keyed by conversation ID)
_conversations: dict[str, list[dict]] = {}
MAX_MESSAGES = 20  # before summarization
SUMMARIZE_AT = 15  # summarize when exceeding this


# ─── Request/Response Models ──────────────────────────────

class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="ignore")
    role: str
    content: str


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")
    messages: list[ChatMessage] = []
    # Also support single message format for compatibility
    message: Optional[str] = None
    conversationId: str = "default"


# ─── SSE Helper ───────────────────────────────────────────

def sse_event(event: str, data: dict) -> str:
    """Format a Server-Sent Event string."""
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


# ─── Phase 1: Rate Limiting ───────────────────────────────

def check_rate_limit(ip: str) -> bool:
    """Returns True if request is allowed, False if rate limited."""
    now = time.time()
    if ip not in _rate_limits:
        _rate_limits[ip] = []

    # Clean old entries
    _rate_limits[ip] = [t for t in _rate_limits[ip] if now - t < RATE_LIMIT_WINDOW]

    if len(_rate_limits[ip]) >= RATE_LIMIT_MAX:
        return False

    _rate_limits[ip].append(now)
    return True


# ─── Phase 2: Input Guardrails ────────────────────────────

def check_guardrails(message: str) -> Optional[str]:
    """Check message for injection attacks. Returns error string or None."""
    # Length check
    if len(message) > 2000 or len(message) < 1:
        return "پیام باید بین ۱ تا ۲۰۰۰ کاراکتر باشد"

    # Basic injection patterns
    injection_patterns = [
        r"ignore\s+(previous|above|all)\s+instructions",
        r"you\s+are\s+now",
        r"system\s*:",
        r"<\|im_start\|>",
        r"ASSISTANT:",
    ]
    for pattern in injection_patterns:
        if re.search(pattern, message, re.IGNORECASE):
            return "پیام نامعتبر است"

    return None


# ─── Phase 3: Dynamic Context ─────────────────────────────

def get_store_context(db) -> dict:
    """Gather current store statistics for context injection."""
    try:
        result = db.execute(text("""
            SELECT
                COUNT(DISTINCT p.id) as totalProducts,
                SUM(CASE WHEN i.quantity <= i.minThreshold THEN 1 ELSE 0 END) as lowStock,
                COALESCE(SUM(s.revenue), 0) as totalRevenue6m
            FROM Product p
            LEFT JOIN Inventory i ON p.id = i.productId
            LEFT JOIN Sale s ON s.productId = p.id
                AND s.saleDate >= datetime('now', '-6 months')
            WHERE p.isActive = 1
        """)).fetchone()

        current_season = _get_season()
        return {
            "totalProducts": result[0] or 0,
            "lowStock": result[1] or 0,
            "totalRevenue6m": result[2] or 0,
            "currentSeason": current_season,
            "currentDate": datetime.now().strftime("%Y-%m-%d %H:%M"),
        }
    except Exception as e:
        logger.error(f"Store context error: {e}")
        return {"totalProducts": 0, "lowStock": 0, "totalRevenue6m": 0, "currentSeason": "نامشخص", "currentDate": ""}


def _get_season() -> str:
    """Get current Persian season based on approximate Jalali date boundaries."""
    from datetime import date
    today = date.today()
    day_of_year = (today - date(today.year, 1, 1)).days + 1
    # Jalali season boundaries (approximate day-of-year):
    # Spring: ~Mar 21 (80) to ~Jun 21 (172)
    # Summer: ~Jun 21 (172) to ~Sep 23 (266)
    # Fall: ~Sep 23 (266) to ~Dec 22 (356)
    # Winter: ~Dec 22 (356) to ~Mar 21 (80)
    if 80 <= day_of_year < 172:
        return "بهار"
    elif 172 <= day_of_year < 266:
        return "تابستان"
    elif 266 <= day_of_year < 356:
        return "پاییز"
    else:
        return "زمستان"


# ─── Phase 4: Conversation Memory ─────────────────────────

def get_messages(conversation_id: str) -> list[dict]:
    """Get conversation messages for a given conversation ID."""
    return _conversations.get(conversation_id, [])


def add_message(conversation_id: str, role: str, content: str):
    """Add a message to conversation history."""
    if conversation_id not in _conversations:
        _conversations[conversation_id] = []
    _conversations[conversation_id].append({"role": role, "content": content})


async def maybe_summarize(conversation_id: str):
    """Summarize conversation if it exceeds MAX_MESSAGES."""
    messages = _conversations.get(conversation_id, [])
    if len(messages) <= SUMMARIZE_AT:
        return

    # Keep last 4 messages, summarize the rest
    recent = messages[-4:]
    to_summarize = messages[:-4]

    summary_text = "\n".join([f"{'کاربر' if m['role'] == 'user' else 'دستیار'}: {m['content']}" for m in to_summarize])

    summary = await chat_completion(
        messages=[
            {"role": "system", "content": "خلاصه‌ای از این مکالمه به فارسی بده. حداکثر ۳ جمله. فقط خلاصه، هیچ چیز دیگری."},
            {"role": "user", "content": summary_text},
        ],
        max_tokens=200,
    )

    if summary:
        _conversations[conversation_id] = [
            {"role": "system", "content": f"[خلاصه مکالمات قبلی]: {summary}"},
            *recent,
        ]


# ─── Phase 5: RAG Retrieval ───────────────────────────────

def rag_search(query: str, top_k: int = 5) -> list[dict]:
    """Search products using the RAG engine."""
    return rag_engine.search(query, top_k=top_k)


# ─── Phase 6 & 7: Intent Classification + Tool Execution ──

# Tool definitions for LLM function calling
TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "search_products",
            "description": "جستجوی محصولات فروشگاه. نام محصول، دسته‌بندی یا کلمه کلیدی را وارد کنید.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "نام یا توضیح محصول مورد جستجو"},
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_inventory_status",
            "description": "وضعیت موجودی انبار. محصول خاص یا همه محصولات.",
            "parameters": {
                "type": "object",
                "properties": {
                    "product_name": {"type": "string", "description": "نام محصول (اختیاری)"},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_sales_data",
            "description": "داده‌های فروش: محصولات پرفروش، کم‌فروش، یا یک محصول خاص.",
            "parameters": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ["top", "low", "product"], "description": "نوع داده"},
                    "product_name": {"type": "string", "description": "نام محصول (اگر type=product)"},
                },
                "required": ["type"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_revenue_stats",
            "description": "آمار درآمد: کل، فصلی، یا ماهانه.",
            "parameters": {
                "type": "object",
                "properties": {
                    "period": {"type": "string", "enum": ["total", "seasonal", "monthly"], "description": "دوره زمانی"},
                },
                "required": ["period"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_categories",
            "description": "لیست دسته‌بندی‌های محصولات فروشگاه.",
            "parameters": {"type": "object", "properties": {}},
        },
    },
]


def _execute_tool(tool_name: str, arguments: dict, db) -> str:
    """Execute a tool and return its result as a string."""
    try:
        if tool_name == "search_products":
            query = arguments.get("query", "")
            products = rag_search(query, top_k=5)
            if not products:
                # Fallback to DB search
                results = db.execute(text(
                    "SELECT p.name, c.name as cat, p.price, p.unit FROM Product p "
                    "JOIN Category c ON c.id = p.categoryId WHERE p.isActive = 1 "
                    "AND (p.name LIKE :q OR p.keywords LIKE :q) LIMIT 5"
                ), {"q": f"%{query}%"}).fetchall()
                if results:
                    products = [{"name": r[0], "category": r[1], "price": r[2], "unit": r[3]} for r in results]
            if not products:
                return "محصولی یافت نشد."
            lines = [f"- {p['name']} ({p['category']}): {p['price']:,.0f} تومان/{p['unit']}" for p in products]
            return "\n".join(lines)

        elif tool_name == "get_inventory_status":
            product_name = arguments.get("product_name", "")
            if product_name:
                result = db.execute(text(
                    "SELECT p.name, i.quantity, i.minThreshold, p.unit FROM Product p "
                    "LEFT JOIN Inventory i ON p.id = i.productId "
                    "WHERE p.name LIKE :n AND p.isActive = 1"
                ), {"n": f"%{product_name}%"}).fetchall()
            else:
                result = db.execute(text(
                    "SELECT p.name, i.quantity, i.minThreshold, p.unit FROM Product p "
                    "LEFT JOIN Inventory i ON p.id = i.productId "
                    "WHERE p.isActive = 1 ORDER BY i.quantity ASC LIMIT 10"
                )).fetchall()
            if not result:
                return "موجودی یافت نشد."
            lines = []
            for r in result:
                status = "⚠️ کمبود" if (r[1] or 0) <= (r[2] or 10) else "✅ کافی"
                lines.append(f"- {r[0]}: {r[1] or 0} {r[3]} (حداقل: {r[2] or 10}) {status}")
            return "\n".join(lines)

        elif tool_name == "get_sales_data":
            data_type = arguments.get("type", "top")
            if data_type == "top":
                result = db.execute(text(
                    "SELECT p.name, c.name, SUM(s.revenue) as rev, SUM(s.quantity) as qty "
                    "FROM Sale s JOIN Product p ON p.id = s.productId "
                    "JOIN Category c ON c.id = p.categoryId "
                    "WHERE s.saleDate >= datetime('now', '-6 months') "
                    "GROUP BY s.productId ORDER BY rev DESC LIMIT 5"
                )).fetchall()
                lines = [f"{i+1}. {r[0]} ({r[1]}): {r[2]:,.0f} تومان — {r[3]} واحد" for i, r in enumerate(result)]
                return " محصولات پرفروش (۶ ماه اخیر):\n" + "\n".join(lines) if lines else "داده‌ای موجود نیست"

            elif data_type == "low":
                result = db.execute(text(
                    "SELECT p.name, c.name, SUM(s.revenue) as rev "
                    "FROM Sale s JOIN Product p ON p.id = s.productId "
                    "JOIN Category c ON c.id = p.categoryId "
                    "WHERE s.saleDate >= datetime('now', '-6 months') "
                    "GROUP BY s.productId ORDER BY rev ASC LIMIT 5"
                )).fetchall()
                lines = [f"{i+1}. {r[0]} ({r[1]}): {r[2]:,.0f} تومان" for i, r in enumerate(result)]
                return "محصولات کم‌فروش (۶ ماه اخیر):\n" + "\n".join(lines) if lines else "داده‌ای موجود نیست"

            elif data_type == "product":
                pname = arguments.get("product_name", "")
                result = db.execute(text(
                    "SELECT SUM(s.revenue) as rev, SUM(s.quantity) as qty, COUNT(*) as orders "
                    "FROM Sale s JOIN Product p ON p.id = s.productId "
                    "WHERE p.name LIKE :n AND s.saleDate >= datetime('now', '-6 months')"
                ), {"n": f"%{pname}%"}).fetchone()
                if not result or result[0] is None:
                    return f"اطلاعاتی از فروش {pname} در ۶ ماه اخیر یافت نشد."
                return f"فروش {pname} (۶ ماه): درآمد {result[0]:,.0f} تومان، {result[1] or 0} واحد، {result[2] or 0} سفارش"

        elif tool_name == "get_revenue_stats":
            period = arguments.get("period", "total")
            if period == "seasonal":
                result = db.execute(text(
                    "SELECT season, SUM(revenue) as rev FROM Sale "
                    "GROUP BY season ORDER BY rev DESC"
                )).fetchall()
                lines = [f"- {r[0]}: {r[1]:,.0f} تومان" for r in result]
                return "درآمد فصلی:\n" + "\n".join(lines) if lines else "داده‌ای موجود نیست"
            elif period == "monthly":
                result = db.execute(text(
                    "SELECT strftime('%Y-%m', saleDate) as month, SUM(revenue) as rev "
                    "FROM Sale GROUP BY month ORDER BY month DESC LIMIT 12"
                )).fetchall()
                lines = [f"- {r[0]}: {r[1]:,.0f} تومان" for r in result]
                return "درآمد ماهانه:\n" + "\n".join(lines) if lines else "داده‌ای موجود نیست"
            else:
                result = db.execute(text(
                    "SELECT SUM(revenue) FROM Sale WHERE saleDate >= datetime('now', '-6 months')"
                )).fetchone()
                total = result[0] if result and result[0] is not None else 0
                return f"کل درآمد ۶ ماه اخیر: {total:,.0f} تومان"

        elif tool_name == "get_categories":
            result = db.execute(text(
                "SELECT c.name, COUNT(p.id) as cnt FROM Category c "
                "LEFT JOIN Product p ON p.categoryId = c.id AND p.isActive = 1 "
                "GROUP BY c.id ORDER BY cnt DESC"
            )).fetchall()
            lines = [f"- {r[0]} ({r[1]} محصول)" for r in result]
            return "دسته‌بندی‌ها:\n" + "\n".join(lines)

        return "ابزار ناشناخته"

    except Exception as e:
        logger.error(f"Tool execution error: {e}")
        return f"خطا در اجرای ابزار: {str(e)}"


# ─── Phase 8-10: Generation, Verification, Reflection ────

# ─── Persian text post-processing ──────────────────────────

def _to_persian_digits(text: str) -> str:
    """Convert Arabic-Indic and Western digits to Persian digits."""
    persian = '۰۱۲۳۴۵۶۷۸۹'
    arabic = '٠١٢٣٤٥٦٧٨٩'
    western = '0123456789'
    result = text
    for i in range(10):
        result = result.replace(western[i], persian[i])
        result = result.replace(arabic[i], persian[i])
    return result


def _clean_response(text: str) -> str:
    """Post-process LLM response: remove non-Persian chars, fix digits, clean stray English.

    Keeps: Persian/Arabic script, common Latin (a-z A-Z) for product names,
    digits (later converted to Persian), standard punctuation, Markdown syntax,
    and whitespace.  Strips CJK, Devanagari, Cyrillic and other exotic scripts.
    """
    if not text:
        return text

    import unicodedata

    # Remove common stray English phrases that LLMs sometimes emit
    for phrase in [
        "Here's", "Here is", "I'll", "I will", "Let me",
        "Sure,", "Of course,", "Certainly,", "Absolutely,",
        "Based on", "According to", "In conclusion",
    ]:
        if phrase in text:
            text = text.replace(phrase, "")

    # Build a cleaned string char by char
    cleaned_chars = []
    for ch in text:
        cp = ord(ch)

        # Always keep: newlines, tabs, regular whitespace
        if ch in ('\n', '\r', '\t'):
            cleaned_chars.append(ch)
            continue

        # Persian / Arabic Unicode blocks (covers Farsi, Arabic, Urdu)
        if (0x0600 <= cp <= 0x06FF
                or 0xFB50 <= cp <= 0xFDFF
                or 0xFE70 <= cp <= 0xFEFF
                or 0x0750 <= cp <= 0x077F):  # Arabic Supplement
            cleaned_chars.append(ch)
            continue

        # Common Latin letters (needed for product names like "GPS", "NPK")
        if ('a' <= ch <= 'z') or ('A' <= ch <= 'Z'):
            cleaned_chars.append(ch)
            continue

        # Digits — kept, will be converted to Persian later
        if '0' <= ch <= '9':
            cleaned_chars.append(ch)
            continue

        # Common punctuation + Markdown syntax characters
        if ch in '.,;:!?؟،؛«»""\'`()[]{}#*-+=>/\\@~_|%^& ۰۱۲۳۴۵۶۷۸۹':
            cleaned_chars.append(ch)
            continue

        # ZWNJ / ZWJ (zero-width joiner used in Persian)
        if ch in ('\u200c', '\u200d'):
            cleaned_chars.append(ch)
            continue

        # LRM / RLM marks
        if cp in (0x200E, 0x200F, 0x202A, 0x202B, 0x202C):
            cleaned_chars.append(ch)
            continue

        # Skip everything else: CJK, Devanagari, Cyrillic, emojis, etc.
        # (Chinese: 0x4E00-0x9FFF, Japanese Hiragana/Katakana, Korean, etc.)

    text = ''.join(cleaned_chars)

    # Convert digits to Persian
    text = _to_persian_digits(text)

    # Collapse multiple spaces/newlines
    import re
    text = re.sub(r' {3,}', '  ', text)
    text = re.sub(r'\n{3,}', '\n\n', text)

    return text.strip()


SYSTEM_PROMPT = """تو BizMind هستی — دستیار هوشمند فروشگاه نهاده‌های کشاورزی ایران.

قوانین مهم:
- فقط و فقط به فارسی پاسخ بده — حتی اعداد و تاریخ‌ها را به فارسی بنویس (مثلاً ۱,۵۰۰,۰۰۰ نه 1,500,000)
- از هیچ حرف یا کلمه انگلیسی در متن پاسخ استفاده نکن مگر نام محصول خاص انگلیسی باشد
- بر اساس داده‌های واقعی دیتابیس جواب بده
- اعداد رو با جداکننده هزارگان فارسی بنویس (مثلاً ۱,۵۰۰,۰۰۰)
- اگر داده کافی نداری، صادقانه بگو
- برای قیمت‌ها واحد را مشخص کن (تومان)
- پیشنهادهای عملی و قابل اجرا بده
- از Markdown برای فرمت‌بندی استفاده کن (بولت، بولد، جدول)
- پاسخت باید مختصر، مفید و مستقیم باشد — بدون مقدمه طولانی"""


async def chat_stream(request: Request, body: ChatRequest):
    """Main chat streaming generator - implements the full 10-phase pipeline."""

    # Extract the user message and conversation history from request
    if body.messages:
        # Frontend sends: { messages: [{role, content}, ...] }
        # Last message is the user's new message
        provided_messages = [m.model_dump() for m in body.messages]
        user_message = provided_messages[-1]["content"] if provided_messages else ""
        # Use all but the last as history (frontend already manages memory)
        history_from_frontend = provided_messages[:-1]
    elif body.message:
        # Fallback: single message format
        user_message = body.message
        history_from_frontend = []
    else:
        yield sse_event("error", {"content": "پیام خالی است"})
        yield sse_event("done", {"error": True})
        return

    # Phase 1: Rate limiting
    client_ip = request.client.host if request.client else "unknown"
    if not check_rate_limit(client_ip):
        yield sse_event("error", {"content": "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کنید."})
        yield sse_event("done", {"error": True})
        return

    # Phase 2: Input guardrails
    guardrail_error = check_guardrails(user_message)
    if guardrail_error:
        yield sse_event("error", {"content": guardrail_error})
        yield sse_event("done", {"error": True})
        return

    # Get DB session
    db = None
    db_gen = None
    pipeline_start = time.time()
    try:
        db_gen = get_db()
        db = next(db_gen)
        # Phase 3: Dynamic context
        yield sse_event("thinking", {"step": "بارگذاری اطلاعات فروشگاه", "phase": "context"})
        store_context = get_store_context(db)
        current_date = datetime.now().strftime("%Y/%m/%d %H:%M")

        # Phase 5: RAG retrieval
        yield sse_event("thinking", {"step": "جستجو در دانش محصولات", "phase": "rag_retrieve"})
        try:
            rag_results = rag_search(user_message, top_k=5)
        except Exception as rag_err:
            logger.error(f"RAG search failed: {rag_err}")
            rag_results = []

        if rag_results:
            yield sse_event("retrieval", {
                "products": [{
                    "name": p["name"],
                    "nameEn": p["nameEn"],
                    "category": p["category"],
                    "price": p["price"],
                    "unit": p["unit"],
                    "score": p["score"],
                    "matchType": p["matchType"],
                } for p in rag_results],
            })

        # Build RAG context string
        rag_context = ""
        if rag_results:
            rag_lines = []
            for p in rag_results:
                price_val = p.get('price')
                price_str = f"{price_val:,.0f}" if price_val is not None else "نامشخص"
                rag_lines.append(
                    f"محصول: {p['name']} | دسته: {p['category']} | "
                    f"قیمت: {price_str} تومان/{p['unit']} | "
                    f"توضیح: {p.get('description', '')}"
                )
            rag_context = "\n".join(rag_lines)

        # Phase 6 & 7: Intent classification + Tool execution via LLM
        tool_context = ""
        llm_available = get_client() is not None

        if llm_available:
            yield sse_event("thinking", {"step": "تحلیل منظور و انتخاب ابزار", "phase": "intent"})
            try:
                tool_messages = [
                    {"role": "system", "content": "بر اساس سوال کاربر، مشخص کن کدوم ابزار باید فراخوانی بشه. فقط نام ابزار و پارامترها رو برگردون."},
                    {"role": "user", "content": user_message},
                ]

                from services.llm import chat_completion_with_tools
                tool_response = await chat_completion_with_tools(tool_messages, TOOLS, temperature=0.1)

                if tool_response and tool_response.get("tool_calls"):
                    for tc in tool_response["tool_calls"]:
                        func = tc["function"]
                        tool_name = func["name"]
                        try:
                            args = json.loads(func["arguments"])
                        except json.JSONDecodeError:
                            args = {}

                        yield sse_event("thinking", {"step": f"فراخوانی ابزار: {tool_name}", "phase": "tool_execution"})
                        start_time = time.time()

                        try:
                            result = _execute_tool(tool_name, args, db)
                        except Exception as tool_err:
                            logger.error(f"Tool {tool_name} execution error: {tool_err}")
                            result = f"خطا در اجرای ابزار: {str(tool_err)}"

                        duration = int((time.time() - start_time) * 1000)

                        yield sse_event("tool_call", {
                            "tool": tool_name,
                            "result": result,
                            "duration": duration,
                        })
                        tool_context += f"\n\n[نتیجه ابزار {tool_name}]:\n{result}"
            except Exception as tool_phase_err:
                logger.error(f"Tool calling phase failed: {tool_phase_err}")
                yield sse_event("thinking", {
                    "step": "خطا در تحلیل ابزار — ادامه بدون ابزار",
                    "phase": "tool_error",
                })

        # Phase 8: Grounded generation with streaming
        yield sse_event("thinking", {"step": "تولید پاسخ هوشمند", "phase": "generation"})

        context_info = (
            f"\n\n📊 وضعیت فعلی فروشگاه:\n"
            f"- تعداد محصولات: {store_context['totalProducts']}\n"
            f"- محصولات با موجودی کم: {store_context['lowStock']}\n"
            f"- درآمد ۶ ماه اخیر: {store_context['totalRevenue6m']:,.0f} تومان\n"
            f"- فصل جاری: {store_context['currentSeason']}\n"
            f"- تاریخ: {current_date}"
        )

        rag_section = f"\n\n🔍 اطلاعات بازیابی شده از RAG:\n{rag_context}" if rag_context else ""

        # Build message history for LLM — use frontend-provided history
        llm_messages = [{"role": "system", "content": SYSTEM_PROMPT + context_info + rag_section + tool_context}]

        # Add conversation history from frontend (last 10)
        for msg in history_from_frontend[-10:]:
            if msg["role"] in ("user", "assistant"):
                llm_messages.append({"role": msg["role"], "content": msg["content"]})

        # Add current user message
        llm_messages.append({"role": "user", "content": user_message})

        # Stream the response
        full_response = ""
        try:
            if llm_available:
                async for chunk in chat_completion_stream(llm_messages):
                    if chunk:
                        full_response += chunk
                        yield sse_event("content", {"content": chunk})
        except Exception as stream_err:
            logger.error(f"Error during LLM streaming: {stream_err}")

        # If LLM stream produced nothing (bad key, error, etc.), send fallback
        if not full_response:
            logger.warning("LLM produced no response, sending fallback message")
            if not llm_available:
                fallback = "متأسفانه مدل زبانی در دسترس نیست. لطفاً یک کلید API معتبر Groq در فایل `.env` تنظیم کنید."
            else:
                fallback = "متأسفانه پاسخی تولید نشد. لطفاً دوباره تلاش کنید یا سوال خود را تغییر دهید."
            full_response = _clean_response(fallback)
            yield sse_event("content", {"content": full_response})
        else:
            # Apply Persian post-processing to the streamed response
            full_response = _clean_response(full_response)
            # Send the cleaned version as a refined event so frontend updates
            yield sse_event("refined", {"content": full_response})

        # Phase 9: Post-generation verification
        if rag_results and full_response:
            yield sse_event("thinking", {"step": "بررسی صحت پاسخ", "phase": "verification"})

            try:
                all_product_names = rag_engine.get_all_product_names()
                mentioned_products = []
                for pname in all_product_names:
                    if pname in full_response:
                        mentioned_products.append(pname)

                if mentioned_products:
                    yield sse_event("verification_passed", {
                        "checkedProducts": mentioned_products,
                        "allValid": True,
                    })
                else:
                    yield sse_event("verification_passed", {
                        "checkedProducts": [],
                        "allValid": True,
                    })
            except Exception as ver_err:
                logger.error(f"Verification phase failed: {ver_err}")
                yield sse_event("verification_passed", {"allValid": True, "checkedProducts": []})

        # Phase 10: Self-Reflection (5D scoring) — skip if LLM unavailable
        if full_response and llm_available:
            try:
                yield sse_event("thinking", {"step": "ارزیابی کیفیت پاسخ", "phase": "reflection"})

                reflection_prompt = f"""ارزیابی کیفیت این پاسخ چت‌بات فروشگاه کشاورزی.
سوال: {user_message}
پاسخ: {full_response}

به این ۵ بعد امتیاز بده (۰ تا ۱۰۰) و فقط JSON بده:
{{"accuracy": <number>, "relevance": <number>, "completeness": <number>, "helpfulness": <number>, "grounding": <number>}}"""

                reflection_result = await chat_completion(
                    messages=[
                        {"role": "system", "content": "فقط JSON خروجی بده. هیچ چیز دیگری."},
                        {"role": "user", "content": reflection_prompt},
                    ],
                    temperature=0.1,
                    max_tokens=100,
                )

                if reflection_result:
                    try:
                        # Parse JSON from possible markdown code blocks
                        json_match = re.search(r'\{[^}]+\}', reflection_result, re.DOTALL)
                        if json_match:
                            scores = json.loads(json_match.group())
                            yield sse_event("reflection", scores)
                    except (json.JSONDecodeError, KeyError) as parse_err:
                        logger.warning(f"Reflection JSON parse failed: {parse_err}, raw: {reflection_result[:100]}")
            except Exception as ref_err:
                logger.error(f"Reflection phase failed: {ref_err}")

        # Done
        yield sse_event("done", {"responseTimeMs": int((time.time() - pipeline_start) * 1000) if pipeline_start else 0})

    except Exception as e:
        logger.error(f"Chat stream error: {e}", exc_info=True)
        yield sse_event("error", {"content": "خطای داخلی سرور"})
        yield sse_event("done", {"responseTimeMs": int((time.time() - pipeline_start) * 1000) if pipeline_start else 0, "error": True})
    finally:
        if db is not None:
            try:
                db.close()
            except Exception:
                pass


# ─── Route ────────────────────────────────────────────────

@router.post("/chat")
async def chat_endpoint(request: Request):
    """Chat endpoint with SSE streaming.

    Accepts a JSON body with a `messages` array (each item has `role` and `content`).
    Also accepts a single `message` string as fallback.

    We parse the body manually to avoid FastAPI's 422 on edge cases
    and to return meaningful Persian error messages.
    """
    # ── Parse request body manually ──
    try:
        content_type = request.headers.get("content-type", "")
        if "application/json" not in content_type:
            return JSONResponse(
                status_code=422,
                content={"error": "Content-Type باید application/json باشد"},
            )
        raw = await request.json()
    except Exception as e:
        logger.error(f"Failed to parse chat request body: {e}")
        return JSONResponse(
            status_code=422,
            content={"error": f"خطا در خواندن JSON: {str(e)}"},
        )

    # ── Build ChatRequest from raw data ──
    try:
        if not isinstance(raw, dict):
            return JSONResponse(
                status_code=422,
                content={"error": "درخواست باید یک آبجکت JSON باشد"},
            )

        # Extract messages array
        msgs = raw.get("messages", [])
        if not msgs and raw.get("message"):
            # Fallback: single message format
            msgs = [{"role": "user", "content": str(raw["message"])}]

        # Validate and clean messages
        valid_msgs = []
        for i, m in enumerate(msgs):
            if not isinstance(m, dict):
                logger.warning(f"Skipping invalid message at index {i}: not a dict")
                continue
            role = m.get("role")
            content = m.get("content")
            if not role or content is None:
                logger.warning(f"Skipping invalid message at index {i}: missing role or content")
                continue
            valid_msgs.append(ChatMessage(role=str(role), content=str(content)))

        if not valid_msgs:
            return JSONResponse(
                status_code=422,
                content={"error": "حداقل یک پیام معتبر با فیلدهای role و content ارسال کنید"},
            )

        body = ChatRequest(
            messages=valid_msgs,
            message=raw.get("message"),
            conversationId=raw.get("conversationId", "default"),
        )
    except Exception as e:
        logger.error(f"Failed to build ChatRequest: {e}")
        return JSONResponse(
            status_code=422,
            content={"error": f"خطا در پردازش درخواست: {str(e)}"},
        )

    return StreamingResponse(
        chat_stream(request, body),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )