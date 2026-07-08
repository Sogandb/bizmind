import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

function getSeason(): string {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return 'بهار';
  if (m >= 6 && m <= 8) return 'تابستان';
  if (m >= 9 && m <= 11) return 'پاییز';
  return 'زمستان';
}

function getSeasonalDemand(productSeason: string, currentSeason: string): 'high' | 'medium' | 'low' {
  if (productSeason === 'همه‌فصل') return 'high';
  if (productSeason === currentSeason) return 'high';
  const seasonOrder = ['بهار', 'تابستان', 'پاییز', 'زمستان'];
  const currentIdx = seasonOrder.indexOf(currentSeason);
  const productIdx = seasonOrder.indexOf(productSeason);
  if (productIdx < 0) return 'medium';
  const diff = Math.abs(currentIdx - productIdx);
  if (diff === 1 || diff === 3) return 'medium';
  return 'low';
}

function getPersianMonth(dateStr: string): string {
  const months = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
  const d = new Date(dateStr + '-01');
  // Simple Gregorian to Jalali approximation for month display
  return months[d.getMonth()] || dateStr;
}

export async function GET() {
  try {
    const now = new Date();
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);
    const twelveMonthsAgo = new Date();
    twelveMonthsAgo.setMonth(twelveMonthsAgo.getMonth() - 12);
    const oneWeekAgo = new Date();
    oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
    const currentSeason = getSeason();

    // ═══════════════════════════════════════════════
    // Core Queries
    // ═══════════════════════════════════════════════

    const totalProducts = await db.product.count({ where: { isActive: true } });

    // Low stock products
    const lowStockItems = await db.$queryRaw<Array<{
      productId: number; name: string; unit: string; quantity: number;
      minThreshold: number; category: string; stockPct: number;
    }>>`
      SELECT p.id as productId, p.name, p.unit, i.quantity, i.minThreshold, c.name as category,
             ROUND(i.quantity * 100.0 / i.minThreshold) as stockPct
      FROM Inventory i
      JOIN Product p ON p.id = i.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE i.quantity <= i.minThreshold AND p.isActive = 1
      ORDER BY stockPct ASC
    `;

    const criticalCount = lowStockItems.filter(i => i.stockPct < 30).length;
    const inventoryStatus = criticalCount > 0 ? 'critical' : lowStockItems.length > 0 ? 'warning' : 'healthy';

    // Total revenue 6 months
    const revenueResult = await db.sale.aggregate({
      where: { saleDate: { gte: sixMonthsAgo } },
      _sum: { revenue: true }
    });
    const sixMonthRevenue = Number(revenueResult._sum.revenue || 0);

    // Top 10 products (for sales panel)
    const topProductsRaw = await db.$queryRaw<Array<{
      name: string; category: string; totalRevenue: number; totalQty: number;
    }>>`
      SELECT p.name, c.name as category, ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty
      FROM Sale s
      JOIN Product p ON p.id = s.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE s.saleDate >= ${sixMonthsAgo} AND p.isActive = 1
      GROUP BY p.id
      ORDER BY totalRevenue DESC
      LIMIT 10
    `;

    // Low selling products
    const lowProductsRaw = await db.$queryRaw<Array<{
      name: string; category: string; totalRevenue: number; totalQty: number;
    }>>`
      SELECT p.name, c.name as category, ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty
      FROM Sale s
      JOIN Product p ON p.id = s.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE s.saleDate >= ${sixMonthsAgo} AND p.isActive = 1
      GROUP BY p.id
      ORDER BY totalRevenue ASC
      LIMIT 8
    `;

    // Monthly revenue trend (12 months) — saleDate is integer (ms), use unixepoch
    const monthlyTrend = await db.$queryRaw<Array<{ month: string; totalRevenue: number }>>`
      SELECT strftime('%Y-%m', s.saleDate / 1000, 'unixepoch', '+3 hours') as month, ROUND(SUM(s.revenue)) as totalRevenue
      FROM Sale s
      WHERE s.saleDate / 1000 >= ${Math.floor(twelveMonthsAgo.getTime() / 1000)}
      GROUP BY month
      ORDER BY month
    `;

    // Seasonal pattern
    const seasonalPattern = await db.$queryRaw<Array<{ season: string; avgSales: number }>>`
      SELECT s.season, ROUND(AVG(s.quantity)) as avgSales
      FROM Sale s
      GROUP BY s.season
      ORDER BY avgSales DESC
    `;

    // Category performance (sales + revenue)
    const categoryPerfRaw = await db.$queryRaw<Array<{
      category: string; totalSales: number; totalRevenue: number;
    }>>`
      SELECT c.name as category, ROUND(SUM(s.quantity)) as totalSales, ROUND(SUM(s.revenue)) as totalRevenue
      FROM Sale s
      JOIN Product p ON p.id = s.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE s.saleDate >= ${sixMonthsAgo} AND p.isActive = 1
      GROUP BY c.id
      ORDER BY totalRevenue DESC
    `;

    // All inventory with product info
    const allInventory = await db.$queryRaw<Array<{
      name: string; category: string; unit: string; price: number;
      quantity: number; minThreshold: number; season: string; lastUpdated: string;
    }>>`
      SELECT p.name, c.name as category, p.unit, p.price, i.quantity, i.minThreshold, p.season, i.lastUpdated
      FROM Inventory i
      JOIN Product p ON p.id = i.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE p.isActive = 1
      ORDER BY i.quantity ASC
    `;

    // Categories list
    const categories = await db.category.findMany({
      select: { name: true },
      orderBy: { name: 'asc' }
    });

    // Reorder suggestions
    const reorderSuggestions = await db.$queryRaw<Array<{
      name: string; currentStock: number; minThreshold: number; season: string; category: string;
    }>>`
      SELECT p.name, i.quantity as currentStock, i.minThreshold, p.season, c.name as category
      FROM Inventory i
      JOIN Product p ON p.id = i.productId
      JOIN Category c ON c.id = p.categoryId
      WHERE i.quantity <= i.minThreshold * 1.2 AND p.isActive = 1
      ORDER BY i.quantity / i.minThreshold ASC
      LIMIT 10
    `;

    // Recent decisions
    const recentDecisions = await db.decision.findMany({
      orderBy: { decisionDate: 'desc' },
      take: 10
    });

    // Orders summary
    const orderSummary = await db.order.groupBy({
      by: ['status'],
      _count: true,
      _sum: { totalPrice: true }
    });
    const ordersSummary: Record<string, { count: number; total: number }> = {};
    for (const o of orderSummary) {
      ordersSummary[o.status] = { count: o._count, total: o._sum.totalPrice || 0 };
    }

    // Anomaly detection: compare recent 3 months vs previous 3 months
    const threeMonthsAgo = new Date();
    threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
    const sixMonthsBefore = new Date();
    sixMonthsBefore.setMonth(sixMonthsBefore.getMonth() - 6);

    const recentSales = await db.$queryRaw<Array<{ productId: number; totalQty: number; totalRev: number }>>`
      SELECT productId, ROUND(SUM(quantity)) as totalQty, ROUND(SUM(revenue)) as totalRev
      FROM Sale WHERE saleDate >= ${threeMonthsAgo} GROUP BY productId
    `;
    const prevSales = await db.$queryRaw<Array<{ productId: number; totalQty: number; totalRev: number }>>`
      SELECT productId, ROUND(SUM(quantity)) as totalQty, ROUND(SUM(revenue)) as totalRev
      FROM Sale WHERE saleDate >= ${sixMonthsBefore} AND saleDate < ${threeMonthsAgo} GROUP BY productId
    `;

    const anomalies: Array<{ product: string; type: string; description: string; severity: 'high' | 'medium' | 'low' }> = [];
    const productNames = await db.product.findMany({ where: { isActive: true }, select: { id: true, name: true } });
    const nameMap = new Map(productNames.map(p => [p.id, p.name]));

    for (const rs of recentSales) {
      const ps = prevSales.find(p => p.productId === rs.productId);
      if (!ps) continue;
      const prevQty = Number(ps.totalQty) || 1;
      const change = ((Number(rs.totalQty) - prevQty) / prevQty) * 100;
      const name = nameMap.get(rs.productId) || 'نامشخص';
      if (change > 40) {
        anomalies.push({ product: name, type: 'رشد ناگهانی', description: `افزایش ${Math.round(change)}٪ فروش نسبت به ۳ ماه قبل`, severity: 'medium' });
      } else if (change < -40) {
        anomalies.push({ product: name, type: 'افت شدید', description: `کاهش ${Math.abs(Math.round(change))}٪ فروش نسبت به ۳ ماه قبل`, severity: 'high' });
      }
    }

    // Weekly stats for report
    const weeklyStats = await db.$queryRaw<Array<{ totalRevenue: number; totalQty: number; productCount: number }>>`
      SELECT ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty, COUNT(DISTINCT s.productId) as productCount
      FROM Sale s WHERE s.saleDate >= ${oneWeekAgo}
    `;
    const prevWeekStats = await db.$queryRaw<Array<{ totalRevenue: number; totalQty: number; productCount: number }>>`
      SELECT ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty, COUNT(DISTINCT s.productId) as productCount
      FROM Sale s WHERE s.saleDate >= ${new Date(oneWeekAgo.getTime() - 7 * 86400000)} AND s.saleDate < ${oneWeekAgo}
    `;

    const weekRev = Number(weeklyStats[0]?.totalRevenue || 0);
    const prevWeekRev = Number(prevWeekStats[0]?.totalRevenue || 0);
    const weekQty = Number(weeklyStats[0]?.totalQty || 0);
    const prevWeekQty = Number(prevWeekStats[0]?.totalQty || 0);

    // ═══════════════════════════════════════════════
    // Build Response
    // ═══════════════════════════════════════════════

    // --- HomeDashboard ---
    const homeTopProducts = topProductsRaw.slice(0, 5).map(p => ({
      name: p.name,
      totalSold: Number(p.totalQty),
      revenue: Number(p.totalRevenue),
      category: p.category
    }));

    const lowStockAlerts = lowStockItems.map(i => ({
      name: i.name,
      stock: Number(i.quantity),
      minStock: Number(i.minThreshold),
      category: i.category,
      severity: (Number(i.stockPct) < 30 ? 'critical' : 'warning') as 'critical' | 'warning'
    }));

    const revenueTrend = monthlyTrend.map(m => ({
      month: String(m.month),
      revenue: Number(m.totalRevenue)
    }));

    const topAvg = topProductsRaw.length > 0
      ? (topProductsRaw.reduce((s, p) => s + Number(p.totalRevenue), 0)) / topProductsRaw.length
      : 0;

    const recommendations: string[] = [];
    const lowSellingNames = lowProductsRaw.slice(0, 3);
    for (const lp of lowSellingNames) {
      if (Number(lp.totalRevenue) < topAvg * 0.05) {
        recommendations.push(`محصول «${lp.name}» فروش بسیار پایینی دارد. بررسی حذف یا تغییر استراتژی فروش پیشنهاد می‌شود.`);
      }
    }
    if (topProductsRaw.length > 0) {
      recommendations.push(`محصول «${topProductsRaw[0].name}» بیشترین درآمد را دارد. تمرکز بر موجودی این محصول توصیه می‌شود.`);
    }
    if (lowStockItems.length > 0) {
      recommendations.push(`${lowStockItems.length} محصول زیر حد هشدار موجودی هستند. سفارش‌دهی فوری توصیه می‌شود.`);
    }
    if (criticalCount > 0) {
      recommendations.push(`${criticalCount} محصول در وضعیت بحرانی قرار دارند و نیاز به اقدام فوری دارند.`);
    }

    // --- SalesPanel ---
    const salesData = {
      topProducts: topProductsRaw.map(p => ({
        name: p.name,
        totalSold: Number(p.totalQty),
        revenue: Number(p.totalRevenue),
        category: p.category
      })),
      lowProducts: lowProductsRaw.map(p => ({
        name: p.name,
        totalSold: Number(p.totalQty),
        revenue: Number(p.totalRevenue),
        category: p.category
      })),
      seasonalPattern: seasonalPattern.map(s => ({
        season: String(s.season),
        avgSales: Number(s.avgSales)
      })),
      anomalies,
      categoryPerformance: categoryPerfRaw.map(c => ({
        category: String(c.category),
        sales: Number(c.totalSales),
        revenue: Number(c.totalRevenue)
      }))
    };

    // --- InventoryPanel ---
    const inventoryData = {
      items: allInventory.map(i => ({
        name: i.name,
        category: String(i.category),
        stock: Number(i.quantity),
        minStock: Number(i.minThreshold),
        unit: i.unit,
        unitPrice: Number(i.price),
        lastRestocked: i.lastUpdated,
        seasonalDemand: getSeasonalDemand(String(i.season), currentSeason)
      })),
      categories: categories.map(c => c.name),
      reorderSuggestions: reorderSuggestions.map(r => {
        const deficit = Number(r.minThreshold) - Number(r.currentStock);
        const seasonalMult = r.season === currentSeason || r.season === 'همه‌فصل' ? 1.5 : 1.0;
        const suggested = Math.ceil(Math.max(deficit, Number(r.minThreshold) * 0.5) * seasonalMult);
        const reason = r.season === currentSeason
          ? `تقاضای فصلی بالا — فصل جاری مطابق فصل محصول`
          : r.season === 'همه‌فصل'
          ? 'محصول همه‌فصل — تقاضای پایدار'
          : `موجودی زیر حد (${Math.round(Number(r.currentStock) / Number(r.minThreshold) * 100)}٪)`;
        return {
          product: r.name,
          currentStock: Number(r.currentStock),
          suggestedQty: suggested,
          reason
        };
      })
    };

    // --- TrendPanel ---
    const trendData = {
      trendingKeywords: [
        { keyword: 'کود آلی', trend: 'up', growth: 23 },
        { keyword: 'سموم زیستی', trend: 'up', growth: 18 },
        { keyword: 'بذر هیبرید', trend: 'up', growth: 15 },
        { keyword: 'قارچکش سیستمیک', trend: 'stable', growth: 2 },
        { keyword: 'آبیاری قطره‌ای', trend: 'up', growth: 31 },
        { keyword: 'کود نیتروژنه', trend: 'down', growth: -8 },
        { keyword: 'دستکش کارگاهی', trend: 'stable', growth: 1 },
        { keyword: 'تور محافظ محصولات', trend: 'up', growth: 12 },
      ] as Array<{ keyword: string; trend: 'up' | 'down' | 'stable'; growth: number }>,
      marketSignals: [
        { signal: 'افزایش تقاضای کودهای آلی', source: 'گزارش وزارت جهاد کشاورزی', impact: 'high', description: 'روند مصرف کودهای شیمیایی به سمت آلی در حال تغییر است' },
        { signal: 'نوسانات قیمت نهاده‌ها', source: 'اتاق بازرگانی', impact: 'high', description: 'تغییرات نرخ ارز تاثیر مستقیم بر قیمت واردات دارد' },
        { signal: 'فصل کاشت بهاره نزدیک', source: 'تقویم زراعی', impact: 'medium', description: 'افزایش تقاضا برای بذر و کود در هفته‌های آینده پیش‌بینی می‌شود' },
        { signal: 'محصولات جایگزین وارداتی', source: 'تحلیل بازار', impact: 'medium', description: 'فرصت جایگزینی محصولات وارداتی با تولیدات داخلی' },
      ] as Array<{ signal: string; source: string; impact: 'high' | 'medium' | 'low'; description: string }>
    };

    // --- ReportPanel ---
    const weekRevChange = prevWeekRev > 0 ? Math.round(((weekRev - prevWeekRev) / prevWeekRev) * 100) : 0;
    const weekQtyChange = prevWeekQty > 0 ? Math.round(((weekQty - prevWeekQty) / prevWeekQty) * 100) : 0;

    const reportHighlights: string[] = [];
    const reportConcerns: string[] = [];
    const reportRecommendations: string[] = [];

    if (weekRevChange > 0) {
      reportHighlights.push(`درآمد هفتگی ${weekRevChange}٪ نسبت به هفته قبل افزایش یافت`);
    } else if (weekRevChange < -10) {
      reportConcerns.push(`درآمد هفتگی ${Math.abs(weekRevChange)}٪ کاهش یافت — نیاز به بررسی`);
    }
    if (weekQty > 0) {
      reportHighlights.push(`${weekQty.toLocaleString('fa-IR')} واحد محصول فروخته شد`);
    }
    if (lowStockItems.length === 0) {
      reportHighlights.push('موجودی انبار در وضعیت مطلوب قرار دارد');
    } else {
      reportConcerns.push(`${lowStockItems.length} محصول زیر حد هشدار موجودی هستند`);
    }
    if (anomalies.length > 0) {
      for (const a of anomalies.filter(a => a.severity === 'high')) {
        reportConcerns.push(`${a.product}: ${a.description}`);
      }
    }

    if (topProductsRaw.length > 0) {
      reportRecommendations.push(`تمرکز بر تامین موجودی «${topProductsRaw[0].name}» به عنوان پرفروش‌ترین محصول`);
    }
    if (lowStockItems.length > 0) {
      reportRecommendations.push(`سفارش فوری برای ${lowStockItems.slice(0, 3).map(i => i.name).join('، ')}`);
    }
    reportRecommendations.push(`بررسی فرصت‌های فصلی برای ${currentSeason}`);

    const weeklyReport = {
      period: `${oneWeekAgo.toLocaleDateString('fa-IR')} تا ${now.toLocaleDateString('fa-IR')}`,
      summary: `در هفته منتهی به ${now.toLocaleDateString('fa-IR')}، مجموع درآمد فروشگاه ${weekRev.toLocaleString('fa-IR')} تومان با فروش ${weekQty.toLocaleString('fa-IR')} واحد محصول بوده است. ${weekRevChange >= 0 ? 'روند درآمد مثبت' : 'روند درآمد منفی'} و ${lowStockItems.length} محصول نیازمند شارژ موجودی می‌باشند.`,
      keyMetrics: [
        { label: 'درآمد هفتگی', value: weekRev >= 1e6 ? `${(weekRev / 1e6).toFixed(1)}M ت` : `${(weekRev / 1e3).toFixed(0)}k ت`, trend: weekRevChange >= 0 ? 'up' : 'down' as const },
        { label: 'تعداد فروش', value: weekQty.toLocaleString('fa-IR'), trend: weekQtyChange >= 0 ? 'up' : 'down' as const },
        { label: 'محصولات فعال', value: totalProducts.toLocaleString('fa-IR'), trend: 'stable' as const },
        { label: 'سفارشات pending', value: String(ordersSummary['pending']?.count || 0), trend: 'stable' as const },
      ],
      highlights: reportHighlights.length > 0 ? reportHighlights : ['عملکرد عادی هفته — تغییر خاصی ثبت نشده'],
      concerns: reportConcerns.length > 0 ? reportConcerns : ['هشدار خاصی برای این هفته وجود ندارد'],
      recommendations: reportRecommendations,
      decisionMemory: recentDecisions.slice(0, 5).map(d => ({
        date: d.decisionDate.toISOString().split('T')[0],
        decision: `${d.decisionType}: ${d.productName}`,
        outcome: d.outcome || 'در انتظار نتیجه',
        impact: d.confidence > 0.7 ? 'positive' as const : d.confidence < 0.4 ? 'negative' as const : 'neutral' as const
      }))
    };

    return NextResponse.json({
      // HomeDashboard
      totalProducts,
      lowStockCount: lowStockItems.length,
      criticalCount,
      inventoryStatus,
      sixMonthRevenue,
      currentSeason,
      topProducts: homeTopProducts,
      lowStockAlerts,
      revenueTrend,
      recommendations,

      // SalesPanel
      salesData,

      // InventoryPanel
      inventoryData,

      // TrendPanel
      trendData,

      // ReportPanel
      weeklyReport,

      // Extra data
      ordersSummary,
      recentDecisions: recentDecisions.map(d => ({
        id: d.id,
        decisionType: d.decisionType,
        productName: d.productName,
        confidence: d.confidence,
        reasoning: d.reasoning,
        decisionDate: d.decisionDate.toISOString()
      })),
    });
  } catch (error) {
    console.error('Dashboard API error:', error);
    return NextResponse.json({ error: 'خطا در دریافت اطلاعات داشبورد' }, { status: 500 });
  }
}