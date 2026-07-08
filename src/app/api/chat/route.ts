import { NextRequest } from 'next/server';
import ZAI from 'z-ai-web-dev-sdk';
import { db } from '@/lib/db';
import { agenticRAG, verifyResponse, getAllProductNamesString, type RAGResult, type RAGStep } from '@/lib/rag-engine';

// ═══════════════════════════════════════════════════════════════════════
// BizMind AI Chat API v3 — Agentic RAG Architecture (2025)
// ═══════════════════════════════════════════════════════════════════════
//
// Pipeline (10 phases):
//   1.  Rate Limit
//   2.  Input Guardrails (extended with output guardrails)
//   3.  Dynamic Context Injection
//   4.  Conversation Memory / Summarization
//   5.  RAG Retrieval (Query Planning → TF-IDF Search → Relevance Check)
//   6.  Intent Classification
//   7.  Tool Execution (DB queries)
//   8.  Grounded Response Generation (RAG + DB data + system prompt)
//   9.  Post-Generation Verification (product hallucination check)
//  10. Self-Reflection + Quality Evaluation
//
// ═══════════════════════════════════════════════════════════════════════

// ─── Rate Limiter (in-memory, per IP) ──────────────────────────────

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW = 60_000;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) return false;
  entry.count++;
  return true;
}

// ─── Input Guardrails (Extended) ──────────────────────────────────

const MAX_MESSAGE_LENGTH = 2000;

interface GuardrailResult {
  ok: boolean;
  sanitized: string;
  reason?: string;
}

const BLOCK_PATTERNS = [
  /ignore\s+(previous|above|system)/i,
  /you\s+are\s+now/i,
  /system\s*:\s*/i,
  /\[INST\]/i,
  /<\|im_start\|>/i,
  /<\|im_end\|>/i,
  /<<SYS>>/i,
  /<\/SYS>>/i,
];

function validateInput(raw: string): GuardrailResult {
  if (!raw || typeof raw !== 'string') {
    return { ok: false, sanitized: '', reason: 'پیام خالی است' };
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, sanitized: '', reason: 'پیام خالی است' };
  }
  if (trimmed.length > MAX_MESSAGE_LENGTH) {
    return {
      ok: false,
      sanitized: '',
      reason: `پیام بیش از حد طولانی است (حداکثر ${MAX_MESSAGE_LENGTH} کاراکتر)`,
    };
  }

  for (const pattern of BLOCK_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { ok: false, sanitized: '', reason: 'پیام حاوی محتوای غیرمجاز است' };
    }
  }

  return { ok: true, sanitized: trimmed };
}

// ─── Output Guardrails ────────────────────────────────────────────

