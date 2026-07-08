'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Package,
  AlertTriangle,
  DollarSign,
  CheckCircle2,
  TrendingUp,
  ArrowUpLeft,
  Lightbulb,
  ShoppingCart,
} from 'lucide-react';
import { QuickOrderDialog } from './quick-order-dialog';
import { Button } from '@/components/ui/button';
import { Bar, BarChart, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip } from 'recharts';

interface DashboardData {
  totalProducts: number;
  lowStockCount: number;
  sixMonthRevenue: number;
  inventoryStatus: string;
  topProducts: Array<{
    name: string;
    totalSold: number;
    revenue: number;
    category: string;
  }>;
  lowStockAlerts: Array<{
    name: string;
    stock: number;
    minStock: number;
    category: string;
    severity: 'critical' | 'warning';
  }>;
  revenueTrend: Array<{ month: string; revenue: number }>;
  recommendations: string[];
}

const defaultData: DashboardData = {
  totalProducts: 0,
  lowStockCount: 0,
  sixMonthRevenue: 0,
  inventoryStatus: '',
  topProducts: [],
  lowStockAlerts: [],
  revenueTrend: [],
  recommendations: [],
};

function AnimatedNumber({ value, prefix = '', suffix = '' }: { value: number; prefix?: string; suffix?: string }) {
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    const duration = 1200;
    const steps = 40;
    const increment = value / steps;
    let current = 0;
    const timer = setInterval(() => {
      current += increment;
      if (current >= value) {
        setDisplay(value);
        clearInterval(timer);
      } else {
        setDisplay(Math.floor(current));
      }
    }, duration / steps);
    return () => clearInterval(timer);
  }, [value]);

  const formatted = display.toLocaleString('fa-IR');
  return (
    <span className="font-bold text-2xl tabular-nums">
      {prefix}{formatted}{suffix}
    </span>
  );
}

const persianMonths: Record<string, string> = {
  '01': 'فروردین', '02': 'اردیبهشت', '03': 'خرداد',
  '04': 'تیر', '05': 'مرداد', '06': 'شهریور',
  '07': 'مهر', '08': 'آبان', '09': 'آذر',
  '10': 'دی', '11': 'بهمن', '12': 'اسفند',
};

function formatMonth(month: string) {
  const parts = month.split('-');
  if (parts.length === 2) {
    return persianMonths[parts[1]] || month;
  }
  return month;
}

function formatRevenue(value: number) {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `${(value / 1e3).toFixed(0)}k`;
  return String(value);
}

