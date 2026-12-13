import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import { detectBettyApiVersion, type BettyApiVersion } from '@bluecypress/betty-client';

export const BETTY_CREDENTIAL_NAME = 'Betty API';
export const BETTY_CREDENTIAL_TYPE = 'API Key with Endpoint';
export const BETTY_BASE_URL_ENV_VAR = 'BETTY_API_BASE_URL';
export const BETTY_API_KEY_ENV_VAR = 'BETTY_API_KEY';
export const BETTY_API_VERSION_ENV_VAR = 'BETTY_API_VERSION';

export interface BettyCredentialPayload {
    apiKey?: string;
    endpoint?: string;
    baseUrl?: string;
    apiVersion?: string;
}

export interface BettyClientRuntimeConfig {
    baseUrl?: string;
    apiKey?: string;
    apiVersion: BettyApiVersion;
    timeoutMs?: number;
}

function parseExplicitApiVersion(raw: string | undefined): BettyApiVersion | undefined {
    const normalized = raw?.trim().toLowerCase();
    if (normalized === 'v1' || normalized === 'legacy') {
        return normalized;
    }
    return undefined;
}

/**
 * Resolves Betty connection settings from environment variables alone.
 *
 * Deliberately provides NO default `baseUrl`: Betty is deployed per customer, so a missing
 * base URL must fail loudly rather than querying another tenant.
 */
export function getBettyEnvConfig(): BettyClientRuntimeConfig {
    const baseUrl = process.env[BETTY_BASE_URL_ENV_VAR]?.trim() || undefined;
    const apiKey = process.env[BETTY_API_KEY_ENV_VAR]?.trim() || undefined;
    const explicitVersion = parseExplicitApiVersion(process.env[BETTY_API_VERSION_ENV_VAR]);
    const apiVersion = baseUrl ? detectBettyApiVersion(baseUrl, explicitVersion) : (explicitVersion ?? 'v1');

    return {
        baseUrl,
        apiKey,
        apiVersion,
    };
}

/**
 * Reads the stored `"Betty API"` credential (`API Key with Endpoint`) from MJ's encrypted
 * CredentialEngine, returning its decrypted JSON values (`apiKey`, `endpoint`/`baseUrl`, optional `apiVersion`).
 * Returns `null` when the credential does not exist or cannot be read.
 */
export async function resolveBettyCredentialValues(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
): Promise<BettyCredentialPayload | null> {
    try {
        await CredentialEngine.Instance.Config(false, contextUser, provider);
        const resolved = await CredentialEngine.Instance.GetCredential<Record<string, string>>(
            BETTY_CREDENTIAL_NAME,
            {
                contextUser,
                subsystem: 'BettyClient',
            },
        );
        const values = resolved?.values;
        if (!values) {
            return null;
        }
        return {
            apiKey: values.apiKey?.trim() || undefined,
            endpoint: values.endpoint?.trim() || undefined,
            baseUrl: values.baseUrl?.trim() || undefined,
            apiVersion: values.apiVersion?.trim() || undefined,
        };
    } catch {
        return null;
    }
}

/**
 * Resolves both `baseUrl` and `apiKey` for executing Betty Cloud / legacy requests.
 *
 * Precedence:
 * 1. MJ CredentialEngine (`"Betty API"`, type `"API Key with Endpoint"`) — editable in MJ Explorer
 *    without redeploying or touching config files.
 * 2. Environment variables (`BETTY_API_BASE_URL`, `BETTY_API_KEY`, `BETTY_API_VERSION`) as fallback.
 */
export async function resolveBettyConnection(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
): Promise<BettyClientRuntimeConfig> {
    const envCfg = getBettyEnvConfig();
    const stored = await resolveBettyCredentialValues(contextUser, provider);

    const storedBaseUrl = stored?.endpoint || stored?.baseUrl;
    const baseUrl = storedBaseUrl ?? envCfg.baseUrl;
    const apiKey = stored?.apiKey ?? envCfg.apiKey;
    const explicitVersion =
        parseExplicitApiVersion(stored?.apiVersion) ??
        parseExplicitApiVersion(process.env[BETTY_API_VERSION_ENV_VAR]);
    const apiVersion = baseUrl ? detectBettyApiVersion(baseUrl, explicitVersion) : (explicitVersion ?? 'v1');

    return {
        baseUrl,
        apiKey,
        apiVersion,
    };
}

/**
 * Convenience helper returning only the resolved Betty API key.
 */
export async function resolveBettyApiKey(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
): Promise<string | undefined> {
    const conn = await resolveBettyConnection(contextUser, provider);
    return conn.apiKey;
}