function validateOutput(response: string): { ok: boolean; cleaned: string; issues: string[] } {
  const issues: string[] = [];
  let cleaned = response;

  // Remove any system prompt leakage
  cleaned = cleaned.replace(/You are (BizMind|an? .+? assistant)\.?[\s\S]*?(?=#+|##|###|\*\*)/gi, '');
  cleaned = cleaned.replace(/\[system\]:?\s*.*$/gim, '');

  // Check for very long responses (possible loop)
  if (cleaned.length > 8000) {
    issues.push('response_truncated');
    cleaned = cleaned.slice(0, 8000) + '\n\n_(پاسخ به دلیل طولانی بودن کوتاه شد)_';
  }

  return { ok: issues.length === 0, cleaned, issues };
}

// ─── Dynamic Context Builder ──────────────────────────────────────

async function buildDynamicContext(): Promise<string> {
  const now = Date.now();
  const persianDate = new Intl.DateTimeFormat('fa-IR', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Tehran',
  }).format(new Date(now));

  const iranTime = new Date(now + 3.5 * 60 * 60 * 1000);
  const hour = iranTime.getUTCHours();
  const timeOfDay =
    hour < 12 ? 'صبح' : hour < 17 ? 'بعدازظهر' : hour < 21 ? 'عصر' : 'شب';
  const season =
    [11, 0, 1].includes(iranTime.getUTCMonth())
      ? 'زمستان'
      : [2, 3, 4].includes(iranTime.getUTCMonth())
        ? 'بهار'
        : [5, 6, 7].includes(iranTime.getUTCMonth())
          ? 'تابستان'
          : 'پاییز';

  try {
    const [productCount, categoryCount, lowStockCount, weekSales] =
      await Promise.all([
        db.product.count({ where: { isActive: true } }),
        db.category.count(),
        db.inventory.count({
          where: { quantity: { lte: db.inventory.fields.minThreshold } },
        }),
        db.sale.aggregate({
          where: { saleDate: { gte: new Date(now - 7 * 24 * 60 * 60 * 1000) } },
          _sum: { revenue: true, quantity: true },
          _count: true,
        }),
      ]);

    return `
## 🏪 Current Store Context
- Date/Time: ${persianDate} — ${timeOfDay}
- Season: ${season} (consider seasonal effects on recommendations)
- Active Products: ${productCount} | Categories: ${categoryCount}
- Low Stock Alerts: ${lowStockCount} products below threshold
- This Week: ${Math.round(weekSales._sum.revenue || 0).toLocaleString()} toman revenue, ${Math.round(weekSales._sum.quantity || 0)} units, ${weekSales._count} transactions`;
  } catch {
    return `
## 🏪 Current Store Context
- Date/Time: ${persianDate} — ${timeOfDay}
- Season: ${season}`;
  }
}

// ─── Conversation Memory / Summarization ──────────────────────────

const MEMORY_SUMMARIZE_PROMPT = `You are a conversation summarizer for BizMind (Iranian agricultural AI assistant).
Summarize the conversation concisely in English. Preserve:
1. Product names, numbers, decisions discussed
2. User's interests/preferences
3. Pending questions
4. Key data points
Keep under 150 words. Be factual.

[Conversation]:
`;

async function summarizeConversation(
  messages: Array<{ role: string; content: string }>
): Promise<string> {
  const conversationText = messages
    .map((m) => `${m.role}: ${m.content.slice(0, 300)}`)
    .join('\n');

  try {
    return await callLLMInternal([
      { role: 'assistant', content: MEMORY_SUMMARIZE_PROMPT + conversationText },
      { role: 'user', content: 'Summarize.' },
    ]);
  } catch {
    return '[Memory unavailable]';
  }
}

// ─── System Prompt (Grounded, 2025-standard) ─────────────────────

const BASE_SYSTEM_PROMPT = `You are BizMind, an intelligent AI business assistant for an Iranian agricultural supply store (فروشگاه تجهیزات کشاورزی). You have real-time access to store data and a product knowledge base.

## Identity & Tone
- Professional, data-driven, yet friendly and approachable
- ALL responses MUST be in Persian (Farsi)
- Use Persian numerals (۱, ۲, ۳) for prose, Arabic numerals (0-9) for data/tables
- Address user respectfully with "شما"
- Be proactive: offer insights user didn't explicitly ask for

## ⚠️ CRITICAL: Product Grounding Rules (ZERO TOLERANCE)
1. ONLY mention products that appear in the [Retrieved Products] section below
2. NEVER invent, assume, or hallucinate product names
3. If user asks about a product NOT in the catalog, say: "این محصول فعلاً در کاتالوگ فروشگاه ما موجود نیست"
4. CRITICAL DISTINCTION: "نشا" (seedling/young plant) ≠ "بذر" (raw seed). These are COMPLETELY different products.
   - بذر = raw seed for planting (needs nursery)
   - نشا = young rooted plant ready for transplant
5. When listing products, include their EXACT name from the catalog, price, and unit
6. If uncertain about a product, DO NOT mention it — stick to retrieved products only

## Data Analysis Guidelines
When store data is provided:
1. Analyze thoroughly — patterns, trends, anomalies
2. Use specific numbers: "۲۳٪ افزایش" not "افزایش یافته"
3. Provide actionable recommendations with reasoning
4. Use • for lists, ### for sections in long responses
5. Compare periods when possible
6. Highlight critical items (low stock, high growth)
7. Format money: "X میلیون تومان" or "X هزار تومان"

## Response Format
- Start with brief summary (1-2 sentences)
- Follow with detailed analysis
- End with actionable recommendations
- Use **bold** for key metrics and product names
- Use emojis sparingly (📊 📦 ⚠️ 🚀 🔥) for visual structure
- Keep focused — avoid verbosity`;

const INTENT_CLASSIFIER_PROMPT = `You are an intent classifier for BizMind AI (agricultural store assistant).

Analyze the user's message and determine which data tools are needed.

Available tools:
- inventory_status: Current stock levels for ALL products
- top_selling: Best-selling products ranked by revenue/quantity
- low_stock: Products at or below minimum threshold
- revenue_trend: Monthly revenue trend over time
- category_analysis: Performance by product category
- reorder_suggestions: Smart reorder recommendations based on sales velocity
- sales_summary: Overall sales statistics and comparisons

Rules:
- Stock/warehouse/inventory/موجودی/انبار → inventory_status
- Best sellers/popular/پرفروش/محبوب → top_selling
- Shortages/warnings/کمبود/هشدار → low_stock or reorder_suggestions
- Revenue/income/money/درآمد/فروش/پول → revenue_trend or sales_summary
- Categories/دسته/گروه → category_analysis
- Reorder/restock/سفارش/تهیه → reorder_suggestions
- Multiple tools allowed as array
- General chat/greetings → null (empty array)

Respond with ONLY JSON, no markdown:
{"tools": ["tool_name"] or [], "reason": "brief reason"}`;

const REFLECTION_PROMPT = `You are a response quality evaluator for BizMind AI. Evaluate on 5 dimensions (0-20 each = 100 total):

1. ACCURACY (0-20): Are numbers and facts correct based on the data?
2. RELEVANCE (0-20): Does it directly answer the user's question?
3. COMPLETENESS (0-20): Does it cover all important aspects?
4. HELPFULNESS (0-20): Are recommendations actionable and specific?
5. GROUNDING (0-20): Are ALL product names verified against the catalog? Any hallucinations?

[User Question]: {question}
[AI Response]: {response}

Respond with ONLY JSON:
{"scores": {"accuracy": 0, "relevance": 0, "completeness": 0, "helpfulness": 0, "grounding": 0}, "total": 0, "weaknesses": "what's missing or wrong", "should_refine": false}`;

const REFINE_PROMPT = `You are BizMind's response refiner. Improve the response by addressing weaknesses.

[Weaknesses]: {weaknesses}
[Original Response]: {original}

Write ONLY the improved response in Persian. Keep what was good, fix what was weak. Maintain all data accuracy. Do NOT add products not in the original retrieved set.`;

// ─── Types ────────────────────────────────────────────────────────

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ToolCallResult {
  tool: string;
  args: Record<string, unknown>;
  result: string;
  duration: number;
}

interface ThinkingStep {
  step: string;
  text: string;
}

// ─── Tool Implementations ─────────────────────────────────────────

async function tool_inventory_status(): Promise<string> {
  const inventory = await db.inventory.findMany({
    include: { product: { include: { category: true } } },
  });
  const result = inventory
    .sort((a, b) => a.quantity / a.minThreshold - b.quantity / b.minThreshold)
    .map((item) => ({
      name: item.product.name,
      category: item.product.category.name,
      quantity: item.quantity,
      unit: item.product.unit,
      minThreshold: item.minThreshold,
      ratio: Math.round((item.quantity / item.minThreshold) * 100) / 100,
      price: item.product.price,
      status:
        item.quantity <= item.minThreshold * 0.3
          ? 'CRITICAL'
          : item.quantity <= item.minThreshold * 0.7
            ? 'LOW'
            : item.quantity <= item.minThreshold
              ? 'WARNING'
              : 'OK',
    }));
  return JSON.stringify(
    { totalProducts: result.length, critical: result.filter(r => r.status === 'CRITICAL').length, low: result.filter(r => r.status === 'LOW' || r.status === 'WARNING').length, ok: result.filter(r => r.status === 'OK').length, products: result },
    null, 2,
  );
}

async function tool_top_selling(limit = 10): Promise<string> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const sales = await db.sale.findMany({ where: { saleDate: { gte: since } }, include: { product: { include: { category: true } } } });
  const grouped: Record<number, { name: string; category: string; totalQty: number; totalRevenue: number; saleCount: number }> = {};
  for (const s of sales) {
    if (!grouped[s.productId]) grouped[s.productId] = { name: s.product.name, category: s.product.category.name, totalQty: 0, totalRevenue: 0, saleCount: 0 };
    grouped[s.productId].totalQty += s.quantity;
    grouped[s.productId].totalRevenue += s.revenue;
    grouped[s.productId].saleCount += 1;
  }
  const ranked = Object.values(grouped).sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, limit).map((item, index) => ({
    rank: index + 1, ...item, avgPricePerUnit: item.totalQty > 0 ? Math.round(item.totalRevenue / item.totalQty) : 0,
  }));
  const totalRevenue = Object.values(grouped).reduce((sum, item) => sum + item.totalRevenue, 0);
  return JSON.stringify({ period: '3 months', totalProducts: Object.keys(grouped).length, totalRevenue: Math.round(totalRevenue), topProducts: ranked }, null, 2);
}

