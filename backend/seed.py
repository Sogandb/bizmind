"""
Seed script for BizMind - Iranian agricultural supply store database.
Populates SQLite with realistic Persian product data, inventory, sales history,
sample decisions, orders, and product analyses.
"""

import random
import json
from datetime import datetime, timedelta, timezone

# Consistent UTC-aware datetime helper (models.py uses naive utcnow but we use aware)
_UTC = timezone.utc

from database import get_db, engine, Base, SessionLocal
from models import (
    Category, Product, Inventory, Sale,
    Decision, Order, ProductAnalysis,
)


# ─── Helpers ─────────────────────────────────────────────────────────────────

def iso_week_number(dt: datetime) -> int:
    """Return the ISO week number for a given datetime."""
    return dt.isocalendar()[1]


def persian_season(month: int) -> str:
    """Map a Gregorian month (1-12) to a Persian season name.
    
    Iranian agricultural seasons roughly:
      Spring  (بهار):  March-May   → months 3, 4, 5
      Summer  (تابستان): June-August  → months 6, 7, 8
      Autumn  (پاییز):  Sep-Nov      → months 9, 10, 11
      Winter  (زمستان): Dec-Feb      → months 12, 1, 2
    """
    if month in (3, 4, 5):
        return "بهار"
    elif month in (6, 7, 8):
        return "تابستان"
    elif month in (9, 10, 11):
        return "پاییز"
    else:
        return "زمستان"


def seasonal_weight(category_name: str, season: str) -> float:
    """Return a multiplier (0.3 - 2.0) for how much a category sells in a season."""
    # Seeds and irrigation peak in spring
    if category_name in ("بذر", "تجهیزات آبیاری"):
        return {"بهار": 2.0, "تابستان": 1.2, "پاییز": 0.6, "زمستان": 0.3}[season]
    # Fertilizers peak in spring and summer
    if category_name == "کود":
        return {"بهار": 1.8, "تابستان": 1.6, "پاییز": 0.7, "زمستان": 0.4}[season]
    # Pesticides peak in summer
    if category_name == "سموم":
        return {"بهار": 1.0, "تابستان": 2.0, "پاییز": 0.8, "زمستان": 0.3}[season]
    # Tools are relatively stable year-round
    if category_name == "ابزار":
        return {"بهار": 1.3, "تابستان": 1.1, "پاییز": 1.0, "زمستان": 0.7}[season]
    # Mulch/plastic peaks in spring for planting
    if category_name == "ملچ و پلاستیک":
        return {"بهار": 1.8, "تابستان": 1.0, "پاییز": 0.8, "زمستان": 0.4}[season]
    return 1.0


# ─── Category Data ───────────────────────────────────────────────────────────

CATEGORIES = [
    {
        "name": "کود",
        "description": "انواع کودهای شیمیایی، آلی و فولادیک برای افزایش حاصلخیزی خاک و بهبود رشد محصولات کشاورزی",
        "icon": "leaf",
    },
    {
        "name": "سموم",
        "description": "حشره‌کش‌ها، علف‌کش‌ها، قارچ‌کش‌ها و سموم دفع آفات برای حفاظت از محصولات کشاورزی",
        "icon": "shield-alert",
    },
    {
        "name": "بذر",
        "description": "بذرهای اصلاح‌شده و مرغوب انواع محصولات زراعی، صیفی و باغی مناسب برای اقلیم ایران",
        "icon": "sprout",
    },
    {
        "name": "ابزار",
        "description": "ابزار و تجهیزات کشاورزی شامل بیل، کلنگ، قیچی باغبانی، دمنده و انواع لوازم کار در مزرعه",
        "icon": "wrench",
    },
    {
        "name": "تجهیزات آبیاری",
        "description": "سیستم‌های آبیاری قطره‌ای، بارانی، لوله‌ها و اتصالات، شیرآلات و تایمرهای آبیاری",
        "icon": "droplets",
    },
    {
        "name": "ملچ و پلاستیک",
        "description": "ملچ‌های پلاستیکی، نوارهای تپه‌ساز، پلاستیک‌های گلخانه‌ای و فیلم‌های کشاورزی",
        "icon": "layers",
    },
]


