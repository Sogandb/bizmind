"""
Analysis router - AI-powered product evaluation with scoring dimensions,
web search enrichment, and automated decision creation.
"""

import os
import json
import logging
from datetime import datetime, timedelta
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session
from sqlalchemy import func

from database import get_db
from models import ProductAnalysis, Decision, Product, Category, Sale, Inventory
from services.llm import chat_completion, get_client

logger = logging.getLogger(__name__)

router = APIRouter()


# ─── Schemas ────────────────────────────────────────────────

class AnalysisCreate(BaseModel):
    productName: Optional[str] = None  # camelCase (orders panel)
    product_name: Optional[str] = None  # snake_case (trend panel)
    category: Optional[str] = ""
    quantity: Optional[int] = 0
    unitPrice: Optional[float] = 0
    type: Optional[str] = None  # "trend_evaluation" or None (default order analysis)

    def get_product_name(self) -> str:
        """Return whichever field name was provided."""
        return self.product_name or self.productName or ""


# ─── Recommendation mapping (internal → frontend) ──────────

# Internal values: approve / reject / review
# Frontend (orders panel) expects: approved / rejected / review
REC_MAP_INTERNAL_TO_FRONTEND = {
    "approve": "approved",
    "reject": "rejected",
    "review": "review",
}

# ─── Helpers ────────────────────────────────────────────────

def _clean_persian_text(text: str) -> str:
    """Remove non-Persian characters from LLM text output.

    Strips CJK, Cyrillic, Devanagari and other exotic scripts.
    Keeps Persian/Arabic, Latin (for product names), digits, punctuation, and Markdown.
    """
    if not text:
        return text

    cleaned_chars = []
    for ch in text:
        cp = ord(ch)

        # Whitespace
        if ch in ('\n', '\r', '\t'):
            cleaned_chars.append(ch)
            continue

        # Persian / Arabic Unicode blocks
        if (0x0600 <= cp <= 0x06FF
                or 0xFB50 <= cp <= 0xFDFF
                or 0xFE70 <= cp <= 0xFEFF
                or 0x0750 <= cp <= 0x077F):
            cleaned_chars.append(ch)
            continue

        # Latin letters (product names like GPS, NPK)
        if ('a' <= ch <= 'z') or ('A' <= ch <= 'Z'):
            cleaned_chars.append(ch)
            continue

        # Digits
        if '0' <= ch <= '9' or ch in '۰۱۲۳۴۵۶۷۸۹':
            cleaned_chars.append(ch)
            continue

        # Punctuation, Markdown, Persian-specific marks
        if ch in '.,;:!?؟،؛«»""\'`()[]{}#*-+=>/\\@~_|%^& ':
            cleaned_chars.append(ch)
            continue

        # ZWNJ / ZWJ / LRM / RLM
        if cp in (0x200C, 0x200D, 0x200E, 0x200F, 0x202A, 0x202B, 0x202C):
            cleaned_chars.append(ch)
            continue

        # Skip CJK, Cyrillic, emojis, etc.

    return ''.join(cleaned_chars).strip()


def _safe_json_parse(text: str) -> dict | list:
    """Safely parse a JSON string, returning empty dict on failure."""
    try:
        return json.loads(text) if text else {}
    except (json.JSONDecodeError, TypeError):
        return {}


def _to_frontend_rec(internal_rec: str) -> str:
    """Map internal recommendation to frontend-expected value."""
    return REC_MAP_INTERNAL_TO_FRONTEND.get(internal_rec, internal_rec)