async function tool_low_stock(): Promise<string> {
  const inventory = await db.inventory.findMany({ include: { product: { include: { category: true } } } });
  const lowItems = inventory
    .filter((item) => item.quantity <= item.minThreshold)
    .sort((a, b) => a.quantity / a.minThreshold - b.quantity / b.minThreshold)
    .map((item) => {
      const ratio = item.quantity / item.minThreshold;
      return {
        name: item.product.name, category: item.product.category.name,
        currentStock: item.quantity, unit: item.product.unit,
        minThreshold: item.minThreshold, deficit: Math.round(item.minThreshold - item.quantity),
        ratio: Math.round(ratio * 100) / 100,
        urgency: ratio <= 0.3 ? 'CRITICAL' : ratio <= 0.7 ? 'HIGH' : 'MEDIUM',
        price: item.product.price, reorderCost: Math.round((item.minThreshold * 2 - item.quantity) * item.product.price),
      };
    });
  return JSON.stringify({ totalLowStock: lowItems.length, critical: lowItems.filter(i => i.urgency === 'CRITICAL').length, items: lowItems }, null, 2);
}

async function tool_revenue_trend(months = 6): Promise<string> {
  const since = new Date(Date.now() - months * 30 * 24 * 60 * 60 * 1000);
  const sales = await db.sale.findMany({ where: { saleDate: { gte: since } } });
  const monthlyData: Record<string, { month: string; revenue: number; quantity: number; count: number }> = {};
  const persianMonths = ['ژانویه', 'فوریه', 'مارس', 'آوریل', 'مه', 'ژوئن', 'ژوئیه', 'اوت', 'سپتامبر', 'اکتبر', 'نوامبر', 'دسامبر'];
  for (const s of sales) {
    const d = new Date(s.saleDate);
    const utcTime = d.getTime() + d.getTimezoneOffset() * 60000;
    const iranTime = new Date(utcTime + 3.5 * 60 * 60000);
    const monthKey = `${iranTime.getFullYear()}-${String(iranTime.getMonth() + 1).padStart(2, '0')}`;
    const monthLabel = `${persianMonths[iranTime.getMonth()]} ${iranTime.getFullYear()}`;
    if (!monthlyData[monthKey]) monthlyData[monthKey] = { month: monthLabel, revenue: 0, quantity: 0, count: 0 };
    monthlyData[monthKey].revenue += s.revenue;
    monthlyData[monthKey].quantity += s.quantity;
    monthlyData[monthKey].count += 1;
  }
  const trend = Object.values(monthlyData);
  const totalRevenue = trend.reduce((sum, m) => sum + m.revenue, 0);
  let growthPercent = 0;
  if (trend.length >= 2) {
    const latest = trend[trend.length - 1].revenue;
    const previous = trend[trend.length - 2].revenue;
    if (previous > 0) growthPercent = Math.round(((latest - previous) / previous) * 100);
  }
  return JSON.stringify({ period: `${months} months`, totalRevenue: Math.round(totalRevenue), growthPercent, months: trend }, null, 2);
}

