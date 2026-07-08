import dotenv from 'dotenv';
dotenv.config({ path: '../../.env' });
dotenv.config({ path: '../../.env.local', override: true });

import { createServer } from 'http';
import { Server, Socket } from 'socket.io';
import { PrismaClient } from '@prisma/client';
import Groq from 'groq-sdk';

// ═══════════════════════════════════════════════════════
// BizMind Chat Service — WebSocket AI Agent
// ═══════════════════════════════════════════════════════

const prisma = new PrismaClient();
const PORT = 3003;

// ═══ Types ═══
interface Message {
  role: 'user' | 'assistant';
  content: string;
}

interface ConversationState {
  history: Message[];
  summary: string | null;
  exchangeCount: number;
}

interface ToolCall {
  name: string;
  args: Record<string, any>;
}

interface ToolDef {
  name: string;
  description: string;
  params: string[];
}

// ═══ Tool Definitions ═══
const TOOLS: ToolDef[] = [
  { name: "get_product_inventory", description: "موجودی یک محصول خاص", params: ["product_name"] },
  { name: "get_product_sales", description: "آمار فروش یک محصول", params: ["product_name", "months?"] },
  { name: "get_top_selling", description: "پرفروش‌ترین محصولات", params: ["limit?", "months?"] },
  { name: "get_low_selling", description: "کم‌فروش‌ترین محصولات", params: ["limit?", "months?"] },
  { name: "get_all_inventory", description: "موجودی کامل انبار", params: [] },
  { name: "get_low_stock", description: "محصولات زیر حد هشدار", params: [] },
  { name: "get_category_performance", description: "عملکرد دسته‌بندی‌ها", params: ["months?"] },
  { name: "get_monthly_revenue", description: "روند درآمد ماهانه", params: ["months?"] },
  { name: "get_seasonal_summary", description: "خلاصه فروش فصلی", params: [] },
  { name: "detect_anomalies", description: "تشخیص افت/جهش ناگهانی فروش", params: [] },
  { name: "get_reorder_suggestions", description: "پیشنهاد سفارش مجدد", params: [] },
  { name: "get_revenue_vs_volume", description: "محصولات کم‌فروش ولی پرسود", params: [] },
  { name: "get_all_products", description: "لیست همه محصولات", params: [] },
  { name: "get_season_products", description: "محصولات فصل جاری", params: [] },
  { name: "get_recent_decisions", description: "تاریخچه تصمیمات سیستم", params: ["limit?"] },
  { name: "web_search", description: "جستجوی اینترنت برای اطلاعات به‌روز بازار", params: ["query", "num?"] },
];

// ═══ System Prompt ═══
const SYSTEM_PROMPT = `تو BizMind هستی — دستیار هوشمند داخلی یک فروشگاه تخصصی نهاده‌های کشاورزی ایران.
فقط برای تیم داخلی (مدیر فروش، انبارداری، بازاریابی) کار می‌کنی.

═══ ابزارهای تو ═══
تو ابزارهای دیتابیس و جستجوی وب داری. وقتی سوال کاربر نیاز به داده دارد:
1. فکر کن کدوم ابزارها لازمه
2. یک آرایه JSON از ابزارها بده
3. منتظر نتیجه باش و بر اساسش جواب بده

فرمت فراخوانی ابزار (فقط و فقط وقتی نیاز به داده داری):
\`\`\`tool_calls
[{"name": "get_product_inventory", "args": {"product_name": "گوجه"}}]
\`\`\`

اگر نیاز به ابزاری نداری، مستقیماً جواب بده.

═══ محصولات فروشگاه ═══
دسته‌بندی‌ها:
۱. بذر و نشاء  ۲. کود و محلول‌پاشی  ۳. سموم و آفت‌کش
۴. آبیاری  ۵. ابزار کشاورزی  ۶. محصولات دامی

═══ قوانین ═══
- فقط فارسی پاسخ بده
- اعداد با واحد بنویس (تومان، کیلوگرم، لیتر، عدد)
- پیشنهاد عملی بده، مختصر و مفید باش
- وقتی محصولی پیدا نشد بگو: «این محصول در فروشگاه ما موجود نیست»
- برای اطلاعات خارج از دیتابیس (قیمت رقبا، ترند بازار) از web_search استفاده کن
- تاریخ امروز: تابستان ۱۴۰۵`;

// ═══ Tool Implementation Helpers ═══

function monthsAgo(months: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  return d;
}

// ═══ Tool Implementations ═══

