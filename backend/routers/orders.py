"""
Orders router - CRUD endpoints for order management.
Matches the exact API format expected by the React frontend.
"""

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from database import get_db

router = APIRouter()


# ─── Schemas ────────────────────────────────────────────────

class OrderCreate(BaseModel):
    productName: str
    category: str = ""
    quantity: int
    unit: str = "عدد"
    unitPrice: float = 0
    note: str = ""
    analysisResult: Optional[dict] = None


class OrderUpdate(BaseModel):
    id: str
    status: Optional[str] = None


# ─── Helpers ────────────────────────────────────────────────

def _order_to_dict(row) -> dict:
    """Convert a DB row (named tuple or dict) to frontend-expected dict."""
    d = dict(row._mapping) if hasattr(row, "_mapping") else dict(row)
    return {
        "id": str(d.get("id", "")),
        "productName": d.get("productName", ""),
        "category": d.get("category", ""),
        "quantity": d.get("quantity", 0),
        "unit": d.get("unit", "عدد"),
        "unitPrice": d.get("unitPrice", 0),
        "status": d.get("status", "pending"),
        "note": d.get("notes", ""),
        "createdAt": d.get("createdAt").isoformat() if d.get("createdAt") and hasattr(d.get("createdAt"), 'isoformat') else (d.get("createdAt") or ""),
        "analysis": None,
    }


# ─── Endpoints ──────────────────────────────────────────────

@router.get("/orders")
def list_orders(db: Session = Depends(get_db)):
    """Return orders with category info and the list of categories.

    Frontend expects: { orders: [...], categories: string[] }
    """
    rows = db.execute(
        text(
            """
            SELECT o.id, o.productName, COALESCE(c.name, '') AS category,
                   o.quantity, o.unitPrice, o.status, o.notes,
                   o.createdAt, o.updatedAt
            FROM "Order" o
            LEFT JOIN Product p ON p.name = o.productName
            LEFT JOIN Category c ON c.id = p.categoryId
            ORDER BY o.createdAt DESC
            """
        )
    ).fetchall()

    orders = []
    for row in rows:
        orders.append({
            "id": str(row.id),
            "productName": row.productName,
            "category": row.category,
            "quantity": row.quantity,
            "unit": "عدد",
            "unitPrice": row.unitPrice,
            "status": row.status,
            "note": row.notes or "",
            "createdAt": row.createdAt.isoformat() if row.createdAt and hasattr(row.createdAt, 'isoformat') else (row.createdAt or ""),
            "analysis": None,
        })

    # Get distinct categories
    cat_rows = db.execute(
        text("SELECT DISTINCT name FROM Category ORDER BY name")
    ).fetchall()
    categories = [r.name for r in cat_rows]

    return {"orders": orders, "categories": categories}


@router.post("/orders")
def create_order(body: OrderCreate, db: Session = Depends(get_db)):
    """Create a new order.

    Frontend sends: productName, category, quantity, unit, unitPrice, note, analysisResult
    """
    now = datetime.utcnow()
    db.execute(
        text(
            """
            INSERT INTO "Order" (productName, quantity, unitPrice, status, supplier, notes, createdAt, updatedAt)
            VALUES (:pname, :qty, :price, 'pending', '', :notes, :now, :now)
            """
        ),
        {"pname": body.productName, "qty": body.quantity, "price": body.unitPrice,
         "notes": body.note, "now": now},
    )
    db.commit()

    return {"success": True}


@router.patch("/orders")
def update_order_status(body: OrderUpdate, db: Session = Depends(get_db)):
    """Update order status. Frontend uses PATCH with { id, status }."""
    if not body.id or not body.status:
        raise HTTPException(status_code=400, detail="id and status required")

    result = db.execute(
        text('UPDATE "Order" SET status = :status, updatedAt = :now WHERE id = :oid'),
        {"status": body.status, "now": datetime.utcnow(), "oid": int(body.id)},
    )
    db.commit()

    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Order not found")

    return {"success": True}


@router.delete("/orders")
def delete_order(id: str = Query(...), db: Session = Depends(get_db)):
    """Delete an order by ID (query param). Frontend calls DELETE /api/orders?id=X"""
    result = db.execute(
        text('DELETE FROM "Order" WHERE id = :oid'),
        {"oid": int(id)},
    )
    db.commit()

    if result.rowcount == 0:
        raise HTTPException(status_code=404, detail="Order not found")

    return {"success": True}