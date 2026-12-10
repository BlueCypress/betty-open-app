/**
 * Wire types for the Betty Cloud Public API v1 (`/betty/v1/*`) and legacy Betty Bot
 * (`betty-api.tasio.co`).
 */

export type BettyApiVersion = 'v1' | 'legacy';

export type BettyErrorCode =
    | 'invalid_config'
    | 'invalid_request'
    | 'unauthorized'
    | 'forbidden'
    | 'not_found'
    | 'rate_limited'
    | 'agent_failed'
    | 'upstream_timeout'
    | 'internal_error'
    | 'unsupported_in_legacy'
    | 'cancelled'
    | 'network_error';

export interface BettyClientConfig {
    /**
     * Betty API root URL.
     * - For Betty Cloud v1: `https://<host>/betty/v1` (required, no default).
     * - For legacy Betty Bot: `https://betty-api.tasio.co` (auto-detected if `apiVersion` omitted).
     */
    baseUrl: string;

    /** Tenant-scoped Betty API key. */
    apiKey: string;

    /** Explicit wire protocol selection; inferred from `baseUrl` when omitted. */
    apiVersion?: BettyApiVersion;

    /** Request timeout in milliseconds (default 120_000 for chat, 60_000 for search/summarize). */
    timeoutMs?: number;

    /** Optional custom `fetch` implementation for testing or custom runtimes. */
    fetchImpl?: typeof fetch;
}

/** Advisory, non-authorizing situational context passed to Betty Cloud. */
export interface BettyRequestContext {
    pageUrl?: string;
    text?: string;
}

/** Citation returned alongside a Betty response or search hit. */
export interface BettyReference {
    title: string;
    url?: string;
    contentItemId?: string;
    type?: string;
}

export interface BettySendMessageOptions {
    /** The question or message to send to Betty (required, non-empty). */
    message: string;

    /** Existing Betty Cloud conversation ID to continue (v1 only). */
    conversationId?: string;

    /** Unverified caller attribution ID recorded in Betty Cloud Insights (v1 only). */
    endUserId?: string;

    /** Advisory non-authorizing context (v1 only). */
    context?: BettyRequestContext;

    /** When true (or when `onProgress`/`onDelta` is supplied), requests SSE streaming on v1. */
    stream?: boolean;

    /** Callback for SSE `progress` events (v1 streaming only). */
    onProgress?: (event: BettyProgressEvent) => void;

    /** Callback for SSE `delta` text chunks (v1 streaming only). */
    onDelta?: (delta: string) => void;

    /** Optional AbortSignal to cancel the underlying HTTP request. */
    signal?: AbortSignal;

    /** Optional per-request timeout override in milliseconds. */
    timeoutMs?: number;
}

export interface BettyProgressEvent {
    message: string;
    stage?: string;
}

export interface BettyChatResponse {
    conversationId?: string;
    messageId?: string;
    response: string;
    references: BettyReference[];
    requestId?: string;
}

export interface BettySearchRequest {
    query: string;
    limit?: number;
    signal?: AbortSignal;
    timeoutMs?: number;
}

export interface BettySearchResult extends BettyReference {
    contentItemId: string;
    snippet?: string;
}

export interface BettySearchResponse {
    query: string;
    results: BettySearchResult[];
    requestId?: string;
}

export interface BettySummarizeRequest {
    query: string;
    contentItemIds: string[];
    signal?: AbortSignal;
    timeoutMs?: number;
}

export interface BettySummary {
    contentItemId: string;
    title: string;
    url?: string;
    summary: string;
}

export interface BettySummarizeResponse {
    query: string;
    summaries: BettySummary[];
    requestId?: string;
}

export type BettySSEEvent =
    | { type: 'progress'; message: string; stage?: string }
    | { type: 'delta'; text?: string; delta?: string; content?: string }
    | { type: 'complete'; data?: BettyChatResponse } & Partial<BettyChatResponse>
    | { type: 'error'; error?: { code?: string; message?: string; retryable?: boolean; requestId?: string }; message?: string }
    | { type: string; [key: string]: unknown };

/** Structured error thrown by {@link BettyClient} on HTTP, transport, or protocol failures. */
export class BettyApiError extends Error {
    public readonly code: BettyErrorCode;
    public readonly status?: number;
    public readonly retryable: boolean;
    public readonly requestId?: string;

    constructor(
        code: BettyErrorCode,
        message: string,
        options?: { status?: number; retryable?: boolean; requestId?: string; cause?: unknown },
    ) {
        super(message, options?.cause !== undefined ? { cause: options.cause } : undefined);
        this.name = 'BettyApiError';
        this.code = code;
        this.status = options?.status;
        this.retryable = options?.retryable ?? false;
        this.requestId = options?.requestId;
    }
}