async function get_product_inventory(args: Record<string, any>): Promise<string> {
  const productName = args.product_name || '';
  const products = await prisma.product.findMany({
    where: {
      name: { contains: productName },
      isActive: true,
    },
    include: {
      category: true,
      inventory: true,
    },
  });

  if (products.length === 0) {
    return JSON.stringify({ error: 'محصولی یافت نشد', query: productName });
  }

  const result = products.map((p) => ({
    name: p.name,
    unit: p.unit,
    price: p.price,
    priceFormatted: `${p.price.toLocaleString('fa-IR')} تومان`,
    season: p.season,
    category: p.category.name,
    quantity: p.inventory?.quantity ?? 0,
    minThreshold: p.inventory?.minThreshold ?? 0,
    status: p.inventory && p.inventory.quantity <= p.inventory.minThreshold
      ? 'هشدار کمبود'
      : 'موجود',
  }));

  return JSON.stringify(result, null, 2);
}

async function get_product_sales(args: Record<string, any>): Promise<string> {
  const productName = args.product_name || '';
  const months = args.months || 6;
  const since = monthsAgo(months);

  const products = await prisma.product.findMany({
    where: { name: { contains: productName }, isActive: true },
    include: { category: true },
  });

  if (products.length === 0) {
    return JSON.stringify({ error: 'محصولی یافت نشد', query: productName });
  }

  const productIds = products.map((p) => p.id);
  const sales = await prisma.sale.findMany({
    where: {
      productId: { in: productIds },
      saleDate: { gte: since },
    },
    orderBy: { saleDate: 'desc' },
  });

  // Group by product
  const grouped: Record<string, { totalQty: number; totalRevenue: number; count: number }> = {};
  for (const s of sales) {
    const pid = String(s.productId);
    if (!grouped[pid]) grouped[pid] = { totalQty: 0, totalRevenue: 0, count: 0 };
    grouped[pid].totalQty += s.quantity;
    grouped[pid].totalRevenue += s.revenue;
    grouped[pid].count += 1;
  }

  const result = products.map((p) => {
    const stats = grouped[String(p.id)] || { totalQty: 0, totalRevenue: 0, count: 0 };
    return {
      name: p.name,
      category: p.category.name,
      totalQuantitySold: Math.round(stats.totalQty),
      totalRevenue: Math.round(stats.totalRevenue),
      revenueFormatted: `${Math.round(stats.totalRevenue).toLocaleString('fa-IR')} تومان`,
      weeksWithData: stats.count,
      period: `آخر ${months} ماه`,
    };
  });

  return JSON.stringify(result, null, 2);
}

async function get_top_selling(args: Record<string, any>): Promise<string> {
  const limit = args.limit || 10;
  const months = args.months || 6;
  const since = monthsAgo(months);

  const sales = await prisma.sale.findMany({
    where: { saleDate: { gte: since } },
    include: { product: { include: { category: true } } },
  });

  const grouped: Record<number, { name: string; category: string; qty: number; revenue: number }> = {};
  for (const s of sales) {
    const pid = s.productId;
    if (!grouped[pid]) {
      grouped[pid] = {
        name: s.product.name,
        category: s.product.category.name,
        qty: 0,
        revenue: 0,
      };
    }
    grouped[pid].qty += s.quantity;
    grouped[pid].revenue += s.revenue;
  }

  const sorted = Object.values(grouped)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit)
    .map((item) => ({
      name: item.name,
      category: item.category,
      totalQuantity: Math.round(item.qty),
      totalRevenue: Math.round(item.revenue),
      revenueFormatted: `${Math.round(item.revenue).toLocaleString('fa-IR')} تومان`,
    }));

  return JSON.stringify({ period: `آخر ${months} ماه`, topProducts: sorted }, null, 2);
}

async function get_low_selling(args: Record<string, any>): Promise<string> {
  const limit = args.limit || 10;
  const months = args.months || 6;
  const since = monthsAgo(months);

  const sales = await prisma.sale.findMany({
    where: { saleDate: { gte: since } },
    include: { product: { include: { category: true } } },
  });

  const grouped: Record<number, { name: string; category: string; qty: number; revenue: number }> = {};
  for (const s of sales) {
    const pid = s.productId;
    if (!grouped[pid]) {
      grouped[pid] = {
        name: s.product.name,
        category: s.product.category.name,
        qty: 0,
        revenue: 0,
      };
    }
    grouped[pid].qty += s.quantity;
    grouped[pid].revenue += s.revenue;
  }

  const sorted = Object.values(grouped)
    .sort((a, b) => a.revenue - b.revenue)
    .slice(0, limit)
    .map((item) => ({
      name: item.name,
      category: item.category,
      totalQuantity: Math.round(item.qty),
      totalRevenue: Math.round(item.revenue),
      revenueFormatted: `${Math.round(item.revenue).toLocaleString('fa-IR')} تومان`,
    }));

  return JSON.stringify({ period: `آخر ${months} ماه`, lowProducts: sorted }, null, 2);
}

