"""
Dashboard router - aggregates KPIs, charts, alerts, and recommendations
into a single GET /api/dashboard endpoint for the BizMind frontend.
"""

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import get_db
from models import Category, Product, Inventory, Sale, Decision, Order

router = APIRouter()

# Persian (Jalali) month names in order
PERSIAN_MONTHS = [
    "فروردین", "اردیبهشت", "خرداد",
    "تیر", "مرداد", "شهریور",
    "مهر", "آبان", "آذر",
    "دی", "بهمن", "اسفند",
]

# Persian season names
PERSIAN_SEASONS = {
    1: "بهار",    # Spring (Farvardin, Ordibehesht, Khordad)
    2: "تابستان",  # Summer (Tir, Mordad, Shahrivar)
    3: "پاییز",    # Fall (Mehr, Aban, Azar)
    4: "زمستان",  # Winter (Dey, Bahman, Esfand)
}


def gregorian_to_jalali_month(gy: int, gm: int, gd: int) -> int:
    """Convert a Gregorian date to the Jalali month number (1-12).

    Uses the well-known algorithmic conversion so we don't need the
    jdatetime third-party library.
    """
    g_days_in_month = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]

    jy = 979 if gy > 1600 else 0
    gy -= 1600 if gy > 1600 else 621
    gy2 = gy + 1 if gm > 2 else gy
    days = (
        365 * gy
        + (gy2 + 3) // 4
        - (gy2 + 99) // 100
        + (gy2 + 399) // 400
        - 80
        + gd
        + g_days_in_month[gm - 1]
    )
    jy += 33 * (days // 12053)
    days %= 12053
    jy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        jy += (days - 1) // 365
        days = (days - 1) % 365
    jm = 1 + (days // 31) if days < 186 else 7 + ((days - 186) // 30)
    return jm


def get_current_persian_season() -> str:
    """Determine the current Persian season based on today's Jalali month."""
    now = datetime.utcnow()
    jalali_month = gregorian_to_jalali_month(now.year, now.month, now.day)
    # Map Jalali month to season index: months 1-3 → spring, 4-6 → summer, etc.
    season_index = (jalali_month - 1) // 3 + 1
    return PERSIAN_SEASONS.get(season_index, "نامشخص")


def build_revenue_chart(db: Session, twelve_months_ago: datetime) -> list:
    """Build a 12-month revenue chart with Persian month labels.

    Returns an array of {month, revenue} sorted chronologically.
    """
    # Query monthly revenue totals for the last 12 months
    rows = db.execute(
        text(
            """
            SELECT strftime('%Y-%m', saleDate) AS month_key,
                   COALESCE(SUM(revenue), 0)    AS revenue
            FROM Sale
            WHERE saleDate >= :cutoff
            GROUP BY month_key
            ORDER BY month_key
            """
        ),
        {"cutoff": twelve_months_ago},
    ).fetchall()

    revenue_by_key = {row.month_key: row.revenue for row in rows}

    # Build the 12-month list going backwards from the previous month
    chart = []
    now = datetime.utcnow()
    for i in range(11, -1, -1):
        ref = now - timedelta(days=i * 30)
        month_key = ref.strftime("%Y-%m")
        jalali_m = gregorian_to_jalali_month(ref.year, ref.month, ref.day)
        chart.append({
            "month": PERSIAN_MONTHS[jalali_m - 1],
            "revenue": round(revenue_by_key.get(month_key, 0), 2),
        })

    return chart


def build_top_products(db: Session, six_months_ago: datetime) -> list:
    """Return top 5 products by revenue in the last 6 months with trend.

    Trend is determined by comparing the last 3 months vs. the 3 months
    before that for each product.
    """
    top_rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name AS category,
                   SUM(s.revenue)  AS revenue,
                   SUM(s.quantity) AS quantity,
                   s.productId
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :cutoff
            GROUP BY s.productId
            ORDER BY revenue DESC
            LIMIT 5
            """
        ),
        {"cutoff": six_months_ago},
    ).fetchall()

    # Date boundaries for trend comparison (last 3 months vs. prior 3 months)
    three_months_ago = datetime.utcnow() - timedelta(days=90)
    six_months_ago_exact = datetime.utcnow() - timedelta(days=180)

    result = []
    for row in top_rows:
        # Recent 3-month revenue
        recent = db.execute(
            text(
                """
                SELECT COALESCE(SUM(revenue), 0) AS rev
                FROM Sale
                WHERE productId = :pid AND saleDate >= :start
                """
            ),
            {"pid": row.productId, "start": three_months_ago},
        ).fetchone()

        # Prior 3-month revenue
        prior = db.execute(
            text(
                """
                SELECT COALESCE(SUM(revenue), 0) AS rev
                FROM Sale
                WHERE productId = :pid
                  AND saleDate >= :start AND saleDate < :end
                """
            ),
            {"pid": row.productId, "start": six_months_ago_exact, "end": three_months_ago},
        ).fetchone()

        recent_rev = recent.rev if recent else 0
        prior_rev = prior.rev if prior else 0

        if prior_rev > 0:
            change_pct = (recent_rev - prior_rev) / prior_rev
            trend = "up" if change_pct > 0.05 else ("down" if change_pct < -0.05 else "stable")
        elif recent_rev > 0:
            trend = "up"
        else:
            trend = "stable"

        result.append({
            "name": row.name,
            "category": row.category,
            "revenue": round(row.revenue, 2),
            "quantity": row.quantity,
            "trend": trend,
        })

    return result


def build_low_stock_alerts(db: Session) -> list:
    """List products where stock quantity is at or below 2× the minimum threshold."""
    rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name   AS category,
                   i.quantity,
                   i.minThreshold,
                   p.unit
            FROM Inventory i
            JOIN Product p  ON i.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE p.isActive = 1
              AND i.quantity <= i.minThreshold * 2
            ORDER BY i.quantity ASC
            """
        ),
    ).fetchall()

    return [
        {
            "name": row.name,
            "category": row.category,
            "quantity": row.quantity,
            "minThreshold": row.minThreshold,
            "unit": row.unit,
        }
        for row in rows
    ]


