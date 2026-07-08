'use client';

import { useState, useEffect } from 'react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Search, Package, CheckCircle2, AlertTriangle, XCircle, Lightbulb, ShoppingCart } from 'lucide-react';
import { QuickOrderDialog } from './quick-order-dialog';

interface InventoryItem {
  name: string;
  category: string;
  stock: number;
  minStock: number;
  unit: string;
  unitPrice: number;
  lastRestocked: string;
  seasonalDemand: 'high' | 'medium' | 'low';
}

interface InventoryData {
  items: InventoryItem[];
  categories: string[];
  reorderSuggestions: Array<{
    product: string;
    currentStock: number;
    suggestedQty: number;
    reason: string;
  }>;
}

function StockStatusBadge({ stock, minStock }: { stock: number; minStock: number }) {
  const ratio = stock / minStock;
  if (ratio <= 0.5) {
    return (
      <Badge variant="destructive" className="text-[10px] gap-1 bg-danger/15 text-danger border-danger/20">
        <XCircle className="w-2.5 h-2.5" />
        بحرانی
      </Badge>
    );
  }
  if (ratio <= 1) {
    return (
      <Badge variant="outline" className="text-[10px] gap-1 text-warning border-warning/20 bg-warning/10">
        <AlertTriangle className="w-2.5 h-2.5" />
        کم‌موجود
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="text-[10px] gap-1 text-success border-success/20 bg-success/10">
      <CheckCircle2 className="w-2.5 h-2.5" />
      کافی
    </Badge>
  );
}

function SeasonalBadge({ demand }: { demand: string }) {
  const labels: Record<string, string> = { high: 'بالا', medium: 'متوسط', low: 'پایین' };
  const colors: Record<string, string> = {
    high: 'text-sky border-sky/20 bg-sky/10',
    medium: 'text-warning border-warning/20 bg-warning/10',
    low: 'text-muted-foreground border-[#1e2d45] bg-[#1e2d45]',
  };
  return (
    <Badge variant="outline" className={`text-[10px] ${colors[demand] || ''}`}>
      {labels[demand] || demand}
    </Badge>
  );
}

export function InventoryPanel() {
  const [data, setData] = useState<InventoryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  useEffect(() => {
    const fetchInventory = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const json = await res.json();
          setData(json.inventoryData || null);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    };
    fetchInventory();
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full rounded-lg bg-[#1e2d45]" />
        <Skeleton className="h-96 rounded-xl bg-[#1e2d45]" />
      </div>
    );
  }

  if (!data) {
    return (
      <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl p-8 text-center">
        <p className="text-muted-foreground">داده‌ای موجود نیست</p>
      </Card>
    );
  }

  const filtered = data.items.filter((item) => {
    const matchSearch = item.name.includes(search) || item.category.includes(search);
    const matchCategory = categoryFilter === 'all' || item.category === categoryFilter;
    return matchSearch && matchCategory;
  });

  return (
    <div className="space-y-4 animate-slide-up">
      <div className="flex items-center gap-2 mb-2">
        <Package className="w-5 h-5 text-sky" />
        <h2 className="text-lg font-semibold">موجودی انبار</h2>
        <Badge variant="secondary" className="text-[10px] mr-auto">
          {data.items.length.toLocaleString('fa-IR')} محصول
        </Badge>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="جستجوی محصول..."
            className="pr-9 bg-[#161d2e] border-[#1e2d45] h-9 text-sm rounded-lg"
          />
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-40 bg-[#161d2e] border-[#1e2d45] h-9 text-sm rounded-lg">
            <SelectValue placeholder="دسته‌بندی" />
          </SelectTrigger>
          <SelectContent className="bg-[#161d2e] border-[#1e2d45]">
            <SelectItem value="all">همه دسته‌بندی‌ها</SelectItem>
            {data.categories.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Table */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl lg:col-span-2">
          <CardContent className="p-0">
            <div className="max-h-[500px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-[#1e2d45] hover:bg-transparent">
                    <TableHead className="text-xs">محصول</TableHead>
                    <TableHead className="text-xs">دسته‌بندی</TableHead>
                    <TableHead className="text-xs text-center">موجودی</TableHead>
                    <TableHead className="text-xs text-center">حداقل</TableHead>
                    <TableHead className="text-xs text-center">وضعیت</TableHead>
                    <TableHead className="text-xs text-center">تقاضا</TableHead>
                    <TableHead className="text-xs text-center">عملیات</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.length > 0 ? (
                    filtered.map((item, i) => (
                      <TableRow key={i} className="border-[#1e2d45] hover:bg-[#1e2d45]/50">
                        <TableCell className="text-xs font-medium py-3">{item.name}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{item.category}</TableCell>
                        <TableCell className="text-xs text-center tabular-nums">
                          {item.stock.toLocaleString('fa-IR')} {item.unit}
                        </TableCell>
                        <TableCell className="text-xs text-center tabular-nums text-muted-foreground">
                          {item.minStock.toLocaleString('fa-IR')}
                        </TableCell>
                        <TableCell className="text-center">
                          <StockStatusBadge stock={item.stock} minStock={item.minStock} />
                        </TableCell>
                        <TableCell className="text-center">
                          <SeasonalBadge demand={item.seasonalDemand} />
                        </TableCell>
                        <TableCell className="text-center">
                          {item.stock <= item.minStock ? (
                            <QuickOrderDialog
                              productName={item.name}
                              category={item.category}
                              unitPrice={item.unitPrice}
                              unit={item.unit}
                            >
                              <Button
                                variant="ghost"
                                size="icon"
                                className="w-7 h-7 text-warning hover:text-warning/80"
                                title="سفارش سریع"
                              >
                                <ShoppingCart className="w-3.5 h-3.5" />
                              </Button>
                            </QuickOrderDialog>
                          ) : (
                            <span className="text-muted-foreground/30">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  ) : (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground text-sm">
                        محصولی یافت نشد
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Reorder Suggestions */}
        <Card className="bg-[#161d2e] border-[#1e2d45] rounded-xl">
          <CardHeader className="pb-2 px-5 pt-4">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Lightbulb className="w-4 h-4 text-sky" />
              پیشنهاد بازخرید
            </CardTitle>
          </CardHeader>
          <CardContent className="px-5 pb-4">
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {data.reorderSuggestions && data.reorderSuggestions.length > 0 ? (
                data.reorderSuggestions.map((s, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45] space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium">{s.product}</span>
                      <Badge variant="outline" className="text-[10px] text-sky border-sky/20">
                        {s.suggestedQty.toLocaleString('fa-IR')} عدد
                      </Badge>
                    </div>
                    <p className="text-[10px] text-muted-foreground leading-4">{s.reason}</p>
                    <p className="text-[10px] text-muted-foreground/60">
                      موجودی فعلی: {s.currentStock.toLocaleString('fa-IR')}
                    </p>
                  </div>
                ))
              ) : (
                <div className="h-20 flex items-center justify-center text-muted-foreground text-sm">
                  پیشنهادی وجود ندارد
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
