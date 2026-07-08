'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import ReactMarkdown from 'react-markdown';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Send,
  Sparkles,
  Package,
  AlertTriangle,
  FileText,
  ChevronDown,
  Wrench,
  Brain,
  Database,
  Trash2,
  Loader2,
  Zap,
  TrendingUp,
  BarChart3,
  Shield,
  RotateCcw,
  Search,
  CheckCircle2,
  XCircle,
  Eye,
} from 'lucide-react';
import {
  useChatStore,
  type Message,
  type ThinkingStep,
  type ToolCall,
  type Reflection,
  type RetrievedProduct,
  type VerificationResult,
} from '@/store/chat-store';
import { toast } from 'sonner';

// ─── Suggested Prompts ──────────────────────────────────

const suggestedPrompts = [
  { label: 'پرفروش‌ترین‌ها', icon: Sparkles, query: 'محصولات پرفروش این ماه چه هستند؟', color: 'text-amber-400' },
  { label: 'موجودی انبار', icon: Package, query: 'وضعیت موجودی انبار را نشان بده', color: 'text-emerald-400' },
  { label: 'هشدارهای موجودی', icon: AlertTriangle, query: 'محصولاتی که زیر حد هشدار هستند رو بگو', color: 'text-red-400' },
  { label: 'خلاصه فروش', icon: FileText, query: 'خلاصه عملکرد فروش این ماه چیست؟', color: 'text-sky-400' },
  { label: 'روند درآمد', icon: TrendingUp, query: 'روند درآمد ۶ ماه اخیر چگونه بوده؟', color: 'text-violet-400' },
  { label: 'پیشنهاد سفارش', icon: BarChart3, query: 'چه محصولاتی رو باید سفارش بدم؟', color: 'text-orange-400' },
];

// ─── Step Icons & Colors (extended for RAG) ──────────────

function getStepIcon(step: string) {
  // RAG steps
  if (step.startsWith('rag_')) {
    if (step.includes('plan')) return Search;
    if (step.includes('retrieve')) return Database;
    if (step.includes('evaluat')) return Eye;
    if (step.includes('re_retrieve') || step.includes('skip')) return Search;
    if (step.includes('error')) return AlertTriangle;
    if (step.includes('react')) return RotateCcw;
    return Search;
  }
  if (step === 'verify' || step === 'grounding') return Shield;
  if (step.includes('react_observe') || step.includes('react_plan')) return Brain;
  switch (step) {
    case 'context': return Shield;
    case 'memory': return Database;
    case 'analyze': case 'generate': return Brain;
    case 'tool_call': case 'fetching': return Wrench;
    case 'tool_result': return Database;
    case 'reflect': return RotateCcw;
    case 'refine': return Brain;
    case 'error': return AlertTriangle;
    default: return Zap;
  }
}

function getStepColor(step: string) {
  // RAG steps — purple/violet family
  if (step.startsWith('rag_')) {
    if (step.includes('plan')) return 'text-violet-400';
    if (step.includes('retrieve')) return 'text-fuchsia-400';
    if (step.includes('evaluat')) return 'text-violet-300';
    if (step.includes('skip')) return 'text-muted-foreground/60';
    if (step.includes('error')) return 'text-red-400';
    return 'text-violet-400';
  }
  if (step === 'verify') return 'text-emerald-400';
  if (step === 'grounding') return 'text-red-400';
  if (step.includes('react_observe')) return 'text-amber-300';
  if (step.includes('react_plan')) return 'text-amber-400';
  switch (step) {
    case 'context': return 'text-violet-400';
    case 'memory': return 'text-emerald-400';
    case 'analyze': return 'text-sky-400';
    case 'tool_call': case 'fetching': return 'text-amber-400';
    case 'tool_result': return 'text-emerald-400';
    case 'generate': return 'text-violet-400';
    case 'reflect': return 'text-amber-300';
    case 'refine': return 'text-amber-400';
    case 'complete': return 'text-emerald-400';
    case 'error': return 'text-red-400';
    default: return 'text-muted-foreground';
  }
}

// ─── Thinking Chain ─────────────────────────────────────