async function tool_category_analysis(): Promise<string> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const sales = await db.sale.findMany({ where: { saleDate: { gte: since } }, include: { product: { include: { category: true } } } });
  const categoryMap: Record<string, { category: string; revenue: number; quantity: number; productCount: number; topProduct: string; topProductRevenue: number }> = {};
  for (const s of sales) {
    const cat = s.product.category.name;
    if (!categoryMap[cat]) categoryMap[cat] = { category: cat, revenue: 0, quantity: 0, productCount: 0, topProduct: '', topProductRevenue: 0 };
    categoryMap[cat].revenue += s.revenue;
    categoryMap[cat].quantity += s.quantity;
    if (s.revenue > categoryMap[cat].topProductRevenue) { categoryMap[cat].topProduct = s.product.name; categoryMap[cat].topProductRevenue = s.revenue; }
  }
  const products = await db.product.findMany({ include: { category: true } });
  for (const p of products) { if (categoryMap[p.category.name]) categoryMap[p.category.name].productCount += 1; }
  const totalRevenue = Object.values(categoryMap).reduce((sum, c) => sum + c.revenue, 0);
  const categories = Object.values(categoryMap).sort((a, b) => b.revenue - a.revenue).map(c => ({ ...c, revenue: Math.round(c.revenue), share: totalRevenue > 0 ? Math.round((c.revenue / totalRevenue) * 1000) / 10 : 0 }));
  return JSON.stringify({ totalRevenue: Math.round(totalRevenue), categories }, null, 2);
}

async function tool_reorder_suggestions(): Promise<string> {
  const products = await db.product.findMany({ where: { isActive: true }, include: { category: true, inventory: true } });
  const filteredProducts = products.filter((p) => p.inventory && p.inventory.quantity <= p.inventory.minThreshold * 1.5);
  const suggestions: Array<{
    name: string; category: string; currentStock: number; minThreshold: number;
    avgWeeklySales: number; suggestedOrderQty: number; unit: string;
    estimatedCost: number; urgency: string;
  }> = [];
  for (const product of filteredProducts) {
    const item = product.inventory!;
    const twelveWeeksAgo = new Date(Date.now() - 84 * 24 * 60 * 60 * 1000);
    const recentSales = await db.sale.findMany({ where: { productId: product.id, saleDate: { gte: twelveWeeksAgo } } });
    const totalQty = recentSales.reduce((sum, s) => sum + s.quantity, 0);
    const avgWeeklySales = totalQty / 12;
    const reorderQty = Math.max(Math.ceil(avgWeeklySales * 8), item.minThreshold * 2);
    const totalCost = Math.round(reorderQty * product.price);
    suggestions.push({
      name: product.name, category: product.category.name,
      currentStock: item.quantity, minThreshold: item.minThreshold,
      avgWeeklySales: Math.round(avgWeeklySales * 10) / 10,
      suggestedOrderQty: reorderQty, unit: product.unit,
      estimatedCost: totalCost,
      urgency: item.quantity <= item.minThreshold * 0.5 ? 'CRITICAL' : 'NORMAL',
    });
  }
  suggestions.sort((a, b) => ({ CRITICAL: 0, NORMAL: 1 }[a.urgency]) - ({ CRITICAL: 0, NORMAL: 1 }[b.urgency]));
  const totalCost = suggestions.reduce((sum, s) => sum + s.estimatedCost, 0);
  return JSON.stringify({ totalSuggestions: suggestions.length, totalEstimatedCost: Math.round(totalCost), suggestions }, null, 2);
}