async def _gather_db_context(db: Session, category: str, product_name: str) -> dict:
    """Gather contextual data from the database for the analysis prompt.

    Collects: category performance (last 6 months), average price in category,
    seasonal data, inventory status, and recent decisions.

    If category is empty, returns safe defaults.
    """
    six_months_ago = datetime.utcnow() - timedelta(days=180)

    # Safe defaults when no category is provided
    default_result = {
        "categoryRevenue": 0.0,
        "categoryQuantity": 0,
        "categoryOrderCount": 0,
        "avgPrice": 0.0,
        "seasonalData": [],
        "inventoryStatus": [],
        "recentDecisions": [],
    }

    if not category:
        # No category to filter by — return defaults
        logger.info(f"No category provided for analysis of '{product_name}', using defaults")
        return default_result

    try:
        # Category performance: total revenue and quantity sold in the last 6 months
        category_sales = (
            db.query(
                func.sum(Sale.revenue).label("totalRevenue"),
                func.sum(Sale.quantity).label("totalQuantity"),
                func.count(Sale.id).label("orderCount"),
            )
            .join(Product, Sale.productId == Product.id)
            .join(Category, Product.categoryId == Category.id)
            .filter(Category.name == category, Sale.saleDate >= six_months_ago)
            .first()
        )

        if category_sales is None:
            return default_result

        # Average price in the category
        avg_price = (
            db.query(func.avg(Product.price))
            .join(Category, Product.categoryId == Category.id)
            .filter(Category.name == category)
            .scalar()
        ) or 0

        # Seasonal data: sales per season in the last 6 months
        seasonal_data = (
            db.query(Sale.season, func.sum(Sale.revenue).label("revenue"), func.sum(Sale.quantity).label("quantity"))
            .join(Product, Sale.productId == Product.id)
            .join(Category, Product.categoryId == Category.id)
            .filter(Category.name == category, Sale.saleDate >= six_months_ago)
            .group_by(Sale.season)
            .all()
        )

        # Current inventory status for products in the same category
        inventory_status = (
            db.query(Product.name, Inventory.quantity, Inventory.minThreshold)
            .join(Inventory, Product.id == Inventory.productId)
            .join(Category, Product.categoryId == Category.id)
            .filter(Category.name == category)
            .all()
        )

        # Recent decisions related to this product or category
        recent_decisions = (
            db.query(Decision)
            .filter(
                (Decision.productName == product_name) | (Decision.productName.contains(category))
            )
            .order_by(Decision.decisionDate.desc())
            .limit(5)
            .all()
        )

        return {
            "categoryRevenue": round(category_sales.totalRevenue or 0, 2),
            "categoryQuantity": int(category_sales.totalQuantity or 0),
            "categoryOrderCount": int(category_sales.orderCount or 0),
            "avgPrice": round(float(avg_price), 2),
            "seasonalData": [
                {"season": s.season, "revenue": round(s.revenue or 0, 2), "quantity": int(s.quantity or 0)}
                for s in seasonal_data
            ],
            "inventoryStatus": [
                {"productName": p.name, "quantity": p.quantity, "minThreshold": p.minThreshold}
                for p in inventory_status
            ],
            "recentDecisions": [
                {
                    "type": d.decisionType,
                    "product": d.productName,
                    "reasoning": d.reasoning[:200] if d.reasoning else "",
                    "confidence": d.confidence,
                }
                for d in recent_decisions
            ],
        }
    except Exception as e:
        logger.error(f"Error gathering DB context for category '{category}': {e}")
        return default_result


async def _web_search(product_name: str) -> list[dict]:
    """Search the web for product information using Tavily API.

    Returns list of search result dicts with title and content fields.
    Returns empty list if TAVILY_API_KEY is not set or on error.
    """
    api_key = os.getenv("TAVILY_API_KEY")
    if not api_key:
        return []

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(
                "https://api.tavily.com/search",
                json={
                    "api_key": api_key,
                    "query": product_name,
                    "max_results": 5,
                },
            )
            response.raise_for_status()
            data = response.json()
            return data.get("results", [])
    except Exception as e:
        logger.warning(f"Tavily web search failed for '{product_name}': {e}")
        return []


async def _summarize_search_results(results: list[dict]) -> str:
    """Use LLM to summarize web search results in Persian (max 3 sentences).

    Returns the Persian summary string, or empty string on failure.
    """
    if not results:
        return ""

    # Build a concise text from search results
    snippets = []
    for r in results[:5]:
        title = r.get("title", "")
        content = r.get("content", "")
        snippets.append(f"- {title}: {content}")

    search_text = "\n".join(snippets)

    summary = await chat_completion(
        messages=[
            {
                "role": "system",
                "content": "تو یک دستیار تحقیقاتی هستی. نتایج جستجوی وب را در نهایت ۳ جمله به زبان فارسی خلاصه کن.",
            },
            {
                "role": "user",
                "content": f"نتایج جستجو:\n{search_text}",
            },
        ],
        temperature=0.3,
        max_tokens=300,
    )

    return summary or ""