async function get_all_inventory(): Promise<string> {
  const products = await prisma.product.findMany({
    where: { isActive: true },
    include: { category: true, inventory: true },
    orderBy: { name: 'asc' },
  });

  const result = products.map((p) => ({
    name: p.name,
    category: p.category.name,
    price: p.price,
    priceFormatted: `${p.price.toLocaleString('fa-IR')} تومان`,
    unit: p.unit,
    season: p.season,
    quantity: p.inventory?.quantity ?? 0,
    minThreshold: p.inventory?.minThreshold ?? 0,
    status: p.inventory && p.inventory.quantity <= p.inventory.minThreshold
      ? 'هشدار کمبود'
      : 'موجود',
  }));

  return JSON.stringify({ totalProducts: result.length, inventory: result }, null, 2);
}

async function get_low_stock(): Promise<string> {
  const lowItems = await prisma.$queryRaw<Array<{
    id: number;
    productId: number;
    quantity: number;
    minThreshold: number;
    lastUpdated: Date;
  }>>`
    SELECT i.* FROM Inventory i WHERE i.quantity <= i.minThreshold
  `;

  const productsWithInventory = await prisma.product.findMany({
    include: { category: true, inventory: true },
    where: { id: { in: lowItems.map((i) => i.productId) } },
  });

  const lowItemsFiltered = productsWithInventory.filter(
    (p) => p.inventory && p.inventory.quantity <= p.inventory.minThreshold
  );

  const result = lowItemsFiltered.map((p) => ({
    name: p.name,
    category: p.category.name,
    currentQuantity: p.inventory!.quantity,
    minThreshold: p.inventory!.minThreshold,
    deficit: p.inventory!.minThreshold - p.inventory!.quantity,
    recommendation: `سفارش حداقل ${Math.ceil((p.inventory!.minThreshold - p.inventory!.quantity) * 1.5)} ${p.unit}`,
  }));

  return JSON.stringify({ count: result.length, lowStockItems: result }, null, 2);
}

async function get_category_performance(args: Record<string, any>): Promise<string> {
  const months = args.months || 6;
  const since = monthsAgo(months);

  const sales = await prisma.sale.findMany({
    where: { saleDate: { gte: since } },
    include: { product: { include: { category: true } } },
  });

  const grouped: Record<string, { qty: number; revenue: number; productCount: Set<number> }> = {};
  for (const s of sales) {
    const cat = s.product.category.name;
    if (!grouped[cat]) grouped[cat] = { qty: 0, revenue: 0, productCount: new Set() };
    grouped[cat].qty += s.quantity;
    grouped[cat].revenue += s.revenue;
    grouped[cat].productCount.add(s.productId);
  }

  const result = Object.entries(grouped)
    .map(([cat, data]) => ({
      category: cat,
      totalQuantity: Math.round(data.qty),
      totalRevenue: Math.round(data.revenue),
      revenueFormatted: `${Math.round(data.revenue).toLocaleString('fa-IR')} تومان`,
      activeProducts: data.productCount.size,
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  return JSON.stringify({ period: `آخر ${months} ماه`, categories: result }, null, 2);
}

async function get_monthly_revenue(args: Record<string, any>): Promise<string> {
  const months = args.months || 12;
  const since = monthsAgo(months);

  const sales = await prisma.sale.findMany({
    where: { saleDate: { gte: since } },
  });

  // Group by month
  const monthly: Record<string, number> = {};
  for (const s of sales) {
    const key = `${s.saleDate.getFullYear()}-${String(s.saleDate.getMonth() + 1).padStart(2, '0')}`;
    monthly[key] = (monthly[key] || 0) + s.revenue;
  }

  const result = Object.entries(monthly)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, revenue]) => ({
      month,
      revenue: Math.round(revenue),
      revenueFormatted: `${Math.round(revenue).toLocaleString('fa-IR')} تومان`,
    }));

  return JSON.stringify({ period: `آخر ${months} ماه`, monthly: result }, null, 2);
}

async function get_seasonal_summary(): Promise<string> {
  const sales = await prisma.sale.findMany({});

  const seasonal: Record<string, { qty: number; revenue: number; weeks: number }> = {};
  for (const s of sales) {
    if (!seasonal[s.season]) seasonal[s.season] = { qty: 0, revenue: 0, weeks: 0 };
    seasonal[s.season].qty += s.quantity;
    seasonal[s.season].revenue += s.revenue;
    seasonal[s.season].weeks += 1;
  }

  const result = Object.entries(seasonal).map(([season, data]) => ({
    season,
    totalQuantity: Math.round(data.qty),
    totalRevenue: Math.round(data.revenue),
    revenueFormatted: `${Math.round(data.revenue).toLocaleString('fa-IR')} تومان`,
    avgWeeklyRevenue: Math.round(data.revenue / data.weeks),
    avgWeeklyFormatted: `${Math.round(data.revenue / data.weeks).toLocaleString('fa-IR')} تومان`,
  }));

  return JSON.stringify({ seasonalData: result }, null, 2);
}

