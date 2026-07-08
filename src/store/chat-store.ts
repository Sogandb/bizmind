import { create } from 'zustand';

// ═══════════════════════════════════════════════════════
// BizMind Chat Store v3 — Agentic RAG + Verification
// ═══════════════════════════════════════════════════════

export interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
  result?: string;
  duration?: number;
}

export interface ThinkingStep {
  step: string;
  text: string;
}

export interface Reflection {
  score: number;
  improved: boolean;
  scores?: Record<string, number>;
  weaknesses?: string;
}

export interface RetrievedProduct {
  name: string;
  category: string;
  score: number;
  matchType: string;
  price: number;
  unit: string;
}

export interface VerificationResult {
  passed: boolean;
  hallucinatedProducts?: string[];
  wasGrounded?: boolean;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  responseTimeMs?: number;
  toolCalls?: ToolCall[];
  thinkingSteps?: ThinkingStep[];
  reflection?: Reflection;
  retrievedProducts?: RetrievedProduct[];
  verification?: VerificationResult;
  isError?: boolean;
}

interface ChatState {
  messages: Message[];
  isProcessing: boolean;

  // Live streaming state
  streamingContent: string;
  streamingSteps: ThinkingStep[];
  streamingToolCalls: ToolCall[];
  streamingReflection: Reflection | undefined;
  streamingRetrievedProducts: RetrievedProduct[];
  streamingVerification: VerificationResult | undefined;

  addMessage: (message: Message) => void;
  setProcessing: (processing: boolean) => void;

  appendStreamContent: (chunk: string) => void;
  addStreamStep: (step: ThinkingStep) => void;
  addStreamToolCall: (tc: ToolCall) => void;
  setStreamReflection: (r: Reflection | undefined) => void;
  setStreamRetrievedProducts: (products: RetrievedProduct[]) => void;
  setStreamVerification: (v: VerificationResult | undefined) => void;
  clearStreamState: () => void;
  replaceStreamContent: (content: string) => void;

  clearMessages: () => void;
}

export const useChatStore = create<ChatState>((set) => ({
  messages: [],
  isProcessing: false,
  streamingContent: '',
  streamingSteps: [],
  streamingToolCalls: [],
  streamingReflection: undefined,
  streamingRetrievedProducts: [],
  streamingVerification: undefined,

  addMessage: (message) =>
    set((state) => ({ messages: [...state.messages, message] })),

  setProcessing: (processing) => set({ isProcessing: processing }),

  appendStreamContent: (chunk) =>
    set((state) => ({ streamingContent: state.streamingContent + chunk })),

  addStreamStep: (step) =>
    set((state) => ({ streamingSteps: [...state.streamingSteps, step] })),

  addStreamToolCall: (tc) =>
    set((state) => ({
      streamingToolCalls: [...state.streamingToolCalls, tc],
    })),

  setStreamReflection: (r) => set({ streamingReflection: r }),

  setStreamRetrievedProducts: (products) =>
    set({ streamingRetrievedProducts: products }),

  setStreamVerification: (v) => set({ streamingVerification: v }),

  clearStreamState: () =>
    set({
      streamingContent: '',
      streamingSteps: [],
      streamingToolCalls: [],
      streamingReflection: undefined,
      streamingRetrievedProducts: [],
      streamingVerification: undefined,
    }),

  replaceStreamContent: (content) => set({ streamingContent: content }),

  clearMessages: () =>
    set({
      messages: [],
      streamingContent: '',
      streamingSteps: [],
      streamingToolCalls: [],
      streamingReflection: undefined,
      streamingRetrievedProducts: [],
      streamingVerification: undefined,
    }),
}));