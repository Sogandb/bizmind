import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const analysis = await db.productAnalysis.findUnique({
      where: { id: Number(id) }
    });

    if (!analysis) {
      return NextResponse.json({ error: 'تحلیل یافت نشد' }, { status: 404 });
    }

    return NextResponse.json({
      id: analysis.id,
      productName: analysis.productName,
      category: analysis.category,
      quantity: analysis.quantity,
      unitPrice: analysis.unitPrice,
      riskScore: analysis.riskScore,
      trendScore: analysis.trendScore,
      profitabilityScore: analysis.profitabilityScore,
      demandScore: analysis.demandScore,
      seasonalFitScore: analysis.seasonalFitScore,
      overallScore: analysis.overallScore,
      recommendation: analysis.recommendation,
      reasoning: analysis.reasoning,
      marketData: analysis.marketData ? JSON.parse(analysis.marketData) : null,
      financialData: analysis.financialData ? JSON.parse(analysis.financialData) : null,
      competitorData: analysis.competitorData ? JSON.parse(analysis.competitorData) : null,
      createdAt: analysis.createdAt.toISOString()
    });
  } catch (error) {
    console.error('Analysis GET error:', error);
    return NextResponse.json({ error: 'خطا در دریافت تحلیل' }, { status: 500 });
  }
}