def _build_analysis_prompt(
    product_name: str,
    category: str,
    quantity: int,
    unit_price: float,
    db_context: dict,
    web_summary: str,
) -> list[dict]:
    """Build the detailed Persian prompt for LLM analysis.

    Asks for JSON output with all scoring dimensions, recommendation,
    risk factors, opportunities, and financial estimates.
    """
    # Serialize the DB context for the prompt
    context_str = json.dumps(db_context, ensure_ascii=False, indent=2)

    web_section = ""
    if web_summary:
        web_section = f"\n\nاطلاعات جستجوی وب:\n{web_summary}"

    return [
        {
            "role": "system",
            "content": (
                "تو یک تحلیلگر حرفه‌ای محصولات هستی. بر اساس اطلاعات ارائه شده، "
                "تحلیل جامعی به زبان فارسی ارائه بده. پاسخ خود را حتماً به صورت JSON معتبر برگردان.\n\n"
                "مهم: امتیازها باید واقع‌گرایانه و متنوع باشند. از کل محدوده ۰ تا ۱۰۰ استفاده کن. "
                "هر محصول نباید همیشه امتیاز مشابه بگیرد — بر اساس داده‌های واقعی و منطق اقتصادی امتیاز بده."
            ),
        },
        {
            "role": "user",
            "content": (
                f"تحلیل محصول: {product_name}\n"
                f"دسته‌بندی: {category or 'نامشخص'}\n"
                f"تعداد درخواستی: {quantity}\n"
                f"قیمت واحد: {unit_price}\n\n"
                f"اطلاعات پایگاه داده (۶ ماه اخیر):\n{context_str}"
                f"{web_section}\n\n"
                "پاسخ را دقیقاً در فرمت JSON زیر برگردان (فقط JSON، بدون متن اضافی):\n"
                "{\n"
                '  "riskScore": <number 0-100>,\n'
                '  "trendScore": <number 0-100>,\n'
                '  "profitabilityScore": <number 0-100>,\n'
                '  "demandScore": <number 0-100>,\n'
                '  "seasonalFitScore": <number 0-100>,\n'
                '  "overallScore": <number 0-100>,\n'
                '  "recommendation": "<approve یا reject یا review>",\n'
                '  "reasoning": "<دلیل تحلیل به فارسی>",\n'
                '  "riskFactors": ["<عامل ریسک ۱>", "<عامل ریسک ۲>"],\n'
                '  "opportunities": ["<فرصت ۱>", "<فرصت ۲>"],\n'
                '  "suggestedQuantity": <number>,\n'
                '  "estimatedMonthlyRevenue": <number>,\n'
                '  "breakEvenMonths": <number>,\n'
                '  "marketInsight": "<بینش بازار به فارسی>"\n'
                "}"
            ),
        },
    ]


