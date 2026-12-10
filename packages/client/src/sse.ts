import type { BettySSEEvent } from './types.js';

/**
 * Parses a Betty Public API v1 `text/event-stream` response body (`data: {...}\n\n`).
 *
 * Per the Betty Public API contract:
 * - Frames are separated by blank lines (`\n\n` or `\r\n\r\n`).
 * - Comments (lines starting with `:`) and heartbeats are ignored.
 * - Unknown event `type` values are yielded/ignored cleanly so new server event types never break clients.
 */
export async function consumeBettySSEStream(
    body: ReadableStream<Uint8Array>,
    onEvent: (event: BettySSEEvent) => void,
): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    try {
        while (true) {
            const { value, done } = await reader.read();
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
    } finally {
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
