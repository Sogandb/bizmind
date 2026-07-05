'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Home,
  MessageSquare,
  BarChart3,
  Package,
  ShoppingCart,
  TrendingUp,
  FileText,
  Menu,
  Sprout,
  AlertTriangle,
} from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
}

const navItems = [
  { id: 'home', label: 'خانه', icon: Home },
  { id: 'chat', label: 'چت‌بات', icon: MessageSquare },
  { id: 'sales', label: 'تحلیل فروش', icon: BarChart3 },
  { id: 'inventory', label: 'موجودی انبار', icon: Package },
  { id: 'orders', label: 'سفارش‌دهی', icon: ShoppingCart },
  { id: 'trend', label: 'ترند بازار', icon: TrendingUp },
  { id: 'report', label: 'گزارش هفتگی', icon: FileText },
];

function SidebarContent({
  activeTab,
  onTabChange,
  lowStockCount,
}: {
  activeTab: string;
  onTabChange: (tab: string) => void;
  lowStockCount: number;
}) {
  return (
    <div className="flex flex-col h-full bg-[#0f1620]">
      {/* Logo */}
      <div className="p-4 pb-2">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-sky/10 flex items-center justify-center">
            <Sprout className="w-5 h-5 text-sky" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground tracking-tight">BizMind</h1>
            <p className="text-[10px] text-muted-foreground leading-tight">
              دستیار هوشمند کشاورزی
            </p>
          </div>
        </div>
      </div>

      <Separator className="bg-[#1e2d45] mx-3" />

      {/* Navigation */}
      <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <Button
              key={item.id}
              variant="ghost"
              onClick={() => onTabChange(item.id)}
              className={`w-full justify-start gap-3 h-10 px-3 text-sm rounded-lg transition-all duration-200
                ${
                  isActive
                    ? 'bg-sky/10 text-sky hover:bg-sky/15 hover:text-sky'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </Button>
          );
        })}
      </nav>

      {/* Inventory Status */}
      <div className="p-3">
        <Separator className="bg-[#1e2d45] mb-3" />
        <div className="flex items-center gap-2 text-xs">
          <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
          <span className="text-muted-foreground">محصولات کم‌موجود:</span>
          <Badge
            variant="destructive"
            className="h-5 text-[10px] px-1.5"
          >
            {lowStockCount}
          </Badge>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ activeTab, onTabChange }: SidebarProps) {
  const [lowStockCount, setLowStockCount] = useState(0);

  useEffect(() => {
    const fetchDashboard = async () => {
      try {
        const res = await fetch('/api/dashboard');
        if (res.ok) {
          const data = await res.json();
          setLowStockCount(data.lowStockCount || 0);
        }
      } catch {
        // silently fail
      }
    };
    fetchDashboard();
    const interval = setInterval(fetchDashboard, 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden md:flex w-56 lg:w-60 flex-col border-l border-border shrink-0">
        <SidebarContent
          activeTab={activeTab}
          onTabChange={onTabChange}
          lowStockCount={lowStockCount}
        />
      </aside>

      {/* Mobile sidebar */}
      <div className="md:hidden fixed top-3 right-3 z-50">
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="h-9 w-9 bg-[#161d2e] border-[#1e2d45]">
              <Menu className="w-4 h-4" />
            </Button>
          </SheetTrigger>
          <SheetContent side="right" className="p-0 w-60 bg-[#0f1620] border-[#1e2d45]">
            <SheetTitle className="sr-only">منوی ناوبری</SheetTitle>
            <SidebarContent
              activeTab={activeTab}
              onTabChange={onTabChange}
              lowStockCount={lowStockCount}
            />
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
