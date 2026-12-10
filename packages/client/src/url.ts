import type { BettyApiVersion } from './types.js';

const SLASH = '/'.charCodeAt(0);
const LEGACY_HOSTS = new Set(['betty-api.tasio.co', 'betty-api-dev.tasio.co', 'betty-api-staging.tasio.co']);

function firstNonSlash(value: string): number {
    let i = 0;
    while (i < value.length && value.charCodeAt(i) === SLASH) {
        i++;
    }
    return i;
}

function lengthWithoutTrailingSlashes(value: string): number {
    let end = value.length;
    while (end > 0 && value.charCodeAt(end - 1) === SLASH) {
        end--;
    }
    return end;
}

/**
 * Joins a base URL and relative path without regex backtracking or `new URL()` path-stripping surprises.
 * E.g. `joinBettyEndpoint('https://host/betty/v1', 'messages')` -> `'https://host/betty/v1/messages'`.
 */
export function joinBettyEndpoint(baseUrl: string, path: string): string {
    const trimmedBase = baseUrl.trim();
    const root = trimmedBase.slice(0, lengthWithoutTrailingSlashes(trimmedBase));
    const trimmedPath = path.trim();
    const tail = trimmedPath.slice(firstNonSlash(trimmedPath));
    return tail.length > 0 ? `${root}/${tail}` : root;
}

/**
 * Infers `'legacy'` vs `'v1'` from the configured base URL when `apiVersion` is not set explicitly.
 * Legacy Betty Bot hosts use `betty-api*.tasio.co` without a `/betty/v1` path segment.
 */
export function detectBettyApiVersion(baseUrl: string, explicit?: BettyApiVersion): BettyApiVersion {
    if (explicit) {
        return explicit;
    }
    try {
        const parsed = new URL(baseUrl.trim());
        const host = parsed.hostname.toLowerCase();
        const lowerPath = parsed.pathname.toLowerCase();
        if (lowerPath.includes('/betty/v1')) {
            return 'v1';
        }
        if (LEGACY_HOSTS.has(host)) {
            return 'legacy';
        }
    } catch {
        // Invalid URLs fail explicitly during client validation.
    }
    return 'v1';
}
