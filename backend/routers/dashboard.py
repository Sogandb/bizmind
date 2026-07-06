"""
Dashboard router - aggregates KPIs, charts, alerts, and recommendations
into a single GET /api/dashboard endpoint for the BizMind frontend.

Returns a FLAT JSON object with fields consumed directly by the home
dashboard, plus nested `salesData`, `inventoryData`, `trendData`, and
`weeklyReport` objects consumed by their respective panels.
"""

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import get_db

router = APIRouter()

# ---------------------------------------------------------------------------
# Persian (Jalali) calendar helpers
# ---------------------------------------------------------------------------

PERSIAN_MONTHS = [
    "فروردین", "اردیبهشت", "خرداد",
    "تیر", "مرداد", "شهریور",
    "مهر", "آبان", "آذر",
    "دی", "بهمن", "اسفند",
]

PERSIAN_SEASONS = {
    1: "بهار",    # Spring  (Farvardin, Ordibehesht, Khordad)
    2: "تابستان",  # Summer (Tir, Mordad, Shahrivar)
    3: "پاییز",    # Fall   (Mehr, Aban, Azar)
    4: "زمستان",  # Winter (Dey, Bahman, Esfand)
}

# Map Jalali month number → season number (1=spring … 4=winter)
_JALALI_MONTH_TO_SEASON = {}
for _s in range(1, 5):
    for _m in range((_s - 1) * 3 + 1, _s * 3 + 1):
        _JALALI_MONTH_TO_SEASON[_m] = _s

# Persian week-name prefixes used in the period string
PERSIAN_WEEK_NAMES = ["اول", "دوم", "سوم", "چهارم"]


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


def gregorian_to_jalali_year(gy: int, gm: int, gd: int) -> int:
    """Convert a Gregorian date to the Jalali year.

    Reuses the same algorithm as gregorian_to_jalali_month but returns
    the computed year.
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
    return jy


def get_current_persian_season() -> str:
    """Determine the current Persian season based on today's Jalali month."""
    now = datetime.utcnow()
    jalali_month = gregorian_to_jalali_month(now.year, now.month, now.day)
    season_index = _JALALI_MONTH_TO_SEASON.get(jalali_month, 1)
    return PERSIAN_SEASONS.get(season_index, "نامشخص")


def _persian_season_index() -> int:
    """Return the numeric season index (1-4) for today."""
    now = datetime.utcnow()
    jm = gregorian_to_jalali_month(now.year, now.month, now.day)
    return _JALALI_MONTH_TO_SEASON.get(jm, 1)


def _persian_digits(num: int) -> str:
    """Convert an integer to Persian (Eastern Arabic) numeral string."""
    persian_digits_map = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
    return str(num).translate(persian_digits_map)


# ---------------------------------------------------------------------------
# Seasonal demand mapping
# ---------------------------------------------------------------------------

# Categories whose demand is HIGH in a given season.
# Keys are category names (as stored in the Category table).
# Values are sets of season indices where demand is high.
# بذر / تجهیزات آبیاری → high in spring (بهار)
# سموم / کود → high in summer (تابستان)
# These are heuristic defaults; you can extend the map.
_HIGH_DEMAND_MAP = {
    1: {"بذر", "تجهیزات آبیاری", "notaledar"},  # Spring
    2: {"سموم", "کود", "سموم و کود"},              # Summer
    3: set(),                                        # Fall
    4: set(),                                        # Winter
}

# Categories with medium demand in each season (everything not high/low → medium)
_LOW_DEMAND_SEASONS = {
    1: set(),   # nothing is explicitly low in spring
    2: {"بذر"},  # seeds are less demanded in summer
    3: {"تجهیزات آبیاری", "سموم"},
    4: {"سموم", "کود", "بذر"},
}


def _seasonal_demand(category: str, season_idx: int) -> str:
    """Return 'high', 'medium', or 'low' for a category in the given season."""
    high_cats = _HIGH_DEMAND_MAP.get(season_idx, set())
    if category in high_cats:
        return "high"
    low_cats = _LOW_DEMAND_SEASONS.get(season_idx, set())
    if category in low_cats:
        return "low"
    return "medium"


# ---------------------------------------------------------------------------
# Helper: revenue trend (12 months, YYYY-MM format)
# ---------------------------------------------------------------------------

