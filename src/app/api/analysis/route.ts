import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

let _groqClient: any = null;
let _groqInit = false;

async function getGroq() {
  if (!process.env.GROQ_API_KEY) return null;
  if (_groqInit) return _groqClient;
  _groqInit = true;
  try {
    const Groq = (await import('groq-sdk')).default;
    _groqClient = new Groq({ apiKey: process.env.GROQ_API_KEY });
    return _groqClient;
  } catch {
    return null;
  }
}

async function tavilySearch(query: string, maxResults: number = 5): Promise<any[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return [];
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, query, max_results: maxResults }),
    });
    const data = await res.json();
    return (data.results || []).map((r: any) => ({
      name: r.title,
      snippet: r.content,
      url: r.url,
    }));
  } catch { return []; }
}

function getSeason(): string {
  const m = new Date().getMonth() + 1;
  if (m >= 3 && m <= 5) return 'بهار';
  if (m >= 6 && m <= 8) return 'تابستان';
  if (m >= 9 && m <= 11) return 'پاییز';
  return 'زمستان';
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    // Accept both camelCase and snake_case
    const productName = body.productName || body.product_name;
    const category = body.category;
    const quantity = body.quantity;
    const unitPrice = body.unitPrice || body.unit_price;
    const type = body.type;

    if (!productName) {
      return NextResponse.json({ error: 'نام محصول الزامی است' }, { status: 400 });
    }
    const effectiveQuantity = quantity || 1;

    // ─── 1. Gather DB data ───────────────────────────
    const currentSeason = getSeason();

    // Category performance
    const catPerf = await db.$queryRaw<Array<{ category: string; productCount: number; totalRevenue: number }>>`
      SELECT c.name as category, COUNT(DISTINCT p.id) as productCount, ROUND(SUM(s.revenue)) as totalRevenue
      FROM Sale s JOIN Product p ON p.id = s.productId JOIN Category c ON c.id = p.categoryId
      WHERE s.saleDate >= datetime('now', '-6 months') AND p.isActive = 1
      GROUP BY c.id ORDER BY totalRevenue DESC
    `;

    // Average price in category
    let avgCategoryPrice = 0;
    if (category) {
      const catAvg = await db.$queryRaw<Array<{ avgPrice: number }>>`
        SELECT AVG(price) as avgPrice FROM Product p
        JOIN Category c ON c.id = p.categoryId
        WHERE c.name LIKE ${'%' + category + '%'} AND p.isActive = 1
      `;
      avgCategoryPrice = catAvg[0]?.avgPrice || 0;
    }

    // Seasonal summary
    const seasonalData = await db.$queryRaw<Array<{ season: string; totalRevenue: number; avgWeeklyRevenue: number }>>`
      SELECT season, ROUND(SUM(revenue)) as totalRevenue, ROUND(AVG(revenue)) as avgWeeklyRevenue
      FROM Sale GROUP BY season ORDER BY totalRevenue DESC
    `;

    // Total inventory status
    const invStatus = await db.$queryRaw<Array<{ total: number; lowStock: number }>>`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN quantity <= minThreshold THEN 1 ELSE 0 END) as lowStock
      FROM Inventory
    `;

    // Recent decisions
    const recentDecisions = await db.decision.findMany({
      orderBy: { decisionDate: 'desc' },
      take: 5,
      select: { decisionType: true, productName: true, confidence: true, reasoning: true }
    });

    // ─── 2. Web Search ───────────────────────────────
    let marketInsight = 'اطلاعات بازار در دسترس نیست.';
    let competitorData: any[] = [];

    try {
      const searchResults = await tavilySearch(productName, 5);

      if (Array.isArray(searchResults) && searchResults.length > 0) {
        competitorData = searchResults.slice(0, 5).map((r: any) => ({
          title: r.name || '',
          snippet: r.snippet || '',
          url: r.url || ''
        }));

        const searchContext = searchResults
          .slice(0, 5)
          .map((r: any, i: number) => `${i + 1}. ${r.name}: ${r.snippet}`)
          .join('\n');

        const groqClient = await getGroq();
        if (groqClient) {
          const summaryCompletion = await groqClient.chat.completions.create({
            model: GROQ_MODEL,
            messages: [
              {
                role: 'system',
                content: 'تو یک تحلیلگر بازار کشاورزی ایران هستی. خلاصه‌ای از نتایج جستجو به زبان فارسی بده. حداکثر ۳ جمله.'
              },
              {
                role: 'user',
                content: `محصول: ${productName}\n\nنتایج جستجو:\n${searchContext}`
              }
            ]
          });
          marketInsight = summaryCompletion.choices[0]?.message?.content || marketInsight;
        }
      }
    } catch (searchError) {
      console.error('Web search error:', searchError);
    }

    // ─── 3. AI Analysis ──────────────────────────────
    const dbContext = {
      currentSeason,
      categoryPerformance: catPerf.map(c => ({
        category: String(c.category),
        productCount: Number(c.productCount),
        totalRevenue: Number(c.totalRevenue)
      })),
      avgCategoryPrice: Number(avgCategoryPrice),
      seasonalData: seasonalData.map(s => ({
        season: String(s.season),
        totalRevenue: Number(s.totalRevenue),
        avgWeeklyRevenue: Number(s.avgWeeklyRevenue)
      })),
      inventoryStatus: invStatus[0] ? {
        total: Number(invStatus[0].total),
        lowStock: Number(invStatus[0].lowStock)
      } : { total: 0, lowStock: 0 },
      recentDecisions: recentDecisions.map(d => ({
        type: d.decisionType,
        product: d.productName,
        confidence: d.confidence
      }))
    };

    const analysisPrompt = `تو یک موتور تحلیل هوشمند سفارش‌گذاری برای فروشگاه نهاده‌های کشاورزی ایران هستی.

محصول مورد بررسی: ${productName}
دسته‌بندی: ${category || 'نامشخص'}
تعداد درخواستی: ${effectiveQuantity}
قیمت واحد پیشنهادی: ${unitPrice || 'نامشخص'} تومان

═══ داده‌های دیتابیس ═══
فصل جاری: ${currentSeason}
عملکرد دسته‌بندی‌ها: ${JSON.stringify(dbContext.categoryPerformance)}
میانگین قیمت دسته‌بندی: ${dbContext.avgCategoryPrice.toLocaleString('fa-IR')} تومان
داده فصلی: ${JSON.stringify(dbContext.seasonalData)}
وضعیت انبار: ${JSON.stringify(dbContext.inventoryStatus)}
تصمیمات اخیر سیستم: ${JSON.stringify(dbContext.recentDecisions)}

═══ داده‌های بازار ═══
${marketInsight}

═══ دستور ═══
بر اساس داده‌های بالا، تحلیل کامل بده و دقیقاً به این فرمت JSON پاسخ بده (فقط JSON، هیچ چیز دیگری):

{
  "riskScore": <0-100>,
  "trendScore": <0-100>,
  "profitabilityScore": <0-100>,
  "demandScore": <0-100>,
  "seasonalFitScore": <0-100>,
  "overallScore": <0-100>,
  "recommendation": "<approve|reject|review>",
  "reasoning": "<تحلیل کامل فارسی ۳-۵ جمله>",
  "riskFactors": ["<عامل ریسک ۱>", "<عامل ریسک ۲>", "<عامل ریسک ۳>"],
  "opportunities": ["<فرصت ۱>", "<فرصت ۲>"],
  "suggestedQuantity": <number>,
  "estimatedMonthlyRevenue": <number>,
  "breakEvenMonths": <number>,
  "marketInsight": "<تحلیل بازار فارسی ۲-۳ جمله>"
}

نکات:
- overallScore میانگین وزنی ۵ امتیاز باشه (سود ۳۰٪، ترند ۲۵٪، تقاضا ۲۰٪، فصلی ۱۵٪، ریسک ۱۰٪ inverted)
- suggestedQuantity بر اساس تقاضای فصلی و موجودی فعلی باشه
- estimatedMonthlyRevenue = suggestedQuantity * قیمت واحد * ضریب فصلی
- breakEvenMonths = هزینه کل / سود ماهانه
- recommendation: approve اگر overallScore > 70, reject اگر < 40, بقیه review`;

    let analysisResult: any;
    try {
      const groqClient = await getGroq();
      if (!groqClient) {
        throw new Error('GROQ_API_KEY not set');
      }
      const completion = await groqClient.chat.completions.create({
        model: GROQ_MODEL,
        messages: [
          { role: 'system', content: 'تو یک تحلیلگر داده حرفه‌ای هستی. فقط JSON خروجی بده.' },
          { role: 'user', content: analysisPrompt }
        ]
      });

      const raw = completion.choices[0]?.message?.content || '';
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        analysisResult = JSON.parse(jsonMatch[0]);
      } else {
        throw new Error('No JSON in response');
      }
    } catch (aiError) {
      console.error('AI analysis error:', aiError);
      // Fallback scoring
      const baseScore = 55;
      const seasonBonus = seasonalData.find(s => s.season === currentSeason) ? 10 : 0;
      analysisResult = {
        riskScore: 45,
        trendScore: baseScore + 10,
        profitabilityScore: baseScore + 5,
        demandScore: baseScore,
        seasonalFitScore: baseScore + seasonBonus,
        overallScore: baseScore + 5,
        recommendation: 'review',
        reasoning: `تحلیل خودکار: ${productName} در دسته ${category || 'نامشخص'}. فصل جاری ${currentSeason} و امتیاز پایه ${baseScore}+${seasonBonus} فصلی.`,
        riskFactors: ['نوسانات قیمت ارز', 'عدم اطمینان از تقاضا'],
        opportunities: ['بازار کشاورزی ایران در حال رشد'],
        suggestedQuantity: Number(effectiveQuantity),
        estimatedMonthlyRevenue: (unitPrice || avgCategoryPrice) * Number(effectiveQuantity) * 1.2,
        breakEvenMonths: 3,
        marketInsight
      };
    }

    // ─── 4. Save to DB ──────────────────────────────
    const savedAnalysis = await db.productAnalysis.create({
      data: {
        productName,
        category: category || null,
        quantity: Number(effectiveQuantity),
        unitPrice: unitPrice ? Number(unitPrice) : null,
        riskScore: analysisResult.riskScore,
        trendScore: analysisResult.trendScore,
        profitabilityScore: analysisResult.profitabilityScore,
        demandScore: analysisResult.demandScore,
        seasonalFitScore: analysisResult.seasonalFitScore,
        overallScore: analysisResult.overallScore,
        recommendation: analysisResult.recommendation,
        reasoning: analysisResult.reasoning,
        marketData: JSON.stringify({ insight: marketInsight, competitors: competitorData }),
        financialData: JSON.stringify({
          estimatedMonthlyRevenue: analysisResult.estimatedMonthlyRevenue,
          breakEvenMonths: analysisResult.breakEvenMonths,
          suggestedQuantity: analysisResult.suggestedQuantity
        }),
        competitorData: JSON.stringify(competitorData)
      }
    });

    // Save decision
    if (analysisResult.recommendation === 'approve') {
      await db.decision.create({
        data: {
          decisionType: 'add_product',
          productName,
          reasoning: analysisResult.reasoning,
          confidence: analysisResult.overallScore / 100
        }
      });
    }

    // Map recommendation to frontend format
    const recMap: Record<string, 'approved' | 'review' | 'rejected'> = {
      'approve': 'approved',
      'review': 'review',
      'reject': 'rejected'
    };

    const mappedAnalysis = {
      overallScore: analysisResult.overallScore,
      recommendation: recMap[analysisResult.recommendation] || 'review',
      reasoning: analysisResult.reasoning,
      riskFactors: analysisResult.riskFactors || [],
      opportunities: analysisResult.opportunities || [],
      suggestedQuantity: analysisResult.suggestedQuantity,
      estimatedMonthlyRevenue: analysisResult.estimatedMonthlyRevenue,
      breakEvenMonths: analysisResult.breakEvenMonths,
      marketInsight: analysisResult.marketInsight,
      dimensions: {
        risk: analysisResult.riskScore,
        trend: analysisResult.trendScore,
        profitability: analysisResult.profitabilityScore,
        demand: analysisResult.demandScore,
        seasonalFit: analysisResult.seasonalFitScore,
      }
    };

    // If this is a trend evaluation, return different format
    if (type === 'trend_evaluation') {
      return NextResponse.json({
        overallScore: analysisResult.overallScore,
        recommendation: analysisResult.overallScore >= 70 ? 'ورود توصیه می‌شود' : analysisResult.overallScore >= 40 ? 'نیاز به بررسی بیشتر' : 'ورود توصیه نمی‌شود',
        analysis: analysisResult.reasoning,
        estimatedDemand: `${analysisResult.suggestedQuantity || effectiveQuantity} واحد در ماه`,
        competition: competitorData.length > 0 ? 'رقابت متوسط — محصولات مشابه در بازار موجود' : 'اطلاعات رقبا در دسترس نیست',
        entryStrategy: analysisResult.marketInsight || 'بر اساس تحلیل بازار استراتژی ورود تعیین شود'
      });
    }

    return NextResponse.json(mappedAnalysis);
  } catch (error) {
    console.error('Analysis API error:', error);
    return NextResponse.json({ error: 'خطا در تحلیل محصول' }, { status: 500 });
  }
}

export async function GET() {
  try {
    const analyses = await db.productAnalysis.findMany({
      orderBy: { createdAt: 'desc' },
      take: 20
    });
    return NextResponse.json(analyses.map(a => ({
      id: a.id,
      productName: a.productName,
      category: a.category,
      quantity: a.quantity,
      overallScore: a.overallScore,
      recommendation: a.recommendation,
      createdAt: a.createdAt.toISOString()
    })));
  } catch (error) {
    console.error('Analysis list error:', error);
    return NextResponse.json({ error: 'خطا در دریافت تحلیل‌ها' }, { status: 500 });
  }
}