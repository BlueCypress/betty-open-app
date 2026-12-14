import { consumeBettySSEStream } from './sse.js';
import {
    BettyApiError,
    type BettyApiVersion,
    type BettyChatResponse,
    type BettyClientConfig,
    type BettyErrorCode,
    type BettyReference,
    type BettySearchRequest,
    type BettySearchResponse,
    type BettySendMessageOptions,
    type BettySummarizeRequest,
    type BettySummarizeResponse,
} from './types.js';
import { detectBettyApiVersion, joinBettyEndpoint } from './url.js';

/** Default chat timeout (ms): Betty Cloud runs multi-step corpus retrieval before answering. */
const DEFAULT_CHAT_TIMEOUT_MS = 120_000;
/** Default search/summarize timeout (ms): matches Betty Public API SearchTimeoutMs ceiling. */
const DEFAULT_SEARCH_TIMEOUT_MS = 60_000;
/** Default legacy JWT lifetime when the legacy `/settings` endpoint omits an expiry claim (50 min). */
const DEFAULT_LEGACY_JWT_TTL_MS = 50 * 60 * 1000;
/** Refresh legacy JWT this many ms before expiry to avoid mid-request 401s. */
const LEGACY_JWT_REFRESH_BUFFER_MS = 60_000;

interface LegacySettingsResponse {
    token?: string;
    jwt?: string;
    expiresIn?: number;
}

interface LegacyChatResponse {
    response?: string;
    references?: Array<{ title?: string; link?: string; url?: string; type?: string }>;
}

interface BettyErrorEnvelope {
    error?: {
        code?: string;
        message?: string;
        retryable?: boolean;
        requestId?: string;
    };
    message?: string;
}

/**
 * Standalone HTTP/SSE client for Betty Cloud Public API v1 (`/betty/v1/*`)
 * with automatic or explicit fallback to legacy Betty Bot (`betty-api.tasio.co`).
 *
 * Deliberately requires an explicit `baseUrl` with no default so a misconfigured
 * deployment can never accidentally query another organization's tenant.
 */
export class BettyClient {
    public readonly baseUrl: string;
    public readonly apiVersion: BettyApiVersion;
    private readonly apiKey: string;
    private readonly defaultTimeoutMs?: number;
    private readonly fetchImpl: typeof fetch;
    private legacyJwt: { token: string; expiresAtMs: number } | null = null;

    constructor(config: BettyClientConfig) {
        const trimmedUrl = (config.baseUrl ?? '').trim();
        const trimmedKey = (config.apiKey ?? '').trim();
        if (!trimmedUrl) {
            throw new BettyApiError(
                'invalid_config',
                'Betty baseUrl is required (e.g. https://<host>/betty/v1). No default is supplied to prevent cross-tenant misconfiguration.',
            );
        }
        try {
            const parsed = new URL(trimmedUrl);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
                throw new Error('Unsupported protocol');
            }
        } catch (cause) {
            throw new BettyApiError(
                'invalid_config',
                `Betty baseUrl must be a valid http(s) URL; received "${trimmedUrl}".`,
                { cause },
            );
        }
        if (!trimmedKey) {
            throw new BettyApiError('invalid_config', 'Betty apiKey is required.');
        }

