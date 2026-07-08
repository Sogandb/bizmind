import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const search = searchParams.get('search');
    const lowStock = searchParams.get('lowStock');

    const where: any = { isActive: true };
    if (category) {
      where.category = { name: { contains: category } };
    }
    if (search) {
      where.name = { contains: search };
    }

    const products = await db.product.findMany({
      where,
      include: {
        category: true,
        inventory: true
      },
      orderBy: { name: 'asc' }
    });

    let result = products.map(p => ({
      id: p.id,
      name: p.name,
      categoryId: p.categoryId,
      category: p.category.name,
      price: p.price,
      unit: p.unit,
      season: p.season,
      isActive: p.isActive,
      quantity: p.inventory?.quantity || 0,
      minThreshold: p.inventory?.minThreshold || 0,
      isLowStock: p.inventory ? p.inventory.quantity <= p.inventory.minThreshold : false,
      stockPct: p.inventory ? Math.round((p.inventory.quantity / p.inventory.minThreshold) * 100) : 0
    }));

    if (lowStock === 'true') {
      result = result.filter(p => p.isLowStock);
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('Products API error:', error);
    return NextResponse.json({ error: 'خطا در دریافت محصولات' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, categoryId, price, unit, season } = body;

    if (!name || !categoryId || !price || !unit) {
      return NextResponse.json({ error: 'فیلدهای نام، دسته‌بندی، قیمت و واحد الزامی هستند' }, { status: 400 });
    }

    const product = await db.product.create({
      data: {
        name,
        categoryId: Number(categoryId),
        price: Number(price),
        unit,
        season: season || 'همه‌فصل',
        isActive: true
      }
    });

    await db.inventory.create({
      data: {
        productId: product.id,
        quantity: 0,
        minThreshold: 50
      }
    });

    return NextResponse.json({ success: true, product }, { status: 201 });
  } catch (error) {
    console.error('Create product error:', error);
    return NextResponse.json({ error: 'خطا در ثبت محصول' }, { status: 500 });
  }
}