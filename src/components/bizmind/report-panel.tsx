'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { FileText, Calendar, Sparkles, CheckCircle2, XCircle, AlertTriangle, Clock } from 'lucide-react';

interface WeeklyReport {
  period: string;
  summary: string;
  keyMetrics: Array<{ label: string; value: string; trend?: 'up' | 'down' | 'stable' }>;
  highlights: string[];
  concerns: string[];
  recommendations: string[];
  decisionMemory: Array<{
    date: string;
    decision: string;
    outcome: string;
    impact: 'positive' | 'negative' | 'neutral';
  }>;
}

export function ReportPanel() {
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchReport = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const json = await res.json();
          setReport(json.weeklyReport || null);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    };
    fetchReport();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64 rounded-lg bg-[#1e2d45]" />
        <Skeleton className="h-40 rounded-xl bg-[#1e2d45]" />
        <Skeleton className="h-60 rounded-xl bg-[#1e2d45]" />
      </div>
    );
  }

  if (!report) {
    return (
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl p-8 text-center">
        <p className="text-muted-foreground">گزارشی موجود نیست</p>
      </Card>
    );
  }

  return (
    <div className="space-y-4 animate-slide-up">
      {/* Header */}
      <div className="flex items-center gap-2 mb-2">
        <FileText className="w-5 h-5 text-sky" />
        <h2 className="text-lg font-semibold">گزارش هفتگی</h2>
        <Badge variant="outline" className="text-[10px] gap-1 text-sky border-sky/20 bg-sky/10">
          <Calendar className="w-3 h-3" />
          {report.period}
        </Badge>
      </div>

      {/* Summary */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky" />
            خلاصه
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          <p className="text-sm leading-7 text-foreground">{report.summary}</p>
        </CardContent>
      </Card>

      {/* Key Metrics */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-semibold">شاخص‌های کلیدی</CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {report.keyMetrics.map((metric, i) => (
              <div key={i} className="p-3 rounded-lg bg-[#0d1117] border border-[#1e2d45]">
                <p className="text-[10px] text-muted-foreground mb-1">{metric.label}</p>
                <div className="flex items-end gap-1.5">
                  <span className="text-base font-bold tabular-nums">{metric.value}</span>
                  {metric.trend && (
                    <span className={`text-[10px] ${metric.trend === 'up' ? 'text-success' : metric.trend === 'down' ? 'text-danger' : 'text-muted-foreground'}`}>
                      {metric.trend === 'up' ? '↑' : metric.trend === 'down' ? '↓' : '→'}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Highlights */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-success" />
              نکات مثبت
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-1.5">
              {report.highlights.map((h, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-success/5 border border-success/10">
                  <CheckCircle2 className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                  <p className="text-xs leading-5">{h}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Concerns */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning" />
              دغدغه‌ها
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-1.5">
              {report.concerns.map((c, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded-lg bg-warning/5 border border-warning/10">
                  <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0 mt-0.5" />
                  <p className="text-xs leading-5">{c}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Recommendations */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky" />
            توصیه‌ها
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          <div className="space-y-2">
            {report.recommendations.map((r, i) => (
              <div key={i} className="flex items-start gap-2 p-2.5 rounded-lg bg-sky/5 border border-sky/10">
                <div className="w-5 h-5 rounded-md bg-sky/10 flex items-center justify-center shrink-0 mt-0.5">
                  <span className="text-[10px] text-sky font-bold">{(i + 1).toLocaleString('fa-IR')}</span>
                </div>
                <p className="text-sm leading-6">{r}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Decision Memory */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardHeader className="pb-2 px-5 pt-4">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Clock className="w-4 h-4 text-sky" />
            حافظه تصمیمات
          </CardTitle>
        </CardHeader>
        <CardContent className="px-5 pb-4">
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {report.decisionMemory && report.decisionMemory.length > 0 ? (
              report.decisionMemory.map((d, i) => (
                <div key={i} className="p-3 rounded-lg bg-[#0d1117] border border-[#1e2d45]">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-medium">{d.decision}</span>
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${
                        d.impact === 'positive'
                          ? 'text-success border-success/20'
                          : d.impact === 'negative'
                          ? 'text-danger border-danger/20'
                          : 'text-muted-foreground border-[#1e2d45]'
                      }`}
                    >
                      {d.impact === 'positive' ? '✅ مثبت' : d.impact === 'negative' ? '❌ منفی' : '➖ خنثی'}
                    </Badge>
                  </div>
                  <p className="text-[10px] text-muted-foreground mb-0.5">نتیجه: {d.outcome}</p>
                  <p className="text-[10px] text-muted-foreground/50">{d.date}</p>
                </div>
              ))
            ) : (
              <div className="h-16 flex items-center justify-center text-muted-foreground text-sm">
                تصمیمی ثبت نشده
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