def _build_revenue_trend(db: Session, twelve_months_ago: datetime) -> list:
    """Build a 12-month revenue trend array.

    Each entry has `month` in 'YYYY-MM' format and `revenue` as a float.
    The frontend converts month keys to Persian names via its own mapping.
    """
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
    trend = []
    now = datetime.utcnow()
    for i in range(11, -1, -1):
        ref = now - timedelta(days=i * 30)
        month_key = ref.strftime("%Y-%m")
        trend.append({
            "month": month_key,
            "revenue": round(revenue_by_key.get(month_key, 0), 2),
        })

    return trend


# ---------------------------------------------------------------------------
# Helper: top products (for home dashboard + sales panel)
# ---------------------------------------------------------------------------

def _build_top_products(db: Session, six_months_ago: datetime) -> list:
    """Return top 5 products by revenue in the last 6 months.

    Each entry: { name, totalSold, revenue, category }
    """
    rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name AS category,
                   SUM(s.revenue)  AS revenue,
                   SUM(s.quantity) AS total_sold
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

    return [
        {
            "name": row.name,
            "totalSold": row.total_sold or 0,
            "revenue": round(row.revenue or 0, 2),
            "category": row.category,
        }
        for row in rows
    ]


# ---------------------------------------------------------------------------
# Helper: low stock alerts
# ---------------------------------------------------------------------------

