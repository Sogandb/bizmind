"""
Orders router - CRUD endpoints for order management.
"""

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from database import get_db
from models import Order

router = APIRouter()


# ─── Schemas ────────────────────────────────────────────────

class OrderCreate(BaseModel):
    productName: str
    quantity: int
    unitPrice: float
    supplier: Optional[str] = ""
    notes: Optional[str] = ""


class OrderUpdate(BaseModel):
    status: Optional[str] = None
    quantity: Optional[int] = None
    unitPrice: Optional[float] = None
    supplier: Optional[str] = None
    notes: Optional[str] = None


# ─── Helpers ────────────────────────────────────────────────

def _order_to_dict(order: Order) -> dict:
    """Convert an Order ORM instance to a plain dict for JSON response."""
    return {
        "id": order.id,
        "productName": order.productName,
        "quantity": order.quantity,
        "unitPrice": order.unitPrice,
        "status": order.status,
        "supplier": order.supplier,
        "notes": order.notes,
        "createdAt": order.createdAt.isoformat() if order.createdAt else None,
        "updatedAt": order.updatedAt.isoformat() if order.updatedAt else None,
    }


# ─── Endpoints ──────────────────────────────────────────────

@router.get("/orders")
def list_orders(db: Session = Depends(get_db)):
    """Return all orders sorted by newest first."""
    orders = db.query(Order).order_by(Order.createdAt.desc()).all()
    return [_order_to_dict(o) for o in orders]


@router.post("/orders")
def create_order(body: OrderCreate, db: Session = Depends(get_db)):
    """Create a new order with status defaulting to 'pending'."""
    now = datetime.utcnow()
    order = Order(
        productName=body.productName,
        quantity=body.quantity,
        unitPrice=body.unitPrice,
        supplier=body.supplier or "",
        notes=body.notes or "",
        status="pending",
        createdAt=now,
        updatedAt=now,
    )
    db.add(order)
    db.commit()
    db.refresh(order)
    return _order_to_dict(order)


@router.put("/orders/{order_id}")
def update_order(order_id: int, body: OrderUpdate, db: Session = Depends(get_db)):
    """Update an existing order. Only provided fields are changed."""
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    # Apply only the fields that were explicitly provided
    if body.status is not None:
        order.status = body.status
    if body.quantity is not None:
        order.quantity = body.quantity
    if body.unitPrice is not None:
        order.unitPrice = body.unitPrice
    if body.supplier is not None:
        order.supplier = body.supplier
    if body.notes is not None:
        order.notes = body.notes

    order.updatedAt = datetime.utcnow()

    db.commit()
    db.refresh(order)
    return _order_to_dict(order)


@router.delete("/orders/{order_id}")
def delete_order(order_id: int, db: Session = Depends(get_db)):
    """Delete an order by ID and return a success confirmation."""
    order = db.query(Order).filter(Order.id == order_id).first()
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")

    db.delete(order)
    db.commit()
    return {"success": True}