# ─── Product Data ────────────────────────────────────────────────────────────
# Each entry: (name, nameEn, category_index, price, unit, description, keywords)

PRODUCTS = [
    # ── کود (Fertilizer) ── category_index=0
    ("کود اوره ۴۶ درصد", "Urea 46%", 0, 45000, "کیلوگرم",
     "کود اوره با نیتروژن ۴۶ درصد، مناسب برای تمامی محصولات زراعی و باغی. افزایش سرعت رشد و سبزینی برگ‌ها. بهینه‌سازی مصرف آب و بهبود عملکرد محصول.",
     "کود,اوره,نیتروژن,کود شیمیایی,رشد,سبزینی,حاصلخیزی"),
    ("کود فسفات آمونیوم", "Ammonium Phosphate", 0, 72000, "کیلوگرم",
     "کود فسفات آمونیوم حاوی نیتروژن و فسفر، مناسب برای مرحله ریشه‌زایی و گلدهی. تقویت ریشه و افزایش مقاومت گیاه در برابر تنش‌های محیطی.",
     "کود,فسفات,آمونیوم,فسفر,ریشه,گلدهی,تقویت"),
    ("کود پتاسیم سولفات", "Potassium Sulfate", 0, 95000, "کیلوگرم",
     "کود پتاسیم سولفات با خلوص بالا، مناسب برای افزایش کیفیت میوه و مقاومت گیاه در برابر بیماری‌ها. بهبود رنگ و طعم محصولات باغی.",
     "کود,پتاسیم,سولفات,کیفیت میوه,بیماری,مقاومت"),
    ("کود سولفات روی", "Zinc Sulfate", 0, 110000, "کیلوگرم",
     "کود سولفات روی برای رفع کمبود روی در خاک‌های آهکی ایران. بهبود عملکرد دانه و افزایش مقاومت گیاه در برابر سرمازدگی.",
     "کود,سولفات روی,روی,کمبود مواد غذایی,آهکی,سرمازدگی"),
    ("کود هیومیک اسید", "Humic Acid", 0, 180000, "کیلوگرم",
     "کود هیومیک اسید ارگانیک، بهبود‌دهنده ساختار خاک و افزایش ظرفیت نگهداری آب. فعال‌کننده میکروارگانیسم‌های مفید خاک و افزایش جذب مواد غذایی.",
     "کود,هیومیک اسید,آلی,خاک,میکروارگانیسم,آب,جذب"),
    ("کود فولادیک NPK ۲۰-۲۰-۲۰", "NPK 20-20-20", 0, 135000, "کیلوگرم",
     "کود فولادیک کامل با نسبت متعادل نیتروژن، فسفر و پتاسیم. مناسب برای دوره رشد رویشی و تمامی مراحل فنولوژی گیاه. قابل استفاده به صورت آبیاری و foliar.",
     "کود,NPK,فولادیک,نیتروژن,فسفر,پتاسیم,رشد رویشی"),
    ("کود آلی گاوی کمپوست", "Organic Compost", 0, 35000, "کیلوگرم",
     "کود آلی گاوی کاملاً پوسیده و غنی از عناصر کم‌مصرف. بهبود بافت خاک، افزایش تخلخل و فعالیت بیولوژیکی خاک. مناسب برای کشاورزی پایدار و ارگانیک.",
     "کود آلی,کمپوست,گاوی,پایدار,ارگانیک,خاک,تخلخل"),

    # ── سموم (Pesticides) ── category_index=1
    ("سم دیازینون ۶۰ درصد EC", "Diazinon 60% EC", 1, 280000, "لیتر",
     "حشره‌کش تماسی و گوارشی دیازینون برای کنترل شته، مینوز، کرم‌های پروازی و کنه. دارای اثر کشندگی سریع و ماندگاری مناسب. قابل استفاده در مزارع گندم، جو و باغات.",
     "سم,حشره‌کش,دیازینون,شته,مینوز,کرم,کنه,آفت"),
    ("سم تریادیمفون", "Triadimefon", 1, 350000, "لیتر",
     "قارچ‌کش سیستمی تریادیمفون برای کنترل سفیدک پودری، زنگ و لکه‌برگی در گندم، جو و انگور. جذب سریع از طریق برگ و انتقال در بافت گیاه.",
     "سم,قارچ‌کش,تریادیمفون,سفیدک پودری,زنگ,لکه‌برگی,بیماری"),
    ("سم فیفارون", "Fipronil", 1, 520000, "لیتر",
     "حشره‌کش تماسی و گوارشی فیفارون با اثر طولانی‌مدت برای کنترل ملخ، سفالسفالس و آفات خاک‌زی. پایداری بالا در شرایط نوری و حرارتی.",
     "سم,حشره‌کش,فیفارون,ملخ,آفت خاک,پایداری"),
    ("علف‌کش گلایفوزیت ۴۱ درصد", "Glyphosate 41%", 1, 190000, "لیتر",
     "علف‌کش سیستمیک گلایفوزیت (راندآپ) برای کنترل علف‌های هرز پهن‌برگ و باریک‌برگ. غیرانتخابی و از بین‌برنده کامل علف‌های هرز قبل از کاشت و پس از برداشت.",
     "سم,علف‌کش,گلایفوزیت,راندآپ,علف هرز,پهن‌برگ,باریک‌برگ"),
    ("سم ابامکتین", "Abamectin", 1, 680000, "لیتر",
     "آکارکش و حشره‌کش ابامکتین برای کنترل کنه‌های تارتن و شته‌ها. مشتق طبیعی با سمیت پایین برای پستانداران. مناسب برای استفاده در گلخانه و باغ.",
     "سم,ابامکتین,آکارکش,کنه,تارتن,گلخانه,طبیعی"),

    # ── بذر (Seeds) ── category_index=2
    ("بذر گندم موجه اصلاح‌شده", "Improved Wheat Seed", 2, 85000, "کیلوگرم",
     "بذر گندم نیمه‌کوتاه موجه اصلاح‌شده با عملکرد بالا، مقاوم به سرمازدگی و ریزش. مناسب برای مناطق سرد و معتدل ایران. پتانسیل عملکرد ۸ تن در هکتار.",
     "بذر,گندم,موجه,اصلاح‌شده,سرد,معتدل,عملکرد"),
    ("بذر ذرت دامی ۷۰۴", "Forage Corn 704", 2, 320000, "کیلوگرم",
     "بذر ذرت هیبرید دامی ۷۰۴ با پتانسیل تولید علوفه بالا. مناسب برای کشت تابستانه در مناطق گرم و نیمه‌گرم. مقاوم به خشکی و آفات رایج.",
     "بذر,ذرت,دامی,هیبرید,۷۰۴,علوفه,تابستانه,خشکی"),
    ("بذر سویا جی‌لیگن", "Soybean Seed", 2, 420000, "کیلوگرم",
     "بذر سویا رقم جی‌لیگن با پروتئین بالا و تعداد روز تا بلوغ مناسب. مناسب برای مناطق شمالی و غربی ایران. تثبیت‌کننده نیتروژن خاک و مناسب برای تناوب زراعی.",
     "بذر,سویا,جی‌لیگن,پروتئین,شمال,غرب,تثبیت نیتروژن,تناوب"),
    ("بذر کلزا هیدرو", "Canola Seed", 2, 260000, "کیلوگرم",
     "بذر کلزا هیدرو با روغن بالا و مقاومت به سرمازدگی. مناسب برای کشت پاییزه در مناطق سرد و معتدل. یکی از مهم‌ترین محصولات روغنی ایران.",
     "بذر,کلزا,هیدرو,روغن,پاییزه,سرد,معتدل,روغنی"),
    ("بذر پیاز زعفرانیه", "Onion Seed", 2, 1500000, "گرم",
     "بذر پیاز رقم زعفرانیه با بازده بالا و ماندگاری خوب. مناسب برای کشت پاییزه و بهاره. پیازهای درشت و یکدست با پوسته طلایی.",
     "بذر,پیاز,زعفرانیه,پاییزه,بهاره,درشت,طلایی"),
    ("بذر گوجه‌فرنگی رومی", "Roma Tomato Seed", 2, 950000, "گرم",
     "بذر گوجه‌فرنگی رومی با میوه‌های بیضی و متراکم. مناسب برای کشت گلخانه‌ای و آزاد. مقاوم به بیماری‌های ویروس‌ای و قارچی رایج.",
     "بذر,گوجه‌فرنگی,رومی,گلخانه,مقاوم,ویروس,قارچ"),
    ("بذر خربزه خوسه", "Melon Seed", 2, 780000, "گرم",
     "بذر خربزه رقم خوسه با میوه‌های زرد و شیرین. مناسب برای کشت تابستانه در مناطق گرم و خشک. عملکرد عالی و وزن میانگین ۲ تا ۳ کیلوگرم.",
     "بذر,خربزه,خوسه,تابستانه,گرم,خشک,شیرین"),
    ("بذر هندوانه چارمغز", "Watermelon Seed", 2, 650000, "گرم",
     "بذر هندوانه دانه‌قرمز چارمغز با دوره رشد ۹۰ روزه. میوه‌های بزرگ با آبداری بالا و شیرینی عالی. مناسب برای مناطق گرمسیر و نیمه‌گرمسیر ایران.",
     "بذر,هندوانه,چارمغز,تابستان,گرمسیر,آبداری,شیرین"),

    # ── ابزار (Tools) ── category_index=3
    ("بیلچه باغبانی استیل", "Steel Garden Trowel", 3, 320000, "عدد",
     "بیلچه باغبانی با تیغه استیل ضدزنگ و دسته چوبی راش. مناسب برای کارهای گلخانه‌ای، گلدان‌کاری و پیوند زدن. طراحی ارگونومیک با وزن مناسب.",
     "ابزار,بیلچه,استیل,باغبانی,گلخانه,گلدان,پیوند"),
    ("قیچی باغبانی حرفه‌ای", "Professional Pruning Shears", 3, 850000, "عدد",
     "قیچی هرس حرفه‌ای با تیغه فولاد ژاپنی ضدزنگ. مکانیزم چرخشی برای کاهش خستگی دست. مناسب برای هرس درختان میوه، انگور و گل‌ها.",
     "ابزار,قیچی,هرس,باغبانی,فولاد,درخت,انگور,گل"),
    ("دمپایی کشاورزی پلاستیکی", "Agricultural Boots", 3, 450000, "جفت",
     "دمپایی کشاورزی ضد آب با رویه پلاستیکی مقاوم و کف لاستیکی ضد لغزش. مناسب برای کار در زمین‌های آبیاری‌شده و گلخانه. سبک و راحت برای استفاده طولانی‌مدت.",
     "ابزار,دمپایی,کشاورزی,ضد آب,گلخانه,لاستیک,مقاوم"),
    ("سمپاش پشتی ۱۶ لیتری", "Backpack Sprayer 16L", 3, 1850000, "عدد",
     "سمپاش پشتی ۱۶ لیتری با پمپ فشار قوی و لANCE تنظیم‌پذیر. مخزن پلی‌اتیلن مقاوم در برابر مواد شیمیایی. شیر تنظیم فشار و نازل‌های قابل تعویض.",
     "ابزار,سمپاش,پشتی,پمپ,فشار,پلی‌اتیلن,اسپری"),
    ("بیل کشاورزی تیغه فولادی", "Agricultural Shovel", 3, 520000, "عدد",
     "بیل کشاورزی با تیغه فولادی کربنی و دسته چوبی بلند. مناسب برای خاک‌ورزی سبک، حفر چاله و انتقال خاک. تیغه پولیش‌خورده با لبه تیز.",
     "ابزار,بیل,فولاد,کشاورزی,خاک,حفر,تیغه"),
    ("دمنده برگ برقی", "Electric Leaf Blower", 3, 2200000, "عدد",
     "دمنده برگ برقی با موتور ۳۰۰۰ وات و سرعت باد ۲۷۰ کیلومتر بر ساعت. سبک و قابل حمل با دسته تاشو. مناسب برای پاکسازی باغ و حیاط.",
     "ابزار,دمنده,برقی,برگ,موتور,پاکسازی,باغ"),
    ("بذرپاش دستی", "Manual Seed Spreader", 3, 380000, "عدد",
     "بذرپاش دستی با ظرفیت ۲ کیلوگرم و قابلیت تنظیم میزان پخش. مناسب برای بذرپاشی مستقیم در مزرعه و چمنزار. بدنه پلاستیکی مقاوم با دسته ارگونومیک.",
     "ابزار,بذرپاش,دستی,پخش,مزرعه,چمنزار,پلاستیک"),

    # ── تجهیزات آبیاری (Irrigation) ── category_index=4
    ("لوله آبیاری قطره‌ای ۱۶ میلی‌متر", "Drip Irrigation Pipe 16mm", 4, 28000, "متر",
     "لوله قطره‌ای پلی‌اتیلن با قطر ۱۶ میلی‌متر و دیواره نازک. دارای قطره‌چکان‌های جریانی توربولانسی با فیلتر داخلی. مناسب برای آبیاری مزارع و باغات.",
     "آبیاری,قطره‌ای,لوله,پلی‌اتیلن,قطره‌چکان,مزرعه,باغ"),
    ("شیرآلات آبیاری قطره‌ای", "Drip Irrigation Valves", 4, 185000, "عدد",
     "ست کامل شیرآلات شامل شیر اصلی، فیلتر هیدروسیکلون، رگلاتور فشار و اتصالات. مناسب برای سیستم‌های آبیاری قطره‌ای خانگی و نیمه‌صنعتی.",
     "آبیاری,شیر,فیلتر,رگلاتور,فشار,قطره‌ای,اتصالات"),
    ("نازل آبیاری بارانی چرخشی", "Rotary Sprinkler Nozzle", 4, 95000, "عدد",
     "نازل بارانی چرخشی با زاویه پخش ۳۶۰ درجه و شعاع پاشش ۵ تا ۸ متر. قابل نصب روی پایه‌های ارتفاع‌دار. مناسب برای چمنزار و مزارع سبزیجات.",
     "آبیاری,نازل,بارانی,چرخشی,پاشش,چمن,سبزیجات"),
    ("تیپ آبیاری (قیچی) قابل تنظیم", "Adjustable Drip Emitter", 4, 12000, "عدد",
     "تیپ آبیاری قیچی‌ای قابل تنظیم با جریان ۲ تا ۱۰ لیتر در ساعت. اتصال مستقیم به لوله لترال ۱۶ میلی‌متر. مناسب برای گلدان‌ها و گیاهان تزیینی.",
     "آبیاری,تیپ,قیچی,قطره‌چکان,تنظیم,گلدان,تزیینی"),
    ("تایمر آبیاری دیجیتال", "Digital Irrigation Timer", 4, 750000, "عدد",
     "تایمر آبیاری دیجیتال با صفحه LCD و قابلیت برنامه‌ریزی ۸ منطقه. قابل اتصال به شیر آب و باتری پشتیبان. ضد آب با استاندارد IP65.",
     "آبیاری,تایمر,دیجیتال,برنامه‌ریزی,شیر,ضد آب,IP65"),
    ("لوله پلی‌اتیلن اصلی ۳۲ میلی‌متر", "Main PE Pipe 32mm", 4, 45000, "متر",
     "لوله پلی‌اتیلن فشار قوی با قطر ۳۲ میلی‌متر و تحمل فشار ۶ اتمسفر. مناسب به عنوان لوله اصلی در سیستم‌های آبیاری قطره‌ای و بارانی. عمر مفید بیش از ۲۰ سال.",
     "آبیاری,لوله,پلی‌اتیلن,فشار قوی,قطره‌ای,بارانی,مقاوم"),
    ("فیلتر آبیاری دیسکی", "Disk Irrigation Filter", 4, 1350000, "عدد",
     "فیلتر دیسکی با ظرفیت ۲۵ متر مکعب در ساعت. مناسب برای تصفیه آب رودخانه و چاه با ذرات معلق. قابل شستشو بدون拆卸. بدنه فلزی گالوانیزه.",
     "آبیاری,فیلتر,دیسکی,تصفیه,آب,چاه,رودخانه,گالوانیزه"),

    # ── ملچ و پلاستیک (Mulch & Plastic) ── category_index=5
    ("ملچ سیاه ۱.۵ متری", "Black Mulch 1.5m", 5, 18000, "متر",
     "ملچ پلاستیکی سیاه با عرض ۱.۵ متر و ضخامت ۵۰ میکرون. جلوگیری از رشد علف هرز و حفظ رطوبت خاک. مقاوم در برابر اشعه UV با عمر مفید یک فصل زراعی.",
     "ملچ,پلاستیک,سیاه,علف هرز,رطوبت,UV,خاک"),
    ("پلاستیک گلخانه‌ای ضخیم", "Greenhouse Plastic Sheeting", 5, 35000, "مترمربع",
     "پلاستیک گلخانه‌ای با ضخامت ۲۰۰ میکرون و پوشش ضد قطره. انتقال نور بالا با پراکندگی مناسب. مقاوم در برابر باد و بارش. طول عمر ۳ تا ۵ سال.",
     "پلاستیک,گلخانه,ضخیم,نور,مقاوم,باد,ضد قطره"),
    ("نوار تپه‌ساز پلی‌اتیلن", "Polyethylene Raised Bed Liner", 5, 12000, "متر",
     "نوار پلی‌اتیلن تپه‌ساز با عرض ۸۰ سانتی‌متر و رنگ مشکی. مناسب برای ایجاد تپه‌های کاشت و پرورش صیفی‌جات. ضد پارگی و مقاوم در برابر شرایط جوی.",
     "ملچ,تپه‌ساز,پلی‌اتیلن,کاشت,صیفی,ضد پارگی,مشکی"),
    ("طناب کشاورزی پلی‌پروپیلن", "Agricultural PP Twine", 5, 8000, "متر",
     "طناب کشاورزی پلی‌پروپیلن با مقاومت کششی بالا و مقاومت در برابر رطوبت. مناسب برای آموزش گیاهان، بسته‌بندی محصولات و استقرار سیستم‌های آبیاری.",
     "ملچ,طناب,پلی‌پروپیلن,کششی,آموزش گیاه,بسته‌بندی,آبیاری"),
    ("گل‌دوز پلاستیکی مخصوص گوجه", "Tomato Plastic Clips", 5, 5000, "عدد",
     "گل‌دوز پلاستیکی (تاماتو کلیپ) برای اتصال ساقه گوجه‌فرنگی به نخ آموزش. قابلیت باز و بسته‌ شدن مجدد. مقاوم در برابر نور UV و رطوبت گلخانه. بسته ۵۰ عددی.",
     "ملچ,گل‌دوز,پلاستیک,گوجه‌فرنگی,آموزش,UV,گلخانه"),
]