        this.baseUrl = trimmedUrl;
        this.apiKey = trimmedKey;
        this.apiVersion = detectBettyApiVersion(trimmedUrl, config.apiVersion);
        this.defaultTimeoutMs = config.timeoutMs;
        this.fetchImpl = config.fetchImpl ?? fetch;
    }

    /** Sends a question/message to Betty (Betty Cloud v1 JSON/SSE or legacy Betty Bot). */
    public async sendMessage(options: BettySendMessageOptions): Promise<BettyChatResponse> {
        const message = (options.message ?? '').trim();
        if (!message) {
            throw new BettyApiError('invalid_request', 'Message must be a non-empty string.');
        }
        if (this.apiVersion === 'legacy') {
            return this.sendLegacyMessage(message, options);
        }
        const shouldStream = options.stream === true || Boolean(options.onProgress) || Boolean(options.onDelta);
        if (shouldStream) {
            return this.sendV1StreamingMessage(message, options);
        }
        return this.sendV1SyncMessage(message, options);
    }

    /** Searches Betty Cloud's indexed corpus without composing a prose answer (`POST /betty/v1/search`). */
    public async search(request: BettySearchRequest): Promise<BettySearchResponse> {
        if (this.apiVersion === 'legacy') {
            throw new BettyApiError(
                'unsupported_in_legacy',
                'Betty Search (/search) requires Betty Cloud Public API v1 and is not available on legacy betty-api.tasio.co.',
            );
        }
        const query = (request.query ?? '').trim();
        if (query.length < 2 || query.length > 500) {
            throw new BettyApiError('invalid_request', 'Search query must be between 2 and 500 characters.');
        }
        const body: { query: string; limit?: number } = { query };
        if (request.limit !== undefined) {
            body.limit = Math.max(1, Math.min(25, Math.floor(request.limit)));
        }
        const res = await this.fetchWithTimeout(
            joinBettyEndpoint(this.baseUrl, 'search'),
            {
                method: 'POST',
                headers: this.v1Headers('application/json'),
                body: JSON.stringify(body),
            },
            request.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS,
            request.signal,
        );
        const data = await this.parseJsonResponse<BettySearchResponse>(res);
        return {
            query: data.query ?? query,
            results: Array.isArray(data.results) ? data.results : [],
            requestId: data.requestId ?? res.headers.get('x-betty-request-id') ?? undefined,
        };
    }

    /** Summarizes 1-10 Betty content items for a query in a single model call (`POST /betty/v1/search/summarize`). */
    public async summarize(request: BettySummarizeRequest): Promise<BettySummarizeResponse> {
        if (this.apiVersion === 'legacy') {
            throw new BettyApiError(
                'unsupported_in_legacy',
                'Betty Summarize (/search/summarize) requires Betty Cloud Public API v1 and is not available on legacy betty-api.tasio.co.',
            );
        }
        const query = (request.query ?? '').trim();
        if (query.length < 2 || query.length > 500) {
            throw new BettyApiError('invalid_request', 'Summarize query must be between 2 and 500 characters.');
        }
        const ids = (request.contentItemIds ?? []).map((id) => id.trim()).filter((id) => id.length > 0);
        if (ids.length === 0 || ids.length > 10) {
            throw new BettyApiError('invalid_request', 'contentItemIds must contain between 1 and 10 IDs.');
        }
        const res = await this.fetchWithTimeout(
            joinBettyEndpoint(this.baseUrl, 'search/summarize'),
            {
                method: 'POST',
                headers: this.v1Headers('application/json'),
                body: JSON.stringify({ query, contentItemIds: ids }),
            },
            request.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_SEARCH_TIMEOUT_MS,
            request.signal,
        );
        const data = await this.parseJsonResponse<BettySummarizeResponse>(res);
        return {
            query: data.query ?? query,
            summaries: Array.isArray(data.summaries) ? data.summaries : [],
            requestId: data.requestId ?? res.headers.get('x-betty-request-id') ?? undefined,
        };
    }

    /** Probes Betty Cloud liveness (`GET /betty/v1/health`). */
    public async checkHealth(signal?: AbortSignal): Promise<boolean> {
        if (this.apiVersion === 'legacy') {
            return true;
        }
        try {
            const res = await this.fetchWithTimeout(
                joinBettyEndpoint(this.baseUrl, 'health'),
                { method: 'GET' },
                10_000,
                signal,
            );
            return res.ok;
        } catch {
            return false;
        }
    }

    private v1Headers(accept: string): Record<string, string> {
        return {
            'Content-Type': 'application/json',
            Accept: accept,
            'X-API-Key': this.apiKey,
        };
    }

    private buildV1ChatBody(message: string, options: BettySendMessageOptions): Record<string, unknown> {
        const body: Record<string, unknown> = { message };
        if (options.conversationId) {
            body.conversationId = options.conversationId;
        }
        if (options.endUserId) {
            body.endUserId = options.endUserId;
        }
        if (options.context && (options.context.text || options.context.pageUrl)) {
            body.context = options.context;
        }
        return body;
    }

    private async sendV1SyncMessage(message: string, options: BettySendMessageOptions): Promise<BettyChatResponse> {
        const res = await this.fetchWithTimeout(
            joinBettyEndpoint(this.baseUrl, 'messages'),
            {
                method: 'POST',
                headers: this.v1Headers('application/json'),
                body: JSON.stringify(this.buildV1ChatBody(message, options)),
            },
            options.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS,
            options.signal,
        );
        const data = await this.parseJsonResponse<BettyChatResponse>(res);
        if (typeof data.response !== 'string' || !data.response.trim()) {
            throw new BettyApiError('agent_failed', 'Betty returned a response with no answer text.', {
                status: res.status,
                requestId: data.requestId ?? res.headers.get('x-betty-request-id') ?? undefined,
            });
        }
        return {
            conversationId: data.conversationId,
            messageId: data.messageId,
            response: data.response,
            references: Array.isArray(data.references) ? data.references : [],
            requestId: data.requestId ?? res.headers.get('x-betty-request-id') ?? undefined,
        };
    }

    private async sendV1StreamingMessage(message: string, options: BettySendMessageOptions): Promise<BettyChatResponse> {
        const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
        const lifecycle = this.createRequestLifecycle(timeoutMs, options.signal);

        try {
            const res = await this.performFetch(
                joinBettyEndpoint(this.baseUrl, 'messages'),
                {
                    method: 'POST',
                    headers: this.v1Headers('text/event-stream'),
                    body: JSON.stringify(this.buildV1ChatBody(message, options)),
                },
                lifecycle,
                timeoutMs,
            );
            if (!res.ok) {
                await this.throwHttpError(res);
            }
            const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
            if (!contentType.includes('text/event-stream') || !res.body) {
                const data = await this.parseJsonResponse<BettyChatResponse>(res);
                return {
                    conversationId: data.conversationId,
                    messageId: data.messageId,
                    response: data.response,
                    references: Array.isArray(data.references) ? data.references : [],
                    requestId: data.requestId ?? res.headers.get('x-betty-request-id') ?? undefined,
                };
            }

            let streamedText = '';
            let completed: BettyChatResponse | null = null;
            let terminalError: BettyApiError | null = null;
            const headerRequestId = res.headers.get('x-betty-request-id') ?? undefined;

            try {
                await consumeBettySSEStream(
                    res.body,
                    (event) => {
                        if (event.type === 'progress') {
                            const msg = typeof event.message === 'string' ? event.message : '';
                            const stage = typeof event.stage === 'string' ? event.stage : undefined;
                            if (msg) {
                                options.onProgress?.({ message: msg, stage });
                            }
                        } else if (event.type === 'delta') {
                            const chunk =
                                typeof event.text === 'string'
                                    ? event.text
                                    : typeof event.delta === 'string'
                                      ? event.delta
                                      : typeof event.content === 'string'
                                        ? event.content
                                        : '';
                            if (chunk) {
                                streamedText += chunk;
                                options.onDelta?.(chunk);
                            }
                        } else if (event.type === 'complete') {
                            const payload = (event.data ?? event) as Partial<BettyChatResponse>;
                            completed = {
                                conversationId: payload.conversationId,
                                messageId: payload.messageId,
                                response: typeof payload.response === 'string' ? payload.response : streamedText,
                                references: Array.isArray(payload.references) ? payload.references : [],
                                requestId: payload.requestId ?? headerRequestId,
                            };
                        } else if (event.type === 'error') {
                            const rawErr = event.error;
                            const errObj =
                                rawErr && typeof rawErr === 'object'
                                    ? (rawErr as { code?: string; message?: string; retryable?: boolean; requestId?: string })
                                    : undefined;
                            const code = normalizeErrorCode(typeof errObj?.code === 'string' ? errObj.code : undefined, 500);
                            const msg =
                                (typeof errObj?.message === 'string' ? errObj.message : undefined) ||
                                (typeof event.message === 'string' ? event.message : 'Betty stream returned an error.');
                            terminalError = new BettyApiError(code, msg, {
                                retryable: typeof errObj?.retryable === 'boolean' ? errObj.retryable : false,
                                requestId: (typeof errObj?.requestId === 'string' ? errObj.requestId : undefined) ?? headerRequestId,
                            });
                        }
                    },
                    { signal: lifecycle.signal },
                );
            } catch (err) {
                throw this.mapAbortOrNetworkError(err, lifecycle, timeoutMs);
            }

            if (terminalError) {
                throw terminalError;
            }
            if (completed) {
                const finalResult = completed as BettyChatResponse;
                if (!finalResult.response.trim()) {
                    throw new BettyApiError('agent_failed', 'Betty stream completed with no answer text.', {
                        requestId: finalResult.requestId,
                    });
                }
                return finalResult;
            }
            if (streamedText.trim()) {
                return {
                    response: streamedText,
                    references: [],
                    requestId: headerRequestId,
                };
            }
            throw new BettyApiError('agent_failed', 'Betty SSE stream ended without a terminal complete or error event.', {
                requestId: headerRequestId,
            });
        } finally {
            lifecycle.cleanup();
        }
    }

    private async sendLegacyMessage(message: string, options: BettySendMessageOptions): Promise<BettyChatResponse> {
        const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
        const jwt = await this.getLegacyJwt(timeoutMs, options.signal);
        const res = await this.fetchWithTimeout(
            joinBettyEndpoint(this.baseUrl, 'response'),
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${jwt}`,
                },
                body: JSON.stringify({ input: message }),
            },
            timeoutMs,
            options.signal,
        );
        const data = await this.parseJsonResponse<LegacyChatResponse>(res);
        if (typeof data.response !== 'string' || !data.response.trim()) {
            throw new BettyApiError('agent_failed', 'Legacy Betty returned an empty response.', { status: res.status });
        }
        const references: BettyReference[] = (data.references ?? [])
            .filter((r) => typeof r.title === 'string' && r.title.trim().length > 0)
            .map((r) => ({
                title: r.title!.trim(),
                url: r.url ?? r.link,
                type: r.type,
            }));
        return {
            response: data.response,
            references,
        };
    }

    private async getLegacyJwt(timeoutMs: number, signal?: AbortSignal): Promise<string> {
        const now = Date.now();
        if (this.legacyJwt && this.legacyJwt.expiresAtMs - LEGACY_JWT_REFRESH_BUFFER_MS > now) {
            return this.legacyJwt.token;
        }
        const res = await this.fetchWithTimeout(
            joinBettyEndpoint(this.baseUrl, 'settings'),
            {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-api-key': this.apiKey,
                },
                body: JSON.stringify({}),
            },
            timeoutMs,
            signal,
        );
        const data = await this.parseJsonResponse<LegacySettingsResponse>(res);
        const token = data.token ?? data.jwt;
        if (!token) {
            throw new BettyApiError('unauthorized', 'Legacy Betty /settings did not return a JWT token.', {
                status: res.status,
            });
        }
        const ttlMs = typeof data.expiresIn === 'number' && data.expiresIn > 0
            ? data.expiresIn * 1000
            : DEFAULT_LEGACY_JWT_TTL_MS;
        this.legacyJwt = { token, expiresAtMs: now + ttlMs };
        return token;
    }

    private createRequestLifecycle(
        timeoutMs: number,
        externalSignal?: AbortSignal,
    ): {
        signal: AbortSignal;
        isTimedOut: () => boolean;
        isExternalAbort: () => boolean;
        cleanup: () => void;
    } {
        if (externalSignal?.aborted) {
            throw new BettyApiError('cancelled', 'Betty request was cancelled.', { retryable: false });
        }

        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, timeoutMs);

        const onExternalAbort = () => controller.abort();
        externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

        return {
            signal: controller.signal,
            isTimedOut: () => timedOut,
            isExternalAbort: () => Boolean(externalSignal?.aborted),
            cleanup: () => {
                clearTimeout(timer);
                externalSignal?.removeEventListener('abort', onExternalAbort);
            },
        };
    }

    private mapAbortOrNetworkError(
        err: unknown,
        lifecycle: { isTimedOut: () => boolean; isExternalAbort: () => boolean },
        timeoutMs: number,
    ): BettyApiError {
        if (err instanceof BettyApiError) {
            return err;
        }
        if (lifecycle.isExternalAbort()) {
            return new BettyApiError('cancelled', 'Betty request was cancelled.', { retryable: false, cause: err });
        }
        if (lifecycle.isTimedOut()) {
            return new BettyApiError('upstream_timeout', `Betty request timed out after ${timeoutMs}ms.`, {
                retryable: true,
                cause: err,
            });
        }
        const detail = err instanceof Error ? err.message : String(err);
        return new BettyApiError('network_error', `Could not reach Betty: ${detail}`, {
            retryable: true,
            cause: err,
        });
    }

    private async performFetch(
        url: string,
        init: RequestInit,
        lifecycle: { signal: AbortSignal; isTimedOut: () => boolean; isExternalAbort: () => boolean },
        timeoutMs: number,
    ): Promise<Response> {
        try {
            return await this.fetchImpl(url, { ...init, signal: lifecycle.signal });
        } catch (err) {
            throw this.mapAbortOrNetworkError(err, lifecycle, timeoutMs);
        }
    }

    private async fetchWithTimeout(
        url: string,
        init: RequestInit,
        timeoutMs: number,
        externalSignal?: AbortSignal,
    ): Promise<Response> {
        const lifecycle = this.createRequestLifecycle(timeoutMs, externalSignal);
        try {
            return await this.performFetch(url, init, lifecycle, timeoutMs);
        } finally {
            lifecycle.cleanup();
        }
    }

    private async parseJsonResponse<T>(res: Response): Promise<T> {
        if (!res.ok) {
            await this.throwHttpError(res);
        }
        try {
            return (await res.json()) as T;
        } catch (cause) {
            throw new BettyApiError('internal_error', 'Betty returned invalid JSON.', {
                status: res.status,
                requestId: res.headers.get('x-betty-request-id') ?? undefined,
                cause,
            });
        }
    }

    private async throwHttpError(res: Response): Promise<never> {
        const requestId = res.headers.get('x-betty-request-id') ?? undefined;
        let payload: BettyErrorEnvelope | undefined;
        try {
            payload = (await res.json()) as BettyErrorEnvelope;
        } catch {
            // Non-JSON error response body.
        }
        const code = normalizeErrorCode(payload?.error?.code, res.status);
        const detail = payload?.error?.message || payload?.message || res.statusText || `HTTP ${res.status}`;
        const retryable = payload?.error?.retryable ?? (res.status === 429 || res.status >= 500);
        throw new BettyApiError(code, `Betty returned ${res.status}: ${detail}`, {
            status: res.status,
            retryable,
            requestId: payload?.error?.requestId ?? requestId,
        });
    }
}

function normalizeErrorCode(rawCode: string | undefined, status: number): BettyErrorCode {
    switch (rawCode) {
        case 'invalid_request':
        case 'unauthorized':
        case 'forbidden':
        case 'not_found':
        case 'rate_limited':
        case 'agent_failed':
        case 'upstream_timeout':
        case 'internal_error':
            return rawCode;
        default:
            break;
    }
    if (status === 400) return 'invalid_request';
    if (status === 401) return 'unauthorized';
    if (status === 403) return 'forbidden';
    if (status === 404) return 'not_found';
    if (status === 429) return 'rate_limited';
    if (status === 504) return 'upstream_timeout';
    return 'internal_error';
}