export function HomeDashboard() {
  const [data, setData] = useState<DashboardData>(defaultData);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const json = await res.json();
          setData(json);
        }
      } catch {
        // use defaults
      } finally {
        setLoading(false);
      }
    };
    fetchDashboard();
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="h-28 rounded-xl bg-[#1e2d45]" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Skeleton className="h-80 rounded-xl bg-[#1e2d45]" />
          <Skeleton className="h-80 rounded-xl bg-[#1e2d45]" />
          <Skeleton className="h-80 rounded-xl bg-[#1e2d45]" />
        </div>
      </div>
    );
  }

  const maxSold = Math.max(...data.topProducts.map((p) => p.totalSold), 1);

  return (
    <div className="space-y-6 animate-slide-up">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="bg-[#161d2e] border-[#1e2d45] card-hover rounded-xl">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1">محصولات فعال</p>
                <AnimatedNumber value={data.totalProducts} />
              </div>
              <div className="w-10 h-10 rounded-lg bg-sky/10 flex items-center justify-center">
                <Package className="w-5 h-5 text-sky" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#161d2e] border-[#1e2d45] card-hover rounded-xl">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1">هشدار کم‌موجودی</p>
                <AnimatedNumber value={data.lowStockCount} />
              </div>
              <div className="w-10 h-10 rounded-lg bg-danger/10 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-danger" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#161d2e] border-[#1e2d45] card-hover rounded-xl">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1">درآمد ۶ ماهه</p>
                <AnimatedNumber value={data.sixMonthRevenue} prefix="تومان " />
              </div>
              <div className="w-10 h-10 rounded-lg bg-success/10 flex items-center justify-center">
                <DollarSign className="w-5 h-5 text-success" />
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="bg-[#161d2e] border-[#1e2d45] card-hover rounded-xl">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground mb-1">وضعیت انبار</p>
                <div className="flex items-center gap-2 mt-1">
                  <Badge
                    variant="secondary"
                    className={
                      data.inventoryStatus === 'healthy'
                        ? 'bg-success/15 text-success border-success/20'
                        : data.inventoryStatus === 'warning'
                        ? 'bg-warning/15 text-warning border-warning/20'
                        : 'bg-danger/15 text-danger border-danger/20'
                    }
                  >
                    <CheckCircle2 className="w-3 h-3 ml-1" />
                    {data.inventoryStatus === 'healthy'
                      ? 'سالم'
                      : data.inventoryStatus === 'warning'
                      ? 'نیاز به بررسی'
                      : 'بحرانی'}
                  </Badge>
                </div>
              </div>
              <div className="w-10 h-10 rounded-lg bg-[#1e2d45] flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5 text-success" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Revenue Chart */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl lg:col-span-2">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky" />
              روند درآمد (۱۲ ماه اخیر)
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            {data.revenueTrend.length > 0 ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.revenueTrend} barCategoryGap="15%" margin={{ top: 8, right: 12, left: 80, bottom: 50 }}>
                    <defs>
                      <linearGradient id="barGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#38bdf8" stopOpacity={1} />
                        <stop offset="100%" stopColor="#0284c7" stopOpacity={0.7} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e2d45" vertical={false} />
                    <XAxis
                      dataKey="month"
                      tick={{ fill: '#6b7280', fontSize: 10 }}
                      axisLine={{ stroke: '#1e2d45' }}
                      tickLine={false}
                      tickFormatter={formatMonth}
                      interval={0}
                      angle={-45}
                      textAnchor="end"
                      height={50}
                      dy={10}
                    />
                    <YAxis
                      tick={{ fill: '#6b7280', fontSize: 10, textAnchor: 'end' }}
                      axisLine={{ stroke: '#1e2d45' }}
                      tickLine={false}
                      tickFormatter={formatRevenue}
                      width={75}
                      dx={-8}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e2d45',
                        border: '1px solid #2d3f5f',
                        borderRadius: '8px',
                        color: '#e2e8f0',
                        fontSize: '12px',
                      }}
                      formatter={(value: number) => [
                        `${value.toLocaleString('fa-IR')} تومان`,
                        'درآمد',
                      ]}
                      labelFormatter={formatMonth}
                      cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                    />
                    <Bar
                      dataKey="revenue"
                      fill="url(#barGradient)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-56 flex items-center justify-center text-muted-foreground text-sm">
                داده‌ای موجود نیست
              </div>
            )}
          </CardContent>
        </Card>

        {/* Top Products */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <ArrowUpLeft className="w-4 h-4 text-sky" />
              ۵ محصول پرفروش
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4 space-y-3">
            {data.topProducts.length > 0 ? (
              data.topProducts.slice(0, 5).map((product, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-foreground truncate ml-2">{product.name}</span>
                    <span className="text-muted-foreground tabular-nums shrink-0">
                      {product.totalSold.toLocaleString('fa-IR')} عدد
                    </span>
                  </div>
                  <Progress
                    value={(product.totalSold / maxSold) * 100}
                    className="h-1.5 bg-[#1e2d45]"
                  />
                </div>
              ))
            ) : (
              <div className="h-48 flex items-center justify-center text-muted-foreground text-sm">
                داده‌ای موجود نیست
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Bottom Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Low Stock Alerts */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning" />
              هشدارهای کم‌موجودی
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {data.lowStockAlerts.length > 0 ? (
                data.lowStockAlerts.map((item, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between p-2.5 rounded-lg ${
                      item.severity === 'critical'
                        ? 'bg-danger/5 border border-danger/15'
                        : 'bg-warning/5 border border-warning/15'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-2 h-2 rounded-full ${
                          item.severity === 'critical' ? 'bg-danger' : 'bg-warning'
                        }`}
                      />
                      <div>
                        <p className="text-xs text-foreground">{item.name}</p>
                        <p className="text-[10px] text-muted-foreground">{item.category}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          item.severity === 'critical'
                            ? 'text-danger border-danger/20'
                            : 'text-warning border-warning/20'
                        }`}
                      >
                        {item.stock.toLocaleString('fa-IR')} / {item.minStock.toLocaleString('fa-IR')}
                      </Badge>
                      <QuickOrderDialog productName={item.name} category={item.category}>
                        <Button variant="ghost" size="icon" className="w-7 h-7 text-warning/60 hover:text-warning">
                          <ShoppingCart className="w-3.5 h-3.5" />
                        </Button>
                      </QuickOrderDialog>
                    </div>
                  </div>
                ))
              ) : (
                <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                  بدون هشدار
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Recommendations */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-sky" />
              توصیه‌های سیستم
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-2">
              {data.recommendations.length > 0 ? (
                data.recommendations.map((rec, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 p-2.5 rounded-lg bg-sky/5 border border-sky/10"
                  >
                    <div className="w-5 h-5 rounded-md bg-sky/10 flex items-center justify-center shrink-0 mt-0.5">
                      <Lightbulb className="w-3 h-3 text-sky" />
                    </div>
                    <p className="text-xs text-foreground leading-5">{rec}</p>
                  </div>
                ))
              ) : (
                <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                  توصیه‌ای وجود ندارد
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
