import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    const where: Record<string, string> = {};
    if (status) where.status = status;

    const orders = await db.order.findMany({
      where,
      orderBy: { createdAt: 'desc' }
    });

    // Get categories for the form
    const categoryList = await db.category.findMany({
      select: { name: true },
      orderBy: { name: 'asc' }
    });

    const summary = await db.order.groupBy({
      by: ['status'],
      _count: true,
      _sum: { totalPrice: true }
    });

    const summaryMap: Record<string, { count: number; total: number }> = {};
    for (const s of summary) {
      summaryMap[s.status] = { count: s._count, total: s._sum.totalPrice || 0 };
    }

    return NextResponse.json({
      orders: orders.map(o => ({
        id: String(o.id),
        productName: o.productName,
        category: o.category || '',
        quantity: Number(o.quantity),
        unit: o.unit || '',
        unitPrice: Number(o.unitPrice),
        totalPrice: Number(o.totalPrice),
        source: o.source,
        status: o.status,
        note: o.note || undefined,
        supplierName: o.supplierName || undefined,
        analysisResult: o.analysisResult ? JSON.parse(o.analysisResult) : undefined,
        createdAt: o.createdAt.toISOString(),
      })),
      categories: categoryList.map(c => c.name),
      summary: summaryMap
    });
  } catch (error) {
    console.error('Orders GET error:', error);
    return NextResponse.json({ error: 'خطا در دریافت سفارش‌ها' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Accept both camelCase and snake_case
    const productName = body.productName || body.product_name;
    const category = body.category;
    const quantity = body.quantity;
    const unit = body.unit;
    const unitPrice = body.unitPrice || body.unit_price;
    const note = body.note;
    const source = body.source;
    const analysisResult = body.analysisResult || body.analysis_result || body.analysis;

    if (!productName || !quantity) {
      return NextResponse.json({ error: 'نام محصول و تعداد الزامی هستند' }, { status: 400 });
    }

    let price = unitPrice ? Number(unitPrice) : 0;
    let cat = category || '';
    let u = unit || '';

    if (!price) {
      const existing = await db.product.findFirst({
        where: { name: { contains: productName } },
        include: { category: true }
      });
      if (existing) {
        price = existing.price;
        u = u || existing.unit;
        cat = cat || existing.category.name;
      }
    }

    const total = Number(quantity) * price;

    const order = await db.order.create({
      data: {
        productName,
        category: cat || null,
        quantity: Number(quantity),
        unit: u || null,
        unitPrice: price,
        totalPrice: total,
        source: source || 'manual',
        status: 'pending',
        note: note || null,
        analysisResult: analysisResult ? JSON.stringify(analysisResult) : null
      }
    });

    return NextResponse.json({
      success: true,
      order: {
        id: String(order.id),
        productName: order.productName,
        category: order.category,
        quantity: Number(order.quantity),
        unit: order.unit,
        unitPrice: Number(order.unitPrice),
        totalPrice: Number(order.totalPrice),
        status: order.status,
        createdAt: order.createdAt.toISOString(),
      }
    }, { status: 201 });
  } catch (error) {
    console.error('Orders POST error:', error);
    return NextResponse.json({ error: 'خطا در ثبت سفارش' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, status } = body;

    if (!id || !status) {
      return NextResponse.json({ error: 'شناسه و وضعیت الزامی هستند' }, { status: 400 });
    }

    const validStatuses = ['pending', 'approved', 'ordered', 'delivered', 'cancelled'];
    if (!validStatuses.includes(status)) {
      return NextResponse.json({ error: 'وضعیت نامعتبر' }, { status: 400 });
    }

    const order = await db.order.update({
      where: { id: Number(id) },
      data: { status }
    });

    return NextResponse.json({ success: true, order });
  } catch (error) {
    console.error('Orders PATCH error:', error);
    return NextResponse.json({ error: 'خطا در به‌روزرسانی سفارش' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'شناسه سفارش الزامی است' }, { status: 400 });
    }

    await db.order.delete({ where: { id: Number(id) } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Orders DELETE error:', error);
    return NextResponse.json({ error: 'خطا در حذف سفارش' }, { status: 500 });
  }
}