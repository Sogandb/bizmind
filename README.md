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

</div>

---

## The Problem

صاحبان فروشگاه‌های لوازم کشاورزی در ایران با چالش‌های واقعی روبه‌رو‌اند: **صدردسته محصول** با تقاضای فصلی، نیاز به تحلیل فروش، مدیریت موجودی، و تصمیم‌گیری درباره سفارش‌دهی. ابزارهای موجود یا بیش از حد پیچیده‌اند (اکسل، ERP) یا اصلاً فارسی و بومی نیستن.

**سوال اصلی:** یه فروشنده لوازم کشاورزی چطور باید بفهمه کدوم محصول رو باید بیشتر سفارش بده؟ کدوم دسته سودآورتره؟ آیا ترند بازار داره عوض میشه؟

## The Solution

بازمین یه دستیار هوش تجاریشه که بدون نیاز به دانش فنی، به صاحب فروشگاه کمک میکنه:

- **داشبورد تحلیلی** — درآمد، فروش برتر، هشدار موجودی، و الگوهای فصلی رو یه نگاه ببینه
- **چت‌بات فارسی** — به زبان طبیعی سوال بپرسه: *"موجودی کود اوره چقدره؟"* یا *"بهترین فروشنده این ماه چی بود؟"* — و جواب دقیق از دیتابیس خودش بگیره
- **تحلیلگر ترند** — سیگنال‌های بازار رو رصد کنه و با هوش مصنوعی محصول جدید رو ارزیابی کنه

همه‌چیز **فارسی، راست‌چین، و تم تاریک** — دقیقاً همون‌جوری که یه کاربر ایرانی انتظار داره.

---

## Screenshots

<!-- Add your screenshots to the screenshots/ folder and uncomment below -->

<!--
<table>
  <tr>
    <td><img src="screenshots/dashboard.png" width="400" alt="Dashboard"></td>
    <td><img src="screenshots/chatbot.png" width="400" alt="AI Chatbot"></td>
  </tr>
  <tr>
    <td><img src="screenshots/inventory.png" width="400" alt="Inventory"></td>
    <td><img src="screenshots/trends.png" width="400" alt="Market Trends"></td>
  </tr>
</table>
-->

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
git clone https://github.com/<your-username>/bizmind.git
cd bizmind

# Backend
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # Set your GROQ_API_KEY
python3 seed.py               # Populate database with sample data

# Frontend
cd ..
bun install
chmod +x start.sh && ./start.sh
```

Open **http://localhost:3000** → that's it.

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
│   ├── requirements.txt
│   ├── .env.example
│   ├── routers/
│   │   ├── chat.py          # AI chatbot (10-phase pipeline + SSE)
│   │   ├── dashboard.py     # Dashboard data aggregation
│   │   ├── sales.py         # Sales analytics
│   │   ├── products.py      # Products search & listing
│   │   ├── orders.py        # Orders CRUD
│   │   └── analysis.py      # AI product evaluation
│   └── services/
│       ├── rag.py           # TF-IDF RAG engine
│       ├── llm.py           # Groq LLM client (streaming + tools)
│       └── nlp.py           # Persian NLP (hazm wrapper)
├── src/
│   ├── app/                 # Next.js app (layout, page, globals)
│   ├── components/
│   │   ├── bizmind/         # 7 panel components
│   │   └── ui/              # shadcn/ui components
│   ├── store/chat-store.ts  # Zustand state management
│   └── lib/utils.ts
├── public/                  # Logo, robots.txt
├── next.config.ts           # API rewrites to Python backend
├── start.sh                 # One-command launcher
└── README.md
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

## Roadmap

### In Progress / Next Steps

- **Dense Embedding RAG** — replacing TF-IDF with `sentence-transformers` for true semantic search in Persian
- **Demand Forecasting** — time-series model (Prophet / LSTM) to predict next month's demand per product
- **Authentication** — JWT-based auth with role-based access (admin, cashier)
- **Unit & Integration Tests** — pytest for backend, Vitest for frontend

### Vision

- **Voice Interface** — Persian ASR + TTS for hands-free store management
- **Multi-store Support** — PostgreSQL migration with tenant isolation
- **Mobile App** — React Native wrapper for on-the-go access
- **Supplier Integration** — auto-generate purchase orders based on AI demand prediction
- **Image Recognition** — VLM-powered product identification from photos

---

## License

MIT

---

<div align="center">
  <sub>Built with ❤️ for the Iranian agricultural community</sub>
</div>