async function detect_anomalies(): Promise<string> {
  const now = new Date();
  const fourWeeksAgo = new Date(now.getTime() - 28 * 24 * 60 * 60 * 1000);
  const eightWeeksAgo = new Date(now.getTime() - 56 * 24 * 60 * 60 * 1000);

  // Recent 4 weeks sales
  const recentSales = await prisma.sale.findMany({
    where: { saleDate: { gte: fourWeeksAgo } },
  });

  // Previous 4 weeks sales
  const previousSales = await prisma.sale.findMany({
    where: { saleDate: { gte: eightWeeksAgo, lt: fourWeeksAgo } },
  });

  // Group by product
  const groupSales = (sales: typeof recentSales): Record<number, number> => {
    const map: Record<number, number> = {};
    for (const s of sales) {
      map[s.productId] = (map[s.productId] || 0) + s.revenue;
    }
    return map;
  };

  const recent = groupSales(recentSales);
  const previous = groupSales(previousSales);

  const anomalies: Array<{
    productId: number;
    name: string;
    category: string;
    change: number;
    type: string;
    recentAvg: number;
    previousAvg: number;
  }> = [];

  const allProductIds = new Set([...Object.keys(recent), ...Object.keys(previous)].map(Number));

  for (const pid of allProductIds) {
    const revRecent = recent[pid] || 0;
    const revPrevious = previous[pid] || 0;

    // Normalize to per-week averages
    const recentWeeks = 4;
    const previousWeeks = 4;
    const avgRecent = revRecent / recentWeeks;
    const avgPrevious = revPrevious / previousWeeks;

    if (avgPrevious === 0 && avgRecent === 0) continue;

    const change = avgPrevious > 0
      ? ((avgRecent - avgPrevious) / avgPrevious) * 100
      : avgRecent > 0 ? 100 : 0;

    if (Math.abs(change) > 30) {
      const product = await prisma.product.findUnique({
        where: { id: pid },
        include: { category: true },
      });
      if (product) {
        anomalies.push({
          productId: pid,
          name: product.name,
          category: product.category.name,
          change: Math.round(change),
          type: change > 0 ? 'جهش صعودی' : 'افت ناگهانی',
          recentAvg: Math.round(avgRecent),
          previousAvg: Math.round(avgPrevious),
        });
      }
    }
  }

  anomalies.sort((a, b) => Math.abs(b.change) - Math.abs(a.change));

  return JSON.stringify({
    threshold: '30%',
    anomalyCount: anomalies.length,
    anomalies,
  }, null, 2);
}

async function get_reorder_suggestions(): Promise<string> {
  const lowItems = await prisma.$queryRaw<Array<{
    id: number;
    productId: number;
    quantity: number;
    minThreshold: number;
    lastUpdated: Date;
  }>>`
    SELECT i.* FROM Inventory i WHERE i.quantity <= i.minThreshold ORDER BY i.quantity ASC
  `;

  const productsWithInventory = await prisma.product.findMany({
    include: { category: true, inventory: true },
    where: { id: { in: lowItems.map((i) => i.productId) } },
  });

  const filteredProducts = productsWithInventory.filter(
    (p) => p.inventory && p.inventory.quantity <= p.inventory.minThreshold
  );

  const suggestions: Array<{
    name: string; category: string; currentStock: number; minThreshold: number;
    avgWeeklySales: number; suggestedOrderQty: number; unit: string;
    estimatedCost: number; costFormatted: string; urgency: string;
  }> = [];
  for (const product of filteredProducts) {
    const item = product.inventory!;
    // Calculate avg weekly sales
    const twelveWeeksAgo = new Date(Date.now() - 84 * 24 * 60 * 60 * 1000);
    const recentSales = await prisma.sale.findMany({
      where: { productId: product.id, saleDate: { gte: twelveWeeksAgo } },
    });

    const totalQty = recentSales.reduce((sum, s) => sum + s.quantity, 0);
    const avgWeeklySales = totalQty / 12; // 12 weeks

    const reorderQty = Math.max(
      Math.ceil(avgWeeklySales * 8), // 8 weeks supply
      item.minThreshold * 2
    );
    const totalCost = Math.round(reorderQty * product.price);

    suggestions.push({
      name: product.name,
      category: product.category.name,
      currentStock: item.quantity,
      minThreshold: item.minThreshold,
      avgWeeklySales: Math.round(avgWeeklySales * 10) / 10,
      suggestedOrderQty: reorderQty,
      unit: product.unit,
      estimatedCost: totalCost,
      costFormatted: `${totalCost.toLocaleString('fa-IR')} تومان`,
      urgency: item.quantity <= item.minThreshold * 0.5 ? 'فوری' : 'عادی',
    });
  }

  return JSON.stringify({ count: suggestions.length, suggestions }, null, 2);
}