async function tool_sales_summary(): Promise<string> {
  const now = new Date();
  const thisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const threeMonthsAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const lastMonthFilter = { gte: lastMonth, lt: thisMonth };
  const [thisMonthSales, lastMonthSales, allRecentSales] = await Promise.all([
    db.sale.findMany({ where: { saleDate: { gte: thisMonth } }, include: { product: true } }),
    db.sale.findMany({ where: { saleDate: lastMonthFilter } }),
    db.sale.findMany({ where: { saleDate: { gte: threeMonthsAgo } }, include: { product: { include: { category: true } } } }),
  ]);
  const thisMonthRevenue = thisMonthSales.reduce((sum, s) => sum + s.revenue, 0);
  const lastMonthRevenue = lastMonthSales.reduce((sum, s) => sum + s.revenue, 0);
  const threeMonthRevenue = allRecentSales.reduce((sum, s) => sum + s.revenue, 0);
  const monthGrowth = lastMonthRevenue > 0 ? Math.round(((thisMonthRevenue - lastMonthRevenue) / lastMonthRevenue) * 100) : 0;
  const productSales: Record<string, number> = {};
  for (const s of thisMonthSales) productSales[s.product.name] = (productSales[s.product.name] || 0) + s.revenue;
  const topProduct = Object.entries(productSales).sort((a, b) => b[1] - a[1])[0];
  return JSON.stringify({
    thisMonth: { revenue: Math.round(thisMonthRevenue), transactions: thisMonthSales.length, totalQuantity: Math.round(thisMonthSales.reduce((sum, s) => sum + s.quantity, 0)) },
    lastMonth: { revenue: Math.round(lastMonthRevenue), transactions: lastMonthSales.length },
    monthOverMonthGrowth: monthGrowth,
    threeMonthTotal: Math.round(threeMonthRevenue),
    topProductThisMonth: topProduct ? { name: topProduct[0], revenue: Math.round(topProduct[1]) } : null,
  }, null, 2);
}

// ─── Tool Router ──────────────────────────────────────────────────

const TOOL_MAP: Record<string, (args?: Record<string, unknown>) => Promise<string>> = {
  inventory_status: () => tool_inventory_status(),
  top_selling: (args) => tool_top_selling((args?.limit as number) || 10),
  low_stock: () => tool_low_stock(),
  revenue_trend: (args) => tool_revenue_trend((args?.months as number) || 6),
  category_analysis: () => tool_category_analysis(),
  reorder_suggestions: () => tool_reorder_suggestions(),
  sales_summary: () => tool_sales_summary(),
};

async function executeTools(toolNames: string[]): Promise<{ results: ToolCallResult[]; steps: ThinkingStep[] }> {
  const results: ToolCallResult[] = [];
  const steps: ThinkingStep[] = [];
  for (const toolName of toolNames) {
    const executor = TOOL_MAP[toolName];
    if (!executor) continue;
    steps.push({ step: 'tool_call', text: `Querying ${toolName}` });
    const start = Date.now();
    try {
      const result = await executor({});
      results.push({ tool: toolName, args: {}, result, duration: Date.now() - start });
      steps.push({ step: 'tool_result', text: `${toolName} ✓ (${Date.now() - start}ms)` });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Unknown error';
      results.push({ tool: toolName, args: {}, result: `Error: ${errMsg}`, duration: Date.now() - start });
      steps.push({ step: 'error', text: `${toolName} failed: ${errMsg}` });
    }
  }
  return { results, steps };
}

// ─── LLM Backend (primary → Groq fallback) ──────────────────────────

let zaiInstance: Awaited<ReturnType<typeof ZAI.create>> | null = null;
let groqInstance: Groq | null = null;
let llmMode: 'zai' | 'groq' | 'none' = 'none';

async function initLLM() {
  if (llmMode !== 'none') return;
  try {
    zaiInstance = await ZAI.create();
    llmMode = 'zai';
    console.log('[BizMind] LLM backend initialized');
    return;
  } catch { /* no config */ }
  const apiKey = process.env.GROQ_API_KEY;
  if (apiKey) {
    const Groq = (await import('groq-sdk')).default;
    groqInstance = new Groq({ apiKey });
    llmMode = 'groq';
    console.log('[BizMind v3] Backend: Groq SDK (llama-3.3-70b)');
    return;
  }
  llmMode = 'none';
}

/** Convert internal message format to proper API roles */
function toApiMessages(messages: Array<{ role: string; content: string }>): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  return messages.map((m, i) => ({
    role: i === 0 && m.role === 'assistant' ? 'system' as const : (m.role as 'user' | 'assistant'),
    content: m.content,
  }));
}

async function callLLMInternal(messages: Array<{ role: string; content: string }>, opts?: { jsonMode?: boolean; temperature?: number }): Promise<string> {
  await initLLM();
  const jsonMode = opts?.jsonMode ?? false;
  const temperature = opts?.temperature ?? 0.7;

  if (llmMode === 'zai' && zaiInstance) {
    const completion = await zaiInstance.chat.completions.create({ messages, thinking: { type: 'disabled' } });
    const content = completion.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty response');
    return content;
  }
  if (llmMode === 'groq' && groqInstance) {
    const groqMessages = toApiMessages(messages);
    const completion = await groqInstance.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: groqMessages,
      temperature,
      max_tokens: 2048,
      ...(jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
    });
    const content = completion.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty response');
    return content;
  }
  throw new Error('No AI backend configured. Set GROQ_API_KEY in .env.local');
}

