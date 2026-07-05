"""
Products router - list/search products and retrieve single product details
with category, inventory, and recent sales data.
"""

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models import Product, Category, Inventory, Sale

router = APIRouter()


@router.get("/products")
def list_products(
    search: str = Query(default=None, description="Filter by product name (Persian or English)"),
    category: str = Query(default=None, description="Filter by category name"),
    limit: int = Query(default=50, ge=1, le=200, description="Maximum number of results"),
    db: Session = Depends(get_db),
):
    """List and search products with optional filters.

    Joins Product, Category, and Inventory tables. Supports text search
    across name and nameEn fields, and filtering by category name.

    Returns an array of product objects sorted by product ID.
    """
    query = (
        db.query(
            Product.id,
            Product.name,
            Product.nameEn,
            Category.name.label("category"),
            Product.price,
            Product.unit,
            Product.description,
            Product.keywords,
            Inventory.quantity.label("stock"),
            Inventory.minThreshold,
        )
        .join(Category, Product.categoryId == Category.id)
        .outerjoin(Inventory, Product.id == Inventory.productId)
    )

    # Apply text search filter on Persian or English name
    if search:
        pattern = f"%{search}%"
        query = query.filter(
            (Product.name.like(pattern)) | (Product.nameEn.like(pattern))
        )

    # Apply category filter by category name
    if category:
        query = query.filter(Category.name == category)

    query = query.order_by(Product.id).limit(limit)
    results = query.all()

    return [
        {
            "id": row.id,
            "name": row.name,
            "nameEn": row.nameEn,
            "category": row.category,
            "price": row.price,
            "unit": row.unit,
            "description": row.description,
            "keywords": row.keywords,
            "stock": row.stock if row.stock is not None else 0,
            "minThreshold": row.minThreshold if row.minThreshold is not None else 0,
        }
        for row in results
    ]


@router.get("/products/{product_id}")
def get_product(product_id: int, db: Session = Depends(get_db)):
    """Get a single product by ID with category, inventory, and latest sales data.

    Returns full product details along with:
      - category name
      - stock quantity and minimum threshold from Inventory
      - lastSales: total revenue and quantity sold in the past 30 days

    Raises 404 if the product is not found.
    """
    product = (
        db.query(
            Product.id,
            Product.name,
            Product.nameEn,
            Product.price,
            Product.unit,
            Product.description,
            Product.keywords,
            Product.isActive,
            Product.createdAt,
            Category.name.label("category"),
            Inventory.quantity.label("stock"),
            Inventory.minThreshold,
            Inventory.lastRestocked,
        )
        .join(Category, Product.categoryId == Category.id)
        .outerjoin(Inventory, Product.id == Inventory.productId)
        .filter(Product.id == product_id)
        .first()
    )

    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # Calculate sales data for the last 30 days
    thirty_days_ago = datetime.utcnow() - timedelta(days=30)
    sales_stats = db.query(
        Sale.quantity,
        Sale.revenue,
    ).filter(
        Sale.productId == product_id,
        Sale.saleDate >= thirty_days_ago,
    ).all()

    total_quantity = sum(s.quantity or 0 for s in sales_stats)
    total_revenue = round(sum(s.revenue or 0 for s in sales_stats), 2)

    return {
        "id": product.id,
        "name": product.name,
        "nameEn": product.nameEn,
        "category": product.category,
        "price": product.price,
        "unit": product.unit,
        "description": product.description,
        "keywords": product.keywords,
        "isActive": product.isActive,
        "createdAt": product.createdAt.isoformat() if product.createdAt else None,
        "stock": product.stock if product.stock is not None else 0,
        "minThreshold": product.minThreshold if product.minThreshold is not None else 0,
        "lastRestocked": product.lastRestocked.isoformat() if product.lastRestocked else None,
        "lastSales": {
            "totalRevenue": total_revenue,
            "totalQuantity": total_quantity,
        },
    }