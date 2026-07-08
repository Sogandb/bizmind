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

## Demo

<a href="https://youtu.be/ZMJ641m3Jeg" target="_blank">
  <img src="https://img.youtube.com/vi/ZMJ641m3Jeg/maxresdefault.jpg" alt="BizMind Demo" width="100%" style="border-radius: 12px; border: 1px solid #333;" />
</a>

---

## Screenshots

<table>
  <tr>
    <td><img src="docs/screenshots/dashboard.png" alt="Dashboard" width="400"></td>
    <td><img src="docs/screenshots/chatbot.png" alt="AI Chatbot" width="400"></td>
  </tr>
  <tr>
    <td align="center"><b>Dashboard</b> — KPIs, revenue chart, alerts</td>
    <td align="center"><b>AI Chatbot</b> — Persian RAG assistant</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/inventory.png" alt="Inventory" width="400"></td>
    <td><img src="docs/screenshots/orders.png" alt="Orders" width="400"></td>
  </tr>
  <tr>
    <td align="center"><b>Inventory</b> — Stock management & quick-order</td>
    <td align="center"><b>Orders</b> — AI-powered order management</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/market-trends.png" alt="Market Trends" width="400"></td>
    <td><img src="docs/screenshots/product-analysis.png" alt="Product Analysis" width="400"></td>
  </tr>
  <tr>
    <td align="center"><b>Market Trends</b> — Trending keywords & signals</td>
    <td align="center"><b>Product Analysis</b> — 5-dimension AI scoring</td>
  </tr>
  <tr>
    <td colspan="2" align="center"><img src="docs/screenshots/weekly-report.png" alt="Weekly Report" width="400"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Weekly Report</b> — Auto-generated summary</td>
  </tr>
</table>

---

## The Problem

Store owners manage dozens of product categories with seasonal demand, fluctuating prices, and manual inventory tracking. The tools available today are either too complex (Excel, ERP systems) or not designed for the Iranian market — no Persian UI, no Rial pricing, no understanding of local agricultural supply chains.

**Core questions BizMind answers:**
- Which products should I reorder this month?
- Which category is the most profitable?
- Is this new product worth stocking?
- What's selling well and what's gathering dust?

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

- [Bun](https://bun.sh/) (or Node.js 18+)
- A [Groq API key](https://console.groq.com/keys) (free tier available)

### Setup

```bash
git clone https://github.com/<your-username>/bizmind.git
cd bizmind

# Install dependencies
bun install

# Setup database
bunx prisma db push
bunx prisma db seed

# Configure environment
cp .env.example .env.local
# Edit .env.local and add your GROQ_API_KEY

# Start the app
bun run dev
```

Open **http://localhost:3000**

### Environment Variables (`.env.local`)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | **Yes** | — | Your Groq API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Model name |
| `TAVILY_API_KEY` | No | — | Tavily key for web search enrichment |
| `DATABASE_URL` | No | `file:./db/custom.db` | Database path |

> **Note:** Groq API requires a VPN connection from Iran.

---

## Architecture

```
┌──────────────────────────────────────────────┐
│               React Frontend                  │
│         Next.js 16 + Tailwind CSS 4           │
│         RTL · Dark Theme · shadcn/ui          │
└──────────────────┬───────────────────────────┘
                   │ /api/* (HTTP + SSE)
┌──────────────────▼───────────────────────────┐
│           Next.js API Routes                  │
│                                              │
│  ┌──────────────┐  ┌─────────────────────┐  │
│  │  Groq LLM    │  │  TF-IDF RAG Engine  │  │
│  │  (Streaming  │  │  (Product Search)   │  │
│  │  + Tools)    │  │                     │  │
│  └──────────────┘  └─────────────────────┘  │
│  ┌──────────────┐  ┌─────────────────────┐  │
│  │  Persian     │  │  Prisma + SQLite    │  │
│  │  Text Filter │  │                     │  │
│  └──────────────┘  └─────────────────────┘  │
└──────────────────────────────────────────────┘
```

### AI Chat Pipeline (10 Phases)

1. **Rate Limiting** — Per-IP in-memory throttle
2. **Input Guardrails** — Prompt injection detection
3. **Context Injection** — Season, date, store info
4. **Memory/Summarization** — Conversation history compression
5. **RAG Retrieval** — Query planning → TF-IDF search → relevance check
6. **Intent Classification** — Route to appropriate tool
7. **Tool Execution** — DB queries for sales, inventory, products
8. **Grounded Generation** — RAG context + DB data → LLM response
9. **Verification** — Product name hallucination check
10. **Self-Reflection** — Quality scoring and refinement

---

## Roadmap

### Phase 2 — Agentic AI

The chatbot evolves from a **question-answering assistant** into a **proactive agent**:

- **Autonomous ordering** — AI identifies low-stock products, suggests orders, and with user confirmation, places them directly
- **Proactive alerts** — Periodic analysis that notifies the store owner about important changes (demand spikes, unusual patterns)
- **Multi-step reasoning** — Complex queries like "compare this quarter with last year and suggest an action plan"
- **Learning from feedback** — The system remembers which suggestions were useful and improves over time

### Future Features

- **Voice interface** — Persian speech-to-text and text-to-speech for hands-free operation
- **Demand forecasting** — Predict next month's demand per product using time-series analysis
- **Image recognition** — Identify products from photos using vision models
- **Multi-store support** — Manage multiple locations from a single dashboard
- **Supplier integration** — Auto-generate purchase orders and track deliveries

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Next.js 16 (App Router) + TypeScript |
| Styling | Tailwind CSS 4 + shadcn/ui |
| State Management | Zustand |
| Charts | Recharts |
| AI/LLM | Groq (llama-3.3-70b-versatile) |
| RAG | Custom TF-IDF engine (scikit-learn) |
| Database | SQLite via Prisma ORM |
| Alternative Backend | FastAPI (Python) + SQLAlchemy + hazm |

---

## License

MIT

---

<div align="center">
  <sub>Built for the Iranian agricultural community</sub>
</div>