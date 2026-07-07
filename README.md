# BizMind — دستیار هوشمند فروشگاه کشاورزی

> AI-powered business intelligence dashboard and conversational assistant for Iranian agricultural supply stores. Python backend (FastAPI + LangChain + scikit-learn) with React frontend.

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python)
![FastAPI](https://img.shields.io/badge/FastAPI-0.128-009688?logo=fastapi)
![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)
![LangChain](https://img.shields.io/badge/LangChain-0.4-1C3C3C?logo=langchain)
![scikit-learn](https://img.shields.io/badge/scikit--learn-1.5-F7931E?logo=scikit-learn)
![License](https://img.shields.io/badge/License-MIT-green)

## ✨ Features

### 📊 Dashboard (7 Panels)

| Panel | Description |
|-------|-------------|
| **خانه (Home)** | KPI cards, revenue bar chart (12 months), top products, low-stock alerts, AI recommendations |
| **چت‌بات (AI Chat)** | Conversational AI with RAG, streaming responses, thinking chain, tool calls, 5D reflection |
| **تحلیل فروش (Sales)** | Top/low products, seasonal patterns, category performance, anomaly detection |
| **موجودی انبار (Inventory)** | Full stock table with filtering, reorder suggestions |
| **سفارش‌دهی (Orders)** | Create/manage orders, AI-powered product analysis, status tracking |
| **ترند بازار (Market Trends)** | Trending keywords, market signals, AI product evaluator |
| **گزارش هفتگی (Weekly Report)** | Auto-generated weekly summary, highlights, concerns, decision memory |

### 🤖 AI Chatbot — 10-Phase Pipeline (Python)

```
User Message
  │
  ├─ 1. Rate Limiting        (20 req/min per IP)
  ├─ 2. Input Guardrails      (injection blocking, length limit)
  ├─ 3. Dynamic Context       (store stats, season, date/time from DB)
  ├─ 4. Conversation Memory   (summarization at 15+ messages)
  ├─ 5. RAG Retrieval         (scikit-learn TF-IDF + hazm Persian NLP)
  ├─ 6. Intent Classification (Groq LLM function calling)
  ├─ 7. Tool Execution        (inventory, sales, revenue, categories)
  ├─ 8. Grounded Generation   (RAG context + DB data + system prompt)
  ├─ 9. Post-Gen Verification (product name checking against KB)
  └─ 10. Self-Reflection 5D   (accuracy, relevance, completeness, helpfulness, grounding)
```

### 🔍 RAG Engine (scikit-learn + hazm)

- **Persian NLP**: `hazm` library for normalization, stemming, lemmatization
- **TF-IDF Vectorization**: scikit-learn `TfidfVectorizer` with bigrams and log normalization
- **Multi-Signal Scoring**: exact_name > name_partial > category > keyword > TF-IDF
- **Auto-refresh**: Knowledge base rebuilds every 5 minutes from database

### 💾 Database (SQLite + SQLAlchemy)

7 models: `Category`, `Product`, `Inventory`, `Sale`, `Decision`, `Order`, `ProductAnalysis`

Pre-seeded with **39 agricultural products** across **6 categories**, **5,100+ sales records** over 18 months with realistic seasonal patterns.

## 🏗️ Architecture

```
┌─────────────────────────────────────┐
│         React Frontend              │
│   (Next.js 16 + Tailwind CSS 4)     │
│   RTL · Dark Theme · Vazirmatn       │
└──────────────┬──────────────────────┘
               │ /api/* (HTTP + SSE)
┌──────────────▼──────────────────────┐
│        Python Backend               │
│          (FastAPI)                   │
│                                      │
│  ┌──────────┐  ┌──────────────────┐ │
│  │ LangChain │  │ scikit-learn     │ │
│  │ (Memory,  │  │ (TF-IDF RAG)     │ │
│  │  Prompt)  │  │                  │ │
│  └──────────┘  └──────────────────┘ │
│  ┌──────────┐  ┌──────────────────┐ │
│  │ Groq SDK │  │ hazm (Persian    │ │
│  │ (LLM)    │  │  NLP)            │ │
│  └──────────┘  └──────────────────┘ │
│  ┌──────────────────────────────┐   │
│  │     SQLAlchemy + SQLite      │   │
│  └──────────────────────────────┘   │
└─────────────────────────────────────┘
```

## 🚀 Quick Start

### Prerequisites

- [Python 3.12+](https://python.org/) with pip
- [Bun](https://bun.sh/) (or Node.js 18+) for frontend
- A [Groq API key](https://console.groq.com/keys) (free tier available)

### Installation

```bash
# 1. Clone the repository
git clone https://github.com/Sogandb/bizmind.git
cd bizmind

# 2. Install Python dependencies (recommended: use a virtual environment)
cd backend
python3 -m venv venv
source venv/bin/activate  # Linux/Mac
pip install -r requirements.txt

# 3. Set up environment variables
cp .env.example .env
# Edit .env and replace gsk_your_key_here with your real Groq API key

# 4. Initialize and seed database
python3 seed.py

# 5. Go back and install frontend dependencies
cd ..
bun install

# 6. Start both servers (or see Manual Start below)
chmod +x start.sh
./start.sh
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Manual Start

Run these in separate terminals:

```bash
# Terminal 1 — Python backend
cd backend
source venv/bin/activate   # if using venv
python3 -m uvicorn main:app --port 8000 --reload

# Terminal 2 — Next.js frontend
bun run dev
```

### Environment Variables (backend/.env)

| Variable | Required | Description |
|----------|----------|-------------|
| `GROQ_API_KEY` | **Yes** | Groq API key for AI chatbot |
| `GROQ_MODEL` | No | Model name (default: `llama-3.3-70b-versatile`) |
| `TAVILY_API_KEY` | No | Tavily API key for web search in product evaluation |
| `DATABASE_URL` | No | SQLAlchemy URL (default: `sqlite:///db/bizmind.db`) |

## 📁 Project Structure

```
├── backend/                    # Python FastAPI backend
│   ├── main.py                 # FastAPI app + CORS + router registration
│   ├── database.py             # SQLAlchemy engine, session, Base
│   ├── models.py               # 7 ORM models
│   ├── seed.py                 # Database seeder (39 products, 5100+ sales)
│   ├── requirements.txt        # Python dependencies
│   ├── routers/
│   │   ├── chat.py             # AI chatbot (10-phase pipeline + SSE)
│   │   ├── dashboard.py        # Dashboard data aggregation
│   │   ├── sales.py            # Sales analytics
│   │   ├── products.py         # Products search/listing
│   │   ├── orders.py           # Orders CRUD
│   │   └── analysis.py         # AI product evaluation
│   └── services/
│       ├── rag.py              # TF-IDF RAG engine (scikit-learn)
│       ├── llm.py              # Groq LLM client (streaming + tools)
│       └── nlp.py              # Persian NLP (hazm wrapper)
├── src/                        # React frontend (Next.js 16)
│   ├── app/
│   │   ├── layout.tsx          # Root layout (RTL, Vazirmatn, dark theme)
│   │   ├── page.tsx            # Main page with tab routing
│   │   └── globals.css         # Theme variables, animations
│   ├── components/
│   │   ├── bizmind/            # 7 panel components
│   │   └── ui/                 # shadcn/ui components
│   ├── lib/utils.ts            # Utility functions
│   └── store/chat-store.ts     # Zustand state management
├── next.config.ts              # Next.js config + API rewrites
├── start.sh                    # Start both servers
└── README.md
```

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| **Backend Framework** | FastAPI (Python 3.12) |
| **AI Framework** | LangChain + LangChain-Groq |
| **LLM** | Groq (llama-3.3-70b-versatile) |
| **RAG / ML** | scikit-learn (TF-IDF), hazm (Persian NLP) |
| **Database** | SQLite via SQLAlchemy ORM |
| **Frontend Framework** | Next.js 16 (App Router) |
| **Styling** | Tailwind CSS 4 + shadcn/ui |
| **State Management** | Zustand |
| **Charts** | Recharts |
| **Icons** | Lucide React |

## 📐 Key Design Decisions

1. **Python backend + React frontend** — Best of both worlds: Python's ML/NLP ecosystem + React's rich UI
2. **scikit-learn over custom TF-IDF** — Industry-standard, well-tested, supports bigrams and log normalization
3. **hazm for Persian NLP** — Purpose-built library for Persian text (normalization, stemming, stopwords)
4. **LangChain** — Handles conversation memory, prompt templates, and LLM abstraction cleanly
5. **SQLite** — Zero-config database, perfect for single-store deployments
6. **SSE Streaming** — Real-time token-by-token response display
7. **Next.js rewrites** — Frontend calls `/api/*` which proxies to Python backend transparently

## 🔧 Development

```bash
# Backend: run with auto-reload
cd backend && python3 -m uvicorn main:app --port 8000 --reload

# Backend: API docs (Swagger UI)
# Visit http://localhost:8000/docs

# Frontend: lint check
bun run lint

# Reset database
cd backend && python3 seed.py
```

## 🔄 Extensibility

This project is designed for easy extension:

- **Add new tools**: Define a new function in `backend/routers/chat.py` `_execute_tool()` and add to the `TOOLS` list
- **Add new API endpoints**: Create a new file in `backend/routers/` and register in `main.py`
- **Add new panels**: Create a React component in `src/components/bizmind/` and add a tab in `page.tsx`
- **Switch to PostgreSQL**: Change `DATABASE_URL` to `postgresql://...` — no code changes needed
- **Add embedding search**: The RAG engine's multi-signal scoring already supports adding dense embedding similarity
- **Add authentication**: The `get_db()` dependency can be extended with auth middleware
- **Add more LLM providers**: The `services/llm.py` module can be extended with additional providers

## 📝 License

MIT

---

<div align="center">
  <sub>Built with ❤️ for the Iranian agricultural community</sub>
</div>