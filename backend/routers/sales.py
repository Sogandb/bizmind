"""
Sales analytics router - provides deep sales insights including
top/low performers, seasonal breakdown, category performance,
and anomaly detection for the BizMind frontend.
"""

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import get_db

router = APIRouter()

# Persian season names used in the Sale.season column
PERSIAN_SEASONS = ["بهار", "تابستان", "پاییز", "زمستان"]


def parse_period(period: str) -> timedelta:
    """Convert a period string like '6m', '1y', '3m' into a timedelta.

    Supported suffixes: d (days), m (months ≈ 30 days), y (years ≈ 365 days).
    Defaults to 6 months if the value is unparseable.
    """
    period = period.strip().lower()
    try:
        if period.endswith("d"):
            return timedelta(days=int(period[:-1]))
        if period.endswith("m"):
            return timedelta(days=int(period[:-1]) * 30)
        if period.endswith("y"):
            return timedelta(days=int(period[:-1]) * 365)
    except (ValueError, IndexError):
        pass
    # Fallback to 6 months
    return timedelta(days=180)


def build_top_products(
    db: Session,
    cutoff: datetime,
    category: str | None,
    limit: int,
    ascending: bool = False,
) -> list:
    """Query top or bottom products by revenue within the given period.

    Args:
        ascending: False for top products (DESC), True for bottom (ASC).
    """
    order = "ASC" if ascending else "DESC"

    # Build optional category filter clause
    cat_clause = ""
    params: dict = {"cutoff": cutoff, "limit": limit}
    if category:
        cat_clause = "AND c.name = :category"
        params["category"] = category

    rows = db.execute(
        text(
            f"""
            SELECT p.name,
                   c.name   AS category,
                   SUM(s.revenue)  AS revenue,
                   SUM(s.quantity) AS quantity
            FROM Sale s
            JOIN Product p  ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :cutoff
              {cat_clause}
            GROUP BY s.productId
            ORDER BY revenue {order}
            LIMIT :limit
            """
        ),
        params,
    ).fetchall()

    return [
        {
            "name": row.name,
            "category": row.category,
            "revenue": round(row.revenue, 2),
            "quantity": row.quantity,
        }
        for row in rows
    ]


def build_seasonal(db: Session, cutoff: datetime, category: str | None) -> list:
    """Aggregate revenue and sale count per Persian season within the period.

    Always returns all four seasons, filling missing ones with zeros.
    """
    cat_clause = ""
    params: dict = {"cutoff": cutoff}
    if category:
        cat_clause = """
            AND s.productId IN (
                SELECT p.id FROM Product p
                JOIN Category c ON p.categoryId = c.id
                WHERE c.name = :category
            )
        """
        params["category"] = category

    rows = db.execute(
        text(
            f"""
            SELECT s.season,
                   COALESCE(SUM(s.revenue), 0)  AS revenue,
                   COUNT(*)                      AS count
            FROM Sale s
            WHERE s.saleDate >= :cutoff
              AND s.season IN ('بهار', 'تابستان', 'پاییز', 'زمستان')
              {cat_clause}
            GROUP BY s.season
            """
        ),
        params,
    ).fetchall()

    revenue_by_season = {row.season: row.revenue for row in rows}
    count_by_season = {row.season: row.count for row in rows}

    return [
        {
            "season": season,
            "revenue": round(revenue_by_season.get(season, 0), 2),
            "count": count_by_season.get(season, 0),
        }
        for season in PERSIAN_SEASONS
    ]


def build_category_performance(
    db: Session, cutoff: datetime
) -> list:
    """Per-category revenue, product count, and top product within the period."""
    rows = db.execute(
        text(
            """
            SELECT
                c.name              AS category,
                SUM(s.revenue)      AS revenue,
                COUNT(DISTINCT s.productId) AS productCount
            FROM Sale s
            JOIN Product p  ON s.productId = p.id
            JOIN Category c ON p.categoryId = c.id
            WHERE s.saleDate >= :cutoff
            GROUP BY c.name
            ORDER BY revenue DESC
            """
        ),
        {"cutoff": cutoff},
    ).fetchall()

    result = []
    for row in rows:
        # Find the top product in this category for the same period
        top = db.execute(
            text(
                """
                SELECT p.name
                FROM Sale s
                JOIN Product p ON s.productId = p.id
                JOIN Category c ON p.categoryId = c.id
                WHERE s.saleDate >= :cutoff AND c.name = :cat
                GROUP BY s.productId
                ORDER BY SUM(s.revenue) DESC
                LIMIT 1
                """
            ),
            {"cutoff": cutoff, "cat": row.category},
        ).fetchone()

        result.append({
            "category": row.category,
            "revenue": round(row.revenue, 2),
            "productCount": row.productCount,
            "topProduct": top.name if top else "",
        })

    return result