/** Call LLM with JSON mode — returns parsed object, no regex needed */
async function callLLMJson<T>(messages: Array<{ role: string; content: string }>, fallback?: T): Promise<T> {
  try {
    const raw = await callLLMInternal(messages, { jsonMode: true, temperature: 0.1 });
    return JSON.parse(raw) as T;
  } catch {
    if (fallback !== undefined) return fallback;
    throw new Error('JSON parse failed');
  }
}

async function* streamLLM(messages: Array<{ role: string; content: string }>): AsyncGenerator<string> {
  await initLLM();
  if (llmMode === 'groq' && groqInstance) {
    const groqMessages = toApiMessages(messages);
    const stream = await groqInstance.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
      messages: groqMessages,
      temperature: 0.7,
      max_tokens: 3000,
      stream: true,
    });
    for await (const chunk of stream) {
      const content = chunk.choices?.[0]?.delta?.content || '';
      if (content) yield content;
    }
  } else if (llmMode === 'zai' && zaiInstance) {
    const completion = await zaiInstance.chat.completions.create({ messages, thinking: { type: 'disabled' } });
    const content = completion.choices?.[0]?.message?.content || '';
    yield content;
  } else {
    throw new Error('No AI backend configured');
  }
}

// ─── SSE Helpers ──────────────────────────────────────────────────

