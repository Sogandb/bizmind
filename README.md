<div align="center">

# BizMind

### دستیار هوشمند فروشگاه کشاورزی
**AI-Powered Business Intelligence Dashboard for Agricultural Supply Stores**

[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.128-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Groq](https://img.shields.io/badge/LLM-Groq-F55036?logo=groq&logoColor=white)](https://groq.com)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.5-F7931E?logo=scikit-learn&logoColor=white)](https://scikit-learn.org)
[![License](https://img.shields.io/badge/License-MIT-4CAF50)](LICENSE)

[English](#english) · [فارسی](#farsi)

</div>

---

<a id="english"></a>

## Overview

BizMind is a full-stack business intelligence platform designed for Iranian agricultural supply stores. It combines a **Python FastAPI backend** with a **React/Next.js frontend** to deliver real-time analytics, AI-powered chatbot assistance, and market trend analysis — all in a beautiful RTL dark-theme interface with Persian localization.

## Features

### 7 Interactive Panels

| Panel | Description |
|-------|-------------|
| **Dashboard** | KPI cards, 12-month revenue chart, top products, low-stock alerts, AI recommendations |
| **AI Chatbot** | Conversational assistant with RAG, streaming responses, tool-calling, and self-reflection |
| **Sales Analysis** | Top/low products, seasonal patterns, category performance, anomaly detection |
| **Inventory** | Full stock table with search, filtering, and reorder suggestions |
| **Orders** | Create and manage orders with AI-powered product analysis and status tracking |
| **Market Trends** | Trending keywords, market signals, and AI product evaluator |
| **Weekly Report** | Auto-generated weekly summary with highlights, concerns, and decision memory |

### AI Chatbot — 10-Phase Pipeline

```
User Message
  │
  ├─ 1. Rate Limiting         (20 req/min per IP)
  ├─ 2. Input Guardrails       (injection blocking, length limit)
  ├─ 3. Dynamic Context        (store stats, season, date/time from DB)
  ├─ 4. Conversation Memory    (summarization at 15+ messages)
  ├─ 5. RAG Retrieval          (scikit-learn TF-IDF + hazm Persian NLP)
  ├─ 6. Intent Classification  (Groq LLM function calling)
  ├─ 7. Tool Execution         (inventory, sales, revenue, categories)
  ├─ 8. Grounded Generation    (RAG context + DB data + system prompt)
  ├─ 9. Post-Gen Verification  (product name checking against knowledge base)
  └─ 10. Self-Reflection 5D    (accuracy, relevance, completeness, helpfulness, grounding)
```

### RAG Engine (scikit-learn + hazm)

- **Persian NLP** via `hazm` — normalization, stemming, lemmatization
- **TF-IDF Vectorization** — scikit-learn with bigrams and log normalization
- **Multi-Signal Scoring** — exact_name > name_partial > category > keyword > TF-IDF
- **Auto-refresh** — knowledge base rebuilds every 5 minutes from database

## Architecture

```
┌─────────────────────────────────────────┐
│           React Frontend                │
│      Next.js 16 + Tailwind CSS 4        │
│      RTL · Dark Theme · Vazirmatn       │
└────────────────┬────────────────────────┘
                 │ /api/* (HTTP + SSE)
┌────────────────▼────────────────────────┐
│          Python Backend (FastAPI)        │
│                                         │
│  ┌──────────────┐  ┌──────────────────┐ │
│  │   LangChain   │  │  scikit-learn    │ │
│  │ (Memory,      │  │  (TF-IDF RAG)    │ │
│  │  Prompt)      │  │                  │ │
│  └──────────────┘  └──────────────────┘ │
│  ┌──────────────┐  ┌──────────────────┐ │
│  │  Groq SDK    │  │ hazm (Persian    │ │
│  │  (LLM)       │  │  NLP)            │ │
│  └──────────────┘  └──────────────────┘ │
│  ┌───────────────────────────────────┐  │
│  │      SQLAlchemy + SQLite          │  │
│  └───────────────────────────────────┘  │
└─────────────────────────────────────────┘
```

## Quick Start

### Prerequisites

- [Python 3.10+](https://python.org/) with pip
- [Bun](https://bun.sh/) (or Node.js 18+) for the frontend
- A [Groq API key](https://console.groq.com/keys) (free tier available)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/<your-username>/bizmind.git
cd bizmind

# 2. Set up Python backend
cd backend
python3 -m venv venv
source venv/bin/activate        # Linux/Mac
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env
# Edit .env and set your GROQ_API_KEY

# 4. Initialize database
python3 seed.py

# 5. Set up frontend
cd ..
bun install

# 6. Launch
chmod +x start.sh
./start.sh
```

Open **http://localhost:3000** in your browser.

### Manual Start

Run these in separate terminals:

```bash
# Terminal 1 — Backend
cd backend
source venv/bin/activate
python3 -m uvicorn main:app --port 8000 --reload

# Terminal 2 — Frontend
bun run dev
```

### Environment Variables (`backend/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | **Yes** | — | Your Groq API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Groq model name |
| `TAVILY_API_KEY` | No | — | Tavily API key for web search |
| `DATABASE_URL` | No | `sqlite:///./db/bizmind.db` | SQLAlchemy database URL |

## Project Structure

```
bizmind/
├── backend/
│   ├── main.py              # FastAPI app entry point
│   ├── database.py          # SQLAlchemy engine & session
│   ├── models.py            # 7 ORM models
│   ├── seed.py              # Database seeder (39 products, 5000+ sales)
│   ├── requirements.txt     # Python dependencies
│   ├── .env.example         # Environment template
│   ├── routers/
│   │   ├── chat.py          # AI chatbot (10-phase pipeline + SSE)
│   │   ├── dashboard.py     # Dashboard data aggregation
│   │   ├── sales.py         # Sales analytics
│   │   ├── products.py      # Products search & listing
│   │   ├── orders.py        # Orders CRUD
│   │   └── analysis.py      # AI product evaluation
│   ├── services/
│   │   ├── rag.py           # TF-IDF RAG engine
│   │   ├── llm.py           # Groq LLM client (streaming + tools)
│   │   └── nlp.py           # Persian NLP (hazm wrapper)
│   └── db/                  # SQLite database (auto-created)
├── src/
│   ├── app/
│   │   ├── layout.tsx       # Root layout (RTL, Vazirmatn, dark theme)
│   │   ├── page.tsx         # Main page with tab navigation
│   │   └── globals.css      # Theme variables & animations
│   ├── components/
│   │   ├── bizmind/         # 7 panel components
│   │   └── ui/              # shadcn/ui components
│   ├── lib/utils.ts         # Utility functions
│   └── store/chat-store.ts  # Zustand state management
├── public/                  # Static assets (logo, robots.txt)
├── next.config.ts           # Next.js config + API rewrites
├── start.sh                 # One-command launcher
├── package.json
├── tailwind.config.ts
├── tsconfig.json
└── .gitignore
```

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Backend** | FastAPI (Python 3.12) |
| **AI Framework** | LangChain + LangChain-Groq |
| **LLM** | Groq (llama-3.3-70b-versatile) |
| **RAG / ML** | scikit-learn (TF-IDF), hazm (Persian NLP) |
| **Database** | SQLite via SQLAlchemy ORM |
| **Frontend** | Next.js 16 (App Router) |
| **Styling** | Tailwind CSS 4 + shadcn/ui |
| **State** | Zustand |
| **Charts** | Recharts |
| **Icons** | Lucide React |

## Development

```bash
# Backend with auto-reload
cd backend && python3 -m uvicorn main:app --port 8000 --reload

# Backend API docs (Swagger UI)
# http://localhost:8000/docs

# Frontend lint
bun run lint

# Reset database
cd backend && python3 seed.py
```

## Extensibility

- **New tools** — Add a function in `backend/routers/chat.py` `_execute_tool()` and register in the `TOOLS` list
- **New API endpoints** — Create a file in `backend/routers/` and register in `main.py`
- **New panels** — Create a component in `src/components/bizmind/` and add a tab in `page.tsx`
- **Switch to PostgreSQL** — Change `DATABASE_URL` to `postgresql://...` — no code changes needed
- **Add authentication** — Extend the `get_db()` dependency with auth middleware
- **More LLM providers** — Extend `services/llm.py` with additional provider support

## License

MIT

---

<a id="farsi"></a>

## فارسی

بازمین یک پلتفرم هوش تجاری کامل برای فروشگاه‌های لوازم کشاورزی ایران است. این پروژه با بک‌اند **پایتون (FastAPI)** و فرانت‌اند **React/Next.js** ساخته شده و شامل داشبورد تحلیلی، چت‌بات هوشمند، و تحلیل ترند بازار با رابط کاربری فارسی و تم تاریک می‌باشد.

### نصب و راه‌اندازی سریع

```bash
git clone https://github.com/<your-username>/bizmind.git
cd bizmind
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # کلید Groq خود را وارد کنید
python3 seed.py
cd ..
bun install
chmod +x start.sh && ./start.sh
```

بعد از اجرا، آدرس **http://localhost:3000** را در مرورگر باز کنید.

---

<div align="center">
  <sub>Built with ❤️ for the Iranian agricultural community</sub>
</div>