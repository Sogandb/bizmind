// ═══════════════════════════════════════════════════════════════════════
// BizMind Product Knowledge Base — TF-IDF + Dense Embedding + Persian NLP
// Hybrid Search (2025 Architecture)
// ═══════════════════════════════════════════════════════════════════════

import { db } from '@/lib/db';
import Groq from 'groq-sdk';

// ─── Dense Embedding Client (lazy init) ────────────────────────

let groqEmbedClient: Groq | null = null;
let embeddingModel = 'nomic-embed-text-v1.5';
let embeddingsAvailable = false;

async function getEmbeddingClient(): Promise<Groq | null> {
  if (embeddingsAvailable && groqEmbedClient) return groqEmbedClient;
  try {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) return null;
    groqEmbedClient = new Groq({ apiKey });
    // Test with a small embedding request
    await groqEmbedClient.embeddings.create({
      model: embeddingModel,
      input: 'test',
    });
    embeddingsAvailable = true;
    console.log('[ProductKB] Dense embeddings enabled:', embeddingModel);
    return groqEmbedClient;
  } catch (e) {
    console.warn('[ProductKB] Dense embeddings unavailable:', e instanceof Error ? e.message : 'unknown');
    embeddingsAvailable = false;
    return null;
  }
}

/** Generate dense embedding for a text string */
async function generateEmbedding(text: string): Promise<number[] | null> {
  const client = await getEmbeddingClient();
  if (!client) return null;
  try {
    const response = await client.embeddings.create({
      model: embeddingModel,
      input: text.slice(0, 2000),
    });
    return response.data?.[0]?.embedding || null;
  } catch {
    return null;
  }
}

/** Batch generate embeddings (respecting rate limits) */
async function batchEmbed(texts: string[]): Promise<(number[] | null)[]> {
  const client = await getEmbeddingClient();
  if (!client) return texts.map(() => null);
  try {
    const response = await client.embeddings.create({
      model: embeddingModel,
      input: texts.map(t => t.slice(0, 2000)),
    });
    return response.data.map(d => d.embedding || null);
  } catch {
    return texts.map(() => null);
  }
}

/** Cosine similarity between two dense vectors */
function denseCosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

// ─── Types ────────────────────────────────────────────────────────

export interface KBProduct {
  id: number;
  name: string;
  categoryName: string;
  description: string;
  keywords: string[];
  price: number;
  unit: string;
  season: string;
  // computed
  searchText: string;
  tokens: string[];
  tfidfVector: Map<string, number>;
  // dense embedding
  denseEmbedding: number[] | null;
}

export interface KBState {
  products: KBProduct[];
  vocabulary: Map<string, number>;         // term → document frequency
  idf: Map<string, number>;                 // term → IDF value
  totalDocs: number;
  lastRefresh: number;
  isReady: boolean;
}

// ─── Persian Text Normalization ───────────────────────────────────

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Normalize Arabic → Persian characters */
function normalizePersian(text: string): string {
  let result = text;
  // Arabic → Persian
  result = result.replace(/ي/g, 'ی');
  result = result.replace(/ك/g, 'ک');
  result = result.replace(/ة/g, 'ه');
  // Arabic digits → Persian
  for (let i = 0; i < 10; i++) {
    result = result.replace(new RegExp(ARABIC_DIGITS[i], 'g'), PERSIAN_DIGITS[i]);
  }
  // Remove diacritics (tashkil)
  result = result.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g, '');
  // Normalize whitespace
  result = result.replace(/\s+/g, ' ').trim();
  // Remove punctuation except comma and dash
  result = result.replace(/[^\w\s\u0600-\u06FF,\-ـ]/g, ' ');
  return result;
}

/** Persian suffixes to strip for stemming */
const PERSIAN_SUFFIXES = ['‌ها', 'های', 'ها', '‌ی', 'ی', 'ان', 'ات', 'ین', ' شن', ' گان', '‌ترین', 'ترین'];

/** Basic Persian stemmer — strips common suffixes */
function persianStem(word: string): string {
  let stemmed = word;
  for (const suffix of PERSIAN_SUFFIXES) {
    if (stemmed.endsWith(suffix) && stemmed.length - suffix.length >= 2) {
      stemmed = stemmed.slice(0, -suffix.length);
      break;
    }
  }
  return stemmed || word;
}