def _build_low_stock_alerts(db: Session) -> list:
    """List products where stock <= 2× minThreshold.

    Severity rules:
      - 'critical' if quantity <= minThreshold
      - 'warning'  if quantity <= minThreshold * 2 (but above minThreshold)
    """
    rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name   AS category,
                   i.quantity,
                   i.minThreshold
            FROM Inventory i
            JOIN Product p  ON i.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE p.isActive = 1
              AND i.quantity <= i.minThreshold * 2
            ORDER BY i.quantity ASC
            """
        ),
    ).fetchall()

    alerts = []
    for row in rows:
        if row.quantity <= row.minThreshold:
            severity = "critical"
        else:
            severity = "warning"
        alerts.append({
            "name": row.name,
            "stock": row.quantity,
            "minStock": row.minThreshold,
            "category": row.category,
            "severity": severity,
        })
    return alerts


# ---------------------------------------------------------------------------
# Helper: recommendations (home dashboard)
# ---------------------------------------------------------------------------

def _build_recommendations(
    critical_count: int,
    low_count: int,
    total_revenue: float,
    top_products: list,
) -> list:
    """Generate 3-4 Persian-language recommendations based on dashboard data."""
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
            f"پرفروش‌ترین محصول ({best['name']}) با فروش {best['totalSold']:,} عدد. "
            "تخصیص بودجه تبلیغاتی بیشتر به این محصول سودآوری را افزایش می‌دهد."
        )

    # Seasonal recommendation
    season = get_current_persian_season()
    recs.append(
        f"فصل جاری «{season}» است. "
        "بررسی تطابق موجودی با تقاضای فصلی و تنظیم سفارشات پیشنهاد می‌شود."
    )

    return recs[:4]


# ---------------------------------------------------------------------------
# Helper: sales data (sales panel)
# ---------------------------------------------------------------------------

def _build_sales_data(db: Session, six_months_ago: datetime) -> dict:
    """Build the `salesData` object consumed by the Sales Panel.

    Fields:
      - topProducts:    top 5 by revenue
      - lowProducts:    bottom 5 by revenue
      - seasonalPattern: avg revenue per sale per season
      - anomalies:      sales spikes / drops with Persian descriptions
      - categoryPerformance: total quantity sold + revenue per category
    """
    # --- topProducts (reuse same query) ---
    top_rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name AS category,
                   SUM(s.revenue)  AS revenue,
                   SUM(s.quantity) AS total_sold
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

    top_products = [
        {
            "name": r.name,
            "totalSold": r.total_sold or 0,
            "revenue": round(r.revenue or 0, 2),
            "category": r.category,
        }
        for r in top_rows
    ]

    # --- lowProducts (bottom 5 by revenue) ---
    low_rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name AS category,
                   SUM(s.revenue)  AS revenue,
                   SUM(s.quantity) AS total_sold
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :cutoff
            GROUP BY s.productId
            ORDER BY revenue ASC
            LIMIT 5
            """
        ),
        {"cutoff": six_months_ago},
    ).fetchall()

    low_products = [
        {
            "name": r.name,
            "totalSold": r.total_sold or 0,
            "revenue": round(r.revenue or 0, 2),
            "category": r.category,
        }
        for r in low_rows
    ]

    # --- seasonalPattern (avg revenue per sale, per season) ---
    season_rows = db.execute(
        text(
            """
            SELECT season,
                   COUNT(*)              AS sale_count,
                   COALESCE(SUM(revenue), 0) AS total_revenue
            FROM Sale
            WHERE saleDate >= :cutoff AND season IS NOT NULL AND season != ''
            GROUP BY season
            """
        ),
        {"cutoff": six_months_ago},
    ).fetchall()

    seasonal_pattern = []
    for r in season_rows:
        avg_sales = round(r.total_revenue / r.sale_count, 2) if r.sale_count > 0 else 0
        seasonal_pattern.append({
            "season": r.season,
            "avgSales": avg_sales,
        })

    # --- anomalies (products with unusual sales patterns) ---
    # Compare each product's monthly revenue to its overall average.
    # If a month deviates significantly, flag it.
    all_product_sales = db.execute(
        text(
            """
            SELECT p.name,
                   strftime('%Y-%m', s.saleDate) AS month_key,
                   SUM(s.revenue)                AS month_revenue
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            WHERE s.saleDate >= :cutoff
            GROUP BY s.productId, month_key
            """
        ),
        {"cutoff": six_months_ago},
    ).fetchall()

    # Build per-product monthly revenue map
    product_months: dict[str, list[float]] = {}
    product_month_detail: dict[str, dict[str, float]] = {}
    for r in all_product_sales:
        product_months.setdefault(r.name, []).append(r.month_revenue or 0)
        product_month_detail.setdefault(r.name, {})[r.month_key] = r.month_revenue or 0

    anomalies = []
    for pname, revenues in product_months.items():
        if len(revenues) < 2:
            continue
        avg_rev = sum(revenues) / len(revenues)
        if avg_rev == 0:
            continue
        for mk, rev in product_month_detail[pname].items():
            change_pct = abs(rev - avg_rev) / avg_rev
            if change_pct >= 0.5:  # 50%+ deviation
                if rev > avg_rev:
                    anomaly_type = "spike"
                    # Persian description: e.g. "فروش ۲ برابر میانگین"
                    multiplier = round(rev / avg_rev, 1)
                    description = f"فروش {multiplier} برابر میانگین"
                    severity = "high"
                else:
                    anomaly_type = "drop"
                    drop_pct = round(change_pct * 100)
                    description = f"کاهش {drop_pct}٪ فروش"
                    severity = "high" if change_pct > 0.5 else "medium"
                anomalies.append({
                    "product": pname,
                    "type": anomaly_type,
                    "description": description,
                    "severity": severity,
                })

    # Sort anomalies by severity (high first) and take top 5
    severity_order = {"high": 0, "medium": 1, "low": 2}
    anomalies.sort(key=lambda x: severity_order.get(x["severity"], 99))
    anomalies = anomalies[:5]

    # --- categoryPerformance (total qty sold + total revenue per category) ---
    cat_rows = db.execute(
        text(
            """
            SELECT c.name AS category,
                   SUM(s.quantity) AS sales,
                   SUM(s.revenue) AS revenue
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :cutoff
            GROUP BY c.id
            ORDER BY revenue DESC
            """
        ),
        {"cutoff": six_months_ago},
    ).fetchall()

    category_performance = [
        {
            "category": r.category,
            "sales": r.sales or 0,
            "revenue": round(r.revenue or 0, 2),
        }
        for r in cat_rows
    ]

    return {
        "topProducts": top_products,
        "lowProducts": low_products,
        "seasonalPattern": seasonal_pattern,
        "anomalies": anomalies,
        "categoryPerformance": category_performance,
    }


# ---------------------------------------------------------------------------
# Helper: inventory data (inventory panel)
# ---------------------------------------------------------------------------

