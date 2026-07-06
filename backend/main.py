"""
BizMind Backend - FastAPI Application Entry Point
AI-powered agricultural store dashboard with RAG chatbot.
"""

import os
from pathlib import Path
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from contextlib import asynccontextmanager

# ─── Load .env BEFORE any other imports that use os.getenv ───
from dotenv import load_dotenv

# Look for .env in the backend directory (where main.py lives)
_BACKEND_DIR = Path(__file__).parent.resolve()
_env_path = _BACKEND_DIR / ".env"
if _env_path.exists():
    load_dotenv(_env_path)
    print(f"[startup] Loaded .env from {_env_path}")
else:
    print(f"[startup] WARNING: .env not found at {_env_path}")

# Verify critical env vars after loading
_groq_key = os.getenv("GROQ_API_KEY", "")
if _groq_key:
    print(f"[startup] GROQ_API_KEY is set (starts with: {_groq_key[:8]}...)")
else:
    print("[startup] WARNING: GROQ_API_KEY is NOT set — AI features will use fallback")

from database import engine, Base
from routers import chat, dashboard, sales, products, orders, analysis


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown events."""
    # Create tables on startup
    Base.metadata.create_all(bind=engine)
    yield


app = FastAPI(
    title="BizMind API",
    description="AI-powered business intelligence for agricultural supply stores",
    version="2.0.0",
    lifespan=lifespan,
)

# CORS - allow frontend to call backend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API routers
app.include_router(chat.router, prefix="/api", tags=["Chat"])
app.include_router(dashboard.router, prefix="/api", tags=["Dashboard"])
app.include_router(sales.router, prefix="/api", tags=["Sales"])
app.include_router(products.router, prefix="/api", tags=["Products"])
app.include_router(orders.router, prefix="/api", tags=["Orders"])
app.include_router(analysis.router, prefix="/api", tags=["Analysis"])


@app.get("/api/health")
async def health_check():
    """Simple health check endpoint."""
    return {
        "status": "ok",
        "version": "2.0.0",
        "groq_configured": bool(os.getenv("GROQ_API_KEY")),
    }


# ─── Global exception handler for better error messages ───
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    """Catch-all exception handler that returns structured JSON."""
    import logging
    logger = logging.getLogger(__name__)
    logger.error(f"Unhandled exception on {request.method} {request.url}: {exc}", exc_info=True)
    return JSONResponse(
        status_code=500,
        content={"error": "خطای داخلی سرور", "detail": str(exc)},
    )