# ─── Seed Function ────────────────────────────────────────────────────────────

def seed_db(db=None):
    """Seed the database with realistic Iranian agricultural supply store data.

    Args:
        db: Optional SQLAlchemy session. If None, a new session is created.
    """
    own_session = False
    if db is None:
        db = SessionLocal()
        own_session = True

    try:
        # ── Clear existing data (order matters due to foreign keys) ──
        print("Clearing existing data...")
        db.query(Sale).delete()
        db.query(ProductAnalysis).delete()
        db.query(Decision).delete()
        db.query(Order).delete()
        db.query(Inventory).delete()
        db.query(Product).delete()
        db.query(Category).delete()
        db.commit()

        # ── 1. Seed Categories ──
        print(f"Seeding {len(CATEGORIES)} categories...")
        categories = []
        for cat_data in CATEGORIES:
            cat = Category(**cat_data)
            db.add(cat)
            categories.append(cat)
        db.flush()  # Ensure IDs are assigned

        # ── 2. Seed Products ──
        print(f"Seeding {len(PRODUCTS)} products...")
        products = []
        for i, (name, name_en, cat_idx, price, unit, desc, kw) in enumerate(PRODUCTS):
            prod = Product(
                name=name,
                nameEn=name_en,
                categoryId=categories[cat_idx].id,
                price=price,
                unit=unit,
                description=desc,
                keywords=kw,
                isActive=True,
                createdAt=datetime.now(_UTC),
            )
            db.add(prod)
            products.append(prod)
        db.flush()

        # Build a lookup: category_name -> list of products
        cat_products = {}
        for cat in categories:
            cat_products[cat.name] = [p for p in products if p.categoryId == cat.id]

        # ── 3. Seed Inventory ──
        print(f"Seeding {len(products)} inventory records...")
        for i, prod in enumerate(products):
            # Alternate between healthy stock and low stock (for alerts)
            if i % 5 == 3:
                # Low stock: quantity <= minThreshold
                qty = random.randint(2, 8)
                threshold = random.randint(8, 15)
            elif i % 7 == 0:
                # Very low stock
                qty = random.randint(0, 3)
                threshold = random.randint(5, 10)
            else:
                # Healthy stock
                qty = random.randint(50, 500)
                threshold = random.randint(10, 30)

            inv = Inventory(
                productId=prod.id,
                quantity=qty,
                minThreshold=threshold,
                lastRestocked=datetime.now(_UTC) - timedelta(days=random.randint(5, 60)),
            )
            db.add(inv)

        # ── 4. Seed Sales ──
        now = datetime.now(_UTC)
        start_date = now - timedelta(days=18 * 30)  # ~18 months ago
        total_days = (now - start_date).days

        # Estimate ~3200+ sales total
        sales_count = 0
        current_date = start_date
        print(f"Seeding sales from {start_date.strftime('%Y-%m-%d')} to {now.strftime('%Y-%m-%d')}...")

        day_idx = 0
        while current_date <= now:
            season = persian_season(current_date.month)
            # Not every day has sales; skip some randomly
            if random.random() < 0.12:
                current_date += timedelta(days=1)
                day_idx += 1
                continue

            # For each category, decide how many sales happen today
            for cat in categories:
                weight = seasonal_weight(cat.name, season)
                base_prob = 0.25 * weight
                prods = cat_products[cat.name]

                for prod in prods:
                    # Each product has a chance of being sold today
                    if random.random() < base_prob:
                        # Quantity per sale varies
                        if prod.unit in ("گرم",):
                            qty = random.randint(5, 100)
                        elif prod.unit in ("مترمربع", "متر"):
                            qty = random.randint(10, 200)
                        elif prod.unit in ("عدد", "جفت"):
                            qty = random.randint(1, 5)
                        else:
                            qty = random.randint(1, 20)

                        revenue = round(qty * prod.price * random.uniform(0.95, 1.05), 0)

                        sale = Sale(
                            productId=prod.id,
                            quantity=qty,
                            revenue=revenue,
                            saleDate=current_date,
                            season=season,
                            weekNumber=iso_week_number(current_date),
                        )
                        db.add(sale)
                        sales_count += 1

            # Batch commit every 10 days to avoid huge transaction
            if day_idx % 10 == 0:
                db.commit()

            current_date += timedelta(days=1)
            day_idx += 1

        db.commit()
        print(f"Seeded {sales_count} sale records.")

        # ── 5. Seed Decisions ──
        print("Seeding 5 decisions...")
        decisions_data = [
            {
                "decisionType": "restock",
                "productName": "کود اوره ۴۶ درصد",
                "reasoning": "موجودی فعلی (۵ کیلوگرم) زیر حداقل阈值 (۱۰ کیلوگرم) است. فروش متوسط هفتگی ۴۵ کیلوگرم. پیشنهاد سفارش فوری ۵۰۰ کیلوگرم با توجه به آغاز فصل بهار و افزایش تقاضا.",
                "confidence": 0.94,
                "decisionDate": now - timedelta(days=2),
            },
            {
                "decisionType": "price_adjustment",
                "productName": "سم دیازینون ۶۰ درصد EC",
                "reasoning": "با نزدیک شدن به تابستان، تقاضا برای سموم آفت‌کش افزایش یافته. رقبا قیمت را ۱۰٪ افزایش داده‌اند. پیشنهاد افزایش قیمت از ۲۸۰,۰۰۰ به ۳۰۸,۰۰۰ تومان.",
                "confidence": 0.82,
                "decisionDate": now - timedelta(days=5),
            },
            {
                "decisionType": "discontinue",
                "productName": "طناب کشاورزی پلی‌پروپیلن",
                "reasoning": "فروش این محصول در ۳ ماه اخیر ۷۵٪ کاهش یافته. حاشیه سود پایین و موجودی انبار بالا. پیشنهاد تسویه موجودی و جایگزینی با طناب‌های باکیفیت‌تر.",
                "confidence": 0.71,
                "decisionDate": now - timedelta(days=8),
            },
            {
                "decisionType": "restock",
                "productName": "بذر گندم موجه اصلاح‌شده",
                "reasoning": "فصل کشت پاییزه نزدیک است و تقاضا رو به افزایش. موجودی فعلی ۱۲۰ کیلوگرم، نیاز پیش‌بینی‌شده ۸۰۰ کیلوگرم. پیشنهاد سفارش تا پایان شهریور.",
                "confidence": 0.89,
                "decisionDate": now - timedelta(days=3),
            },
            {
                "decisionType": "new_product",
                "productName": "کود نانو فسفر",
                "reasoning": "تحلیل بازار نشان‌دهنده رشد ۳۵٪ تقاضا برای کودهای نانو در سال جاری. مشتریان متعدد درخواست این محصول را داشته‌اند. پیشنهاد واردات آزمایشی ۱۰۰ کیلوگرم.",
                "confidence": 0.76,
                "decisionDate": now - timedelta(days=1),
            },
        ]
        for d in decisions_data:
            db.add(Decision(**d))

        # ── 6. Seed Orders ──
        print("Seeding 5 orders...")
        orders_data = [
            {
                "productName": "کود اوره ۴۶ درصد",
                "quantity": 500,
                "unitPrice": 42000,
                "status": "approved",
                "supplier": "شرکت کود ایران",
                "notes": "تحویل تا پایان هفته آینده. باربری خود فروشنده.",
                "createdAt": now - timedelta(days=4),
                "updatedAt": now - timedelta(days=2),
            },
            {
                "productName": "سم تریادیمفون",
                "quantity": 50,
                "unitPrice": 320000,
                "status": "pending",
                "supplier": "شیمی دارو پارس",
                "notes": "در انتظار تأیید مدیر. نیاز فوری برای مزارع گندم منطقه.",
                "createdAt": now - timedelta(days=1),
                "updatedAt": now - timedelta(days=1),
            },
            {
                "productName": "لوله آبیاری قطره‌ای ۱۶ میلی‌متر",
                "quantity": 5000,
                "unitPrice": 24000,
                "status": "delivered",
                "supplier": "ایران‌پلاست اصفهان",
                "notes": "تحویل داده شد و در انبار ورودی ثبت گردید.",
                "createdAt": now - timedelta(days=20),
                "updatedAt": now - timedelta(days=5),
            },
            {
                "productName": "بذر گندم موجه اصلاح‌شده",
                "quantity": 800,
                "unitPrice": 78000,
                "status": "pending",
                "supplier": "سازمان جهاد کشاورزی - مرکز بذر",
                "notes": "سفارش برای فصل پاییز. نیاز به گواهی سلامت بذر.",
                "createdAt": now - timedelta(days=3),
                "updatedAt": now - timedelta(days=3),
            },
            {
                "productName": "پلاستیک گلخانه‌ای ضخیم",
                "quantity": 2000,
                "unitPrice": 31000,
                "status": "rejected",
                "supplier": "پلاستیک نوین شیراز",
                "notes": "قانونی ارسال‌کننده مناسب نبود. در جستجوی تأمین‌کننده جایگزین.",
                "createdAt": now - timedelta(days=15),
                "updatedAt": now - timedelta(days=10),
            },
        ]
        for o in orders_data:
            db.add(Order(**o))

        # ── 7. Seed Product Analyses ──
        # (Left empty — these are typically generated by the AI analysis pipeline)
        # No ProductAnalysis records seeded here.

        db.commit()
        print("\n✅ Seeding completed successfully!")

    except Exception as e:
        db.rollback()
        print(f"\n❌ Seeding failed: {e}")
        raise
    finally:
        if own_session:
            db.close()


# ─── Main ─────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    # Ensure all tables exist before seeding
    Base.metadata.create_all(bind=engine)
    seed_db()