'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
  DialogClose,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  ShoppingCart,
  Plus,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  Package,
  Loader2,
  Sparkles,
  AlertTriangle,
  TrendingUp,
  DollarSign,
  BarChart3,
  Calendar,
} from 'lucide-react';
import { toast } from 'sonner';

interface Order {
  id: string;
  productName: string;
  category: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  status: 'pending' | 'approved' | 'ordered' | 'delivered' | 'cancelled';
  note?: string;
  createdAt: string;
  analysis?: AnalysisResult;
}

interface AnalysisResult {
  overallScore: number;
  recommendation: 'approved' | 'review' | 'rejected';
  reasoning: string;
  riskFactors: string[];
  opportunities: string[];
  suggestedQuantity: number;
  estimatedMonthlyRevenue: number;
  breakEvenMonths: number;
  marketInsight: string;
  dimensions: {
    risk: number;
    trend: number;
    profitability: number;
    demand: number;
    seasonalFit: number;
  };
}

interface OrdersData {
  orders: Order[];
  categories: string[];
}

const statusLabels: Record<string, string> = {
  pending: 'در انتظار',
  approved: 'تایید شده',
  ordered: 'سفارش داده شده',
  delivered: 'تحویل شده',
  cancelled: 'لغو شده',
};

const statusColors: Record<string, string> = {
  pending: 'text-warning border-warning/20 bg-warning/10',
  approved: 'text-success border-success/20 bg-success/10',
  ordered: 'text-sky border-sky/20 bg-sky/10',
  delivered: 'text-muted-foreground border-[#1e2d45] bg-[#1e2d45]',
  cancelled: 'text-danger border-danger/20 bg-danger/10',
};

function DimensionBar({ label, value, icon: Icon }: { label: string; value: number; icon: React.ComponentType<{ className?: string }> }) {
  const color = value >= 70 ? '#34d399' : value >= 40 ? '#fbbf24' : '#f87171';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1.5">
          <Icon className="w-3 h-3 text-muted-foreground" />
          <span className="text-muted-foreground">{label}</span>
        </div>
        <span className="tabular-nums font-medium" style={{ color }}>{value.toLocaleString('fa-IR')}</span>
      </div>
      <div className="h-1.5 rounded-full bg-[#0d1117]">
        <div
          className="h-full rounded-full transition-all duration-700"
          style={{ width: `${value}%`, backgroundColor: color }}
        />
      </div>
    </div>
  );
}

