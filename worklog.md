---
Task ID: 1
Agent: Main Agent
Task: Fix chatbot HTTP 422 error and trend "AI not available" error

Work Log:
- Analyzed screenshot (VLM timed out) and user's error description
- Read all backend files: chat.py, analysis.py, main.py, llm.py, database.py, rag.py, nlp.py, orders.py, sales.py, products.py, dashboard.py
- Read all relevant frontend files: chat-panel.tsx, trend-panel.tsx, orders-panel.tsx, inventory-panel.tsx, chat-store.ts, next.config.ts
- Identified root causes:
  1. `.env` file NOT loaded: backend uses `os.getenv("GROQ_API_KEY")` but never loads `.env` file. `python-dotenv` was not in requirements.txt.
  2. Chat 422: FastAPI Pydantic validation on ChatRequest could fail for edge cases. Changed to manual JSON parsing.
  3. Analysis crash: `_gather_db_context()` crashes with AttributeError when category="" (trend panel doesn't send category). `category_sales` is None → `category_sales.totalRevenue` crashes.
  4. Analysis recommendation mismatch: internal "approve"/"reject" not mapped to frontend "approved"/"rejected" in all code paths.
  5. Pydantic v2: `.dict()` deprecated → changed to `.model_dump()`.

Stage Summary:
- Fixed `backend/requirements.txt`: Added `python-dotenv>=1.0.0`, removed unused `slowapi`
- Fixed `backend/main.py`: Added `dotenv.load_dotenv()` before any imports that use `os.getenv()`, added startup logging for API key status, added global exception handler
- Fixed `backend/routers/chat.py`: 
  - Changed route to use manual JSON parsing (bypasses FastAPI 422)
  - Added `ConfigDict(extra="ignore")` to Pydantic models
  - Changed `.dict()` to `.model_dump()` for Pydantic v2
  - Cleaned up unused imports
- Fixed `backend/routers/analysis.py`:
  - Added manual JSON parsing (bypasses 422)
  - Fixed `_gather_db_context()` to handle empty category gracefully (returns safe defaults)
  - Added `_to_frontend_rec()` helper for consistent recommendation mapping
  - Applied mapping in ALL response paths (list, get, create, trend)
  - Fixed `_fallback_scoring()` division by zero
  - Added error handling around DB context gathering, web search, LLM calls
  - Changed `estimatedDemand` to `str()` for trend response (matches frontend type)
- Fixed `src/components/bizmind/chat-panel.tsx`: Improved error display to show FastAPI 422 detail messages
- Verified: orders.py, sales.py, products.py, dashboard.py all correct
- Verified: All frontend interfaces match backend response formats

Changed files:
1. backend/requirements.txt
2. backend/main.py
3. backend/routers/chat.py
4. backend/routers/analysis.py
5. src/components/bizmind/chat-panel.tsx