'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { TrendingUp, Sparkles, Loader2, Search, Globe, ArrowUpRight, Zap, ShoppingCart } from 'lucide-react';
import { QuickOrderDialog } from './quick-order-dialog';
import { toast } from 'sonner';

interface TrendData {
  trendingKeywords: Array<{ keyword: string; trend: 'up' | 'down' | 'stable'; growth: number }>;
  marketSignals: Array<{
    signal: string;
    source: string;
    impact: 'high' | 'medium' | 'low';
    description: string;
  }>;
}

interface ProductEvaluation {
  overallScore: number;
  recommendation: string;
  analysis: string;
  estimatedDemand: string;
  competition: string;
  entryStrategy: string;
}

export function TrendPanel() {
  const [data, setData] = useState<TrendData | null>(null);
  const [loading, setLoading] = useState(true);

  // New product evaluator
  const [evalProduct, setEvalProduct] = useState('');
  const [evaluating, setEvaluating] = useState(false);
  const [evalResult, setEvalResult] = useState<ProductEvaluation | null>(null);

  useEffect(() => {
    const fetchTrends = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const json = await res.json();
          setData(json.trendData || null);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    };
    fetchTrends();
  }, []);

  const handleEvaluate = async () => {
    if (!evalProduct.trim()) {
      toast.error('نام محصول را وارد کنید');
      return;
    }
    setEvaluating(true);
    setEvalResult(null);
    try {
      const res = await fetch('/api/analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product_name: evalProduct,
          type: 'trend_evaluation',
        }),
      });
      if (res.ok) {
        const result = await res.json();
        setEvalResult(result);
      } else {
        toast.error('خطا در ارزیابی');
      }
    } catch {
      toast.error('خطا در اتصال');
    } finally {
      setEvaluating(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48 rounded-lg bg-[#1e2d45]" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-64 rounded-xl bg-[#1e2d45]" />
          <Skeleton className="h-64 rounded-xl bg-[#1e2d45]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-slide-up">
      <div className="flex items-center gap-2 mb-2">
        <TrendingUp className="w-5 h-5 text-sky" />
        <h2 className="text-lg font-semibold">ترند بازار</h2>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Trending Keywords */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Zap className="w-4 h-4 text-warning" />
              کلمات ترندی
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-2">
              {data?.trendingKeywords && data.trendingKeywords.length > 0 ? (
                data.trendingKeywords.map((kw, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45]"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium">{kw.keyword}</span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          kw.trend === 'up'
                            ? 'text-success border-success/20'
                            : kw.trend === 'down'
                            ? 'text-danger border-danger/20'
                            : 'text-muted-foreground border-[#1e2d45]'
                        }`}
                      >
                        {kw.trend === 'up' ? '↑ صعودی' : kw.trend === 'down' ? '↓ نزولی' : '→ پایدار'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className={`text-xs tabular-nums ${kw.trend === 'up' ? 'text-success' : kw.trend === 'down' ? 'text-danger' : 'text-muted-foreground'}`}>
                        {kw.growth > 0 ? '+' : ''}{kw.growth}%
                      </span>
                      {kw.trend === 'up' && (
                        <QuickOrderDialog productName={kw.keyword} category="">
                          <Button variant="ghost" size="icon" className="w-7 h-7 text-muted-foreground hover:text-sky">
                            <ShoppingCart className="w-3.5 h-3.5" />
                          </Button>
                        </QuickOrderDialog>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                  داده‌ای موجود نیست
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Market Signals */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Globe className="w-4 h-4 text-sky" />
              سیگنال‌های بازار
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {data?.marketSignals && data.marketSignals.length > 0 ? (
                data.marketSignals.map((sig, i) => (
                  <div
                    key={i}
                    className={`p-2.5 rounded-lg border ${
                      sig.impact === 'high'
                        ? 'bg-sky/5 border-sky/15'
                        : sig.impact === 'medium'
                        ? 'bg-warning/5 border-warning/15'
                        : 'bg-[#0d1117] border-[#1e2d45]'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium">{sig.signal}</span>
                      <Badge
                        variant="outline"
                        className={`text-[10px] ${
                          sig.impact === 'high'
                            ? 'text-sky border-sky/20'
                            : sig.impact === 'medium'
                            ? 'text-warning border-warning/20'
                            : 'text-muted-foreground border-[#1e2d45]'
                        }`}
                      >
                        {sig.impact === 'high' ? 'تاثیر بالا' : sig.impact === 'medium' ? 'تاثیر متوسط' : 'تاثیر پایین'}
                      </Badge>
                    </div>
                    <p className="text-[10px] text-muted-foreground leading-4">{sig.description}</p>
                    <p className="text-[10px] text-muted-foreground/50 mt-1">منبع: {sig.source}</p>
                  </div>
                ))
              ) : (
                <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                  سیگنالی موجود نیست
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* New Product Evaluator */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky" />
            ارزیاب محصول جدید
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          <div className="space-y-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input
                  value={evalProduct}
                  onChange={(e) => setEvalProduct(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleEvaluate()}
                  placeholder="نام محصول جدید را وارد کنید..."
                  className="pr-9 bg-[#0d1117] border-[#1e2d45] text-sm h-10 rounded-lg"
                />
              </div>
              <Button
                onClick={handleEvaluate}
                disabled={evaluating || !evalProduct.trim()}
                className="gap-1.5 bg-sky hover:bg-sky/90 text-background text-sm h-10 rounded-lg shrink-0"
              >
                {evaluating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    در حال تحلیل
                  </>
                ) : (
                  <>
                    <ArrowUpRight className="w-4 h-4" />
                    ارزیابی
                  </>
                )}
              </Button>
            </div>

            {evaluating && (
              <div className="flex items-center gap-2 p-3 rounded-lg bg-sky/5 border border-sky/15 animate-slide-up">
                <Loader2 className="w-4 h-4 text-sky animate-spin" />
                <span className="text-xs text-sky">در حال بررسی پتانسیل بازار...</span>
              </div>
            )}

            {evalResult && (
              <div className="space-y-3 p-4 rounded-xl bg-[#0d1117] border border-[#1e2d45] animate-slide-up">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">امتیاز ورود به بازار</p>
                    <div className="flex items-end gap-1">
                      <span
                        className="text-2xl font-bold tabular-nums"
                        style={{
                          color: evalResult.overallScore >= 70 ? '#34d399' : evalResult.overallScore >= 40 ? '#fbbf24' : '#f87171',
                        }}
                      >
                        {evalResult.overallScore.toLocaleString('fa-IR')}
                      </span>
                      <span className="text-sm text-muted-foreground">/ ۱۰۰</span>
                    </div>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-xs ${
                      evalResult.overallScore >= 70
                        ? 'text-success border-success/20 bg-success/10'
                        : evalResult.overallScore >= 40
                        ? 'text-warning border-warning/20 bg-warning/10'
                        : 'text-danger border-danger/20 bg-danger/10'
                    }`}
                  >
                    {evalResult.recommendation}
                  </Badge>
                </div>

                <Separator className="bg-[#1e2d45]" />

                <div>
                  <p className="text-xs text-muted-foreground mb-1">تحلیل</p>
                  <p className="text-sm leading-6">{evalResult.analysis}</p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-lg bg-[#161d2e] border border-[#1e2d45]">
                    <p className="text-[10px] text-muted-foreground">تقاضای تخمینی</p>
                    <p className="text-xs font-medium mt-0.5">{evalResult.estimatedDemand}</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#161d2e] border border-[#1e2d45]">
                    <p className="text-[10px] text-muted-foreground">رقابت</p>
                    <p className="text-xs font-medium mt-0.5">{evalResult.competition}</p>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground mb-1">استراتژی ورود</p>
                  <p className="text-sm leading-6">{evalResult.entryStrategy}</p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
