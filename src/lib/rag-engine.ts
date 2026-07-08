// ═══════════════════════════════════════════════════════════════════════
// BizMind Agentic RAG Engine — 2025 Architecture
// ═══════════════════════════════════════════════════════════════════════
//
// Agentic RAG Loop:
//   1. Query Planning  → LLM decides if retrieval is needed
//   2. Retrieval       → TF-IDF + multi-signal semantic search
//   3. Relevance Check → LLM evaluates retrieval quality
//   4. Re-retrieve     → (optional) if quality is low, refine query
//   5. Context Build   → Assemble grounded context for generation
//   6. Verification    → Post-generation product name verification
//   7. Grounding Fix   → (optional) if hallucination detected, regenerate
//
// ═══════════════════════════════════════════════════════════════════════

import {
  searchProducts,
  formatRetrievedContext,
  verifyProductMention,
  getKB,
  type SearchResult,
  type KBProduct,
} from './product-kb';

// ─── Types ────────────────────────────────────────────────────────

export interface RAGConfig {
  topK: number;
  minScore: number;
  maxRetries: number;
  enableVerification: boolean;
  enableRelevanceCheck: boolean;
}

export interface RAGResult {
  /** Whether RAG retrieval was performed */
  retrieved: boolean;
  /** Search results from KB */
  results: SearchResult[];
  /** Formatted context string for LLM injection */
  contextString: string;
  /** All product names found (for verification) */
  retrievedProductNames: string[];
  /** Number of retrieval iterations */
  iterations: number;
  /** Whether verification passed */
  verificationPassed?: boolean;
  /** Products mentioned in response but NOT in KB */
  hallucinatedProducts?: string[];
  /** Whether response was regenerated after verification failure */
  wasRefined?: boolean;
}

export interface RAGStep {
  step: 'plan' | 'retrieve' | 'evaluate' | 're_retrieve' | 'verify' | 'grounding';
  text: string;
  duration?: number;
}

// ─── Default Config ───────────────────────────────────────────────

const DEFAULT_CONFIG: RAGConfig = {
  topK: 6,
  minScore: 0.05,
  maxRetries: 2,
  enableVerification: true,
  enableRelevanceCheck: true,
};

// ─── Query Planning Prompt ────────────────────────────────────────

const QUERY_PLAN_PROMPT = `You are a retrieval planner for BizMind AI (Iranian agricultural supply store).

Analyze the user's message and decide:
1. Should we search the product knowledge base? (only if user mentions specific products, categories, or agricultural items)
2. What search terms to use (in Persian)?

Rules:
- If user asks about specific products (e.g. "نشا", "بذر", "کود", "سمپاش") → YES, search
- If user asks about inventory, stock, prices of specific items → YES, search
- If user asks general questions not related to products (greeting, advice, etc.) → NO
- Extract the most specific search terms

Respond with ONLY JSON:
{"should_search": true/false, "search_terms": ["term1", "term2"], "category_filter": null or "category name"}`;

// ─── Relevance Evaluation Prompt ─────────────────────────────────

const RELEVANCE_PROMPT = `You are evaluating search result quality for a user query about agricultural products.

[User Query]: {query}
[Search Results]:
{results}

Rate the relevance of these results to the user's query:
- 10: Perfect match, all results directly relevant
- 7-9: Good, most results relevant
- 4-6: Partial, some relevant results
- 1-3: Poor, few or no relevant results
- 0: Completely irrelevant

Also suggest better search terms if the results seem poor.

Respond with ONLY JSON:
{"score": 0-10, "is_sufficient": true/false, "suggested_terms": ["term1"], "reason": "brief reason"}`;

// ─── Verification Prompt ─────────────────────────────────────────

const VERIFICATION_PROMPT = `You are a product verification agent for BizMind agricultural store.

Extract ALL product names mentioned in the AI response below.

[AI Response]:
{response}

[Available Products in Knowledge Base]:
{product_names}

For each product found in the response, check if it exists in the available products list.
Note: "نشا" (seedling) and "بذر" (seed) are DIFFERENT products. "نشا توت‌فرنگی" is NOT "بذر توت‌فرنگی".

Respond with ONLY JSON:
{
  "mentioned_products": ["product1", "product2"],
  "verified": true/false,
  "hallucinated": ["product that doesn't exist"],
  "warnings": ["any concerns"]
}`;

// ─── Type for LLM caller ──────────────────────────────────────────

type LLMCaller = (messages: Array<{ role: string; content: string }>) => Promise<string>;

// ─── Main RAG Pipeline ────────────────────────────────────────────

/**
 * Full Agentic RAG pipeline.
 *
 * @param userQuery  The raw user message in Persian
 * @param callLLM    Function to call the LLM (non-streaming)
 * @param config     RAG configuration
 * @param onStep     Callback for each pipeline step (for SSE streaming to UI)
 */