/** Persian stopwords */
const STOPWORDS = new Set([
  'و', 'در', 'به', 'از', 'که', 'این', 'آن', 'را', 'با', 'برای', 'است', 'بود', 'شد',
  'خواهد', 'می', 'یک', 'هر', 'بر', 'تا', 'همه', 'نه', 'بله', 'بعد', 'پیش', 'روی',
  'زیر', 'بالا', 'پایین', 'چند', 'بسیار', 'هم', 'میان', 'درباره', 'کنار', 'فقط',
  'نیز', 'ولی', 'اما', 'یا', 'اگر', 'چون', 'که', 'چه', 'کدام', 'همان', 'دیگر',
  'بین', 'حدود', 'حداقل', 'حداکثر', 'تقریبا', 'معمولا', 'غالبا', 'مخصوصا',
  'مناسب', 'شامل', 'حاوی', 'قابل', 'موجود', 'دارد', 'شود', 'باشد', 'کنند',
  'کنند', 'شده', 'بودن', 'کردن', 'داشتن', 'خواهد', 'باشند', 'هستند', 'خواهند',
]);

/** Tokenize Persian text → normalized, stemmed, stopword-filtered tokens */
export function tokenize(text: string): string[] {
  const normalized = normalizePersian(text);
  const rawTokens = normalized.split(/[\s,،\-ـ]+/).filter(t => t.length > 1);
  const processed = new Set<string>();
  const result: string[] = [];

  for (const token of rawTokens) {
    if (STOPWORDS.has(token)) continue;
    const stemmed = persianStem(token);
    if (stemmed.length < 2) continue;
    if (!processed.has(stemmed)) {
      processed.add(stemmed);
      result.push(stemmed);
    }
    // Also keep original token if different from stem
    if (token !== stemmed && !processed.has(token)) {
      processed.add(token);
      result.push(token);
    }
  }
  return result;
}

// ─── TF-IDF Engine ────────────────────────────────────────────────

function computeTF(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  const total = tokens.length || 1;
  for (const token of tokens) {
    tf.set(token, (tf.get(token) || 0) + 1);
  }
  for (const [term, count] of tf) {
    tf.set(term, count / total);
  }
  return tf;
}

function computeIDF(documents: string[][]): { idf: Map<string, number>; vocab: Map<string, number> } {
  const vocab = new Map<string, number>();
  const N = documents.length || 1;

  for (const doc of documents) {
    const uniqueTerms = new Set(doc);
    for (const term of uniqueTerms) {
      vocab.set(term, (vocab.get(term) || 0) + 1);
    }
  }

  const idf = new Map<string, number>();
  for (const [term, df] of vocab) {
    idf.set(term, Math.log((N + 1) / (df + 1)) + 1); // smoothed IDF
  }

  return { idf, vocab };
}

function tfidfVector(tokens: string[], idf: Map<string, number>): Map<string, number> {
  const tf = computeTF(tokens);
  const vector = new Map<string, number>();
  for (const [term, tfVal] of tf) {
    const idfVal = idf.get(term) || 1;
    vector.set(term, tfVal * idfVal);
  }
  return vector;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, valA] of a) {
    const valB = b.get(term) || 0;
    dotProduct += valA * valB;
    normA += valA * valA;
  }
  for (const [, valB] of b) {
    normB += valB * valB;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dotProduct / denom;
}

// ─── Knowledge Base Manager ──────────────────────────────────────

let kbState: KBState = {
  products: [],
  vocabulary: new Map(),
  idf: new Map(),
  totalDocs: 0,
  lastRefresh: 0,
  isReady: false,
};

const REFRESH_INTERVAL = 5 * 60 * 1000; // 5 minutes