function ThinkingChain({ steps }: { steps: ThinkingStep[] }) {
  if (!steps || steps.length === 0) return null;
  // Separate RAG steps from other steps for visual grouping
  const ragSteps = steps.filter(s => s.step.startsWith('rag_') || s.step === 'verify' || s.step === 'grounding');
  const otherSteps = steps.filter(s => !s.step.startsWith('rag_') && s.step !== 'verify' && s.step !== 'grounding');

  return (
    <Collapsible className="mb-3">
      <CollapsibleTrigger className="flex items-center gap-2 text-xs text-muted-foreground/80 hover:text-sky-400 transition-colors group w-full">
        <Brain className="w-3.5 h-3.5 text-sky-400/70" />
        <span>Agent Chain ({steps.length} steps)</span>
        {ragSteps.length > 0 && (
          <Badge variant="outline" className="text-[8px] px-1 py-0 h-3 border-violet-400/25 text-violet-400/70">
            RAG
          </Badge>
        )}
        <ChevronDown className="w-3 h-3 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 mr-5 space-y-1.5 border-r border-sky-400/20 pr-3">
        {steps.map((s, i) => {
          const Icon = getStepIcon(s.step);
          const color = getStepColor(s.step);
          return (
            <div key={i} className="flex items-start gap-2 text-[11px]">
              <Icon className={`w-3 h-3 mt-0.5 shrink-0 ${color}`} />
              <span className="text-muted-foreground/90">{s.text}</span>
            </div>
          );
        })}
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Tool Call Card ─────────────────────────────────────

function ToolCallCard({ toolCall }: { toolCall: ToolCall }) {
  return (
    <Collapsible className="mt-1.5">
      <CollapsibleTrigger className="w-full flex items-center gap-2 p-1.5 rounded-lg bg-sky-400/5 border border-sky-400/10 hover:border-sky-400/25 transition-all group">
        <div className="w-4 h-4 rounded bg-sky-400/10 flex items-center justify-center">
          <Database className="w-2.5 h-2.5 text-sky-400" />
        </div>
        <span className="text-[10px] text-foreground/70 font-medium flex-1 text-right">{toolCall.tool}</span>
        {toolCall.duration != null && (
          <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-3.5 border-sky-400/20 text-sky-400/70">
            {toolCall.duration}ms
          </Badge>
        )}
        <ChevronDown className="w-2.5 h-2.5 text-muted-foreground/50 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1">
        <div className="p-1.5 rounded-lg bg-[#0a0f1a] border border-sky-400/10 text-[10px] font-mono text-muted-foreground/70 max-h-28 overflow-y-auto leading-relaxed">
          {toolCall.result ? toolCall.result.slice(0, 400) : '—'}
          {toolCall.result && toolCall.result.length > 400 && '...'}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── RAG Retrieved Products Card ────────────────────────

function RetrievedProductsCard({ products, isLive }: { products: RetrievedProduct[]; isLive?: boolean }) {
  if (!products || products.length === 0) return null;

  const matchTypeColor: Record<string, string> = {
    exact_name: 'text-emerald-400',
    name_partial: 'text-sky-400',
    category: 'text-amber-400',
    keyword: 'text-violet-400',
    semantic: 'text-muted-foreground',
  };

  return (
    <Collapsible className="mt-2">
      <CollapsibleTrigger className="w-full flex items-center gap-2 p-2 rounded-lg bg-violet-400/5 border border-violet-400/15 hover:border-violet-400/30 transition-all group">
        <Search className="w-3.5 h-3.5 text-violet-400" />
        <span className="text-[10px] text-violet-300/90 font-medium flex-1 text-right">
          RAG: {products.length} محصول بازیابی شد
        </span>
        {isLive && (
          <span className="w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" />
        )}
        <ChevronDown className="w-2.5 h-2.5 text-muted-foreground/50 transition-transform duration-200 group-data-[state=open]:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1.5">
        <div className="space-y-1">
          {products.map((p, i) => (
            <div key={i} className="flex items-center justify-between p-1.5 rounded-lg bg-[#0a0f1a]/80 border border-violet-400/8">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-[9px] text-muted-foreground/50 w-4">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <span className="text-[10px] text-foreground/80 font-medium block truncate">{p.name}</span>
                  <span className="text-[9px] text-muted-foreground/50">{p.category} · {p.price.toLocaleString()} ت/{p.unit}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={`text-[8px] font-medium ${matchTypeColor[p.matchType] || 'text-muted-foreground'}`}>
                  {p.matchType}
                </span>
                <Badge variant="outline" className="text-[8px] px-1 py-0 h-3 border-violet-400/15 text-violet-400/60">
                  {p.score.toFixed(1)}
                </Badge>
              </div>
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

// ─── Verification Badge ─────────────────────────────────

function VerificationBadge({ verification }: { verification: VerificationResult | undefined }) {
  if (!verification) return null;

  if (verification.passed) {
    return (
      <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-emerald-400/8 border border-emerald-400/15">
        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
        <span className="text-[9px] text-emerald-400/90">Grounding Verified</span>
      </div>
    );
  }

  return (
    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-red-400/8 border border-red-400/15">
      <XCircle className="w-3 h-3 text-red-400" />
      <span className="text-[9px] text-red-400/90">
        Grounding Fixed
        {verification.hallucinatedProducts && verification.hallucinatedProducts.length > 0 && (
          <span className="text-red-400/60 mr-1">({verification.hallucinatedProducts.join(', ')})</span>
        )}
      </span>
      {verification.wasGrounded && (
        <Badge variant="outline" className="text-[8px] px-1 py-0 h-3 border-amber-400/25 text-amber-400 ml-1">
          auto-fixed
        </Badge>
      )}
    </div>
  );
}

// ─── Reflection Badge ───────────────────────────────────

function ReflectionBadge({ reflection }: { reflection: Reflection | undefined }) {
  if (!reflection) return null;
  const color = reflection.score >= 80 ? 'text-emerald-400' : reflection.score >= 65 ? 'text-amber-400' : 'text-red-400';
  const bgColor = reflection.score >= 80 ? 'bg-emerald-400/10 border-emerald-400/20' : reflection.score >= 65 ? 'bg-amber-400/10 border-amber-400/20' : 'bg-red-400/10 border-red-400/20';

  return (
    <div className={`mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border ${bgColor}`}>
      {reflection.improved ? (
        <RotateCcw className={`w-3 h-3 ${color}`} />
      ) : (
        <Shield className={`w-3 h-3 ${color}`} />
      )}
      <span className={`text-[10px] font-medium ${color}`}>
        Quality: {reflection.score}/100
      </span>
      {reflection.scores && (
        <span className="text-[8px] text-muted-foreground/50 mr-1 hidden sm:inline">
          A:{reflection.scores.accuracy} R:{reflection.scores.relevance} G:{reflection.scores.grounding}
        </span>
      )}
      {reflection.improved && (
        <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5 border-amber-400/30 text-amber-400 ml-1">
          refined
        </Badge>
      )}
    </div>
  );
}

// ─── Message Bubble ─────────────────────────────────────

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === 'user';

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} mb-4 animate-slide-up`}>
      <div
        className={`max-w-[88%] md:max-w-[75%] rounded-2xl ${
          isUser
            ? 'bg-sky-400/12 border border-sky-400/15 px-4 py-3'
            : 'bg-[#111827] border border-[#1f2937] px-4 py-3'
        }`}
      >
        {!isUser && message.thinkingSteps && message.thinkingSteps.length > 0 && (
          <ThinkingChain steps={message.thinkingSteps} />
        )}

        {/* RAG retrieved products */}
        {!isUser && message.retrievedProducts && message.retrievedProducts.length > 0 && (
          <RetrievedProductsCard products={message.retrievedProducts} />
        )}

        {isUser ? (
          <p className="text-sm leading-7 whitespace-pre-wrap">{message.content}</p>
        ) : message.isError ? (
          <div className="text-sm leading-7 whitespace-pre-wrap text-red-400/90">{message.content}</div>
        ) : (
          <div className="prose prose-sm prose-invert max-w-none prose-p:leading-7 prose-headings:text-foreground prose-strong:text-foreground prose-li:marker:text-sky-400 prose-code:text-sky-300 prose-code:before:content-none prose-code:after:content-none">
            <ReactMarkdown>{message.content}</ReactMarkdown>
          </div>
        )}

        {!isUser && message.toolCalls && message.toolCalls.length > 0 && (
          <div className="space-y-1">{message.toolCalls.map((tc, i) => <ToolCallCard key={i} toolCall={tc} />)}</div>
        )}

        {/* Verification + Reflection badges */}
        {!isUser && (
          <div className="flex flex-wrap items-center gap-1.5 mt-1">
            <VerificationBadge verification={message.verification || undefined} />
            <ReflectionBadge reflection={message.reflection} />
            {message.responseTimeMs && (
              <span className="text-[10px] text-muted-foreground/30">
                {(message.responseTimeMs / 1000).toFixed(1)}ثانیه
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Live Streaming Bubble (shown while processing) ─────

function StreamingBubble({
  content,
  steps,
  toolCalls,
  reflection,
  retrievedProducts,
  verification,
  elapsedSec = 0,
}: {
  content: string;
  steps: ThinkingStep[];
  toolCalls: ToolCall[];
  reflection: Reflection | undefined;
  retrievedProducts: RetrievedProduct[];
  verification: VerificationResult | undefined;
  elapsedSec?: number;
}) {
  return (
    <div className="flex justify-start mb-4">
      <div className="max-w-[88%] md:max-w-[75%] bg-[#111827] border border-[#1f2937] rounded-2xl px-4 py-3">
        {/* Live thinking steps */}
        {steps.length > 0 && <ThinkingChain steps={steps} />}

        {/* Live RAG retrieved products */}
        {retrievedProducts.length > 0 && (
          <RetrievedProductsCard products={retrievedProducts} isLive />
        )}

        {/* Live tool calls */}
        {toolCalls.length > 0 && (
          <div className="space-y-1">{toolCalls.map((tc, i) => <ToolCallCard key={i} toolCall={tc} />)}</div>
        )}

        {/* Streaming content */}
        {content && (
          <div className="prose prose-sm prose-invert max-w-none prose-p:leading-7 prose-headings:text-foreground prose-strong:text-foreground prose-li:marker:text-sky-400">
            <ReactMarkdown>{content}</ReactMarkdown>
          </div>
        )}

        {/* Typing indicator (when no content yet) */}
        {!content && (
          <div className="flex items-center gap-2 py-1">
            <Loader2 className="w-3.5 h-3.5 text-sky-400 animate-spin" />
            <div className="flex gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400/60 animate-bounce" style={{ animationDelay: '0ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400/60 animate-bounce" style={{ animationDelay: '150ms' }} />
              <span className="w-1.5 h-1.5 rounded-full bg-sky-400/60 animate-bounce" style={{ animationDelay: '300ms' }} />
            </div>
            {elapsedSec > 0 && (
              <span className="text-[10px] text-muted-foreground/40 mr-1">{elapsedSec}ث</span>
            )}
          </div>
        )}

        {/* Live verification + reflection */}
        <div className="flex flex-wrap items-center gap-1.5">
          {verification && <VerificationBadge verification={verification} />}
          <ReflectionBadge reflection={reflection} />
        </div>
      </div>
    </div>
  );
}

// ─── Main Chat Panel ────────────────────────────────────

export function ChatPanel() {
  const [input, setInput] = useState('');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const {
    messages,
    isProcessing,
    streamingContent,
    streamingSteps,
    streamingToolCalls,
    streamingReflection,
    streamingRetrievedProducts,
    streamingVerification,
    addMessage,
    setProcessing,
    appendStreamContent,
    addStreamStep,
    addStreamToolCall,
    setStreamReflection,
    setStreamRetrievedProducts,
    setStreamVerification,
    clearStreamState,
    replaceStreamContent,
    clearMessages,
  } = useChatStore();

  // Elapsed timer
  useEffect(() => {
    if (!isProcessing) { setElapsedSec(0); return; }
    const timer = setInterval(() => setElapsedSec(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [isProcessing]);

  // Auto-scroll
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent, streamingSteps, streamingToolCalls, streamingRetrievedProducts]);

  // ── SSE Stream Reader ──
  const sendMessage = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || isProcessing) return;

      const userMsg: Message = {
        id: crypto.randomUUID(),
        role: 'user',
        content,
        timestamp: Date.now(),
      };
      addMessage(userMsg);
      setInput('');
      setProcessing(true);
      clearStreamState();
      const startTime = Date.now();
      let finalized = false;
      let verification: VerificationResult | undefined;

      try {
        const allMessages = [...useChatStore.getState().messages, userMsg]
          .slice(-30)
          .map((m) => ({ role: m.role, content: m.content }));

        abortRef.current = new AbortController();

        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: allMessages }),
          signal: abortRef.current.signal,
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          // Support both our custom {error:...} and FastAPI's {detail:[...]} formats
          const errMsg = errBody.error
            || (Array.isArray(errBody.detail) ? errBody.detail.map((d: {msg: string}) => d.msg).join(', ') : null)
            || (typeof errBody.detail === 'string' ? errBody.detail : null)
            || `HTTP ${res.status}`;
          throw new Error(errMsg);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error('No response body');

        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = '';
        let finalContent = '';
        let retrievedProducts: RetrievedProduct[] = [];
        let hasReceivedAnyEvent = false;

        // Timeout: if no response within 30s, abort and show error
        const timeoutId = setTimeout(() => {
          if (!finalized) {
            abortRef.current?.abort();
          }
        }, 30000);

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            hasReceivedAnyEvent = true;

            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
              if (line.startsWith('event: ')) {
                currentEvent = line.slice(7).trim();
              } else if (line.startsWith('data: ') && currentEvent) {
                const dataStr = line.slice(6);
                let data: unknown;
                try {
                  data = JSON.parse(dataStr);
                } catch {
                  continue;
                }

                switch (currentEvent) {
                  case 'error': {
                    const errMsg = typeof data === 'string' ? data : (data as { content?: string }).content || (data as { message?: string }).message || 'خطای ناشناخته';
                    addMessage({
                      id: crypto.randomUUID(),
                      role: 'assistant',
                      content: `⚠️ ${errMsg}`,
                      timestamp: Date.now(),
                      thinkingSteps: [...useChatStore.getState().streamingSteps],
                      isError: true,
                      responseTimeMs: Date.now() - startTime,
                    });
                    finalContent = '';
                    finalized = true;
                    setProcessing(false);
                    clearStreamState();
                    break;
                  }

                  case 'thinking':
                    addStreamStep(data as ThinkingStep);
                    break;

                  case 'retrieval':
                    retrievedProducts = (data as { products: RetrievedProduct[] }).products;
                    setStreamRetrievedProducts(retrievedProducts);
                    break;

                  case 'tool_call':
                    addStreamToolCall(data as ToolCall);
                    break;

                  case 'content': {
                    const text = typeof data === 'string' ? data : (data as { content?: string }).content || '';
                    appendStreamContent(text);
                    finalContent += text;
                    break;
                  }

                  case 'grounded':
                    replaceStreamContent((data as { content: string }).content);
                    finalContent = (data as { content: string }).content;
                    verification = {
                      passed: false,
                      hallucinatedProducts: (data as { hallucinatedProducts: string[] }).hallucinatedProducts,
                      wasGrounded: true,
                    };
                    setStreamVerification(verification);
                    break;

                  case 'verification_passed':
                    verification = { passed: true };
                    setStreamVerification(verification);
                    break;

                  case 'refined':
                    replaceStreamContent((data as { content: string }).content);
                    finalContent = (data as { content: string }).content;
                    break;

                  case 'reflection':
                    setStreamReflection(data as Reflection);
                    break;

                  case 'done': {
                    if (finalized) {
                      // Already finalized by error handler — just stop processing
                      setProcessing(false);
                      clearStreamState();
                      break;
                    }
                    const responseTimeMs = (data as { responseTimeMs?: number }).responseTimeMs || (Date.now() - startTime);
                    if (finalContent) {
                      addMessage({
                        id: crypto.randomUUID(),
                        role: 'assistant',
                        content: finalContent,
                        timestamp: Date.now(),
                        responseTimeMs,
                        toolCalls: [...useChatStore.getState().streamingToolCalls],
                        thinkingSteps: [...useChatStore.getState().streamingSteps],
                        reflection: useChatStore.getState().streamingReflection,
                        retrievedProducts: retrievedProducts.length > 0 ? retrievedProducts : undefined,
                        verification: verification || undefined,
                      });
                    } else {
                      // Stream finished with 'done' but no content — report error
                      addMessage({
                        id: crypto.randomUUID(),
                        role: 'assistant',
                        content: '⚠️ پاسخی از سمت سرور دریافت نشد. لطفاً دوباره تلاش کنید.',
                        timestamp: Date.now(),
                        isError: true,
                        responseTimeMs,
                        thinkingSteps: [...useChatStore.getState().streamingSteps],
                      });
                    }
                    setProcessing(false);
                    finalized = true;
                    break;
                  }
                }
              }
            }
          }

          // If not finalized via 'done' event
          if (!finalized) {
            if (finalContent) {
              addMessage({
                id: crypto.randomUUID(),
                role: 'assistant',
                content: finalContent,
                timestamp: Date.now(),
                responseTimeMs: Date.now() - startTime,
                toolCalls: [...useChatStore.getState().streamingToolCalls],
                thinkingSteps: [...useChatStore.getState().streamingSteps],
                reflection: useChatStore.getState().streamingReflection,
                retrievedProducts: retrievedProducts.length > 0 ? retrievedProducts : undefined,
                verification: verification || undefined,
              });
            } else if (!hasReceivedAnyEvent) {
              // No events at all — connection or backend issue
              addMessage({
                id: crypto.randomUUID(),
                role: 'assistant',
                content: '⚠️ خطا در ارتباط با سرور هوش مصنوعی. مطمئن شوید سرور بک‌اند در حال اجراست.',
                timestamp: Date.now(),
                isError: true,
                responseTimeMs: Date.now() - startTime,
              });
            } else {
              // Events received but no content and no done
              addMessage({
                id: crypto.randomUUID(),
                role: 'assistant',
                content: '⚠️ پاسخ ناقص دریافت شد. لطفاً دوباره تلاش کنید.',
                timestamp: Date.now(),
                isError: true,
                responseTimeMs: Date.now() - startTime,
                thinkingSteps: [...useChatStore.getState().streamingSteps],
              });
            }
          }
        } finally {
          clearTimeout(timeoutId);
        }
      } catch (error: unknown) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          // Check if it was our timeout abort
          if (!finalized) {
            addMessage({
              id: crypto.randomUUID(),
              role: 'assistant',
              content: '⚠️ زمان پاسخگویی به پایان رسید. سرور پاسخی ارسال نکرد. لطفاً دوباره تلاش کنید.',
              timestamp: Date.now(),
              isError: true,
              responseTimeMs: Date.now() - startTime,
              thinkingSteps: [...useChatStore.getState().streamingSteps],
            });
          }
          return;
        }
        const errMsg = error instanceof Error ? error.message : 'Unknown error';

        addMessage({
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `⚠️ خطا در ارتباط با سرور: ${errMsg}`,
          timestamp: Date.now(),
          isError: true,
          responseTimeMs: Date.now() - startTime,
        });
      } finally {
        setProcessing(false);
        clearStreamState();
        abortRef.current = null;
      }
    },
    [isProcessing, addMessage, setProcessing, clearStreamState, appendStreamContent, addStreamStep, addStreamToolCall, setStreamReflection, setStreamRetrievedProducts, setStreamVerification, replaceStreamContent],
  );

  const handleSend = () => sendMessage(input);
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const isEmpty = messages.length === 0 && !isProcessing;

  return (
    <div className="flex flex-col h-[calc(100vh-3rem)]">
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-4 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-400/20 to-violet-400/20 border border-sky-400/20 flex items-center justify-center">
            <Zap className="w-4.5 h-4.5 text-sky-400" />
          </div>
          <div>
            <h2 className="text-sm font-bold tracking-tight">BizMind AI</h2>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[10px] text-muted-foreground">آماده پاسخگویی</span>
            </div>
          </div>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => { clearMessages(); toast.success('Chat cleared'); }} className="text-xs text-muted-foreground hover:text-red-400 h-8 px-2">
            <Trash2 className="w-3.5 h-3.5 ml-1" />
            پاک کردن
          </Button>
        )}
      </div>

      {/* ── Suggested Prompts ── */}
      <div className="flex flex-wrap gap-2 mb-4 shrink-0">
        {suggestedPrompts.map((s) => {
          const Icon = s.icon;
          return (
            <Button key={s.label} variant="outline" size="sm" disabled={isProcessing} onClick={() => sendMessage(s.query)}
              className="text-[11px] gap-1.5 bg-[#111827] border-[#1f2937] hover:border-sky-400/30 hover:text-sky-400 hover:bg-sky-400/5 h-8 px-3 transition-all">
              <Icon className={`w-3 h-3 ${s.color}`} />
              {s.label}
            </Button>
          );
        })}
      </div>

      {/* ── Messages ── */}
      <div className="flex-1 overflow-y-auto px-1 min-h-0">
        {isEmpty ? (
          <div className="flex flex-col items-center justify-center h-full text-center space-y-6 py-12">
            <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-sky-400/10 to-violet-400/10 border border-sky-400/10 flex items-center justify-center">
              <Zap className="w-10 h-10 text-sky-400/80" />
            </div>
            <div className="space-y-3 max-w-md">
              <h3 className="text-xl font-bold">سلام! من BizMind هستم 👋</h3>
              <p className="text-sm text-muted-foreground leading-7">
                دستیار هوشمند فروشگاه کشاورزی با سیستم RAG. هر سوال درباره محصولات، فروش و موجودی دارید بپرسید.
              </p>
            </div>
            <div className="space-y-2 w-full max-w-sm">
              {[
                'نشا توت‌فرنگی دارید؟',
                'بذرهای موجود رو نشون بده',
                'وضعیت موجودی انبار چگونه است؟',
              ].map((q, i) => (
                <Button key={i} variant="ghost"
                  className="w-full text-xs text-muted-foreground/80 justify-start hover:text-sky-400 hover:bg-sky-400/5 h-9 rounded-xl"
                  onClick={() => sendMessage(q)}>
                  <span className="text-sky-400/50 ml-2">«</span>
                  {q}
                </Button>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-2">
            {messages.map((msg) => (
              <MessageBubble key={msg.id} message={msg} />
            ))}
            {isProcessing && (
              <StreamingBubble
                content={streamingContent}
                steps={streamingSteps}
                toolCalls={streamingToolCalls}
                reflection={streamingReflection}
                retrievedProducts={streamingRetrievedProducts}
                verification={streamingVerification}
                elapsedSec={elapsedSec}
              />
            )}
            <div ref={messagesEndRef} />
          </div>
        )}
      </div>

      {/* ── Input ── */}
      <div className="mt-4 shrink-0">
        <div className="flex gap-2 items-end">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="سوال خود را بنویسید..."
            disabled={isProcessing}
            className="min-h-[46px] max-h-36 resize-none bg-[#111827] border-[#1f2937] text-sm placeholder:text-muted-foreground/40 rounded-xl pr-4 py-3 focus:border-sky-400/40 focus:ring-sky-400/20 transition-all disabled:opacity-50"
            rows={1}
          />
          <Button
            onClick={handleSend}
            disabled={!input.trim() || isProcessing}
            className="h-[46px] w-[46px] rounded-xl bg-sky-400 hover:bg-sky-400/90 text-[#0a0f1a] shrink-0 disabled:opacity-30 transition-all shadow-lg shadow-sky-400/20"
            size="icon">
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground/30 mt-2 text-center">
          BizMind AI
        </p>
      </div>
    </div>
  );
}