def build_anomalies(
    db: Session,
    cutoff: datetime,
    category: str | None,
) -> list:
    """Detect products whose recent monthly revenue is anomalously high or low.

    Compares each product's average monthly revenue over the *entire* history
    against its revenue in the *most recent month*. Products whose latest-month
    revenue exceeds 2× their historical average are flagged as "spike"; those
    below 0.5× are flagged as "drop".
    """
    cat_join = ""
    cat_clause = ""
    params: dict = {"cutoff": cutoff}
    if category:
        cat_join = "JOIN Category c ON p.categoryId = c.id"
        cat_clause = "AND c.name = :category"
        params["category"] = category

    # Get historical average monthly revenue per product
    hist_rows = db.execute(
        text(
            f"""
            SELECT
                p.id   AS productId,
                p.name AS name,
                -- Total revenue / number of distinct months with sales
                SUM(s.revenue) / MAX(
                    (SELECT COUNT(DISTINCT strftime('%Y-%m', s2.saleDate))
                     FROM Sale s2
                     WHERE s2.productId = p.id)
                ) AS avgMonthlyRevenue
            FROM Sale s
            JOIN Product p ON s.productId = p.id
            {cat_join}
            WHERE 1=1
              {cat_clause}
            GROUP BY p.id
            HAVING avgMonthlyRevenue > 0
            """
        ),
        params,
    ).fetchall()

    if not hist_rows:
        return []

    # Determine the first day of the current month as the boundary
    now = datetime.utcnow()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    anomalies = []
    for row in hist_rows:
        # Current month revenue for this product
        cur = db.execute(
            text(
                """
                SELECT COALESCE(SUM(revenue), 0) AS revenue
                FROM Sale
                WHERE productId = :pid AND saleDate >= :start
                """
            ),
            {"pid": row.productId, "start": month_start},
        ).fetchone()

        current_revenue = cur.revenue if cur else 0
        avg_revenue = row.avgMonthlyRevenue

        if avg_revenue <= 0:
            continue

        ratio = current_revenue / avg_revenue

        if ratio > 2.0:
            anomaly_type = "spike"
        elif ratio < 0.5 and current_revenue > 0:
            anomaly_type = "drop"
        else:
            # Check for a complete drop (zero revenue this month)
            if current_revenue == 0:
                anomaly_type = "drop"
                ratio = 0.0
            else:
                continue

        anomalies.append({
            "name": row.name,
            "type": anomaly_type,
            "currentRevenue": round(current_revenue, 2),
            "avgRevenue": round(avg_revenue, 2),
            "percentChange": round((ratio - 1) * 100, 1),
        })

    # Sort by absolute percent change descending so the biggest anomalies come first
    anomalies.sort(key=lambda a: abs(a["percentChange"]), reverse=True)

    return anomalies


@router.get("/sales")
def get_sales_analytics(
    period: str = Query(default="6m", description="Time period, e.g. 6m, 1y, 30d"),
    category: str | None = Query(default=None, description="Optional category filter"),
    db: Session = Depends(get_db),
):
    """Main sales analytics endpoint.

    Returns top/low products, seasonal breakdown, category performance,
    and anomaly detection for the specified time period.
    """
    delta = parse_period(period)
    cutoff = datetime.utcnow() - delta

    # Top 5 and bottom 5 products by revenue
    top_products = build_top_products(db, cutoff, category, limit=5, ascending=False)
    low_products = build_top_products(db, cutoff, category, limit=5, ascending=True)

    # Seasonal revenue breakdown
    seasonal = build_seasonal(db, cutoff, category)

    # Category-level performance
    category_performance = build_category_performance(db, cutoff)

    # Anomaly detection
    anomalies = build_anomalies(db, cutoff, category)

    return {
        "topProducts": top_products,
        "lowProducts": low_products,
        "seasonal": seasonal,
        "categoryPerformance": category_performance,
        "anomalies": anomalies,
    }


@router.get("/sales/top")
def get_top_sales(
    limit: int = Query(default=5, ge=1, le=50, description="Number of top products to return"),
    period: str = Query(default="6m", description="Time period, e.g. 6m, 1y, 30d"),
    category: str | None = Query(default=None, description="Optional category filter"),
    db: Session = Depends(get_db),
):
    """Simple top products endpoint.

    Returns an array of the top-selling products ranked by revenue.
    """
    delta = parse_period(period)
    cutoff = datetime.utcnow() - delta

    return build_top_products(db, cutoff, category, limit=limit, ascending=False)