def _fallback_scoring(quantity: int, unit_price: float, db_context: dict | None = None, product_name: str = "") -> dict:
    """Generate dynamic fallback analysis scores when LLM is not available.

    Uses actual database context (category performance, season, inventory)
    to produce meaningful scores instead of fixed numbers.
    Uses hash of product_name for deterministic-but-varied results per product.
    """
    import hashlib

    ctx = db_context or {}

    # Deterministic seed from product name so same product gets same score,
    # but different products get different scores.
    seed_val = int(hashlib.md5(product_name.encode("utf-8")).hexdigest()[:8], 16) % 1000

    # Helper for deterministic pseudo-random in a range
    def _dr(base: int, spread: int, offset: int = 0) -> int:
        idx = (seed_val + offset) % (spread * 2 + 1)
        return max(5, min(98, base - spread + idx))

    # Base scores from real data
    category_revenue = ctx.get("categoryRevenue", 0)
    category_quantity = ctx.get("categoryQuantity", 0)
    seasonal_data = ctx.get("seasonalData", [])
    inventory_status = ctx.get("inventoryStatus", [])
    recent_decisions = ctx.get("recentDecisions", [])

    # ── Trend Score: based on category sales velocity ──
    if category_quantity > 500:
        trend_score = _dr(78, 12, 0)
    elif category_quantity > 100:
        trend_score = _dr(65, 15, 1)
    elif category_quantity > 0:
        trend_score = _dr(50, 15, 2)
    else:
        # No category data — use product name hash for variety
        trend_score = _dr(45, 25, 3)

    # ── Demand Score: based on order count ──
    order_count = ctx.get("categoryOrderCount", 0)
    if order_count > 50:
        demand_score = _dr(78, 12, 4)
    elif order_count > 10:
        demand_score = _dr(60, 15, 5)
    else:
        demand_score = _dr(42, 22, 6)

    # ── Seasonal Fit: based on current season ──
    from datetime import datetime
    m = datetime.now().month
    # High season for ag: spring (3-5) and early summer (6)
    if m >= 3 and m <= 6:
        seasonal_score = _dr(82, 12, 7)
    elif m >= 9 and m <= 11:
        seasonal_score = _dr(55, 15, 8)
    else:
        seasonal_score = _dr(42, 20, 9)

    # ── Profitability: based on price point ──
    if unit_price > 500000:
        profit_score = _dr(70, 15, 10)
    elif unit_price > 100000:
        profit_score = _dr(62, 18, 11)
    elif unit_price > 0:
        profit_score = _dr(52, 18, 12)
    else:
        profit_score = _dr(42, 20, 13)

    # ── Risk Score: lower risk if category sells well ──
    if category_revenue > 50000000:
        risk_score = _dr(22, 10, 14)
    elif category_revenue > 10000000:
        risk_score = _dr(35, 12, 15)
    else:
        risk_score = _dr(50, 15, 16)

    # ── Overall: weighted average ──
    overall = int(
        trend_score * 0.25 +
        demand_score * 0.25 +
        seasonal_score * 0.2 +
        profit_score * 0.2 +
        (100 - risk_score) * 0.1
    )
    overall = max(10, min(95, overall))

    # Recommendation
    if overall >= 70:
        recommendation = "approve"
    elif overall >= 45:
        recommendation = "review"
    else:
        recommendation = "reject"

    estimated_revenue = quantity * unit_price
    denom = unit_price * quantity * 0.3
    break_even = round(estimated_revenue / denom, 1) if denom > 0 else 0

    # Build dynamic reasoning
    reasons = []
    if category_quantity > 100:
        reasons.append(f"فروش خوب دسته (۱۰۰+ واحد در ۶ ماه)")
    if seasonal_score >= 70:
        reasons.append("فصل مناسب برای فروش")
    if order_count > 10:
        reasons.append(f"تقاضای مکرر ({order_count} سفارش)")
    if profit_score >= 65:
        reasons.append("حاشیه سود مناسب")
    if not reasons:
        reasons.append("تحلیل بر اساس داده‌های موجود فروشگاه")

    risk_factors = []
    if risk_score > 50:
        risk_factors.append("ریسک بالا — داده‌های فروش کافی نیست")
    if category_quantity == 0:
        risk_factors.append("دسته‌بندی محصول نامشخص یا بدون سابقه فروش")
    if not risk_factors:
        risk_factors = ["تحلیل بدون هوش مصنوعی — با کلید API دقت بالاتر"]

    return {
        "riskScore": float(risk_score),
        "trendScore": float(trend_score),
        "profitabilityScore": float(profit_score),
        "demandScore": float(demand_score),
        "seasonalFitScore": float(seasonal_score),
        "overallScore": float(overall),
        "recommendation": recommendation,
        "reasoning": " — ".join(reasons),
        "riskFactors": risk_factors,
        "opportunities": reasons,
        "suggestedQuantity": max(quantity, 10) if quantity > 0 else 10,
        "estimatedMonthlyRevenue": round(estimated_revenue, 2) if estimated_revenue > 0 else 0,
        "breakEvenMonths": break_even,
        "marketInsight": f"بر اساس داده‌های دسته: {category_quantity} واحد فروخته، درآمد {category_revenue:,.0f} تومان",
    }