/** Build the full knowledge base from DB */
async function buildKB(): Promise<KBState> {
  const rawProducts = await db.product.findMany({
    where: { isActive: true },
    include: { category: true, inventory: true },
    orderBy: { name: 'asc' },
  });

  const products: KBProduct[] = rawProducts.map((p) => {
    const keywords = p.keywords
      ? p.keywords.split(/[,،]/).map(k => k.trim()).filter(Boolean)
      : [];

    // Build rich search text: name (3x weight), category (2x), description (1x), keywords (2x), season (1x)
    const searchText = [
      p.name, p.name, p.name, // 3x
      p.category.name, p.category.name, // 2x
      p.description,
      ...keywords, ...keywords, // 2x
      p.season,
      p.unit,
    ].join(' ');

    const tokens = tokenize(searchText);

    return {
      id: p.id,
      name: p.name,
      categoryName: p.category.name,
      description: p.description,
      keywords,
      price: p.price,
      unit: p.unit,
      season: p.season,
      searchText,
      tokens,
      tfidfVector: new Map(), // filled after IDF computation
      denseEmbedding: null,   // filled after embedding generation
    };
  });

  // Compute IDF across all products
  const allTokenSets = products.map(p => p.tokens);
  const { idf, vocab } = computeIDF(allTokenSets);

  // Compute TF-IDF vectors for each product
  for (const product of products) {
    product.tfidfVector = tfidfVector(product.tokens, idf);
  }

  // Generate dense embeddings (batch, with graceful fallback)
  try {
    const embedTexts = products.map(p =>
      `${p.name} — ${p.categoryName} — ${p.description} — ${p.keywords.join(', ')} — ${p.season}`
    );
    const embeddings = await batchEmbed(embedTexts);
    let embedCount = 0;
    for (let i = 0; i < products.length; i++) {
      if (embeddings[i]) {
        products[i].denseEmbedding = embeddings[i]!;
        embedCount++;
      }
    }
    console.log(`[ProductKB] Generated ${embedCount}/${products.length} dense embeddings`);
  } catch (e) {
    console.warn('[ProductKB] Dense embedding generation failed, TF-IDF only:', e instanceof Error ? e.message : 'unknown');
  }

  const state: KBState = {
    products,
    vocabulary: vocab,
    idf,
    totalDocs: products.length,
    lastRefresh: Date.now(),
    isReady: true,
  };

  console.log(`[ProductKB] Indexed ${products.length} products, ${vocab.size} unique terms`);
  return state;
}

/** Get or refresh the KB */
export async function getKB(): Promise<KBState> {
  if (!kbState.isReady || Date.now() - kbState.lastRefresh > REFRESH_INTERVAL) {
    try {
      kbState = await buildKB();
    } catch (error) {
      console.error('[ProductKB] Failed to build KB:', error);
      // Return stale data if available
      if (kbState.products.length > 0) return kbState;
      throw error;
    }
  }
  return kbState;
}

/** Force refresh (e.g., after product changes) */
export async function refreshKB(): Promise<void> {
  kbState.isReady = false;
  await getKB();
}

// ─── Search Functions ─────────────────────────────────────────────

export interface SearchResult {
  product: KBProduct;
  score: number;
  matchType: 'exact_name' | 'name_partial' | 'category' | 'semantic' | 'keyword';
}

/**
 * Hybrid search over the product catalog.
 * Uses multi-signal scoring: exact match > name > category > keyword > TF-IDF > Dense Embedding
 * Dense embeddings enable TRUE semantic understanding (e.g. نشا ≠ بذر)
 */