async function get_revenue_vs_volume(): Promise<string> {
  const months = 6;
  const since = monthsAgo(months);

  const sales = await prisma.sale.findMany({
    where: { saleDate: { gte: since } },
    include: { product: true },
  });

  const grouped: Record<number, { name: string; price: number; unit: string; qty: number; revenue: number }> = {};
  for (const s of sales) {
    const pid = s.productId;
    if (!grouped[pid]) {
      grouped[pid] = {
        name: s.product.name,
        price: s.product.price,
        unit: s.product.unit,
        qty: 0,
        revenue: 0,
      };
    }
    grouped[pid].qty += s.quantity;
    grouped[pid].revenue += s.revenue;
  }

  const products = Object.values(grouped);

  // Low volume = bottom 30%, high margin = top 30% by profit margin
  const sortedByQty = [...products].sort((a, b) => a.qty - b.qty);
  const lowVolumeThreshold = sortedByQty[Math.floor(sortedByQty.length * 0.3)]?.qty || 0;

  const result = products
    .filter((p) => p.qty <= lowVolumeThreshold)
    .map((p) => ({
      name: p.name,
      unitPrice: p.price,
      unitPriceFormatted: `${p.price.toLocaleString('fa-IR')} تومان`,
      totalQuantitySold: Math.round(p.qty),
      totalRevenue: Math.round(p.revenue),
      revenueFormatted: `${Math.round(p.revenue).toLocaleString('fa-IR')} تومان`,
      unit: p.unit,
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  return JSON.stringify({ period: `آخر ${months} ماه`, lowVolumeHighRevenue: result }, null, 2);
}

async function get_all_products(): Promise<string> {
  const products = await prisma.product.findMany({
    where: { isActive: true },
    include: { category: true },
    orderBy: { name: 'asc' },
  });

  const result = products.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category.name,
    price: p.price,
    priceFormatted: `${p.price.toLocaleString('fa-IR')} تومان`,
    unit: p.unit,
    season: p.season,
  }));

  return JSON.stringify({ totalProducts: result.length, products: result }, null, 2);
}

async function get_season_products(): Promise<string> {
  const currentSeason = 'تابستان'; // Summer 1405
  const products = await prisma.product.findMany({
    where: {
      isActive: true,
      OR: [
        { season: currentSeason },
        { season: 'همه‌فصل' },
      ],
    },
    include: { category: true, inventory: true },
    orderBy: { name: 'asc' },
  });

  const result = products.map((p) => ({
    name: p.name,
    category: p.category.name,
    price: p.price,
    priceFormatted: `${p.price.toLocaleString('fa-IR')} تومان`,
    unit: p.unit,
    season: p.season,
    stock: p.inventory?.quantity ?? 0,
    status: p.inventory && p.inventory.quantity <= p.inventory.minThreshold
      ? 'نیاز به سفارش'
      : 'موجود',
  }));

  return JSON.stringify({ season: currentSeason, count: result.length, products: result }, null, 2);
}

async function get_recent_decisions(args: Record<string, any>): Promise<string> {
  const limit = args.limit || 10;

  const decisions = await prisma.decision.findMany({
    orderBy: { decisionDate: 'desc' },
    take: limit,
  });

  const result = decisions.map((d) => ({
    id: d.id,
    type: d.decisionType,
    productName: d.productName,
    reasoning: d.reasoning,
    confidence: d.confidence,
    date: d.decisionDate.toISOString().split('T')[0],
    outcome: d.outcome,
  }));

  return JSON.stringify({ count: result.length, decisions: result }, null, 2);
}

// ═══ Tool Dispatcher ═══
const toolDispatcher: Record<string, (args: Record<string, any>) => Promise<string>> = {
  get_product_inventory,
  get_product_sales,
  get_top_selling,
  get_low_selling,
  get_all_inventory,
  get_low_stock,
  get_category_performance,
  get_monthly_revenue,
  get_seasonal_summary,
  detect_anomalies,
  get_reorder_suggestions,
  get_revenue_vs_volume,
  get_all_products,
  get_season_products,
  get_recent_decisions,
};

// ═══ Parse Tool Calls from LLM Response ═══
function parseToolCalls(text: string): ToolCall[] | null {
  // Look for ```tool_calls ... ``` block
  const pattern = /```tool_calls\s*\n([\s\S]*?)```/;
  const match = text.match(pattern);

  if (!match) return null;

  try {
    const jsonStr = match[1].trim();
    const parsed = JSON.parse(jsonStr);

    if (Array.isArray(parsed)) {
      return parsed.map((tc: any) => ({
        name: tc.name,
        args: tc.args || {},
      }));
    }
  } catch (e) {
    console.error('[Tool Parse Error]', e);
  }

  return null;
}

