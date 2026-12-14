import { describe, it, expect, vi } from 'vitest';
import {
    BettyApiError,
    BettyClient,
    detectBettyApiVersion,
    joinBettyEndpoint,
} from '../../src/index.js';

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
    });
}

function sseResponse(frames: string[], headers: Record<string, string> = {}): Response {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            for (const frame of frames) {
                controller.enqueue(encoder.encode(frame));
            }
            controller.close();
        },
    });
    return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'text/event-stream', ...headers },
    });
}

describe('url helpers', () => {
    it('joins endpoint paths without doubling or dropping version segments', () => {
        expect(joinBettyEndpoint('https://acme.betty.app/betty/v1', 'messages')).toBe(
            'https://acme.betty.app/betty/v1/messages',
        );
        expect(joinBettyEndpoint('https://acme.betty.app/betty/v1///', '///search/summarize')).toBe(
            'https://acme.betty.app/betty/v1/search/summarize',
        );
    });

    it('detects legacy betty-api.tasio.co vs v1 hosts', () => {
        expect(detectBettyApiVersion('https://betty-api.tasio.co')).toBe('legacy');
        expect(detectBettyApiVersion('https://acme.betty.app/betty/v1')).toBe('v1');
        expect(detectBettyApiVersion('https://betty-api.tasio.co', 'v1')).toBe('v1');
    });
});