def build_recommendations(
    critical_count: int,
    low_count: int,
    total_revenue: float,
    top_products: list,
) -> list:
    """Generate 3-4 Persian-language recommendations based on dashboard data.

    The logic inspects the actual KPIs and product trends to produce
    context-aware suggestions in an AI-advisory style.
    """
    recs = []

    # Critical stock recommendation
    if critical_count > 0:
        recs.append(
            f"توجه: {critical_count} محصول در سطح بحرانی موجودی قرار دارند. "
            "پیشنهاد می‌شود فوراً سفارش تأمین مجدد برای این اقلام ثبت شود."
        )
    elif low_count > 0:
        recs.append(
            f"{low_count} محصول موجودی پایینی دارند. "
            "برنامه‌ریزی برای سفارش‌دهی به‌موقع توصیه می‌شود."
        )

    # Revenue growth recommendation
    if total_revenue > 0:
        recs.append(
            f"درآمد ۶ ماه اخیر {total_revenue:,.0f} واحد پولی بوده است. "
            "تحلیل روند فروش ماهانه برای برنامه‌ریزی فصلی مفید خواهد بود."
        )

    # Top product recommendation
    if top_products:
        best = top_products[0]
        recs.append(
            f"پرفروش‌ترین محصول ({best['name']}) با رشد {best['trend']} روبرو است. "
            "تخصیص بودجه تبلیغاتی بیشتر به این محصول سودآوری را افزایش می‌دهد."
        )

    # Seasonal recommendation
    season = get_current_persian_season()
    recs.append(
        f"فصل جاری «{season}» است. "
        "بررسی تطابق موجودی با تقاضای فصلی و تنظیم سفارشات پیشنهاد می‌شود."
    )

    # Return at most 4 recommendations
    return recs[:4]