def _build_inventory_data(db: Session) -> dict:
    """Build the `inventoryData` object consumed by the Inventory Panel.

    Fields:
      - items: full inventory list with seasonal demand flag
      - categories: unique category names
      - reorderSuggestions: products that need reordering
    """
    season_idx = _persian_season_index()

    # All inventory items joined with product and category
    rows = db.execute(
        text(
            """
            SELECT p.name,
                   c.name      AS category,
                   i.quantity   AS stock,
                   i.minThreshold AS min_stock,
                   p.unit,
                   p.price     AS unit_price,
                   i.lastRestocked
            FROM Inventory i
            JOIN Product p  ON i.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE p.isActive = 1
            ORDER BY c.name, p.name
            """
        ),
    ).fetchall()

    items = []
    categories_set = set()
    for r in rows:
        categories_set.add(r.category)
        demand = _seasonal_demand(r.category, season_idx)
        items.append({
            "name": r.name,
            "category": r.category,
            "stock": r.stock or 0,
            "minStock": r.min_stock or 0,
            "unit": r.unit or "",
            "unitPrice": round(r.unit_price or 0, 2),
            "lastRestocked": r.lastRestocked.isoformat() if hasattr(r.lastRestocked, 'isoformat') else (r.lastRestocked or ""),
            "seasonalDemand": demand,
        })

    categories = sorted(categories_set)

    # Reorder suggestions: products where stock <= minThreshold
    reorder_rows = db.execute(
        text(
            """
            SELECT p.name,
                   i.quantity,
                   i.minThreshold
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1
              AND i.quantity <= i.minThreshold
            ORDER BY i.quantity ASC
            """
        ),
    ).fetchall()

    reorder_suggestions = []
    for r in reorder_rows:
        # Suggested quantity = enough to reach 3× minThreshold
        suggested = (r.minThreshold * 3) - r.quantity
        if suggested <= 0:
            suggested = r.minThreshold
        reason = f"موجودی ({r.quantity}) کمتر از حداقل ({r.minThreshold}) است. پیشنهاد تأمین {_persian_digits(suggested)} واحد."
        reorder_suggestions.append({
            "product": r.name,
            "currentStock": r.quantity,
            "suggestedQty": suggested,
            "reason": reason,
        })

    return {
        "items": items,
        "categories": categories,
        "reorderSuggestions": reorder_suggestions,
    }


# ---------------------------------------------------------------------------
# Helper: trend data (trend panel) – KEPT UNCHANGED
# ---------------------------------------------------------------------------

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


# ---------------------------------------------------------------------------
# Helper: weekly report (report panel)
# ---------------------------------------------------------------------------

