import type { BettySSEEvent } from './types.js';

export interface ConsumeBettySSEStreamOptions {
    /** Optional AbortSignal to cancel reading an active SSE stream on timeout or caller cancellation. */
    signal?: AbortSignal;
}

/**
 * Parses a Betty Public API v1 `text/event-stream` response body (`data: {...}\n\n`).
 *
 * Per the Betty Public API contract:
 * - Frames are separated by blank lines (`\n\n` or `\r\n\r\n`).
 * - Comments (lines starting with `:`) and heartbeats are ignored.
 * - Unknown event `type` values are yielded/ignored cleanly so new server event types never break clients.
 * - When `options.signal` aborts while reading, cancels the underlying `ReadableStream` reader immediately.
 */
export async function consumeBettySSEStream(
    body: ReadableStream<Uint8Array>,
    onEvent: (event: BettySSEEvent) => void,
    options?: ConsumeBettySSEStreamOptions,
): Promise<void> {
    const signal = options?.signal;
    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let completedNormally = false;

    const createAbortError = (): Error => {
        const reason = signal?.reason;
        if (reason instanceof Error) {
            return reason;
        }
        const err = new Error(typeof reason === 'string' && reason ? reason : 'SSE stream aborted.');
        err.name = 'AbortError';
        return err;
    };

    const readNextWithAbort = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
        if (!signal) {
            return reader.read();
        }
        if (signal.aborted) {
            return Promise.reject(createAbortError());
        }
        return new Promise<ReadableStreamReadResult<Uint8Array>>((resolve, reject) => {
            const onAbort = () => {
                void reader.cancel(signal.reason).catch(() => {});
                reject(createAbortError());
            };
            signal.addEventListener('abort', onAbort, { once: true });
            reader.read().then(
                (result) => {
                    signal.removeEventListener('abort', onAbort);
                    resolve(result);
                },
                (err) => {
                    signal.removeEventListener('abort', onAbort);
                    reject(err);
                },
            );
        });
    };

    try {
        if (signal?.aborted) {
            throw createAbortError();
        }
        while (true) {
            const { value, done } = await readNextWithAbort();
            if (done) {
                break;
            }
            buffer += decoder.decode(value, { stream: true });
            buffer = flushCompleteFrames(buffer, onEvent);
        }
        buffer += decoder.decode();
        if (buffer.trim().length > 0) {
            parseAndEmitFrame(buffer, onEvent);
        }
        completedNormally = true;
    } finally {
        if (!completedNormally) {
            await reader.cancel(signal?.reason).catch(() => {});
        }
        reader.releaseLock();
    }
}

function flushCompleteFrames(buffer: string, onEvent: (event: BettySSEEvent) => void): string {
    const normalized = buffer.replaceAll('\r\n', '\n');
    let start = 0;
    while (true) {
        const separatorIndex = normalized.indexOf('\n\n', start);
        if (separatorIndex === -1) {
            return normalized.slice(start);
        }
        const frame = normalized.slice(start, separatorIndex);
        parseAndEmitFrame(frame, onEvent);
        start = separatorIndex + 2;
    }
}

function parseAndEmitFrame(frame: string, onEvent: (event: BettySSEEvent) => void): void {
    const dataLines: string[] = [];
    for (const rawLine of frame.split('\n')) {
        if (!rawLine || rawLine.startsWith(':')) {
            continue;
        }
        if (rawLine.startsWith('data:')) {
            const value = rawLine.slice(5);
            dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
        }
    }
    if (dataLines.length === 0) {
        return;
    }
    const payload = dataLines.join('\n').trim();
    if (!payload || payload === '[DONE]') {
        return;
    }
    try {
        const parsed = JSON.parse(payload) as unknown;
        if (parsed && typeof parsed === 'object' && 'type' in parsed && typeof (parsed as { type: unknown }).type === 'string') {
            onEvent(parsed as BettySSEEvent);
        }
    } catch {
        // Ignore malformed non-JSON frames rather than aborting an active stream.
    }
}