def build_trend_data(db: Session, six_months_ago: datetime) -> dict:
    """Generate trending keywords and market signals from recent sales data.

    Analyses the fastest-growing categories and products to produce
    dynamic trend information.
    """
    # Top growing categories (compare last 3 months vs. prior 3 months)
    three_months_ago = datetime.utcnow() - timedelta(days=90)
    six_months_ago_exact = datetime.utcnow() - timedelta(days=180)

    recent_categories = db.execute(
        text(
            """
            SELECT c.name AS category, COALESCE(SUM(s.revenue), 0) AS revenue
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :start
            GROUP BY c.name
            """
        ),
        {"start": three_months_ago},
    ).fetchall()

    prior_categories = db.execute(
        text(
            """
            SELECT c.name AS category, COALESCE(SUM(s.revenue), 0) AS revenue
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :start AND s.saleDate < :end
            GROUP BY c.name
            """
        ),
        {"start": six_months_ago_exact, "end": three_months_ago},
    ).fetchall()

    recent_map = {r.category: r.revenue for r in recent_categories}
    prior_map = {r.category: r.revenue for r in prior_categories}
    all_categories = list(set(recent_map.keys()) | set(prior_map.keys()))

    # Build trending keywords from category growth
    trending_keywords = []
    for cat in all_categories:
        recent_rev = recent_map.get(cat, 0)
        prior_rev = prior_map.get(cat, 0)
        if prior_rev > 0:
            growth = round(((recent_rev - prior_rev) / prior_rev) * 100, 1)
        elif recent_rev > 0:
            growth = 100.0
        else:
            growth = 0.0

        trend = "up" if growth > 5 else ("down" if growth < -5 else "stable")
        trending_keywords.append({
            "keyword": cat,
            "trend": trend,
            "growth": growth,
        })

    # Sort by absolute growth descending and take top 5
    trending_keywords.sort(key=lambda x: abs(x["growth"]), reverse=True)
    trending_keywords = trending_keywords[:5]

    # Build market signals based on overall sales momentum
    total_recent = sum(recent_map.values())
    total_prior = sum(prior_map.values())

    market_signals = []
    if total_prior > 0:
        overall_growth = ((total_recent - total_prior) / total_prior) * 100
    else:
        overall_growth = 0.0

    # Signal 1: overall market direction
    if overall_growth > 10:
        market_signals.append({
            "signal": "رشد کلی بازار",
            "source": "تحلیل درآمد فروش",
            "impact": "high",
            "description": f"درآمد فروش در سه ماه اخیر {overall_growth:.1f}٪ رشد داشته است.",
        })
    elif overall_growth < -10:
        market_signals.append({
            "signal": "کاهش کلی بازار",
            "source": "تحلیل درآمد فروش",
            "impact": "high",
            "description": f"درآمد فروش در سه ماه اخیر {abs(overall_growth):.1f}٪ کاهش داشته است.",
        })
    else:
        market_signals.append({
            "signal": "ثبات بازار",
            "source": "تحلیل درآمد فروش",
            "impact": "medium",
            "description": "بازار در وضعیت باثبات قرار دارد.",
        })

    # Signal 2: top growing category
    if trending_keywords and trending_keywords[0]["growth"] != 0:
        top_kw = trending_keywords[0]
        market_signals.append({
            "signal": f"رشد دسته «{top_kw['keyword']}»",
            "source": "تحلیل دسته‌بندی‌ها",
            "impact": "high" if abs(top_kw["growth"]) > 20 else "medium",
            "description": (
                f"دسته‌بندی {top_kw['keyword']} با {top_kw['growth']}٪ "
                f"تغییر {'رشد' if top_kw['growth'] > 0 else 'کاهش'} داشته است."
            ),
        })

    # Signal 3: seasonal signal
    season = get_current_persian_season()
    market_signals.append({
        "signal": f"شروع فصل {season}",
        "source": "تقویم فصلی",
        "impact": "medium",
        "description": f"ورود به فصل {season} ممکن است بر تقاضای محصولات تأثیر بگذارد.",
    })

    return {
        "trendingKeywords": trending_keywords,
        "marketSignals": market_signals,
    }