// ═══ Strip Tool Calls from LLM Response ═══
function stripToolCalls(text: string): string {
  return text.replace(/```tool_calls\s*\n[\s\S]*?```/g, '').trim();
}

// ═══ Groq SDK Instance ═══
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

function getGroq(): Groq {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not set in .env file');
  }
  return new Groq({ apiKey });
}

// ═══ Tavily Web Search ═══
async function tavilySearch(query: string, maxResults: number = 5): Promise<any[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) {
    return [{ name: 'وب‌سرچ غیرفعال', url: '', snippet: 'TAVILY_API_KEY در فایل .env تنظیم نشده است. لطفاً ابتدا API Key رایگان از tavily.com بگیرید.', host_name: '' }];
  }
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query, max_results: maxResults }),
    });
    const data = await res.json();
    return (data.results || []).map((r: any) => ({
      name: r.title,
      url: r.url,
      snippet: r.content,
      host_name: new URL(r.url).hostname,
    }));
  } catch (e: any) {
    return [{ name: 'خطا در جستجو', url: '', snippet: e.message, host_name: '' }];
  }
}

// ═══ Conversation State ═══
const conversations = new Map<string, ConversationState>();

function getOrCreateConversation(socketId: string): ConversationState {
  if (!conversations.has(socketId)) {
    conversations.set(socketId, {
      history: [],
      summary: null,
      exchangeCount: 0,
    });
  }
  return conversations.get(socketId)!;
}

// ═══ Summarize Conversation ═══
async function summarizeConversation(state: ConversationState): Promise<void> {
  if (state.history.length <= 10) return;

  try {
    const groq = getGroq();
    const olderMessages = state.history.slice(0, -10);

    const messagesToSummarize = olderMessages
      .map((m) => `${m.role === 'user' ? 'کاربر' : 'دستیار'}: ${m.content}`)
      .join('\n');

    const completion = await groq.chat.completions.create({
      model: GROQ_MODEL,
      messages: [
        {
          role: 'user',
          content: `خلاصه‌کن مکالمه زیر به یک پاراگراف کوتاه فارسی. فقط نکات کلیدی را نگه دار.
مکالمه:
${messagesToSummarize}

خلاصه:`,
        },
      ],
    });

    state.summary = completion.choices[0]?.message?.content || '';
    state.history = state.history.slice(-10);
  } catch (e) {
    console.error('[Summarize Error]', e);
  }
}

// ═══ Build Messages for LLM ═══
function buildMessages(state: ConversationState, userMessage: string): any[] {
  const messages: any[] = [];

  // System prompt
  messages.push({ role: 'assistant', content: SYSTEM_PROMPT });

  // Summary if exists
  if (state.summary) {
    messages.push({
      role: 'assistant',
      content: `خلاصه مکالمه قبلی: ${state.summary}`,
    });
  }

  // History
  for (const msg of state.history) {
    messages.push({ role: msg.role, content: msg.content });
  }

  // Current user message
  messages.push({ role: 'user', content: userMessage });

  return messages;
}

