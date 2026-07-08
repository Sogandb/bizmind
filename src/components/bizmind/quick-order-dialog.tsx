'use client';

import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface QuickOrderDialogProps {
  productName: string;
  category?: string;
  unitPrice?: number;
  unit?: string;
  onSuccess?: () => void;
  children: React.ReactNode;
}

export function QuickOrderDialog({
  productName,
  category = '',
  unitPrice,
  unit = 'عدد',
  onSuccess,
  children,
}: QuickOrderDialogProps) {
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState(unitPrice?.toString() ?? '');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quantity < 1) {
      toast.error('تعداد باید حداقل ۱ باشد');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productName,
          category,
          quantity,
          unit,
          unitPrice: price ? Number(price) : 0,
          note: '',
        }),
      });
      if (res.ok) {
        toast.success(`سفارش "${productName}" با موفقیت ثبت شد`);
        setOpen(false);
        setQuantity(1);
        setPrice(unitPrice?.toString() ?? '');
        onSuccess?.();
      } else {
        toast.error('خطا در ثبت سفارش');
      }
    } catch {
      toast.error('خطا در اتصال');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setQuantity(1); setPrice(unitPrice?.toString() ?? ''); } }}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent
        dir="rtl"
        className="bg-[#161d2e] border-[#1e2d45] rounded-lg sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="text-base">ثبت سفارش سریع</DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            سفارش سریع برای محصول زیر ثبت کنید
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Product Name (read-only display) */}
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">نام محصول</Label>
            <div className="text-sm font-medium p-2.5 rounded-lg bg-[#0d1117] border border-[#1e2d45]">
              {productName}
            </div>
          </div>

          {/* Quantity */}
          <div className="space-y-1.5">
            <Label htmlFor="qo-quantity" className="text-xs text-muted-foreground">
              تعداد ({unit})
            </Label>
            <Input
              id="qo-quantity"
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
              className="bg-[#0d1117] border-[#1e2d45] text-sm rounded-lg"
            />
          </div>

          {/* Unit Price */}
          <div className="space-y-1.5">
            <Label htmlFor="qo-price" className="text-xs text-muted-foreground">
              قیمت واحد (اختیاری)
            </Label>
            <Input
              id="qo-price"
              type="number"
              min={0}
              placeholder="مثلاً ۱۵۰۰۰"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="bg-[#0d1117] border-[#1e2d45] text-sm rounded-lg"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setOpen(false)}
              className="text-sm rounded-lg"
            >
              انصراف
            </Button>
            <Button
              type="submit"
              disabled={submitting}
              className="bg-sky hover:bg-sky/90 text-background text-sm rounded-lg"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  در حال ثبت...
                </>
              ) : (
                'ثبت سفارش'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}