def _parse_llm_response(response_text: str, fallback: dict) -> dict:
    """Parse the LLM JSON response, falling back to defaults on any failure.

    Handles cases where the LLM wraps JSON in markdown code blocks
    or returns malformed content.
    """
    if not response_text:
        return fallback

    # Strip markdown code block markers if present
    cleaned = response_text.strip()
    if cleaned.startswith("```"):
        lines = cleaned.split("\n")
        lines = [l for l in lines if not l.strip().startswith("```")]
        cleaned = "\n".join(lines).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        logger.warning("Failed to parse LLM analysis JSON, using fallback")
        return fallback

    if not isinstance(parsed, dict):
        return fallback

    # Ensure all required fields exist with sensible defaults
    defaults = {
        "riskScore": 50,
        "trendScore": 50,
        "profitabilityScore": 50,
        "demandScore": 50,
        "seasonalFitScore": 50,
        "overallScore": 50,
        "recommendation": "review",
        "reasoning": "",
        "riskFactors": [],
        "opportunities": [],
        "suggestedQuantity": 0,
        "estimatedMonthlyRevenue": 0,
        "breakEvenMonths": 0,
        "marketInsight": "",
    }
    for key, default in defaults.items():
        if key not in parsed:
            parsed[key] = default

    # Validate recommendation value
    if parsed["recommendation"] not in ("approve", "reject", "review"):
        parsed["recommendation"] = "review"

    # Recompute overallScore from dimension scores so it reflects the
    # actual individual scores instead of a potentially stale/constant
    # LLM-generated overall (e.g. always 65).
    try:
        parsed["overallScore"] = round(
            float(parsed["trendScore"]) * 0.25
            + float(parsed["demandScore"]) * 0.25
            + float(parsed["seasonalFitScore"]) * 0.2
            + float(parsed["profitabilityScore"]) * 0.2
            + (100 - float(parsed["riskScore"])) * 0.1,
            1,
        )
        parsed["overallScore"] = max(10.0, min(95.0, parsed["overallScore"]))
    except (TypeError, ValueError):
        pass  # keep LLM value if dimension scores aren't numeric

    # Clean all text fields to remove non-Persian characters
    text_fields = ("reasoning", "marketInsight", "analysis")
    list_fields = ("riskFactors", "opportunities")
    for field in text_fields:
        if isinstance(parsed.get(field), str):
            parsed[field] = _clean_persian_text(parsed[field])
    for field in list_fields:
        if isinstance(parsed.get(field), list):
            parsed[field] = [_clean_persian_text(str(item)) for item in parsed[field]]

    return parsed


# ─── Endpoints ──────────────────────────────────────────────

@router.get("/analysis")
def list_analyses(db: Session = Depends(get_db)):
    """List the 20 most recent product analyses."""
    analyses = (
        db.query(
            ProductAnalysis.id,
            ProductAnalysis.productName,
            ProductAnalysis.category,
            ProductAnalysis.quantity,
            ProductAnalysis.overallScore,
            ProductAnalysis.recommendation,
            ProductAnalysis.createdAt,
        )
        .order_by(ProductAnalysis.createdAt.desc())
        .limit(20)
        .all()
    )

    return [
        {
            "id": a.id,
            "productName": a.productName,
            "category": a.category,
            "quantity": a.quantity,
            "overallScore": a.overallScore,
            "recommendation": _to_frontend_rec(a.recommendation),
            "createdAt": a.createdAt.isoformat() if a.createdAt else None,
        }
        for a in analyses
    ]


@router.get("/analysis/{analysis_id}")
def get_analysis(analysis_id: int, db: Session = Depends(get_db)):
    """Get a single product analysis by ID with full data."""
    analysis = db.query(ProductAnalysis).filter(ProductAnalysis.id == analysis_id).first()
    if not analysis:
        raise HTTPException(status_code=404, detail="تحلیل یافت نشد")

    return {
        "id": analysis.id,
        "productName": analysis.productName,
        "category": analysis.category,
        "quantity": analysis.quantity,
        "unitPrice": analysis.unitPrice,
        "riskScore": analysis.riskScore,
        "trendScore": analysis.trendScore,
        "profitabilityScore": analysis.profitabilityScore,
        "demandScore": analysis.demandScore,
        "seasonalFitScore": analysis.seasonalFitScore,
        "overallScore": analysis.overallScore,
        "recommendation": _to_frontend_rec(analysis.recommendation),
        "reasoning": analysis.reasoning,
        "dimensions": {
            "risk": analysis.riskScore,
            "trend": analysis.trendScore,
            "profitability": analysis.profitabilityScore,
            "demand": analysis.demandScore,
            "seasonalFit": analysis.seasonalFitScore,
        },
        "marketData": _safe_json_parse(analysis.marketData),
        "financialData": _safe_json_parse(analysis.financialData),
        "competitorData": _safe_json_parse(analysis.competitorData),
        "createdAt": analysis.createdAt.isoformat() if analysis.createdAt else None,
    }