def build_recent_decisions(db: Session) -> list:
    """Fetch the 5 most recent decisions from the database."""
    rows = db.execute(
        text(
            """
            SELECT id, decisionType, productName, reasoning,
                   confidence, decisionDate
            FROM Decision
            ORDER BY decisionDate DESC
            LIMIT 5
            """
        ),
    ).fetchall()

    return [
        {
            "id": row.id,
            "decisionType": row.decisionType,
            "productName": row.productName,
            "reasoning": row.reasoning,
            "confidence": row.confidence,
            "decisionDate": row.decisionDate.isoformat() if row.decisionDate else None,
        }
        for row in rows
    ]


@router.get("/dashboard")
def get_dashboard(db: Session = Depends(get_db)):
    """Single endpoint that returns all dashboard data as one JSON object.

    Response shape:
    {
        kpi: {...},
        revenueChart: [...],
        topProducts: [...],
        lowStockAlerts: [...],
        recommendations: [...],
        trendData: {...},
        currentSeason: str,
        recentDecisions: [...],
    }
    """
    now = datetime.utcnow()
    six_months_ago = now - timedelta(days=180)
    twelve_months_ago = now - timedelta(days=365)

    # ── KPIs ────────────────────────────────────────────────
    total_products = db.execute(
        text("SELECT COUNT(*) AS cnt FROM Product WHERE isActive = 1"),
    ).fetchone().cnt

    low_stock = db.execute(
        text(
            """
            SELECT COUNT(*) AS cnt
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1 AND i.quantity <= i.minThreshold * 2
            """
        ),
    ).fetchone().cnt

    critical_stock = db.execute(
        text(
            """
            SELECT COUNT(*) AS cnt
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1 AND i.quantity <= i.minThreshold
            """
        ),
    ).fetchone().cnt

    total_revenue_6m = db.execute(
        text(
            "SELECT COALESCE(SUM(revenue), 0) AS total FROM Sale WHERE saleDate >= :cutoff"
        ),
        {"cutoff": six_months_ago},
    ).fetchone().total

    avg_order_value = db.execute(
        text('SELECT COALESCE(AVG(unitPrice * quantity), 0) AS avg_val FROM "Order"'),
    ).fetchone().avg_val

    kpi = {
        "totalProducts": total_products,
        "lowStock": low_stock,
        "criticalStock": critical_stock,
        "totalRevenue6m": round(total_revenue_6m, 2),
        "avgOrderValue": round(avg_order_value, 2),
    }

    # ── Revenue chart (last 12 months) ─────────────────────
    revenue_chart = build_revenue_chart(db, twelve_months_ago)

    # ── Top 5 products by revenue (last 6 months) ──────────
    top_products = build_top_products(db, six_months_ago)

    # ── Low stock alerts ───────────────────────────────────
    low_stock_alerts = build_low_stock_alerts(db)

    # ── Recommendations (Persian) ──────────────────────────
    recommendations = build_recommendations(
        critical_count=critical_stock,
        low_count=low_stock,
        total_revenue=total_revenue_6m,
        top_products=top_products,
    )

    # ── Trend data ─────────────────────────────────────────
    trend_data = build_trend_data(db, six_months_ago)

    # ── Current Persian season ─────────────────────────────
    current_season = get_current_persian_season()

    # ── Recent decisions ───────────────────────────────────
    recent_decisions = build_recent_decisions(db)

    return {
        "kpi": kpi,
        "revenueChart": revenue_chart,
        "topProducts": top_products,
        "lowStockAlerts": low_stock_alerts,
        "recommendations": recommendations,
        "trendData": trend_data,
        "currentSeason": current_season,
        "recentDecisions": recent_decisions,
    }