describe('BettyClient', () => {
    it('rejects empty baseUrl or apiKey to prevent cross-tenant accidents', () => {
        expect(() => new BettyClient({ baseUrl: '', apiKey: 'k' })).toThrow(BettyApiError);
        expect(() => new BettyClient({ baseUrl: 'https://acme.betty.app/betty/v1', apiKey: '' })).toThrow(BettyApiError);
        expect(() => new BettyClient({ baseUrl: 'not-a-url', apiKey: 'k' })).toThrow(BettyApiError);
    });

    it('sends synchronous v1 chat message with X-API-Key, conversationId, endUserId, and context', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
            jsonResponse(
                {
                    conversationId: 'conv-123',
                    messageId: 'msg-456',
                    response: 'PTO carries over up to 40 hours.',
                    references: [{ title: 'Employee Handbook', url: 'https://acme.org/pto', contentItemId: 'ci-1' }],
                    requestId: 'req-1',
                },
                200,
                { 'x-betty-request-id': 'req-1' },
            ),
        );

        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        const res = await client.sendMessage({
            message: 'What is our PTO carryover policy?',
            conversationId: 'conv-prev',
            endUserId: 'user-99',
            context: { text: 'Asking from MJ Explorer' },
        });

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://acme.betty.app/betty/v1/messages');
        expect((init?.headers as Record<string, string>)['X-API-Key']).toBe('betty-secret');
        expect(JSON.parse(String(init?.body))).toEqual({
            message: 'What is our PTO carryover policy?',
            conversationId: 'conv-prev',
            endUserId: 'user-99',
            context: { text: 'Asking from MJ Explorer' },
        });
        expect(res.conversationId).toBe('conv-123');
        expect(res.references).toHaveLength(1);
    });

    it('streams SSE progress, deltas, ignores unknown types, and resolves complete payload', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
            sseResponse(
                [
                    ': heartbeat\n\n',
                    'data: {"type":"progress","message":"Searching corpus","stage":"retrieval"}\n\n',
                    'data: {"type":"future_unknown_event","foo":123}\n\n',
                    'data: {"type":"delta","text":"Hello "}\n\n',
                    'data: {"type":"delta","text":"world."}\n\n',
                    'data: {"type":"complete","conversationId":"c-1","messageId":"m-1","response":"Hello world.","references":[{"title":"Doc A"}],"requestId":"r-9"}\n\n',
                ],
                { 'x-betty-request-id': 'r-9' },
            ),
        );

        const progressEvents: string[] = [];
        const deltas: string[] = [];
        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        const res = await client.sendMessage({
            message: 'Hello?',
            onProgress: (ev) => progressEvents.push(ev.message),
            onDelta: (d) => deltas.push(d),
        });

        expect(progressEvents).toEqual(['Searching corpus']);
        expect(deltas).toEqual(['Hello ', 'world.']);
        expect(res.response).toBe('Hello world.');
        expect(res.conversationId).toBe('c-1');
        expect(res.references).toEqual([{ title: 'Doc A' }]);
    });

    it('surfaces terminal SSE error event as BettyApiError even on HTTP 200', async () => {
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
            sseResponse([
                'data: {"type":"progress","message":"Starting"}\n\n',
                'data: {"type":"error","error":{"code":"rate_limited","message":"Too many requests","retryable":true,"requestId":"r-err"}}\n\n',
            ]),
        );

        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        await expect(client.sendMessage({ message: 'Hi', stream: true })).rejects.toMatchObject({
            name: 'BettyApiError',
            code: 'rate_limited',
            retryable: true,
            requestId: 'r-err',
        });
    });

    it('calls POST /search and POST /search/summarize on v1', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(
                jsonResponse({
                    query: 'procurement',
                    results: [{ title: 'Vendor Policy', contentItemId: 'ci-1', snippet: 'All vendors...' }],
                    requestId: 'r-s1',
                }),
            )
            .mockResolvedValueOnce(
                jsonResponse({
                    query: 'procurement',
                    summaries: [{ contentItemId: 'ci-1', title: 'Vendor Policy', summary: 'Requires risk review.' }],
                    requestId: 'r-s2',
                }),
            );

        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        const searchRes = await client.search({ query: 'procurement', limit: 5 });
        expect(searchRes.results).toHaveLength(1);
        expect(searchRes.results[0].contentItemId).toBe('ci-1');

        const sumRes = await client.summarize({ query: 'procurement', contentItemIds: ['ci-1'] });
        expect(sumRes.summaries[0].summary).toBe('Requires risk review.');
    });

    it('supports legacy betty-api.tasio.co JWT exchange + caching and rejects /search with unsupported_in_legacy', async () => {
        const fetchMock = vi
            .fn<typeof fetch>()
            .mockResolvedValueOnce(jsonResponse({ token: 'jwt-abc', expiresIn: 3600 }))
            .mockResolvedValueOnce(
                jsonResponse({
                    response: 'Legacy answer.',
                    references: [{ title: 'Old Policy', link: 'https://old.example/p', type: 'pdf' }],
                }),
            )
            .mockResolvedValueOnce(jsonResponse({ response: 'Second answer reusing cached JWT.' }));

        const client = new BettyClient({
            baseUrl: 'https://betty-api.tasio.co',
            apiKey: 'legacy-key',
            fetchImpl: fetchMock,
        });

        expect(client.apiVersion).toBe('legacy');

        const r1 = await client.sendMessage({ message: 'First question' });
        expect(r1.response).toBe('Legacy answer.');
        expect(r1.references).toEqual([{ title: 'Old Policy', url: 'https://old.example/p', type: 'pdf' }]);

        const r2 = await client.sendMessage({ message: 'Second question' });
        expect(r2.response).toBe('Second answer reusing cached JWT.');
        // Only 1 /settings call + 2 /response calls
        expect(fetchMock).toHaveBeenCalledTimes(3);

        await expect(client.search({ query: 'policy' })).rejects.toMatchObject({
            code: 'unsupported_in_legacy',
        });
        await expect(client.summarize({ query: 'policy', contentItemIds: ['1'] })).rejects.toMatchObject({
            code: 'unsupported_in_legacy',
        });
    });

    it('honors pre-aborted AbortSignal without opening a socket', async () => {
        const fetchMock = vi.fn<typeof fetch>();
        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        await expect(
            client.sendMessage({ message: 'Hello', signal: AbortSignal.abort() }),
        ).rejects.toMatchObject({ code: 'cancelled', retryable: false });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('cancels an active SSE stream after headers arrive when AbortSignal aborts', async () => {
        const encoder = new TextEncoder();
        let streamCancelled = false;
        const stalledBody = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(encoder.encode('data: {"type":"progress","message":"Searching..."}\n\n'));
            },
            cancel() {
                streamCancelled = true;
            },
        });
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
            new Response(stalledBody, {
                status: 200,
                headers: { 'content-type': 'text/event-stream' },
            }),
        );

        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        const ac = new AbortController();
        const promise = client.sendMessage({
            message: 'Stalled stream',
            stream: true,
            signal: ac.signal,
            onProgress: () => ac.abort(),
        });

        await expect(promise).rejects.toMatchObject({ code: 'cancelled', retryable: false });
        expect(streamCancelled).toBe(true);
    });

    it('times out and cancels a stalled SSE stream after HTTP 200 headers arrive', async () => {
        let streamCancelled = false;
        const stalledBody = new ReadableStream<Uint8Array>({
            start() {
                // Never enqueues complete event
            },
            cancel() {
                streamCancelled = true;
            },
        });
        const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
            new Response(stalledBody, {
                status: 200,
                headers: { 'content-type': 'text/event-stream' },
            }),
        );

        const client = new BettyClient({
            baseUrl: 'https://acme.betty.app/betty/v1',
            apiKey: 'betty-secret',
            fetchImpl: fetchMock,
        });

        await expect(
            client.sendMessage({
                message: 'Stalled stream',
                stream: true,
                timeoutMs: 40,
            }),
        ).rejects.toMatchObject({ code: 'upstream_timeout', retryable: true });
        expect(streamCancelled).toBe(true);
    });
});
