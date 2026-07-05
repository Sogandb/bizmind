"""
RAG (Retrieval-Augmented Generation) engine using scikit-learn TF-IDF.
Retrieves relevant products from the knowledge base based on user queries.
Supports multi-signal scoring: exact name, partial name, category, keyword, TF-IDF.
"""

import os
import json
import logging
from datetime import datetime, timedelta
from typing import Optional

import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from database import SessionLocal
from models import Product, Category, Inventory
from services.nlp import normalize, process_text

logger = logging.getLogger(__name__)


class RAGEngine:
    """
    TF-IDF based RAG engine for Persian agricultural products.
    Automatically refreshes its index every 5 minutes.
    """

    def __init__(self):
        self.vectorizer: Optional[TfidfVectorizer] = None
        self.tfidf_matrix = None
        self.documents: list[dict] = []  # Product data for each row in the matrix
        self.product_map: dict[int, dict] = {}  # product_id → full info
        self._last_refresh: Optional[datetime] = None
        self._refresh_interval = timedelta(minutes=5)

    # ─── Knowledge Base Management ────────────────────────

    def refresh(self, force: bool = False) -> None:
        """Rebuild TF-IDF index from database. Skips if recently refreshed."""
        now = datetime.utcnow()
        if not force and self._last_refresh and (now - self._last_refresh) < self._refresh_interval:
            return

        db = SessionLocal()
        try:
            # Fetch all active products with category and inventory
            products = (
                db.query(Product, Category.name, Inventory.quantity, Inventory.minThreshold)
                .join(Category, Product.categoryId == Category.id)
                .outerjoin(Inventory, Product.id == Inventory.productId)
                .filter(Product.isActive == True)
                .all()
            )

            if not products:
                logger.warning("No products found in database for RAG index")
                return

            self.documents = []
            self.product_map = {}

            for product, cat_name, qty, min_thresh in products:
                # Build searchable text from name, description, and keywords
                searchable = f"{product.name} {product.nameEn} {product.description or ''} {product.keywords or ''}"
                # Apply NLP preprocessing
                processed = " ".join(process_text(searchable))

                self.documents.append({
                    "id": product.id,
                    "name": product.name,
                    "nameEn": product.nameEn or "",
                    "category": cat_name,
                    "price": product.price,
                    "unit": product.unit,
                    "description": product.description or "",
                    "keywords": product.keywords or "",
                    "searchable_text": processed,
                })

                self.product_map[product.id] = {
                    "id": product.id,
                    "name": product.name,
                    "nameEn": product.nameEn or "",
                    "category": cat_name,
                    "price": product.price,
                    "unit": product.unit,
                    "description": product.description or "",
                    "keywords": product.keywords or "",
                    "stock": qty or 0,
                    "minThreshold": min_thresh or 10,
                }

            # Build TF-IDF matrix
            self.vectorizer = TfidfVectorizer(
                max_features=500,
                ngram_range=(1, 2),      # Unigrams + bigrams
                min_df=1,
                sublinear_tf=True,        # Log normalization
            )
            self.tfidf_matrix = self.vectorizer.fit_transform(
                [d["searchable_text"] for d in self.documents]
            )

            self._last_refresh = now
            logger.info(f"RAG index refreshed: {len(self.documents)} products indexed")

        except Exception as e:
            logger.error(f"Failed to refresh RAG index: {e}")
        finally:
            db.close()

    # ─── Retrieval ────────────────────────────────────────

    def search(
        self,
        query: str,
        top_k: int = 5,
    ) -> list[dict]:
        """
        Search products using multi-signal scoring.
        Returns a list of results sorted by relevance score.
        """
        self.refresh()  # Auto-refresh if needed

        if not self.vectorizer or self.tfidf_matrix is None:
            return []

        # 1. TF-IDF cosine similarity
        processed_query = " ".join(process_text(query))
        query_vec = self.vectorizer.transform([processed_query])
        similarities = cosine_similarity(query_vec, self.tfidf_matrix)[0]

        # 2. Build scored results with multi-signal ranking
        normalized_query = normalize(query)
        results = []

        for i, doc in enumerate(self.documents):
            tfidf_score = float(similarities[i])

            # Exact name match (highest priority)
            name_lower = doc["name"].lower()
            query_lower = normalized_query.lower()
            exact_name = 1.0 if name_lower == query_lower else 0.0

            # Partial name match
            partial_name = 0.0
            if query_lower in name_lower:
                partial_name = len(query_lower) / max(len(name_lower), 1)

            # Category match
            cat_match = 0.5 if query_lower in doc["category"].lower() else 0.0

            # Keyword match
            kw_score = 0.0
            keywords = [k.strip() for k in doc["keywords"].split(",") if k.strip()]
            for kw in keywords:
                if kw.lower() in query_lower or query_lower in kw.lower():
                    kw_score = 0.6
                    break

            # Multi-signal scoring with priority weights
            final_score = (
                exact_name * 10.0 +        # Exact name: highest
                partial_name * 5.0 +        # Partial name
                cat_match * 3.0 +           # Category
                kw_score * 2.5 +            # Keyword
                tfidf_score * 4.0           # TF-IDF semantic
            )

            if final_score > 0.1:  # Minimum threshold
                results.append({
                    "id": doc["id"],
                    "name": doc["name"],
                    "nameEn": doc["nameEn"],
                    "category": doc["category"],
                    "price": doc["price"],
                    "unit": doc["unit"],
                    "description": doc["description"],
                    "score": round(final_score, 3),
                    "matchType": (
                        "exact_name" if exact_name > 0 else
                        "name_partial" if partial_name > 0 else
                        "category" if cat_match > 0 else
                        "keyword" if kw_score > 0 else
                        "tfidf"
                    ),
                })

        # Sort by score and return top_k
        results.sort(key=lambda x: x["score"], reverse=True)
        return results[:top_k]

    def get_product_by_name(self, name: str) -> Optional[dict]:
        """Find a product by exact or very close name match."""
        self.refresh()
        normalized = normalize(name).lower()

        for pid, info in self.product_map.items():
            if normalize(info["name"]).lower() == normalized:
                return info
        return None

    def get_all_product_names(self) -> list[str]:
        """Return list of all product names (for verification)."""
        self.refresh()
        return [info["name"] for info in self.product_map.values()]


# Singleton instance
rag_engine = RAGEngine()