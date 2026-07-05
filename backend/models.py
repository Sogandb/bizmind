"""
SQLAlchemy ORM models for BizMind.
7 models: Category, Product, Inventory, Sale, Decision, Order, ProductAnalysis
"""

from datetime import datetime
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, Text, DateTime, ForeignKey
)
from sqlalchemy.orm import relationship
from database import Base


# ─── Category ─────────────────────────────────────────────

class Category(Base):
    __tablename__ = "Category"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False, unique=True)
    description = Column(String(500), default="")
    icon = Column(String(50), default="package")

    # Relationship
    products = relationship("Product", back_populates="category")


# ─── Product ──────────────────────────────────────────────

class Product(Base):
    __tablename__ = "Product"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False)
    nameEn = Column(String(200), default="")
    categoryId = Column(Integer, ForeignKey("Category.id"), nullable=False)
    price = Column(Float, default=0)
    unit = Column(String(20), default="کیلوگرم")
    description = Column(Text, default="")  # Used by RAG
    keywords = Column(Text, default="")     # Comma-separated, used by RAG
    isActive = Column(Boolean, default=True)
    createdAt = Column(DateTime, default=datetime.utcnow)

    # Relationships
    category = relationship("Category", back_populates="products")
    inventory = relationship("Inventory", back_populates="product", uselist=False)
    sales = relationship("Sale", back_populates="product")


# ─── Inventory ────────────────────────────────────────────

class Inventory(Base):
    __tablename__ = "Inventory"

    id = Column(Integer, primary_key=True, index=True)
    productId = Column(Integer, ForeignKey("Product.id"), unique=True, nullable=False)
    quantity = Column(Integer, default=0)
    minThreshold = Column(Integer, default=10)
    lastRestocked = Column(DateTime, default=datetime.utcnow)

    # Relationships
    product = relationship("Product", back_populates="inventory")


# ─── Sale ─────────────────────────────────────────────────

class Sale(Base):
    __tablename__ = "Sale"

    id = Column(Integer, primary_key=True, index=True)
    productId = Column(Integer, ForeignKey("Product.id"), nullable=False)
    quantity = Column(Integer, default=0)
    revenue = Column(Float, default=0)
    saleDate = Column(DateTime, default=datetime.utcnow)
    season = Column(String(20), default="")
    weekNumber = Column(Integer, default=0)

    # Relationships
    product = relationship("Product", back_populates="sales")


# ─── Decision ─────────────────────────────────────────────

class Decision(Base):
    __tablename__ = "Decision"

    id = Column(Integer, primary_key=True, index=True)
    decisionType = Column(String(50), default="")
    productName = Column(String(200), default="")
    reasoning = Column(Text, default="")
    confidence = Column(Float, default=0)
    decisionDate = Column(DateTime, default=datetime.utcnow)


# ─── Order ────────────────────────────────────────────────

class Order(Base):
    __tablename__ = "Order"

    id = Column(Integer, primary_key=True, index=True)
    productName = Column(String(200), nullable=False)
    quantity = Column(Integer, default=0)
    unitPrice = Column(Float, default=0)
    status = Column(String(20), default="pending")  # pending, approved, rejected, delivered
    supplier = Column(String(200), default="")
    notes = Column(Text, default="")
    createdAt = Column(DateTime, default=datetime.utcnow)
    updatedAt = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


# ─── ProductAnalysis ──────────────────────────────────────

class ProductAnalysis(Base):
    __tablename__ = "ProductAnalysis"

    id = Column(Integer, primary_key=True, index=True)
    productName = Column(String(200), nullable=False)
    category = Column(String(100), default="")
    quantity = Column(Integer, default=0)
    unitPrice = Column(Float, default=0)
    riskScore = Column(Float, default=0)
    trendScore = Column(Float, default=0)
    profitabilityScore = Column(Float, default=0)
    demandScore = Column(Float, default=0)
    seasonalFitScore = Column(Float, default=0)
    overallScore = Column(Float, default=0)
    recommendation = Column(String(20), default="")  # approve, reject, review
    reasoning = Column(Text, default="")
    marketData = Column(Text, default="")      # JSON string
    financialData = Column(Text, default="")    # JSON string
    competitorData = Column(Text, default="")   # JSON string
    createdAt = Column(DateTime, default=datetime.utcnow)