export async function searchProducts(
  query: string,
  options: { topK?: number; categoryFilter?: string; minScore?: number } = {}
): Promise<SearchResult[]> {
  const { topK = 8, categoryFilter, minScore = 0.05 } = options;
  const kb = await getKB();
  const queryTokens = tokenize(query);
  const queryVector = tfidfVector(queryTokens, kb.idf);

  // Generate query dense embedding (async, graceful fallback)
  let queryEmbedding: number[] | null = null;
  try {
    queryEmbedding = await generateEmbedding(query);
  } catch { /* TF-IDF fallback */ }

  const results: SearchResult[] = [];
  const hasDense = queryEmbedding !== null;

  for (const product of kb.products) {
    // Category filter
    if (categoryFilter && product.categoryName !== categoryFilter) continue;

    const normalizedQuery = normalizePersian(query);
    const normalizedName = normalizePersian(product.name);

    // Signal 1: Exact name match (highest priority)
    if (normalizedName === normalizedQuery || product.name.includes(query) || query.includes(product.name)) {
      const denseBoost = hasDense && product.denseEmbedding ? denseCosineSimilarity(queryEmbedding!, product.denseEmbedding) * 2 : 0;
      results.push({
        product,
        score: 10 + cosineSimilarity(queryVector, product.tfidfVector) + denseBoost,
        matchType: 'exact_name',
      });
      continue;
    }

    // Signal 2: Partial name match
    const queryWords = normalizedQuery.split(/\s+/);
    const nameWords = normalizedName.split(/\s+/);
    let partialMatches = 0;
    for (const qw of queryWords) {
      if (qw.length < 2) continue;
      for (const nw of nameWords) {
        if (nw.includes(qw) || qw.includes(nw)) {
          partialMatches++;
          break;
        }
      }
    }
    if (partialMatches > 0) {
      const denseBoost = hasDense && product.denseEmbedding ? denseCosineSimilarity(queryEmbedding!, product.denseEmbedding) * 1.5 : 0;
      results.push({
        product,
        score: 5 + partialMatches * 2 + cosineSimilarity(queryVector, product.tfidfVector) + denseBoost,
        matchType: 'name_partial',
      });
      continue;
    }

    // Signal 3: Category match
    const normalizedCategory = normalizePersian(product.categoryName);
    if (normalizedQuery.includes(normalizedCategory) || normalizedCategory.includes(normalizedQuery)) {
      const denseBoost = hasDense && product.denseEmbedding ? denseCosineSimilarity(queryEmbedding!, product.denseEmbedding) : 0;
      results.push({
        product,
        score: 3 + cosineSimilarity(queryVector, product.tfidfVector) + denseBoost,
        matchType: 'category',
      });
      continue;
    }

    // Signal 4: Keyword direct match
    let keywordHits = 0;
    for (const kw of product.keywords) {
      const normKw = normalizePersian(kw);
      if (normalizedQuery.includes(normKw) || normKw.includes(normalizedQuery)) {
        keywordHits++;
      }
      for (const qw of queryWords) {
        if (qw.length < 2) continue;
        if (normKw.includes(qw) || qw.includes(normKw)) {
          keywordHits++;
        }
      }
    }
    if (keywordHits > 0) {
      const denseBoost = hasDense && product.denseEmbedding ? denseCosineSimilarity(queryEmbedding!, product.denseEmbedding) * 1.2 : 0;
      results.push({
        product,
        score: 4 + keywordHits * 1.5 + cosineSimilarity(queryVector, product.tfidfVector) + denseBoost,
        matchType: 'keyword',
      });
      continue;
    }

    // Signal 5: Dense embedding semantic similarity (true semantic understanding)
    if (hasDense && product.denseEmbedding) {
      const denseScore = denseCosineSimilarity(queryEmbedding!, product.denseEmbedding);
      // Only use dense if it's meaningful — prevents noise from unrelated embeddings
      if (denseScore >= 0.5) {
        results.push({
          product,
          score: denseScore * 3, // scale up to be competitive
          matchType: 'semantic',
        });
        continue;
      }
    }

    // Signal 6: TF-IDF fallback (lowest priority, no dense available)
    const tfidfScore = cosineSimilarity(queryVector, product.tfidfVector);
    if (tfidfScore >= minScore) {
      results.push({
        product,
        score: tfidfScore,
        matchType: 'semantic',
      });
    }
  }

  // Sort by score descending
  results.sort((a, b) => b.score - a.score);

  return results.slice(0, topK);
}

/**
 * Get all product names in the catalog (for verification).
 * Returns a Set of normalized names for fast lookup.
 */
export async function getProductNames(): Promise<Set<string>> {
  const kb = await getKB();
  return new Set(kb.products.map(p => normalizePersian(p.name)));
}

/**
 * Get a concise context string of retrieved products for injection into LLM prompt.
 */
export function formatRetrievedContext(results: SearchResult[]): string {
  if (results.length === 0) return '';
  return results
    .map((r, i) => {
      const p = r.product;
      return `${i + 1}. **${p.name}** (دسته: ${p.categoryName} | ${p.price.toLocaleString()} تومان/${p.unit} | فصل: ${p.season} | امتیاز بازیابی: ${r.score.toFixed(2)}[${r.matchType}])\n   ${p.description}`;
    })
    .join('\n');
}

/**
 * Check if a product name appears in the retrieved set.
 * Returns { found: boolean, closestMatch?: string }
 */
export function verifyProductMention(
  mentionedName: string,
  retrievedProducts: KBProduct[]
): { found: boolean; closestMatch?: string; score: number } {
  if (!mentionedName) return { found: false, score: 0 };

  const normalized = normalizePersian(mentionedName);
  let bestMatch = '';
  let bestScore = 0;

  for (const product of retrievedProducts) {
    const normalizedName = normalizePersian(product.name);
    // Exact match
    if (normalizedName === normalized) {
      return { found: true, closestMatch: product.name, score: 1 };
    }
    // Contains check
    if (normalizedName.includes(normalized) || normalized.includes(normalizedName)) {
      const score = normalized.length / Math.max(normalizedName.length, normalized.length);
      if (score > bestScore) {
        bestScore = score;
        bestMatch = product.name;
      }
    }
    // Also check keywords
    for (const kw of product.keywords) {
      const normKw = normalizePersian(kw);
      if (normalized === normKw) {
        return { found: true, closestMatch: product.name, score: 0.9 };
      }
    }
  }

  return { found: bestScore > 0.6, closestMatch: bestMatch || undefined, score: bestScore };
}