function AnalysisCard({ analysis }: { analysis: AnalysisResult }) {
  const recColor =
    analysis.recommendation === 'approved'
      ? 'text-success bg-success/10 border-success/20'
      : analysis.recommendation === 'review'
      ? 'text-warning bg-warning/10 border-warning/20'
      : 'text-danger bg-danger/10 border-danger/20';
  const recLabel =
    analysis.recommendation === 'approved'
      ? '✅ تایید'
      : analysis.recommendation === 'review'
      ? '⚠️ نیاز به بررسی'
      : '❌ رد';
  const scoreColor = analysis.overallScore >= 70 ? '#34d399' : analysis.overallScore >= 40 ? '#fbbf24' : '#f87171';

  return (
    <div className="space-y-4">
      {/* Overall Score */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-muted-foreground mb-1">امتیاز کلی</p>
          <div className="flex items-end gap-1">
            <span className="text-3xl font-bold tabular-nums" style={{ color: scoreColor }}>
              {analysis.overallScore.toLocaleString('fa-IR')}
            </span>
            <span className="text-sm text-muted-foreground mb-1">/ ۱۰۰</span>
          </div>
        </div>
        <Badge variant="outline" className={`text-xs px-3 py-1.5 ${recColor}`}>
          {recLabel}
        </Badge>
      </div>

      <Separator className="bg-[#1e2d45]" />

      {/* Dimensions */}
      <div className="space-y-2.5">
        <DimensionBar label="ریسک" value={100 - analysis.dimensions.risk} icon={AlertTriangle} />
        <DimensionBar label="ترند" value={analysis.dimensions.trend} icon={TrendingUp} />
        <DimensionBar label="سودآوری" value={analysis.dimensions.profitability} icon={DollarSign} />
        <DimensionBar label="تقاضا" value={analysis.dimensions.demand} icon={BarChart3} />
        <DimensionBar label="تناسب فصلی" value={analysis.dimensions.seasonalFit} icon={Calendar} />
      </div>

      <Separator className="bg-[#1e2d45]" />

      {/* Reasoning */}
      <div>
        <p className="text-xs text-muted-foreground mb-1.5">تحلیل</p>
        <p className="text-sm leading-6">{analysis.reasoning}</p>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-3 gap-2">
        <div className="p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45] text-center">
          <p className="text-[10px] text-muted-foreground">تعداد پیشنهادی</p>
          <p className="text-sm font-bold tabular-nums text-sky mt-0.5">
            {analysis.suggestedQuantity.toLocaleString('fa-IR')}
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45] text-center">
          <p className="text-[10px] text-muted-foreground">درآمد ماهانه</p>
          <p className="text-sm font-bold tabular-nums text-success mt-0.5">
            {analysis.estimatedMonthlyRevenue.toLocaleString('fa-IR')}
          </p>
        </div>
        <div className="p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45] text-center">
          <p className="text-[10px] text-muted-foreground">زمان بازگشت</p>
          <p className="text-sm font-bold tabular-nums text-warning mt-0.5">
            {analysis.breakEvenMonths.toLocaleString('fa-IR')} ماه
          </p>
        </div>
      </div>

      {/* Market Insight */}
      <div className="p-3 rounded-lg bg-sky/5 border border-sky/10">
        <div className="flex items-center gap-1.5 mb-1">
          <Sparkles className="w-3 h-3 text-sky" />
          <span className="text-xs text-sky font-medium">بازارشناسی</span>
        </div>
        <p className="text-xs text-muted-foreground leading-5">{analysis.marketInsight}</p>
      </div>

      {/* Risk Factors */}
      {analysis.riskFactors.length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground mb-1.5">عوامل ریسک</p>
          <div className="space-y-1">
            {analysis.riskFactors.map((f, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <XCircle className="w-3 h-3 text-danger shrink-0 mt-0.5" />
                <span>{f}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Opportunities */}
      {analysis.opportunities.length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground mb-1.5">فرصت‌ها</p>
          <div className="space-y-1">
            {analysis.opportunities.map((o, i) => (
              <div key={i} className="flex items-start gap-2 text-xs">
                <CheckCircle2 className="w-3 h-3 text-success shrink-0 mt-0.5" />
                <span>{o}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function OrdersPanel() {
  const [data, setData] = useState<OrdersData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);

  // Form state
  const [formProduct, setFormProduct] = useState('');
  const [formCategory, setFormCategory] = useState('');
  const [formQuantity, setFormQuantity] = useState('');
  const [formUnit, setFormUnit] = useState('عدد');
  const [formUnitPrice, setFormUnitPrice] = useState('');
  const [formNote, setFormNote] = useState('');

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch('/api/orders');
      if (res.ok) {
        const json = await res.json();
        setData({
          orders: json.orders || [],
          categories: json.categories || [],
        });
      }
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleAnalysis = async () => {
    if (!formProduct || !formQuantity) {
      toast.error('لطفا نام محصول و تعداد را وارد کنید');
      return;
    }
    setAnalyzing(true);
    setAnalysisResult(null);
    try {
      const res = await fetch('/api/analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: formProduct,
          category: formCategory || 'سایر',
          quantity: parseInt(formQuantity),
          unit: formUnit,
          unitPrice: formUnitPrice ? parseInt(formUnitPrice) : 0,
          note: formNote,
        }),
      });
      if (res.ok) {
        const result = await res.json();
        // API returns AnalysisResult directly
        setAnalysisResult(result as AnalysisResult);
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'خطا در تحلیل');
      }
    } catch {
      toast.error('خطا در اتصال');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmitOrder = async () => {
    if (!formProduct || !formQuantity) return;
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName: formProduct,
          category: formCategory || 'سایر',
          quantity: parseInt(formQuantity),
          unit: formUnit,
          unitPrice: formUnitPrice ? parseInt(formUnitPrice) : 0,
          note: formNote,
          analysisResult: analysisResult,
        }),
      });
      if (res.ok) {
        toast.success('سفارش با موفقیت ثبت شد');
        setDialogOpen(false);
        resetForm();
        fetchOrders();
      } else {
        toast.error('خطا در ثبت سفارش');
      }
    } catch {
      toast.error('خطا در اتصال');
    }
  };

  const resetForm = () => {
    setFormProduct('');
    setFormCategory('');
    setFormQuantity('');
    setFormUnit('عدد');
    setFormUnitPrice('');
    setFormNote('');
    setAnalysisResult(null);
  };

  const handleStatusChange = async (orderId: string, newStatus: string) => {
    try {
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: orderId, status: newStatus }),
      });
      if (res.ok) {
        toast.success('وضعیت به‌روز شد');
        fetchOrders();
      }
    } catch {
      toast.error('خطا');
    }
  };

  const handleDelete = async (orderId: string) => {
    try {
      const res = await fetch(`/api/orders?id=${orderId}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success('سفارش حذف شد');
        fetchOrders();
      }
    } catch {
      toast.error('خطا');
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-48 rounded-lg bg-[#1e2d45]" />
        <Skeleton className="h-96 rounded-xl bg-[#1e2d45]" />
      </div>
    );
  }

  const filteredOrders = (data?.orders || []).filter(
    (o) => statusFilter === 'all' || o.status === statusFilter
  );

  return (
    <div className="space-y-4 animate-slide-up">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShoppingCart className="w-5 h-5 text-sky" />
          <h2 className="text-lg font-semibold">مدیریت سفارشات</h2>
          <Badge variant="secondary" className="text-[10px]">
            {(data?.orders || []).length.toLocaleString('fa-IR')} سفارش
          </Badge>
        </div>

        <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
          <DialogTrigger asChild>
            <Button className="gap-1.5 bg-sky hover:bg-sky/90 text-background text-sm h-9 rounded-lg">
              <Plus className="w-4 h-4" />
              سفارش جدید
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-[#161d2e] border-[#1e2d45] max-h-[90vh] overflow-y-auto sm:max-w-lg rounded-xl" dir="rtl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-sky" />
                سفارش جدید
              </DialogTitle>
              <DialogDescription>اطلاعات سفارش را وارد و سپس تحلیل AI را مشاهده کنید.</DialogDescription>
            </DialogHeader>

            <div className="space-y-3 mt-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">نام محصول *</label>
                  <Input
                    value={formProduct}
                    onChange={(e) => setFormProduct(e.target.value)}
                    placeholder="مثلاً کود نیتروژنه"
                    className="bg-[#0d1117] border-[#1e2d45] text-sm h-9 rounded-lg"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">دسته‌بندی</label>
                  <Input
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    placeholder="دسته‌بندی"
                    className="bg-[#0d1117] border-[#1e2d45] text-sm h-9 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">تعداد *</label>
                  <Input
                    type="number"
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(e.target.value)}
                    placeholder="۱۰۰"
                    className="bg-[#0d1117] border-[#1e2d45] text-sm h-9 rounded-lg"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">واحد</label>
                  <Select value={formUnit} onValueChange={setFormUnit}>
                    <SelectTrigger className="bg-[#0d1117] border-[#1e2d45] h-9 rounded-lg">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[#0d1117] border-[#1e2d45]">
                      <SelectItem value="عدد">عدد</SelectItem>
                      <SelectItem value="کیلو">کیلوگرم</SelectItem>
                      <SelectItem value="لیتر">لیتر</SelectItem>
                      <SelectItem value="بسته">بسته</SelectItem>
                      <SelectItem value="قوطی">قوطی</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs text-muted-foreground">قیمت واحد</label>
                  <Input
                    type="number"
                    value={formUnitPrice}
                    onChange={(e) => setFormUnitPrice(e.target.value)}
                    placeholder="اختیاری"
                    className="bg-[#0d1117] border-[#1e2d45] text-sm h-9 rounded-lg"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">یادداشت</label>
                <Textarea
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="توضیحات اضافی..."
                  className="bg-[#0d1117] border-[#1e2d45] text-sm min-h-[60px] rounded-lg"
                  rows={2}
                />
              </div>

              <Button
                onClick={handleAnalysis}
                disabled={analyzing || !formProduct || !formQuantity}
                className="w-full gap-2 bg-sky/10 border border-sky/20 text-sky hover:bg-sky/20 text-sm h-10 rounded-lg"
                variant="outline"
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    در حال تحلیل...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    تحلیل AI
                  </>
                )}
              </Button>

              {/* Analysis Loading */}
              {analyzing && (
                <div className="space-y-3 p-4 rounded-xl bg-[#0d1117] border border-sky/15 animate-slide-up">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 text-sky animate-spin" />
                    <span className="text-sm text-sky">هوش مصنوعی در حال تحلیل سفارش شماست...</span>
                  </div>
                  <div className="space-y-1.5">
                    {['بررسی ریسک بازار', 'تحلیل ترند فروش', 'ارزیابی سودآوری', 'بررسی تناسب فصلی'].map(
                      (step, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs text-muted-foreground animate-slide-up" style={{ animationDelay: `${i * 300}ms` }}>
                          <Loader2 className="w-2.5 h-2.5 animate-spin text-sky/50" />
                          {step}
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}

              {/* Analysis Result */}
              {analysisResult && (
                <Card className="bg-[#0d1117] border-[#1e2d45] rounded-xl animate-slide-up">
                  <CardContent className="p-4">
                    <AnalysisCard analysis={analysisResult} />
                  </CardContent>
                </Card>
              )}
            </div>

            <DialogFooter className="mt-4 gap-2">
              <DialogClose asChild>
                <Button variant="outline" className="rounded-lg">
                  انصراف
                </Button>
              </DialogClose>
              <Button
                onClick={handleSubmitOrder}
                disabled={!formProduct || !formQuantity}
                className="bg-sky hover:bg-sky/90 text-background rounded-lg"
              >
                ثبت سفارش
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* Status Filter */}
      <div className="flex flex-wrap gap-2">
        <Button
          variant={statusFilter === 'all' ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setStatusFilter('all')}
          className="text-xs h-8 rounded-lg"
        >
          همه
        </Button>
        {Object.entries(statusLabels).map(([key, label]) => (
          <Button
            key={key}
            variant={statusFilter === key ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setStatusFilter(key)}
            className={`text-xs h-8 rounded-lg ${
              statusFilter === key ? `bg-[${statusColors[key]}]` : ''
            }`}
          >
            {label}
          </Button>
        ))}
      </div>

      {/* Orders Table */}
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
        <CardContent className="p-0">
          <div className="max-h-[500px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="border-[#1e2d45] hover:bg-transparent">
                  <TableHead className="text-xs">محصول</TableHead>
                  <TableHead className="text-xs">دسته‌بندی</TableHead>
                  <TableHead className="text-xs text-center">تعداد</TableHead>
                  <TableHead className="text-xs text-center">وضعیت</TableHead>
                  <TableHead className="text-xs">تاریخ</TableHead>
                  <TableHead className="text-xs text-center">عملیات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredOrders.length > 0 ? (
                  filteredOrders.map((order) => (
                    <TableRow key={order.id} className="border-[#1e2d45] hover:bg-[#1e2d45]/50">
                      <TableCell className="text-xs font-medium py-3">{order.productName}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{order.category}</TableCell>
                      <TableCell className="text-xs text-center tabular-nums">
                        {order.quantity.toLocaleString('fa-IR')} {order.unit}
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant="outline" className={`text-[10px] ${statusColors[order.status]}`}>
                          {statusLabels[order.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">
                        {new Date(order.createdAt).toLocaleDateString('fa-IR')}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center justify-center gap-1">
                          <Select
                            value={order.status}
                            onValueChange={(v) => handleStatusChange(order.id, v)}
                          >
                            <SelectTrigger className="h-6 w-24 text-[10px] bg-transparent border-[#1e2d45] rounded">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="bg-[#161d2e] border-[#1e2d45]">
                              {Object.entries(statusLabels).map(([key, label]) => (
                                <SelectItem key={key} value={key} className="text-xs">
                                  {label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 hover:bg-danger/10 hover:text-danger"
                            onClick={() => handleDelete(order.id)}
                          >
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                ) : (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground text-sm">
                      سفارشی یافت نشد
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