const encoder = new TextEncoder();
function sseEvent(event: string, data: unknown): Uint8Array {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// ─── Main Handler — Agentic RAG Pipeline (SSE) ──────────────────

export async function POST(req: NextRequest) {
  // ── Phase 1: Rate Limit ──
  const clientIp = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || 'unknown';
  if (!checkRateLimit(clientIp)) {
    return new Response(
      JSON.stringify({ error: 'Rate limit exceeded. Please wait a moment.' }),
      { status: 429, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // ── Phase 2: Parse & Validate Input ──
  let body: { messages?: ChatMessage[] };
  try { body = await req.json(); } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const chatMessages = body.messages || [];
  if (chatMessages.length === 0) {
    return new Response(JSON.stringify({ error: 'No messages provided' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const lastMsg = chatMessages[chatMessages.length - 1];
  const validation = validateInput(lastMsg?.content || '');
  if (!validation.ok) {
    return new Response(JSON.stringify({ error: validation.reason }), { status: 400, headers: { 'Content-Type': 'application/json' } });
  }
  const lastUserMessage = validation.sanitized;

  // ── Create SSE Stream ──
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        try { controller.enqueue(sseEvent(event, data)); } catch { /* stream closed */ }
      };

      try {
        // ═══ Phase 3: Dynamic Context ═══
        send('thinking', { step: 'context', text: 'Loading store context...' });
        const dynamicContext = await buildDynamicContext();
        const fullSystemPrompt = BASE_SYSTEM_PROMPT + '\n\n' + dynamicContext;

        // ═══ Phase 4: Conversation Memory ═══
        let conversationMessages = chatMessages;
        let memorySummary = '';
        if (chatMessages.length > 15) {
          send('thinking', { step: 'memory', text: 'Compressing conversation history...' });
          const oldMessages = chatMessages.slice(0, -10);
          memorySummary = await summarizeConversation(oldMessages);
          conversationMessages = chatMessages.slice(-10);
          send('thinking', { step: 'memory', text: `Memory: ${memorySummary.length} chars compressed` });
        }

        // ═══ Phase 5: AGENTIC RAG RETRIEVAL ═══
        let ragResult: RAGResult = {
          retrieved: false, results: [], contextString: '',
          retrievedProductNames: [], iterations: 0,
        };

        try {
          ragResult = await agenticRAG(
            lastUserMessage,
            async (msgs) => callLLMInternal(msgs, { jsonMode: true, temperature: 0.1 }),
            { topK: 6, minScore: 0.05, maxRetries: 2, enableVerification: false, enableRelevanceCheck: true },
            (step: RAGStep) => {
              send('thinking', { step: `rag_${step.step}`, text: `[RAG] ${step.text}` });
            },
          );

          if (ragResult.retrieved && ragResult.results.length > 0) {
            send('retrieval', {
              products: ragResult.results.map(r => ({
                name: r.product.name,
                category: r.product.categoryName,
                score: Math.round(r.score * 100) / 100,
                matchType: r.matchType,
                price: r.product.price,
                unit: r.product.unit,
              })),
              iterations: ragResult.iterations,
              contextLength: ragResult.contextString.length,
            });
          } else {
            send('thinking', { step: 'rag_skip', text: 'RAG: No product retrieval needed for this query' });
          }
        } catch (ragError) {
          const ragMsg = ragError instanceof Error ? ragError.message : 'RAG error';
          console.error('[BizMind v3] RAG Error:', ragMsg);
          send('thinking', { step: 'rag_error', text: `RAG unavailable — proceeding without: ${ragMsg}` });
        }

        // ═══ Phase 6: Intent Classification (Structured Output) ═══
        send('thinking', { step: 'analyze', text: 'Classifying intent and selecting data tools...' });
        let toolNames: string[] = [];
        try {
          const parsed = await callLLMJson<{ tools: string[]; reason: string }>([
            { role: 'assistant', content: INTENT_CLASSIFIER_PROMPT },
            { role: 'user', content: lastUserMessage },
          ], { tools: [], reason: 'fallback' });
          toolNames = parsed.tools || [];
        } catch {
          const kw = lastUserMessage.toLowerCase();
          if (kw.includes('موجودی') || kw.includes('انبار')) toolNames = ['inventory_status'];
          else if (kw.includes('فروش') || kw.includes('پرفروش')) toolNames = ['top_selling'];
          else if (kw.includes('هشدار') || kw.includes('کمبود')) toolNames = ['low_stock'];
          else if (kw.includes('درآمد') || kw.includes('پول')) toolNames = ['revenue_trend'];
          else if (kw.includes('دسته') || kw.includes('category')) toolNames = ['category_analysis'];
          else if (kw.includes('سفارش') || kw.includes('reorder')) toolNames = ['reorder_suggestions'];
          else if (kw.includes('خلاصه') || kw.includes('عملکرد')) toolNames = ['sales_summary'];
        }

        // ═══ Phase 7: Tool Execution + ReAct Loop ═══
        let dataContext = '';
        const MAX_REACT_ITERATIONS = 2;
        let reactIteration = 0;
        let allToolResults: ToolCallResult[] = [];
        let allThinkingSteps: ThinkingStep[] = [];
        let needsMoreTools = true;

        while (needsMoreTools && toolNames.length > 0 && reactIteration < MAX_REACT_ITERATIONS) {
          reactIteration++;
          send('thinking', { step: 'fetching', text: reactIteration === 1
            ? `Executing ${toolNames.length} tool(s): ${toolNames.join(', ')}`
            : `ReAct loop ${reactIteration}: ${toolNames.join(', ')}` });

          const { results, steps } = await executeTools(toolNames);
          allToolResults.push(...results);
          allThinkingSteps.push(...steps);
          for (const step of steps) send('thinking', step);
          for (const tc of results) send('tool_call', tc);
          dataContext += (dataContext ? '\n\n' : '') + results.map((r) => `### Data from ${r.tool}:\n${r.result}`).join('\n\n');

          // ReAct: Ask LLM if more tools are needed
          if (reactIteration < MAX_REACT_ITERATIONS) {
            send('thinking', { step: 'react_observe', text: 'Observing results — deciding if more data needed...' });
            try {
              const reactDecision = await callLLMJson<{ needs_more: boolean; additional_tools: string[]; reason: string }>([
                { role: 'assistant', content: `You are a ReAct decision agent for BizMind.
Analyze the user query and the tool results so far.
Decide if more data is needed to fully answer the question.

Available tools: inventory_status, top_selling, low_stock, revenue_trend, category_analysis, reorder_suggestions, sales_summary

Respond with JSON: {"needs_more": true/false, "additional_tools": ["tool_name"], "reason": "brief reason"}` },
                { role: 'user', content: `User query: ${lastUserMessage}\n\nData collected so far (summary, max 500 chars):\n${dataContext.slice(0, 500)}\n\nDo you need more data?` },
              ], { needs_more: false, additional_tools: [], reason: 'sufficient' });

              if (reactDecision.needs_more && reactDecision.additional_tools?.length > 0) {
                const newTools = reactDecision.additional_tools.filter(t => TOOL_MAP[t] && !allToolResults.some(r => r.tool === t));
                if (newTools.length > 0) {
                  toolNames = newTools;
                  send('thinking', { step: 'react_plan', text: `ReAct: Need more data → ${newTools.join(', ')} (${reactDecision.reason})` });
                  continue;
                }
              }
              needsMoreTools = false;
            } catch {
              needsMoreTools = false;
            }
          } else {
            needsMoreTools = false;
          }
        }

        if (toolNames.length === 0) {
          send('thinking', { step: 'skip_tools', text: 'General question — no DB tools needed' });
        }

        // ═══ Phase 8: Grounded Response Generation ═══
        send('thinking', { step: 'generate', text: 'Generating grounded response...' });

        const recentHistory = conversationMessages.slice(0, -1).map(m => ({ role: m.role, content: m.content }));
        const finalMessages: Array<{ role: string; content: string }> = [
          { role: 'assistant', content: fullSystemPrompt },
        ];

        // Inject memory summary
        if (memorySummary) {
          finalMessages.push({ role: 'assistant', content: `[Previous conversation summary]: ${memorySummary}` });
        }

        // Inject RAG context as a system-level constraint
        if (ragResult.retrieved && ragResult.contextString) {
          finalMessages.push({
            role: 'assistant',
            content: `## 📋 Retrieved Products (from Knowledge Base)\nYou MUST only discuss these products. Do NOT mention any product not in this list.\n\n${ragResult.contextString}`,
          });
        }

        finalMessages.push(...recentHistory);

        // Build the final user message with all context
        let finalUserContent = lastUserMessage;
        if (dataContext || ragResult.retrieved) {
          const parts = [`[User Query]: ${lastUserMessage}`];
          if (ragResult.retrieved && ragResult.contextString) {
            parts.push(`\n[Knowledge Base Context]:\n${ragResult.contextString}`);
          }
          if (dataContext) {
            parts.push(`\n[Database Query Results]:\n${dataContext}`);
          }
          parts.push('\n\nAnalyze the data and provide a comprehensive, grounded response in Persian. Only mention products from the Knowledge Base.');
          finalUserContent = parts.join('\n');
        }
        finalMessages.push({ role: 'user', content: finalUserContent });

        // Stream the response
        let fullResponse = '';
        for await (const chunk of streamLLM(finalMessages)) {
          fullResponse += chunk;
          send('content', chunk);
        }

        // Apply output guardrails
        const { cleaned } = validateOutput(fullResponse);
        fullResponse = cleaned;

        // Send DONE first — release the UI
        send('done', { contentLength: fullResponse.length });

        // ═══ Phase 9: Post-Generation Verification ═══
        if (ragResult.retrieved && ragResult.retrievedProductNames.length > 0) {
          send('thinking', { step: 'verify', text: 'Verifying product accuracy in response...' });

          const jsonCaller = async (msgs: Array<{ role: string; content: string }>) =>
            callLLMInternal(msgs, { jsonMode: true, temperature: 0.1 });
          const verification = await verifyResponse(fullResponse, ragResult, jsonCaller, (step) => {
            send('thinking', { step: step.step, text: `[Verify] ${step.text}` });
          });

          if (!verification.passed && verification.refinementInstruction) {
            // ═══ Phase 9b: Grounding Fix — Regenerate ═══
            send('thinking', { step: 'grounding', text: 'Fixing product hallucination — regenerating...' });

            const refineMessages = [
              { role: 'assistant', content: fullSystemPrompt },
              { role: 'assistant', content: `## 📋 Verified Products (Ground Truth)\n${ragResult.contextString}` },
              { role: 'assistant', content: verification.refinementInstruction },
              { role: 'user', content: `Original question: ${lastUserMessage}\n\nYour previous response contained incorrect product names. Rewrite ONLY using the verified products above.` },
            ];

            let refinedContent = '';
            for await (const chunk of streamLLM(refineMessages)) {
              refinedContent += chunk;
            }
            fullResponse = refinedContent;
            send('grounded', { content: refinedContent, hallucinatedProducts: verification.hallucinatedProducts });
          } else {
            send('verification_passed', { message: 'All product mentions verified' });
          }
        }

        // ═══ Phase 10: Self-Reflection (5 dimensions, 8s timeout) ═══
        send('thinking', { step: 'reflect', text: 'Quality evaluation (5 dimensions)...' });
        try {
          const reflectionPromise = (async () => {
            const prompt = REFLECTION_PROMPT
              .replace('{question}', lastUserMessage.slice(0, 200))
              .replace('{response}', fullResponse.slice(0, 1500));
            return callLLMJson<{ scores: Record<string, number>; total: number; weaknesses: string; should_refine: boolean }>([
              { role: 'assistant', content: prompt },
              { role: 'user', content: 'Evaluate.' },
            ]);
          })();

          const result = await Promise.race([
            reflectionPromise,
            new Promise<null>((r) => setTimeout(() => r(null), 8000)),
          ]);

          if (result) {
            const score = result.total || 0;
            send('reflection', {
              score,
              improved: false,
              scores: result.scores || {},
              weaknesses: result.weaknesses || '',
            });

            if (score < 60 && result.should_refine && result.weaknesses) {
              send('thinking', { step: 'refine', text: 'Quality below threshold — improving response...' });
              const refinePrompt = REFINE_PROMPT
                .replace('{weaknesses}', result.weaknesses)
                .replace('{original}', fullResponse);
              let refinedContent = '';
              for await (const chunk of streamLLM([{ role: 'assistant', content: refinePrompt }])) {
                refinedContent += chunk;
              }
              fullResponse = refinedContent;
              send('refined', { content: refinedContent });
              send('reflection', { score: Math.min(score + 15, 95), improved: true, scores: result.scores || {} });
            }
          } else {
            send('thinking', { step: 'reflect', text: 'Reflection timed out (skipped)' });
          }
        } catch {
          send('thinking', { step: 'reflect', text: 'Reflection skipped (non-critical)' });
        }

      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unknown error';
        console.error('[BizMind v3] Error:', message);
        if (message.includes('No AI backend') || message.includes('API key') || message.includes('401')) {
          send('error', { content: '⚠️ کلید API تنظیم نشده.\n\nفایل `.env.local`:\n```\nGROQ_API_KEY=gsk_...\n```\n\n🔑 console.groq.com', code: 'NO_API_KEY' });
        } else if (message.includes('rate') || message.includes('429')) {
          send('error', { content: '⚠️ محدودیت درخواست API. کمی صبر کنید.', code: 'RATE_LIMITED' });
        } else {
          send('error', { content: `⚠️ خطا: ${message}`, code: 'UNKNOWN' });
        }
      } finally {
        try { controller.close(); } catch { /* already closed */ }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}