def _build_weekly_report(db: Session) -> dict:
    """Build the `weeklyReport` object consumed by the Report Panel.

    Generates the report from the last 7 days of data.
    """
    now = datetime.utcnow()
    seven_days_ago = now - timedelta(days=7)

    # --- Period string (Jalali month + week number) ---
    jalali_month = gregorian_to_jalali_month(now.year, now.month, now.day)
    jalali_year = gregorian_to_jalali_year(now.year, now.month, now.day)
    # Week number within the month (1-based, each week = 7 days from month start)
    day_of_month_estimate = now.day  # approximate
    week_in_month = min((day_of_month_estimate - 1) // 7, 3)  # 0-3 → clamp to 3
    week_name = PERSIAN_WEEK_NAMES[week_in_month]
    month_name = PERSIAN_MONTHS[jalali_month - 1]
    period = f"هفته {week_name} {month_name} {_persian_digits(jalali_year)}"

    # --- Aggregate stats for the last 7 days ---
    total_revenue = db.execute(
        text(
            "SELECT COALESCE(SUM(revenue), 0) AS total FROM Sale WHERE saleDate >= :cutoff"
        ),
        {"cutoff": seven_days_ago},
    ).fetchone().total or 0

    total_qty = db.execute(
        text(
            "SELECT COALESCE(SUM(quantity), 0) AS total FROM Sale WHERE saleDate >= :cutoff"
        ),
        {"cutoff": seven_days_ago},
    ).fetchone().total or 0

    sale_count = db.execute(
        text(
            "SELECT COUNT(*) AS cnt FROM Sale WHERE saleDate >= :cutoff"
        ),
        {"cutoff": seven_days_ago},
    ).fetchone().cnt or 0

    low_stock_count = db.execute(
        text(
            """
            SELECT COUNT(*) AS cnt
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1 AND i.quantity <= i.minThreshold
            """
        ),
    ).fetchone().cnt or 0

    # Compare to previous 7 days for trend
    fourteen_days_ago = now - timedelta(days=14)
    prev_revenue = db.execute(
        text(
            """
            SELECT COALESCE(SUM(revenue), 0) AS total
            FROM Sale
            WHERE saleDate >= :start AND saleDate < :end
            """
        ),
        {"start": fourteen_days_ago, "end": seven_days_ago},
    ).fetchone().total or 0

    if prev_revenue > 0:
        rev_change = round(((total_revenue - prev_revenue) / prev_revenue) * 100, 1)
    elif total_revenue > 0:
        rev_change = 100.0
    else:
        rev_change = 0.0

    revenue_trend = "up" if rev_change > 5 else ("down" if rev_change < -5 else "stable")

    # --- Summary (Persian) ---
    if sale_count > 0:
        avg_order = round(total_revenue / sale_count, 0)
        summary = (
            f"در هفته گذشته {sale_count:,} فروش به ارزش {_persian_digits(int(total_revenue))} "
            f"واحد پولی ثبت شده و {_persian_digits(int(total_qty))} عدد محصول فروخته شده است. "
            f"میانگین درآمد هر فروش {_persian_digits(int(avg_order))} واحد پولی بوده است."
        )
    else:
        summary = "در هفته گذشته فروشی ثبت نشده است."

    if rev_change > 5:
        summary += f" درآمد نسبت به هفته قبل {_persian_digits(int(abs(rev_change)))}٪ رشد داشته است."
    elif rev_change < -5:
        summary += f" درآمد نسبت به هفته قبل {_persian_digits(int(abs(rev_change)))}٪ کاهش داشته است."

    # --- Key metrics ---
    key_metrics = [
        {
            "label": "درآمد هفتگی",
            "value": f"{_persian_digits(int(total_revenue))}",
            "trend": revenue_trend,
        },
        {
            "label": "تعداد فروش",
            "value": f"{_persian_digits(sale_count)}",
            "trend": revenue_trend,
        },
        {
            "label": "تعداد اقلام فروخته",
            "value": f"{_persian_digits(int(total_qty))}",
        },
        {
            "label": "محصولات بحرانی",
            "value": f"{_persian_digits(low_stock_count)}",
            "trend": "down" if low_stock_count > 0 else "stable",
        },
    ]

    # --- Top product this week for highlights ---
    top_product_row = db.execute(
        text(
            """
            SELECT p.name, SUM(s.revenue) AS rev
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            WHERE s.saleDate >= :cutoff
            GROUP BY s.productId
            ORDER BY rev DESC
            LIMIT 1
            """
        ),
        {"cutoff": seven_days_ago},
    ).fetchone()

    # --- Highlights ---
    highlights = []
    if total_revenue > 0:
        highlights.append(
            f"ثبت {_persian_digits(sale_count)} فروش موفق در این هفته"
        )
    if top_product_row and top_product_row.rev:
        highlights.append(
            f"پرفروش‌ترین محصول: {top_product_row.name} با درآمد {_persian_digits(int(top_product_row.rev))}"
        )
    if revenue_trend == "up":
        highlights.append(
            f"رشد {_persian_digits(int(abs(rev_change)))}٪ درآمد نسبت به هفته قبل"
        )
    if low_stock_count == 0:
        highlights.append("تمام محصولات در سطح مطلوب موجودی قرار دارند")

    if not highlights:
        highlights.append("هفته بدون رویداد خاص")

    # --- Concerns ---
    concerns = []
    if low_stock_count > 0:
        concerns.append(
            f"{_persian_digits(low_stock_count)} محصول در سطح بحرانی موجودی هستند"
        )
    if revenue_trend == "down" and prev_revenue > 0:
        concerns.append(
            f"کاهش {_persian_digits(int(abs(rev_change)))}٪ درآمد نسبت به هفته قبل"
        )
    if sale_count == 0:
        concerns.append("عدم ثبت فروش در هفته جاری")

    if not concerns:
        concerns.append("هیچ دغدغه‌ای در این هفته ثبت نشده")

    # --- Recommendations ---
    recommendations = []
    if low_stock_count > 0:
        recommendations.append(
            "بررسی فوری موجودی محصولات بحرانی و ثبت سفارش تأمین"
        )
    if revenue_trend == "down":
        recommendations.append(
            "بررسی دلایل کاهش فروش و اجرای برنامه‌های تشویقی"
        )
    season = get_current_persian_season()
    recommendations.append(
        f"هماهنگی موجودی با تقاضای فصلی ({season})"
    )
    if total_revenue > 0:
        recommendations.append(
            "تمرکز بر محصولات پرفروش برای افزایش سودآوری"
        )

    # --- Decision memory (last 5 decisions) ---
    decision_rows = db.execute(
        text(
            """
            SELECT decisionType, productName, reasoning, decisionDate
            FROM Decision
            ORDER BY decisionDate DESC
            LIMIT 5
            """
        ),
    ).fetchall()

    decision_memory = []
    for d in decision_rows:
        # Determine impact based on decision type
        dtype = (d.decisionType or "").lower()
        if "reject" in dtype or "cancel" in dtype:
            impact = "negative"
        elif "approve" in dtype or "order" in dtype:
            impact = "positive"
        else:
            impact = "neutral"

        decision_text = f"{d.decisionType} - {d.productName}" if d.productName else d.decisionType
        outcome = d.reasoning or "بدون توضیح"

        decision_memory.append({
            "date": d.decisionDate.isoformat() if hasattr(d.decisionDate, 'isoformat') else (d.decisionDate or ""),
            "decision": decision_text,
            "outcome": outcome[:100],  # truncate long reasoning
            "impact": impact,
        })

    return {
        "period": period,
        "summary": summary,
        "keyMetrics": key_metrics,
        "highlights": highlights,
        "concerns": concerns,
        "recommendations": recommendations,
        "decisionMemory": decision_memory,
    }


# ---------------------------------------------------------------------------
# Main endpoint
# ---------------------------------------------------------------------------

@router.get("/dashboard")
def get_dashboard(db: Session = Depends(get_db)):
    """Single endpoint that returns ALL dashboard data as one FLAT JSON object.

    The response is a flat object with these top-level fields:
      - Home dashboard:  totalProducts, lowStockCount, sixMonthRevenue,
                         inventoryStatus, topProducts, lowStockAlerts,
                         revenueTrend, recommendations
      - Sales panel:     salesData
      - Inventory panel: inventoryData
      - Trend panel:     trendData
      - Report panel:    weeklyReport
    """
    now = datetime.utcnow()
    six_months_ago = now - timedelta(days=180)
    twelve_months_ago = now - timedelta(days=365)

    # ── Home dashboard: KPI counts ──────────────────────
    total_products = db.execute(
        text("SELECT COUNT(*) AS cnt FROM Product WHERE isActive = 1"),
    ).fetchone().cnt

    low_stock_count = db.execute(
        text(
            """
            SELECT COUNT(*) AS cnt
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1 AND i.quantity <= i.minThreshold * 2
            """
        ),
    ).fetchone().cnt

    critical_stock_count = db.execute(
        text(
            """
            SELECT COUNT(*) AS cnt
            FROM Inventory i
            JOIN Product p ON i.productId = p.id
            WHERE p.isActive = 1 AND i.quantity <= i.minThreshold
            """
        ),
    ).fetchone().cnt

    six_month_revenue = db.execute(
        text(
            "SELECT COALESCE(SUM(revenue), 0) AS total FROM Sale WHERE saleDate >= :cutoff"
        ),
        {"cutoff": six_months_ago},
    ).fetchone().total or 0

    # ── Inventory status ────────────────────────────────
    # 'critical' if criticalStock > 3, 'warning' if lowStock > 0, else 'healthy'
    if critical_stock_count > 3:
        inventory_status = "critical"
    elif low_stock_count > 0:
        inventory_status = "warning"
    else:
        inventory_status = "healthy"

    # ── Home dashboard: top products ────────────────────
    top_products = _build_top_products(db, six_months_ago)

    # ── Home dashboard: low stock alerts ────────────────
    low_stock_alerts = _build_low_stock_alerts(db)

    # ── Home dashboard: revenue trend (12 months) ───────
    revenue_trend = _build_revenue_trend(db, twelve_months_ago)

    # ── Home dashboard: recommendations ─────────────────
    recommendations = _build_recommendations(
        critical_count=critical_stock_count,
        low_count=low_stock_count,
        total_revenue=six_month_revenue,
        top_products=top_products,
    )

    # ── Sales panel data ────────────────────────────────
    sales_data = _build_sales_data(db, six_months_ago)

    # ── Inventory panel data ────────────────────────────
    inventory_data = _build_inventory_data(db)

    # ── Trend panel data (existing function, unchanged) ─
    trend_data = build_trend_data(db, six_months_ago)

    # ── Report panel data ───────────────────────────────
    weekly_report = _build_weekly_report(db)

    # ── Assemble flat response ──────────────────────────
    return {
        # --- Home dashboard (read directly) ---
        "totalProducts": total_products,
        "lowStockCount": low_stock_count,
        "sixMonthRevenue": round(six_month_revenue, 2),
        "inventoryStatus": inventory_status,
        "topProducts": top_products,
        "lowStockAlerts": low_stock_alerts,
        "revenueTrend": revenue_trend,
        "recommendations": recommendations,

        # --- Sales panel (reads json.salesData) ---
        "salesData": sales_data,

        # --- Inventory panel (reads json.inventoryData) ---
        "inventoryData": inventory_data,

        # --- Trend panel (reads json.trendData) ---
        "trendData": trend_data,

        # --- Report panel (reads json.weeklyReport) ---
        "weeklyReport": weekly_report,
    }