// ═══ Main Agent Loop ═══
async function processMessage(
  socket: Socket,
  message: string,
  groq: Groq
): Promise<void> {
  const state = getOrCreateConversation(socket.id);
  const toolCallsLog: Array<{ tool: string; args: any; duration: number }> = [];
  let finalResponse = '';
  let maxIterations = 5;

  // Emit thinking
  socket.emit('thinking', { step: 'analyzing', text: 'در حال تحلیل سوال شما...' });

  try {
    // Summarize if needed
    if (state.exchangeCount >= 15) {
      socket.emit('thinking', { step: 'summarizing', text: 'در حال خلاصه‌سازی مکالمه قبلی...' });
      await summarizeConversation(state);
      state.exchangeCount = Math.floor(state.history.length / 2);
    }

    let messages = buildMessages(state, message);

    for (let i = 0; i < maxIterations; i++) {
      // Call LLM
      socket.emit('thinking', {
        step: 'thinking',
        text: i === 0 ? 'در حال فکر کردن...' : 'در حال پردازش نتایج ابزارها...',
      });

      const completion = await groq.chat.completions.create({
        model: GROQ_MODEL,
        messages,
      });

      const response = completion.choices[0]?.message?.content || '';

      // Check for tool calls
      const toolCalls = parseToolCalls(response);

      if (toolCalls && toolCalls.length > 0) {
        // Execute tools
        const toolResults: string[] = [];

        for (const tc of toolCalls) {
          const startTime = Date.now();

          socket.emit('tool_execution', {
            tool: tc.name,
            args: tc.args,
          });

          let result = '';

          if (tc.name === 'web_search') {
            // Web search via ZAI
            try {
              socket.emit('thinking', {
                step: 'searching',
                text: `در حال جستجوی وب: ${tc.args.query}...`,
              });

              const searchQuery = `${tc.args.query} ۱۴۰۵ ۲۰۲۶`;
              const searchResults = await tavilySearch(searchQuery, tc.args.num || 5);
              result = JSON.stringify(searchResults, null, 2);
            } catch (e: any) {
              result = JSON.stringify({ error: 'خطا در جستجوی وب', detail: e.message });
            }
          } else if (toolDispatcher[tc.name]) {
            // Database tool
            try {
              result = await toolDispatcher[tc.name](tc.args);
            } catch (e: any) {
              result = JSON.stringify({ error: 'خطا در اجرای ابزار', detail: e.message });
            }
          } else {
            result = JSON.stringify({ error: `ابزار "${tc.name}" شناخته شده نیست` });
          }

          const duration = Date.now() - startTime;

          socket.emit('tool_result', {
            tool: tc.name,
            result: result.length > 500 ? result.substring(0, 500) + '...' : result,
          });

          toolCallsLog.push({ tool: tc.name, args: tc.args, duration });
          toolResults.push(`[نتایج ${tc.name}]:\n${result}`);
        }

        // Feed tool results back to LLM
        messages.push({ role: 'assistant', content: response }); // Assistant's tool call
        messages.push({
          role: 'user',
          content: `نتایج ابزارها:\n\n${toolResults.join('\n\n---\n\n')}\n\nبر اساس این داده‌ها، جواب کاربر را بده.`,
        });

        continue; // Next iteration
      }

      // No tool calls — this is the final response
      finalResponse = stripToolCalls(response);
      break;
    }

    // If we exhausted iterations without a response
    if (!finalResponse) {
      finalResponse = 'متأسفانه نتوانستم پاسخ مناسبی پیدا کنم. لطفاً سوال خود را دوباره مطرح کنید.';
    }

    // ═══ Self-Reflection ═══
    socket.emit('thinking', { step: 'reflecting', text: 'در حال بررسی کیفیت پاسخ...' });

    try {
      const reflectionPrompt = `Evaluate the quality of this AI response for an agricultural supply store assistant:

User Question: ${message}
AI Response: ${finalResponse}

Rate from 0 to 1. Be strict. Consider:
1. Does it answer the question directly?
2. Is it useful and actionable?
3. Are numbers with units included when relevant?
4. Is the tone professional?

Respond ONLY in this JSON format:
{"score": 0.85, "should_improve": false, "feedback": "brief feedback"}

If score < 0.7, set should_improve to true and explain what's missing.`;

      const reflectionCompletion = await groq.chat.completions.create({
        model: GROQ_MODEL,
        messages: [
          { role: 'user', content: reflectionPrompt },
        ],
      });

      const reflectionText = reflectionCompletion.choices[0]?.message?.content || '';
      const scoreMatch = reflectionText.match(/"score"\s*:\s*([\d.]+)/);
      const improveMatch = reflectionText.match(/"should_improve"\s*:\s*(true|false)/);
      const feedbackMatch = reflectionText.match(/"feedback"\s*:\s*"([^"]+)"/);

      const score = scoreMatch ? parseFloat(scoreMatch[1]) : 0.8;
      const shouldImprove = improveMatch ? improveMatch[1] === 'true' : false;
      const feedback = feedbackMatch ? feedbackMatch[1] : '';

      socket.emit('reflection', {
        score: Math.round(score * 100) / 100,
        improved: shouldImprove,
      });

      // If quality is low, refine the response
      if (shouldImprove && score < 0.7) {
        socket.emit('thinking', { step: 'improving', text: 'در حال بهبود پاسخ...' });

        const refineMessages = [
          ...messages.slice(0, -1), // Remove last user message if it was a tool result
          { role: 'user', content: message },
          {
            role: 'assistant',
            content: finalResponse,
          },
          {
            role: 'user',
            content: `این پاسخ نیاز به بهبود دارد. مشکل: ${feedback}. لطفاً پاسخ بهتر و کامل‌تری بده.`,
          },
        ];

        const refineCompletion = await groq.chat.completions.create({
          model: GROQ_MODEL,
          messages: refineMessages,
        });

        const improved = refineCompletion.choices[0]?.message?.content || '';
        const strippedImproved = stripToolCalls(improved);
        if (strippedImproved) {
          finalResponse = strippedImproved;
          socket.emit('reflection', {
            score: Math.min(score + 0.2, 1.0),
            improved: true,
          });
        }
      }
    } catch (e) {
      console.error('[Reflection Error]', e);
      // Continue with original response if reflection fails
    }

    // ═══ Stream the Final Response ═══
    // Split into chunks and emit
    const chunkSize = 8;
    for (let i = 0; i < finalResponse.length; i += chunkSize) {
      const chunk = finalResponse.slice(i, i + chunkSize);
      socket.emit('response_chunk', { text: chunk });
      // Small delay for natural streaming feel
      await new Promise((resolve) => setTimeout(resolve, 15));
    }

    // Emit complete response
    socket.emit('response', {
      text: finalResponse,
      toolCalls: toolCallsLog,
    });

    // Update conversation state
    state.history.push({ role: 'user', content: message });
    state.history.push({ role: 'assistant', content: finalResponse });
    state.exchangeCount++;

    // Trim to last 20 messages
    if (state.history.length > 20) {
      state.history = state.history.slice(-20);
    }
  } catch (error: any) {
    console.error('[Process Message Error]', error);
    socket.emit('error', {
      message: error.message || 'خطای ناشناخته در پردازش پیام',
    });
  }

  // Done
  socket.emit('done', {});
}