@router.post("/analysis")
async def create_analysis(request: Request, db: Session = Depends(get_db)):
    """Create a new product analysis with AI-powered scoring.

    Uses manual JSON parsing (like chat.py) to avoid 422 issues.
    Supports two callers:
      - Trend panel:  { product_name, type: "trend_evaluation" }
      - Orders panel: { productName, category, quantity, unitPrice }

    Flow:
    1. Gather database context
    2. Optionally enrich with web search via Tavily
    3. Run LLM analysis (or fallback)
    4. Persist ProductAnalysis record
    5. Return simplified format for trend_evaluation, full format otherwise
    """
    # ── Parse body manually to avoid 422 ──
    try:
        raw = await request.json()
    except Exception as e:
        return JSONResponse(status_code=422, content={"error": f"خطا در خواندن JSON: {e}"})

    if not isinstance(raw, dict):
        return JSONResponse(status_code=422, content={"error": "درخواست باید JSON باشد"})

    # Extract fields (support both camelCase and snake_case)
    product_name = raw.get("product_name") or raw.get("productName") or ""
    category = raw.get("category") or ""
    quantity = raw.get("quantity") or 0
    unit_price = raw.get("unitPrice") or 0
    is_trend = raw.get("type") == "trend_evaluation"

    if not product_name:
        return JSONResponse(status_code=422, content={"error": "نام محصول الزامی است"})

    # Auto-detect category from DB if not provided
    if not category:
        try:
            matched = (
                db.query(Category.name)
                .join(Product, Product.categoryId == Category.id)
                .filter(Product.name.ilike(f"%{product_name}%"))
                .first()
            )
            if matched:
                category = matched.name
                logger.info(f"Auto-detected category '{category}' for product '{product_name}'")
        except Exception as e:
            logger.warning(f"Category auto-detect failed: {e}")

    # Step a: Gather database context
    try:
        db_context = await _gather_db_context(db, category, product_name)
    except Exception as e:
        logger.error(f"DB context gathering failed: {e}")
        db_context = {
            "categoryRevenue": 0, "categoryQuantity": 0,
            "categoryOrderCount": 0, "avgPrice": 0,
            "seasonalData": [], "inventoryStatus": [], "recentDecisions": [],
        }

    # Steps b & c: Web search and optional LLM summarization
    web_summary = ""
    search_results = []
    try:
        search_results = await _web_search(product_name)
        if search_results and get_client() is not None:
            web_summary = await _summarize_search_results(search_results)
    except Exception as e:
        logger.warning(f"Web search failed: {e}")

    # Step d: Call LLM for analysis
    llm_available = get_client() is not None
    fallback = _fallback_scoring(quantity, unit_price, db_context, product_name)

    if llm_available:
        try:
            prompt = _build_analysis_prompt(
                product_name, category, quantity, unit_price, db_context, web_summary
            )
            logger.info(f"Sending analysis request to LLM for '{product_name}' (cat={category}, qty={quantity}, price={unit_price})")
            llm_response = await chat_completion(
                messages=prompt,
                temperature=0.5,  # Slightly higher for more varied scores
                max_tokens=2048,
            )
            if llm_response:
                logger.info(f"LLM response for '{product_name}': {llm_response[:300]}...")
            else:
                logger.warning(f"LLM returned empty response for '{product_name}', using fallback")
            scores = _parse_llm_response(llm_response, fallback)
            logger.info(f"Final scores for '{product_name}': overall={scores.get('overallScore')}, source={'LLM' if llm_response else 'fallback'}")
        except Exception as e:
            logger.error(f"LLM analysis failed for '{product_name}': {e}", exc_info=True)
            scores = fallback
            logger.info(f"Using fallback scores for '{product_name}': overall={fallback.get('overallScore')}")
    else:
        scores = fallback
        logger.info(f"LLM not available, using fallback scores for '{product_name}': overall={fallback.get('overallScore')}")

    # Build JSON data fields for storage
    market_data = json.dumps({
        "categoryPerformance": {
            "revenue": db_context["categoryRevenue"],
            "quantity": db_context["categoryQuantity"],
            "orderCount": db_context["categoryOrderCount"],
        },
        "seasonalData": db_context["seasonalData"],
        "webSearchSummary": web_summary,
        "searchResultsCount": len(search_results),
    }, ensure_ascii=False)

    financial_data = json.dumps({
        "avgCategoryPrice": db_context["avgPrice"],
        "suggestedQuantity": scores.get("suggestedQuantity", quantity),
        "estimatedMonthlyRevenue": scores.get("estimatedMonthlyRevenue", 0),
        "breakEvenMonths": scores.get("breakEvenMonths", 0),
        "requestedQuantity": quantity,
        "requestedUnitPrice": unit_price,
    }, ensure_ascii=False)

    competitor_data = json.dumps({
        "inventoryStatus": db_context["inventoryStatus"],
        "recentDecisions": db_context["recentDecisions"],
    }, ensure_ascii=False)

    # Step f: Save ProductAnalysis to database
    analysis = ProductAnalysis(
        productName=product_name,
        category=category,
        quantity=quantity,
        unitPrice=unit_price,
        riskScore=scores["riskScore"],
        trendScore=scores["trendScore"],
        profitabilityScore=scores["profitabilityScore"],
        demandScore=scores["demandScore"],
        seasonalFitScore=scores["seasonalFitScore"],
        overallScore=scores["overallScore"],
        recommendation=scores["recommendation"],
        reasoning=scores["reasoning"],
        marketData=market_data,
        financialData=financial_data,
        competitorData=competitor_data,
        createdAt=datetime.utcnow(),
    )
    db.add(analysis)
    db.commit()
    db.refresh(analysis)

    # Step g: If recommendation is "approve", also create a Decision record
    if scores["recommendation"] == "approve":
        try:
            decision = Decision(
                decisionType="analysis_approve",
                productName=product_name,
                reasoning=scores["reasoning"],
                confidence=scores["overallScore"] / 100,
                decisionDate=datetime.utcnow(),
            )
            db.add(decision)
            db.commit()
        except Exception as e:
            logger.error(f"Failed to create auto-decision: {e}")

    # ── Return response based on caller type ──

    if is_trend:
        # Trend panel expects simplified response
        return {
            "overallScore": scores["overallScore"],
            "recommendation": _to_frontend_rec(scores["recommendation"]),
            "analysis": scores["reasoning"],
            "estimatedDemand": str(scores.get("suggestedQuantity", 0)),
            "competition": ", ".join(scores.get("riskFactors", [])[:3]) or "اطلاعاتی موجود نیست",
            "entryStrategy": scores.get("marketInsight", "") or "تحلیل کافی در دسترس نیست.",
        }

    # Orders panel expects full response with dimensions
    return {
        "id": analysis.id,
        "productName": analysis.productName,
        "category": analysis.category,
        "quantity": analysis.quantity,
        "unitPrice": analysis.unitPrice,
        "riskScore": analysis.riskScore,
        "trendScore": analysis.trendScore,
        "profitabilityScore": analysis.profitabilityScore,
        "demandScore": analysis.demandScore,
        "seasonalFitScore": analysis.seasonalFitScore,
        "overallScore": analysis.overallScore,
        "recommendation": _to_frontend_rec(analysis.recommendation),
        "reasoning": analysis.reasoning,
        "riskFactors": scores.get("riskFactors", []),
        "opportunities": scores.get("opportunities", []),
        "suggestedQuantity": scores.get("suggestedQuantity", 0),
        "estimatedMonthlyRevenue": scores.get("estimatedMonthlyRevenue", 0),
        "breakEvenMonths": scores.get("breakEvenMonths", 0),
        "marketInsight": scores.get("marketInsight", ""),
        "dimensions": {
            "risk": analysis.riskScore,
            "trend": analysis.trendScore,
            "profitability": analysis.profitabilityScore,
            "demand": analysis.demandScore,
            "seasonalFit": analysis.seasonalFitScore,
        },
        "marketData": _safe_json_parse(analysis.marketData),
        "financialData": _safe_json_parse(analysis.financialData),
        "competitorData": _safe_json_parse(analysis.competitorData),
        "createdAt": analysis.createdAt.isoformat() if analysis.createdAt else None,
    }