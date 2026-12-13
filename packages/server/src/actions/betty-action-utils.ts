import type { ActionParam, ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { LogError } from '@memberjunction/core';
import { BettyApiError, BettyClient } from '@bluecypress/betty-client';
import { resolveBettyConnection } from '@bluecypress/betty-core';

export function getStringParam(params: RunActionParams, name: string): string | undefined {
    const target = name.trim().toLowerCase();
    const found = params.Params.find((p) => p.Name.trim().toLowerCase() === target);
    if (found?.Value === undefined || found?.Value === null) {
        return undefined;
    }
    const text = String(found.Value).trim();
    return text.length > 0 ? text : undefined;
}

export function getNumericParam(params: RunActionParams, name: string): number | undefined {
    const target = name.trim().toLowerCase();
    const found = params.Params.find((p) => p.Name.trim().toLowerCase() === target);
    if (found?.Value === undefined || found?.Value === null || found?.Value === '') {
        return undefined;
    }
    const num = Number(found.Value);
    return Number.isFinite(num) ? num : undefined;
}

export function getStringArrayParam(params: RunActionParams, name: string): string[] | undefined {
    const target = name.trim().toLowerCase();
    const found = params.Params.find((p) => p.Name.trim().toLowerCase() === target);
    if (found?.Value === undefined || found?.Value === null) {
        return undefined;
    }
    if (Array.isArray(found.Value)) {
        return found.Value.map((v) => String(v).trim()).filter((v) => v.length > 0);
    }
    if (typeof found.Value === 'string') {
        const trimmed = found.Value.trim();
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed) as unknown;
                if (Array.isArray(parsed)) {
                    return parsed.map((v) => String(v).trim()).filter((v) => v.length > 0);
                }
            } catch {
                return undefined;
            }
        }
        return trimmed
            .split(',')
            .map((v) => v.trim())
            .filter((v) => v.length > 0);
    }
    return undefined;
}

export function setOutputParam(params: RunActionParams, name: string, value: unknown): void {
    const target = name.trim().toLowerCase();
    const existing = params.Params.find((p) => p.Name.trim().toLowerCase() === target);
    if (existing) {
        existing.Value = value;
        return;
    }
    const out: ActionParam = {
        Name: name,
        Value: value,
        Type: 'Output',
    };
    params.Params.push(out);
}

export async function createConfiguredBettyClient(
    params: RunActionParams,
    clientFactory?: (baseUrl: string, apiKey: string, apiVersion: 'v1' | 'legacy', timeoutMs?: number) => BettyClient,
): Promise<{ client?: BettyClient; failure?: ActionResultSimple }> {
    if (!params.ContextUser) {
        return {
            failure: {
                Success: false,
                ResultCode: 'MISSING_CONTEXT_USER',
                Message: 'Cannot call Betty without an authenticated ContextUser.',
            },
        };
    }

    const conn = await resolveBettyConnection(params.ContextUser, params.Provider);
    if (!conn.baseUrl) {
        return {
            failure: {
                Success: false,
                ResultCode: 'MISSING_CONFIG',
                Message:
                    'Betty API endpoint URL is not configured. Configure "Betty API" (API Key with Endpoint) in MJ Credentials or set BETTY_API_BASE_URL.',
            },
        };
    }
    if (!conn.apiKey) {
        return {
            failure: {
                Success: false,
                ResultCode: 'MISSING_CONFIG',
                Message:
                    'Betty API key is not configured. Configure "Betty API" (API Key with Endpoint) in MJ Credentials or set BETTY_API_KEY.',
            },
        };
    }

    const client = clientFactory
        ? clientFactory(conn.baseUrl, conn.apiKey, conn.apiVersion, conn.timeoutMs)
        : new BettyClient({
              baseUrl: conn.baseUrl,
              apiKey: conn.apiKey,
              apiVersion: conn.apiVersion,
              timeoutMs: conn.timeoutMs,
          });
    return { client };
}

export function mapBettyErrorToActionResult(error: unknown, actionLabel: string): ActionResultSimple {
    if (error instanceof BettyApiError) {
        LogError(`[betty-server] ${actionLabel} failed (${error.code}): ${error.message}`);
        const resultCode =
            error.code === 'unsupported_in_legacy'
                ? 'UNSUPPORTED_IN_LEGACY'
                : error.code === 'invalid_config'
                  ? 'MISSING_CONFIG'
                  : error.code === 'invalid_request'
                    ? 'INVALID_PARAMETERS'
                    : 'BETTY_ERROR';
        return {
            Success: false,
            ResultCode: resultCode,
            Message: error.message,
        };
    }
    const message = error instanceof Error ? error.message : String(error);
    LogError(`[betty-server] ${actionLabel} unexpected error: ${message}`);
    return {
        Success: false,
        ResultCode: 'UNEXPECTED_ERROR',
        Message: `${actionLabel} failed: ${message}`,
    };
}