// ═══ Validate environment ═══
if (!process.env.GROQ_API_KEY) {
  console.error('═══════════════════════════════════════════════════════');
  console.error('❌ GROQ_API_KEY is not set!');
  console.error('   Please add it to your .env file at the project root:');
  console.error('   echo "GROQ_API_KEY=your_key_here" >> .env');
  console.error('   Get a free key from: https://console.groq.com');
  console.error('═══════════════════════════════════════════════════════');
}

if (!process.env.DATABASE_URL) {
  console.error('═══════════════════════════════════════════════════════');
  console.error('❌ DATABASE_URL is not set!');
  console.error('   Please add it to your .env file:');
  console.error('   echo \'DATABASE_URL="file:./db/dev.db"\' >> .env');
  console.error('═══════════════════════════════════════════════════════');
}

// ═══ WebSocket Server Setup ═══
const httpServer = createServer();
const io = new Server(httpServer, {
  path: '/',
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

io.on('connection', (socket: Socket) => {
  console.log(`[Chat] Client connected: ${socket.id}`);

  // Initialize Groq for this connection
  let groqInstance: Groq | null = null;

  try {
    groqInstance = getGroq();
    console.log(`[Chat] Groq SDK ready for ${socket.id}`);
  } catch (e: any) {
    console.error(`[Chat] Groq SDK init failed:`, e);
    socket.emit('error', { message: '❌ API Key گروک تنظیم نشده. لطفاً GROQ_API_KEY را در فایل .env پروژه اصلی قرار دهید. کلید رایگان از console.groq.com بگیرید.' });
  }

  socket.on('user_message', async (data: { content: string }) => {
    const message = data?.content;
    if (!message || typeof message !== 'string' || message.trim() === '') return;

    console.log(`[Chat] ${socket.id}: ${message.substring(0, 100)}`);

    if (!groqInstance) {
      socket.emit('error', { message: '❌ API Key گروک تنظیم نشده. GROQ_API_KEY را در فایل .env پروژه اصلی قرار دهید.' });
      socket.emit('done', {});
      return;
    }

    await processMessage(socket, message.trim(), groqInstance);
  });

  socket.on('chat_history', (data: { messages: Message[] }) => {
    if (data.messages && Array.isArray(data.messages)) {
      const state = getOrCreateConversation(socket.id);
      state.history = data.messages.slice(-20);
      state.exchangeCount = Math.floor(state.history.length / 2);
      console.log(`[Chat] Restored ${state.history.length} messages for ${socket.id}`);
    }
  });

  socket.on('disconnect', () => {
    console.log(`[Chat] Client disconnected: ${socket.id}`);
    // Clean up conversation after 30 minutes
    setTimeout(() => {
      if (!io.sockets.sockets.has(socket.id)) {
        conversations.delete(socket.id);
      }
    }, 30 * 60 * 1000);
  });

  socket.on('error', (error) => {
    console.error(`[Chat] Socket error (${socket.id}):`, error);
  });
});

// ═══ Start Server ═══
httpServer.on('error', (err: any) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[Chat] Port ${PORT} is already in use`);
  } else {
    console.error(`[Chat] Server error:`, err);
  }
  process.exit(1);
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 BizMind Chat Service running on port ${PORT}`);
});

// ═══ Graceful Shutdown ═══
const shutdown = (signal: string) => {
  console.log(`[Chat] Received ${signal}, shutting down...`);
  io.close();
  prisma.$disconnect();
  process.exit(0);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  console.error('[Chat] Uncaught Exception:', err);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Chat] Unhandled Rejection:', reason);
});