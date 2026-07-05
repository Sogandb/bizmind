'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  BarChart3,
  FileText,
} from 'lucide-react';
import {
  ResponsiveContainer,
  Bar,
  BarChart,
  XAxis,
  YAxis,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */
interface SalesData {
  topProducts: Array<{
    name: string;
    totalSold: number;
    revenue: number;
    category: string;
  }>;
  lowProducts: Array<{
    name: string;
    totalSold: number;
    revenue: number;
    category: string;
  }>;
  seasonalPattern: Array<{ season: string; avgSales: number }>;
  anomalies: Array<{
    product: string;
    type: string;
    description: string;
    severity: 'high' | 'medium' | 'low';
  }>;
  categoryPerformance: Array<{
    category: string;
    sales: number;
    revenue: number;
  }>;
}

/* ------------------------------------------------------------------ */
/*  Color palette                                                      */
/* ------------------------------------------------------------------ */
const PIE_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#fb923c', '#f87171', '#a78bfa'];

/* ------------------------------------------------------------------ */
/*  Custom dark-themed Tooltip                                         */
/* ------------------------------------------------------------------ */
interface TooltipPayloadEntry {
  name: string;
  value: number;
  dataKey?: string;
  payload?: Record<string, string | number>;
}

function DarkTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;

  const extra = payload[0]?.payload;
  return (
    <div
      style={{
        background: '#1a2538',
        border: '1px solid #2a3a52',
        borderRadius: 10,
        padding: '10px 14px',
        boxShadow: '0 8px 32px rgba(0,0,0,.45)',
        direction: 'rtl',
      }}
    >
      <p style={{ color: '#f8fafc', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
        {label}
      </p>
      {payload.map((p, i) => (
        <div
          key={i}
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            gap: 24,
            fontSize: 12,
            color: '#94a3b8',
            marginTop: 3,
          }}
        >
          <span>{p.name}</span>
          <span style={{ color: '#f8fafc', fontWeight: 500 }}>
            {typeof p.value === 'number'
              ? p.value.toLocaleString('fa-IR')
              : p.value}
          </span>
        </div>
      ))}
      {extra?.category && (
        <p style={{ fontSize: 11, color: '#6b7280', marginTop: 6, borderTop: '1px solid #2a3a52', paddingTop: 6 }}>
          دسته‌بندی: {extra.category as string}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */
const fmt = (n: number) => n.toLocaleString('fa-IR');
const fmtRevenue = (n: number) => `${fmt(Math.round(n / 1000))} هزار تومان`;

function pctDiff(a: number, b: number): string {
  if (b === 0) return '∞';
  return Math.round(((a - b) / b) * 100).toLocaleString('fa-IR');
}

/* ------------------------------------------------------------------ */
/*  Main Component                                                     */
/* ------------------------------------------------------------------ */
export function SalesPanel() {
  const [data, setData] = useState<SalesData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSales = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const json = await res.json();
          setData(json.salesData || null);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    };
    fetchSales();
  }, []);

  /* loading */
  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64 rounded-lg bg-[#1e2d45]" />
        <Skeleton className="h-80 rounded-xl bg-[#1e2d45]" />
      </div>
    );
  }

  /* no data */
  if (!data) {
    return (
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl p-8 text-center">
        <p className="text-muted-foreground">داده‌ای موجود نیست</p>
      </Card>
    );
  }

  /* derived */
  const top8 = data.topProducts.slice(0, 8);
  const low8 = data.lowProducts.slice(0, 8);
  const categories = data.categoryPerformance || [];

  // Top products text analysis
  const topAnalysis = (() => {
    if (top8.length === 0) return 'داده‌ای برای تحلیل موجود نیست.';
    const lines: string[] = [];
    lines.push('سه محصول پرفروش:');

    top8.slice(0, 3).forEach((p, i) => {
      const rank = ['🥇', '🥈', '🥉'][i];
      lines.push(
        `${rank} ${p.name} (${p.category}) — ${fmt(p.totalSold)} عدد فروش و ${fmtRevenue(p.revenue)} درآمد`
      );
    });

    // Category with most revenue
    if (categories.length > 0) {
      const topCat = [...categories].sort((a, b) => b.revenue - a.revenue)[0];
      lines.push(
        `\nپرسودترین دسته‌بندی: ${topCat.category} با ${fmtRevenue(topCat.revenue)} درآمد و ${fmt(topCat.sales)} عدد فروش`
      );
    }

    // Comparisons
    if (top8.length >= 2) {
      const diff = pctDiff(top8[0].totalSold, top8[1].totalSold);
      lines.push(
        `\n${top8[0].name} با ${fmt(top8[0].totalSold)} عدد فروش، ${diff}٪ بیشتر از ${top8[1].name} فروخته شده است.`
      );
    }
    if (top8.length >= 3) {
      const diff = pctDiff(top8[0].totalSold, top8[2].totalSold);
      lines.push(
        `همچنین ${diff}٪ بیشتر از ${top8[2].name} فروش داشته است.`
      );
    }

    return lines.join('\n');
  })();

  // Low products text analysis
  const lowAnalysis = (() => {
    if (low8.length === 0) return 'داده‌ای برای تحلیل موجود نیست.';
    const lines: string[] = [];
    lines.push('کم‌فروش‌ترین محصولات:');

    low8.slice(0, 3).forEach((p, i) => {
      lines.push(
        `${i + 1}. ${p.name} (${p.category}) — تنها ${fmt(p.totalSold)} عدد فروش و ${fmtRevenue(p.revenue)} درآمد`
      );
    });

    if (low8.length >= 2 && top8.length > 0) {
      const diff = pctDiff(top8[0].totalSold, low8[0].totalSold);
      lines.push(
        `\nمقایسه: ${top8[0].name} (پرفروش‌ترین) با ${fmt(top8[0].totalSold)} عدد فروش، ${diff}٪ بیشتر از ${low8[0].name} (کم‌فروش‌ترین) فروخته شده است.`
      );
    }

    const totalLowRev = low8.reduce((s, p) => s + p.revenue, 0);
    lines.push(
      `\nمجموع درآمد ${low8.length} محصول کم‌فروش: ${fmtRevenue(totalLowRev)}`
    );

    return lines.join('\n');
  })();

  // Seasonal text analysis
  const seasonAnalysis = (() => {
    const sp = data.seasonalPattern;
    if (!sp || sp.length === 0) return 'داده‌ای برای تحلیل موجود نیست.';
    const sorted = [...sp].sort((a, b) => b.avgSales - a.avgSales);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    const diff = pctDiff(best.avgSales, worst.avgSales);
    const lines: string[] = [];
    lines.push(
      `بالاترین فروش: فصل ${best.season} با میانگین ${fmt(Math.round(best.avgSales))} عدد`
    );
    lines.push(
      `پایین‌ترین فروش: فصل ${worst.season} با میانگین ${fmt(Math.round(worst.avgSales))} عدد`
    );
    lines.push(
      `\nاختلاف: فصل ${best.season} نسبت به ${worst.season}، ${diff}٪ فروش بیشتری دارد.`
    );
    return lines.join('\n');
  })();

  /* anomaly counts */
  const highCount = (data.anomalies || []).filter((a) => a.severity === 'high').length;
  const medCount = (data.anomalies || []).filter((a) => a.severity === 'medium').length;
  const lowCount = (data.anomalies || []).filter((a) => a.severity === 'low').length;

  /* ---------------------------------------------------------------- */
  /*  Render                                                          */
  /* ---------------------------------------------------------------- */
  return (
    <div className="space-y-4 animate-slide-up">
      <div className="flex items-center gap-2 mb-2">
        <BarChart3 className="w-5 h-5 text-sky" />
        <h2 className="text-lg font-semibold">تحلیل فروش</h2>
      </div>

      <Tabs defaultValue="top" dir="rtl" className="space-y-4">
        <TabsList className="bg-[#1e2d45]">
          <TabsTrigger value="top">پرفروش‌ترین‌ها</TabsTrigger>
          <TabsTrigger value="low">کم‌فروش‌ترین‌ها</TabsTrigger>
          <TabsTrigger value="seasonal">الگوی فصلی</TabsTrigger>
          <TabsTrigger value="alerts">هشدارهای فروش</TabsTrigger>
        </TabsList>

        {/* ============= TOP PRODUCTS ============= */}
        <TabsContent value="top">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Product bars with visible names */}
            <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
              <CardHeader className="pb-2 px-5 pt-4">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-success" />
                  محصولات پرفروش
                </CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-4">
                {top8.length > 0 && (
                  <div className="space-y-2">
                    {top8.map((p, i) => {
                      const maxVal = top8[0].totalSold;
                      const pct = Math.max(5, (p.totalSold / maxVal) * 100);
                      return (
                        <div key={i} className="group">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] text-[#c8d1dc] truncate ml-2">{p.name}</span>
                            <span className="text-[10px] text-[#6b7280] tabular-nums shrink-0">
                              {fmt(p.totalSold)} عدد · {fmtRevenue(p.revenue)}
                            </span>
                          </div>
                          <div className="relative h-5 w-full rounded-md overflow-hidden bg-[#0d1117]">
                            <div
                              className="h-full rounded-md transition-all duration-500"
                              style={{
                                width: `${pct}%`,
                                background: 'linear-gradient(90deg, #38bdf8, #2dd4bf)',
                                opacity: 0.85,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Pie chart + text list */}
            <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
              <CardHeader className="pb-2 px-5 pt-4">
                <CardTitle className="text-sm font-semibold">عملکرد دسته‌بندی‌ها</CardTitle>
              </CardHeader>
              <CardContent className="px-5 pb-4">
                {categories.length > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={220}>
                      <PieChart>
                        <Tooltip
                          content={({ active, payload }) => {
                            if (!active || !payload?.length) return null;
                            const d = payload[0].payload;
                            return (
                              <div
                                style={{
                                  background: '#1a2538',
                                  border: '1px solid #2a3a52',
                                  borderRadius: 10,
                                  padding: '10px 14px',
                                  boxShadow: '0 8px 32px rgba(0,0,0,.45)',
                                  direction: 'rtl',
                                }}
                              >
                                <p style={{ color: '#f8fafc', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>
                                  {d.category}
                                </p>
                                <p style={{ color: '#94a3b8', fontSize: 12 }}>
                                  فروش: {fmt(d.sales)} عدد
                                </p>
                                <p style={{ color: '#94a3b8', fontSize: 12 }}>
                                  درآمد: {fmtRevenue(d.revenue)}
                                </p>
                              </div>
                            );
                          }}
                        />
                        <Pie
                          data={categories}
                          cx="50%"
                          cy="50%"
                          innerRadius={50}
                          outerRadius={85}
                          paddingAngle={3}
                          dataKey="sales"
                          nameKey="category"
                          stroke="none"
                        >
                          {categories.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>

                    {/* Text list of categories */}
                    <div className="mt-2 space-y-1.5">
                      {categories.map((c, i) => (
                        <div
                          key={c.category}
                          className="flex items-center justify-between text-xs px-2 py-1.5 rounded-md"
                          style={{ background: `${PIE_COLORS[i % PIE_COLORS.length]}0d` }}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full inline-block"
                              style={{ background: PIE_COLORS[i % PIE_COLORS.length] }}
                            />
                            <span className="text-[#f8fafc] font-medium">{c.category}</span>
                          </div>
                          <div className="flex items-center gap-4 text-[#94a3b8]">
                            <span>{fmt(c.sales)} عدد</span>
                            <span className="text-[#6b7280]">{fmtRevenue(c.revenue)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="h-64 flex items-center justify-center text-muted-foreground text-sm">
                    داده‌ای موجود نیست
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Text analysis card */}
          <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl mt-4">
            <CardHeader className="pb-2 px-5 pt-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <FileText className="w-4 h-4 text-sky" />
                خلاصه تحلیلی
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5 pb-4">
              <div className="text-sm leading-7 text-[#c8d1dc] whitespace-pre-line">
                {topAnalysis}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ============= LOW PRODUCTS ============= */}
        <TabsContent value="low">
          <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
            <CardHeader className="pb-2 px-5 pt-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-danger" />
                محصولات کم‌فروش
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5 pb-4">
                {low8.length > 0 && (
                  <div className="space-y-2">
                    {low8.map((p, i) => {
                      const maxVal = low8[0].totalSold;
                      const pct = Math.max(5, (p.totalSold / maxVal) * 100);
                      return (
                        <div key={i} className="group">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-[11px] text-[#c8d1dc] truncate ml-2">{p.name}</span>
                            <span className="text-[10px] text-[#6b7280] tabular-nums shrink-0">
                              {fmt(p.totalSold)} عدد · {fmtRevenue(p.revenue)}
                            </span>
                          </div>
                          <div className="relative h-5 w-full rounded-md overflow-hidden bg-[#0d1117]">
                            <div
                              className="h-full rounded-md transition-all duration-500"
                              style={{
                                width: `${pct}%`,
                                background: 'linear-gradient(90deg, #f87171, #fb923c)',
                                opacity: 0.85,
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
            </CardContent>
          </Card>

          {/* Text analysis card */}
          <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl mt-4">
            <CardHeader className="pb-2 px-5 pt-4">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <FileText className="w-4 h-4 text-danger" />
                خلاصه تحلیلی
              </CardTitle>
            </CardHeader>
            <CardContent className="px-5 pb-4">
              <div className="text-sm leading-7 text-[#c8d1dc] whitespace-pre-line">
                {lowAnalysis}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ============= SEASONAL ============= */}
        <TabsContent value="seasonal">
          <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
            <CardHeader className="pb-2 px-5 pt-4">
              <CardTitle className="text-sm font-semibold">الگوی فصلی فروش</CardTitle>
            </CardHeader>
            <CardContent className="px-5 pb-4">
              {data.seasonalPattern && data.seasonalPattern.length > 0 ? (
                <>
                  <ResponsiveContainer width="100%" height={260}>
                    <BarChart data={data.seasonalPattern}>
                      <defs>
                        <linearGradient id="barGradSeason" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#38bdf8" />
                          <stop offset="100%" stopColor="#0e7490" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e2d45" vertical={false} />
                      <XAxis
                        dataKey="season"
                        tick={{ fill: '#6b7280', fontSize: 12 }}
                        axisLine={{ stroke: '#1e2d45' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: '#6b7280', fontSize: 11 }}
                        axisLine={{ stroke: '#1e2d45' }}
                        tickLine={false}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (!active || !payload?.length) return null;
                          return (
                            <div
                              style={{
                                background: '#1a2538',
                                border: '1px solid #2a3a52',
                                borderRadius: 10,
                                padding: '10px 14px',
                                boxShadow: '0 8px 32px rgba(0,0,0,.45)',
                                direction: 'rtl',
                              }}
                            >
                              <p style={{ color: '#f8fafc', fontWeight: 600, fontSize: 13, marginBottom: 4 }}>
                                فصل {label}
                              </p>
                              <p style={{ color: '#94a3b8', fontSize: 12 }}>
                                میانگین فروش: {fmt(Math.round(payload[0].value as number))} عدد
                              </p>
                            </div>
                          );
                        }}
                        cursor={{ fill: 'rgba(56,189,248,0.06)' }}
                      />
                      <Bar
                        dataKey="avgSales"
                        fill="url(#barGradSeason)"
                        radius={[6, 6, 0, 0]}
                        barSize={48}
                        label={{
                          position: 'top',
                          fill: '#94a3b8',
                          fontSize: 12,
                          fontWeight: 600,
                          formatter: (v: number) => [fmt(Math.round(v))],
                        }}
                        name="میانگین فروش"
                      />
                    </BarChart>
                  </ResponsiveContainer>

                  {/* Text summary */}
                  <Card className="bg-[#0f1724] border-[#1e2d45] rounded-xl mt-4">
                    <CardHeader className="pb-2 px-4 pt-3">
                      <CardTitle className="text-xs font-semibold flex items-center gap-2 text-[#94a3b8]">
                        <FileText className="w-3.5 h-3.5" />
                        خلاصه فصلی
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="px-4 pb-3">
                      <div className="text-xs leading-6 text-[#c8d1dc] whitespace-pre-line">
                        {seasonAnalysis}
                      </div>
                    </CardContent>
                  </Card>
                </>
              ) : (
                <div className="h-72 flex items-center justify-center text-muted-foreground text-sm">
                  داده‌ای موجود نیست
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ============= ALERTS ============= */}
        <TabsContent value="alerts">
          <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
            <CardHeader className="pb-2 px-5 pt-4">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-warning" />
                  هشدارهای فروش
                </CardTitle>
                <div className="flex items-center gap-2">
                  {highCount > 0 && (
                    <Badge className="bg-danger/15 text-danger border-danger/20 text-[10px] hover:bg-danger/20">
                      {highCount} بحرانی
                    </Badge>
                  )}
                  {medCount > 0 && (
                    <Badge className="bg-warning/15 text-warning border-warning/20 text-[10px] hover:bg-warning/20">
                      {medCount} متوسط
                    </Badge>
                  )}
                  {lowCount > 0 && (
                    <Badge className="bg-sky/15 text-sky border-sky/20 text-[10px] hover:bg-sky/20">
                      {lowCount} کم‌اهمیت
                    </Badge>
                  )}
                  {(data.anomalies || []).length === 0 && (
                    <span className="text-[11px] text-[#6b7280]">بدون هشدار</span>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="px-5 pb-4">
              <div className="space-y-2">
                {data.anomalies && data.anomalies.length > 0 ? (
                  data.anomalies.map((a, i) => (
                    <div
                      key={i}
                      className={`flex items-start gap-3 p-3 rounded-lg border ${
                        a.severity === 'high'
                          ? 'bg-danger/5 border-danger/15'
                          : a.severity === 'medium'
                          ? 'bg-warning/5 border-warning/15'
                          : 'bg-sky/5 border-sky/15'
                      }`}
                    >
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          a.severity === 'high'
                            ? 'text-danger'
                            : a.severity === 'medium'
                            ? 'text-warning'
                            : 'text-sky'
                        }`}
                      />
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="text-sm font-medium">{a.product}</span>
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${
                              a.severity === 'high'
                                ? 'text-danger border-danger/20'
                                : a.severity === 'medium'
                                ? 'text-warning border-warning/20'
                                : 'text-sky border-sky/20'
                            }`}
                          >
                            {a.type}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground">{a.description}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                    هشداری وجود ندارد
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}