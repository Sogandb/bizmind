<div align="center">

# BizMind

### دستیار هوش تجاری فروشگاه‌های کشاورزی
**AI-Powered Business Intelligence for Agricultural Supply Stores**

[![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.128-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=next.js&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://typescriptlang.org)
[![Groq](https://img.shields.io/badge/LLM-Groq-F55036?logo=groq&logoColor=white)](https://groq.com)
[![scikit-learn](https://img.shields.io/badge/scikit--learn-1.5-F7931E?logo=scikit-learn&logoColor=white)](https://scikit-learn.org)
[![License](https://img.shields.io/badge/License-MIT-4CAF50)](LICENSE)

</div>

---

## About

BizMind is an open-source business intelligence platform built specifically for **agricultural supply stores in Iran**. It combines a real-time analytics dashboard with a Persian AI assistant that understands your store's data and answers questions in natural language — no Excel, no complex reports, no technical skills needed.

> **GitHub Description:**
> AI-powered BI dashboard for Iranian agricultural stores — Persian chatbot, RAG-powered analytics, inventory management, and smart order suggestions. Built with FastAPI, Next.js, and Groq.

---

## The Problem

Store owners manage dozens of product categories with seasonal demand, fluctuating prices, and manual inventory tracking. The tools available today are either too complex (Excel, ERP systems) or not designed for the Iranian market — no Persian UI, no Rial pricing, no understanding of local agricultural supply chains.

**Core questions BizMind answers:**
- Which products should I reorder this month?
- Which category is the most profitable?
- Is this new product worth stocking?
- What's selling well and what's gathering dust?

## How It Works

BizMind connects a **FastAPI backend** (Python) with a **Next.js frontend** and powers the AI layer through **Groq's LLM** combined with a local **TF-IDF RAG engine** built on scikit-learn and hazm (Persian NLP).

**Key AI capabilities:**
- **Conversational chatbot** — ask questions in Persian, get answers grounded in your actual store data
- **10-phase processing pipeline** — rate limiting → guardrails → context → RAG retrieval → intent classification → tool execution → grounded generation → verification → self-reflection
- **Smart product evaluation** — AI scores new products across 5 dimensions (trend, demand, seasonality, profitability, risk) with real DB context
- **Persian text processing** — full RTL support, Persian NLP normalization, and non-Persian character filtering

---

## Features

| Panel | Description |
|-------|-------------|
| **Dashboard** | KPI cards, 12-month revenue chart, top products, low-stock alerts |
| **AI Chatbot** | Persian conversational assistant with RAG, streaming, tool-calling, verification, and self-reflection |
| **Sales** | Top/low sellers, seasonal patterns, category breakdown |
| **Inventory** | Stock table with search/filter, quick-order for low-stock items |
| **Orders** | Create and manage orders with AI-powered product analysis |
| **Market Trends** | Trending keywords, market signals, AI product evaluator |
| **Weekly Report** | Auto-generated weekly summary with decision memory |

---

## Quick Start

### Prerequisites

- Python 3.10+
- [Bun](https://bun.sh/) (or Node.js 18+)
- A [Groq API key](https://console.groq.com/keys) (free tier available)

### Setup

```bash
git clone https://github.com/<your-username>/bizmind.git
cd bizmind

# ── Backend ──
cd backend
python3 -m venv venv && source venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit .env and add your GROQ_API_KEY
python3 seed.py

# ── Frontend (new terminal) ──
cd ..
bun install
bun run dev
```

Open **http://localhost:3000**

### Environment Variables (`backend/.env`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | **Yes** | — | Your Groq API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Model name |
| `TAVILY_API_KEY` | No | — | Tavily key for web search enrichment |
| `DATABASE_URL` | No | `sqlite:///./db/bizmind.db` | Database path |

> **Note:** Groq API requires a VPN connection from Iran.

---

## Architecture

```
┌──────────────────────────────────────────┐
│            React Frontend                 │
│       Next.js 16 + Tailwind CSS 4         │
│       RTL · Dark Theme · Vazirmatn        │
└─────────────────┬────────────────────────┘
                  │ /api/* (HTTP + SSE)
┌─────────────────▼────────────────────────┐
│         Python Backend (FastAPI)           │
│                                           │
│  ┌─────────────┐  ┌───────────────────┐  │
│  │  Groq LLM   │  │  scikit-learn     │  │
│  │  (Streaming │  │  (TF-IDF RAG)     │  │
│  │  + Tools)   │  │                   │  │
│  └─────────────┘  └───────────────────┘  │
│  ┌─────────────┐  ┌───────────────────┐  │
│  │  hazm       │  │  SQLAlchemy       │  │
│  │  (Persian   │  │  + SQLite         │  │
│  │  NLP)       │  │                   │  │
│  └─────────────┘  └───────────────────┘  │
└──────────────────────────────────────────┘
```

---

## Roadmap

### Next Phase — Agentic AI

The chatbot is evolving from a **question-answering assistant** into a **proactive agent** capable of taking actions:

- **Autonomous ordering** — the AI identifies low-stock products, suggests orders, and with user confirmation, places them directly
- **Proactive alerts** — periodic analysis that notifies the store owner about important changes (demand spikes, unusual patterns)
- **Multi-step reasoning** — complex queries like "compare this quarter with last year and suggest an action plan"
- **Learning from feedback** — the system remembers which suggestions were useful and improves over time

### Future Features

- **Voice interface** — Persian speech-to-text and text-to-speech for hands-free operation
- **Demand forecasting** — predict next month's demand per product using time-series analysis
- **Image recognition** — identify products from photos using vision models
- **Multi-store support** — manage multiple locations from a single dashboard
- **Supplier integration** — auto-generate purchase orders and track deliveries

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | FastAPI (Python) |
| AI/LLM | Groq (llama-3.3-70b-versatile) |
| RAG/NLP | scikit-learn (TF-IDF) + hazm |
| Database | SQLite via SQLAlchemy |
| Frontend | Next.js 16 (App Router) |
| Styling | Tailwind CSS 4 + shadcn/ui |
| State | Zustand |
| Charts | Recharts |

---

## License

MIT

---

<div align="center">
  <sub>Built for the Iranian agricultural community</sub>
</div>