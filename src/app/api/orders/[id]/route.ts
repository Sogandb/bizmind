import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { status, quantity } = body;

    const updateData: any = {};
    if (status) updateData.status = status;
    if (quantity !== undefined) {
      const order = await db.order.findUnique({ where: { id: Number(id) } });
      if (!order) return NextResponse.json({ error: 'سفارش یافت نشد' }, { status: 404 });
      updateData.quantity = Number(quantity);
      updateData.totalPrice = Number(quantity) * (order.unitPrice || 0);
    }

    const order = await db.order.update({
      where: { id: Number(id) },
      data: updateData
    });

    return NextResponse.json({ success: true, order });
  } catch (error) {
    console.error('Order PATCH error:', error);
    return NextResponse.json({ error: 'خطا در بروزرسانی سفارش' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    await db.order.delete({ where: { id: Number(id) } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Order DELETE error:', error);
    return NextResponse.json({ error: 'خطا در حذف سفارش' }, { status: 500 });
  }
}