'use client';

import { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { Sidebar } from '@/components/bizmind/sidebar';
import { Skeleton } from '@/components/ui/skeleton';

// Dynamic imports to avoid heavy initial compile
const HomeDashboard = dynamic(() => import('@/components/bizmind/home-dashboard').then(m => ({ default: m.HomeDashboard })), {
  loading: () => <DashboardSkeleton />,
  ssr: false,
});
const ChatPanel = dynamic(() => import('@/components/bizmind/chat-panel').then(m => ({ default: m.ChatPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});
const SalesPanel = dynamic(() => import('@/components/bizmind/sales-panel').then(m => ({ default: m.SalesPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});
const InventoryPanel = dynamic(() => import('@/components/bizmind/inventory-panel').then(m => ({ default: m.InventoryPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});
const OrdersPanel = dynamic(() => import('@/components/bizmind/orders-panel').then(m => ({ default: m.OrdersPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});
const TrendPanel = dynamic(() => import('@/components/bizmind/trend-panel').then(m => ({ default: m.TrendPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});
const ReportPanel = dynamic(() => import('@/components/bizmind/report-panel').then(m => ({ default: m.ReportPanel })), {
  loading: () => <PanelSkeleton />,
  ssr: false,
});

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[...Array(4)].map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-64 rounded-xl" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Skeleton className="h-72 rounded-xl" />
        <Skeleton className="h-72 rounded-xl" />
      </div>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-48 rounded-lg" />
      <div className="grid grid-cols-1 gap-4">
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-16 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

export default function Home() {
  const [activeTab, setActiveTab] = useState('home');

  return (
    <div className="flex h-screen overflow-hidden bg-background text-foreground">
      <Sidebar activeTab={activeTab} onTabChange={setActiveTab} />
      <main className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="max-w-7xl mx-auto">
          {activeTab === 'home' && <HomeDashboard />}
          {activeTab === 'chat' && <ChatPanel />}
          {activeTab === 'sales' && <SalesPanel />}
          {activeTab === 'inventory' && <InventoryPanel />}
          {activeTab === 'orders' && <OrdersPanel />}
          {activeTab === 'trend' && <TrendPanel />}
          {activeTab === 'report' && <ReportPanel />}
        </div>
      </main>
    </div>
  );
}