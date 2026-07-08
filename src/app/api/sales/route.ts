import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

function getSeason(): string {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return 'بهار';
  if (m >= 6 && m <= 8) return 'تابستان';
  if (m >= 9 && m <= 11) return 'پاییز';
  return 'زمستان';
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') || 'top';
    const limit = Number(searchParams.get('limit') || 10);
    const months = Number(searchParams.get('months') || 6);

    const since = new Date();
    since.setMonth(since.getMonth() - months);

    switch (type) {
      case 'top': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT p.name, p.unit, p.season, c.name as category,
                 ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty
          FROM Sale s JOIN Product p ON p.id = s.productId
          JOIN Category c ON c.id = p.categoryId
          WHERE s.saleDate >= ${since} AND p.isActive = 1
          GROUP BY p.id ORDER BY totalRevenue DESC LIMIT ${limit}
        `;
        return NextResponse.json(data.map(r => ({
          ...r,
          totalRevenue: Number(r.totalRevenue),
          totalQty: Number(r.totalQty)
        })));
      }

      case 'low': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT p.name, p.unit, p.season, c.name as category,
                 ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty
          FROM Sale s JOIN Product p ON p.id = s.productId
          JOIN Category c ON c.id = p.categoryId
          WHERE s.saleDate >= ${since} AND p.isActive = 1
          GROUP BY p.id ORDER BY totalRevenue ASC LIMIT ${limit}
        `;
        return NextResponse.json(data.map(r => ({
          ...r,
          totalRevenue: Number(r.totalRevenue),
          totalQty: Number(r.totalQty)
        })));
      }

      case 'monthly': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT strftime('%Y-%m', s.saleDate) as month,
                 ROUND(SUM(s.revenue)) as totalRevenue, ROUND(SUM(s.quantity)) as totalQty
          FROM Sale s WHERE s.saleDate >= ${since}
          GROUP BY month ORDER BY month
        `;
        return NextResponse.json(data.map(r => ({
          month: String(r.month),
          totalRevenue: Number(r.totalRevenue),
          totalQty: Number(r.totalQty)
        })));
      }

      case 'seasonal': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT s.season,
                 ROUND(SUM(s.revenue)) as totalRevenue,
                 ROUND(AVG(s.revenue)) as avgWeeklyRevenue,
                 COUNT(DISTINCT s.productId) as activeProducts
          FROM Sale s GROUP BY s.season ORDER BY totalRevenue DESC
        `;
        return NextResponse.json(data.map(r => ({
          season: String(r.season),
          totalRevenue: Number(r.totalRevenue),
          avgWeeklyRevenue: Number(r.avgWeeklyRevenue),
          activeProducts: Number(r.activeProducts)
        })));
      }

      case 'anomalies': {
        const data = await db.$queryRaw<Array<any>>`
          WITH recent AS (
            SELECT productId, ROUND(AVG(revenue)) as avgRev
            FROM Sale WHERE saleDate >= datetime('now', '-4 weeks')
            GROUP BY productId
          ),
          previous AS (
            SELECT productId, ROUND(AVG(revenue)) as avgRev
            FROM Sale WHERE saleDate >= datetime('now', '-8 weeks') AND saleDate < datetime('now', '-4 weeks')
            GROUP BY productId
          )
          SELECT p.name, c.name as category,
                 previous.avgRev as prevAvg, recent.avgRev as recentAvg,
                 ROUND((recent.avgRev - previous.avgRev) * 100.0 / NULLIF(previous.avgRev, 1), 1) as changePct
          FROM recent JOIN previous ON recent.productId = previous.productId
          JOIN Product p ON p.id = recent.productId
          JOIN Category c ON c.id = p.categoryId
          WHERE ABS((recent.avgRev - previous.avgRev) * 100.0 / NULLIF(previous.avgRev, 1)) > 30
          ORDER BY ABS(changePct) DESC
        `;
        return NextResponse.json(data.map(r => ({
          name: String(r.name),
          category: String(r.category),
          prevAvg: Number(r.prevAvg),
          recentAvg: Number(r.recentAvg),
          changePct: Number(r.changePct)
        })));
      }

      case 'categories': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT c.name as category, COUNT(DISTINCT p.id) as productCount,
                 ROUND(SUM(s.revenue)) as totalRevenue
          FROM Sale s JOIN Product p ON p.id = s.productId
          JOIN Category c ON c.id = p.categoryId
          WHERE s.saleDate >= ${since} AND p.isActive = 1
          GROUP BY c.id ORDER BY totalRevenue DESC
        `;
        return NextResponse.json(data.map(r => ({
          category: String(r.category),
          productCount: Number(r.productCount),
          totalRevenue: Number(r.totalRevenue)
        })));
      }

      case 'revenue_volume': {
        const data = await db.$queryRaw<Array<any>>`
          SELECT p.name, p.price, c.name as category,
                 ROUND(SUM(s.revenue)) as totalRevenue,
                 ROUND(SUM(s.quantity)) as totalQty,
                 ROUND(SUM(s.revenue) * 1.0 / NULLIF(SUM(s.quantity), 0)) as revenuePerUnit
          FROM Sale s JOIN Product p ON p.id = s.productId
          JOIN Category c ON c.id = p.categoryId
          WHERE s.saleDate >= datetime('now', '-6 months') AND p.isActive = 1
          GROUP BY p.id ORDER BY revenuePerUnit DESC
        `;
        return NextResponse.json(data.map(r => ({
          name: String(r.name),
          price: Number(r.price),
          category: String(r.category),
          totalRevenue: Number(r.totalRevenue),
          totalQty: Number(r.totalQty),
          revenuePerUnit: Number(r.revenuePerUnit)
        })));
      }

      default:
        return NextResponse.json({ error: 'نوع درخواست نامعتبر' }, { status: 400 });
    }
  } catch (error) {
    console.error('Sales API error:', error);
    return NextResponse.json({ error: 'خطا در دریافت داده‌های فروش' }, { status: 500 });
  }
}