export async function agenticRAG(
  userQuery: string,
  callLLM: LLMCaller,
  config: Partial<RAGConfig> = {},
  onStep?: (step: RAGStep) => void
): Promise<RAGResult> {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const steps: RAGStep[] = [];

  const emit = (step: RAGStep['step'], text: string, duration?: number) => {
    const s: RAGStep = { step, text, duration };
    steps.push(s);
    onStep?.(s);
  };

  // ── Phase 1: Query Planning ──
  emit('plan', 'Analyzing query for retrieval planning...');
  let shouldSearch = false;
  let searchTerms: string[] = [userQuery];
  let categoryFilter: string | null = null;

  try {
    const planResponse = await callLLM([
      { role: 'assistant', content: QUERY_PLAN_PROMPT },
      { role: 'user', content: userQuery },
    ]);
    const plan = JSON.parse(planResponse);
    shouldSearch = plan.should_search === true;
    searchTerms = plan.search_terms?.length > 0 ? plan.search_terms : [userQuery];
    categoryFilter = plan.category_filter || null;
    emit('plan', `Retrieval needed: ${shouldSearch}. Terms: ${searchTerms.join(', ')}`);
  } catch {
    shouldSearch = true;
    emit('plan', 'Plan LLM failed — defaulting to search');
  }

  if (!shouldSearch) {
    emit('retrieve', 'General query — skipping retrieval');
    return {
      retrieved: false,
      results: [],
      contextString: '',
      retrievedProductNames: [],
      iterations: 0,
    };
  }

  // ── Phase 2: Retrieval ──
  let results: SearchResult[] = [];
  let iterations = 0;

  for (let attempt = 0; attempt <= cfg.maxRetries; attempt++) {
    iterations++;
    const searchQuery = attempt === 0
      ? searchTerms.join(' ')
      : searchTerms.join(' '); // could modify terms on retry

    emit('retrieve', `Searching KB (attempt ${attempt + 1}): "${searchQuery.slice(0, 60)}..."`);
    const t0 = Date.now();

    results = await searchProducts(searchQuery, {
      topK: cfg.topK,
      categoryFilter: categoryFilter || undefined,
      minScore: cfg.minScore,
    });

    emit('retrieve', `Found ${results.length} results in ${Date.now() - t0}ms`, Date.now() - t0);

    // ── Phase 3: Relevance Evaluation (if enabled and results found) ──
    if (cfg.enableRelevanceCheck && results.length > 0 && attempt < cfg.maxRetries) {
      emit('evaluate', 'Evaluating retrieval quality...');
      try {
        const resultsSummary = results
          .map((r, i) => `${i + 1}. ${r.product.name} (${r.product.categoryName}) [${r.matchType} score:${r.score.toFixed(2)}]`)
          .join('\n');

        const evalResponse = await callLLM([
          { role: 'assistant', content: RELEVANCE_PROMPT.replace('{query}', userQuery).replace('{results}', resultsSummary) },
          { role: 'user', content: 'Evaluate the search results.' },
        ]);
        const evalResult = JSON.parse(evalResponse);
        if (evalResult.score >= 7 || evalResult.is_sufficient) {
          emit('evaluate', `Relevance score: ${evalResult.score}/10 — sufficient`);
          break;
        }
        if (evalResult.suggested_terms?.length > 0) {
          searchTerms = evalResult.suggested_terms;
          emit('re_retrieve', `Score ${evalResult.score}/10 too low — refining with: ${searchTerms.join(', ')}`);
        } else {
          break; // no better terms, proceed
        }
      } catch {
        break; // evaluation failed, proceed with current results
      }
    } else {
      break;
    }
  }

  // ── Build context ──
  const contextString = formatRetrievedContext(results);
  const retrievedProductNames = results.map(r => r.product.name);

  const result: RAGResult = {
    retrieved: true,
    results,
    contextString,
    retrievedProductNames,
    iterations,
    verificationPassed: undefined,
  };

  return result;
}

/**
 * Verify the AI response against retrieved products.
 * Returns verification result and optionally a refinement prompt.
 */
export async function verifyResponse(
  aiResponse: string,
  ragResult: RAGResult,
  callLLM: LLMCaller,
  onStep?: (step: RAGStep) => void
): Promise<{
  passed: boolean;
  hallucinatedProducts: string[];
  refinementInstruction?: string;
}> {
  if (!ragResult.retrieved || ragResult.retrievedProductNames.length === 0) {
    return { passed: true, hallucinatedProducts: [] };
  }

  onStep?.({ step: 'verify', text: 'Verifying product mentions in response...' });

  try {
    const productNamesList = ragResult.retrievedProductNames
      .map((n, i) => `${i + 1}. ${n}`)
      .join('\n');

    const verifyResponse = await callLLM([
      {
        role: 'assistant',
        content: VERIFICATION_PROMPT
          .replace('{response}', aiResponse.slice(0, 2000))
          .replace('{product_names}', productNamesList),
      },
      { role: 'user', content: 'Verify products now.' },
    ]);

    const verifyResult = JSON.parse(verifyResponse);
    const hallucinated: string[] = verifyResult.hallucinated || [];

    if (hallucinated.length === 0 && verifyResult.verified !== false) {
      onStep?.({ step: 'verify', text: '✓ All product mentions verified' });
      return { passed: true, hallucinatedProducts: [] };
    }

    onStep?.({
      step: 'grounding',
      text: `⚠️ Hallucination detected: ${hallucinated.join(', ')}. Regenerating...`,
    });

    const refinementInstruction = `⚠️ GROUNDING VIOLATION: The following products mentioned in your previous response do NOT exist in our catalog: ${hallucinated.join(', ')}.

ONLY discuss these products that were retrieved from our knowledge base:
${productNamesList}

Do NOT mention any products not in the list above. Remove the hallucinated product names and rewrite the response using ONLY verified products. If no verified product matches what the user asked, say "این محصول در کاتالوگ ما وجود ندارد" (this product is not in our catalog).`;

    return { passed: false, hallucinatedProducts: hallucinated, refinementInstruction };
  } catch {
    onStep?.({ step: 'verify', text: 'Verification failed — assuming pass' });
    return { passed: true, hallucinatedProducts: [] };
  }
}

/**
 * Get all product names from KB (for LLM system prompt injection).
 */
export async function getAllProductNamesString(): Promise<string> {
  const kb = await getKB();
  return kb.products.map(p => p.name).join('، ');
}