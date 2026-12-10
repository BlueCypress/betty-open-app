/**
 * Betty Local Open App — in-process post-install setup wizard (`hooks.postInstallModule`).
 *
 * Collects:
 * 1. Betty API Base URL (required, no default — prevents cross-tenant accidents)
 * 2. Betty API Key (masked)
 *
 * Stores BOTH `endpoint` (baseUrl) and `apiKey` together inside MJ's encrypted CredentialEngine
 * under `"Betty API"` (type `"API Key with Endpoint"`) so admins can edit either field from MJ Explorer.
 *
 * Local MJ data access and delegated agents remain strictly OFF (Option B fail-closed default)
 * in `betty_client.Setting`; admins opt in explicitly later.
 */
import { LogError, LogStatus, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import type { MJCredentialEntity } from '@memberjunction/core-entities';
import { CredentialEngine } from '@memberjunction/credentials';
import { detectBettyApiVersion } from '@bluecypress/betty-client';
import {
    BETTY_API_VERSION_ENV_VAR,
    BETTY_CREDENTIAL_NAME,
    BETTY_CREDENTIAL_TYPE,
    getBettyEnvConfig,
    resolveBettyCredentialValues,
} from './betty-config.js';
import { ensureBettyRecords } from './betty-records.js';

export interface BettyHookPayload {
    App: { ID: string; Name: string; [k: string]: unknown };
    RepoRoot: string;
    Provider: unknown;
    ContextUser: unknown;
    Callbacks?: {
        OnLog?: (message: string) => void;
        OnPromptInput?: (message: string, opts?: { default?: string }) => Promise<string>;
        OnPromptPassword?: (message: string) => Promise<string>;
    };
    Manifest: unknown;
}

export default async function setup(payload: BettyHookPayload): Promise<void> {
    const cb = payload.Callbacks;
    const provider = payload.Provider as IMetadataProvider;
    const contextUser = payload.ContextUser as UserInfo;
    const log = (message: string) => (cb?.OnLog ? cb.OnLog(message) : LogStatus(message));
    const interactive = Boolean(cb?.OnPromptInput);

    log('Configuring Betty Local Open App...');

    const envCfg = getBettyEnvConfig();
    const existingCred = await findExistingBettyCredential(contextUser);
    const existingValues = existingCred ? await resolveBettyCredentialValues(contextUser) : null;
    const existingBaseUrl = existingValues?.endpoint || existingValues?.baseUrl;

    // 1. Base URL (required, no default — prevents cross-tenant accidents)
    const defaultBaseUrl = existingBaseUrl ?? envCfg.baseUrl;
    const baseUrlPrompt = 'Betty API Base URL (e.g. https://<host>/betty/v1 or https://betty-api.tasio.co)';
    const rawBaseUrl = interactive
        ? await cb!.OnPromptInput!(baseUrlPrompt, defaultBaseUrl ? { default: defaultBaseUrl } : undefined)
        : (envCfg.baseUrl ?? existingBaseUrl ?? '');
    const baseUrl = rawBaseUrl.trim();

    // 2. API key (masked; blank preserves existing stored key on re-runs)
    const keyPrompt = existingValues?.apiKey
        ? 'Betty API Key (BETTY_API_KEY) — leave blank to keep existing stored key'
        : 'Betty API Key (BETTY_API_KEY)';
    const rawKey = interactive
        ? cb!.OnPromptPassword
            ? await cb!.OnPromptPassword(keyPrompt)
            : await cb!.OnPromptInput!(keyPrompt)
        : (envCfg.apiKey ?? '');
    const apiKey = rawKey.trim() || existingValues?.apiKey || '';

    // 3. Store both endpoint (baseUrl) and apiKey together in CredentialEngine JSON
    await persistBettyCredential(baseUrl, apiKey, existingCred, contextUser, log);

    // 4. Local MJ data access & delegated agent policy stay strictly OFF by default (Option B).
    log(
        'ℹ Local MJ data reads (Scoped Search / Get Record) and delegated agents (Execute Agent / handoff) ' +
        'remain OFF by default in betty_client.Setting. An admin can opt in later via betty_client.Setting.',
    );

    // 5. Seed / reconcile Betty Local agent, actions, and prompts
    await ensureBettyRecords(provider, contextUser, log);
    log('✓ Betty Local Open App setup complete.');
}

async function findExistingBettyCredential(contextUser: UserInfo): Promise<MJCredentialEntity | undefined> {
    try {
        await CredentialEngine.Instance.Config(false, contextUser);
        return CredentialEngine.Instance.GetCredentialByName(
            BETTY_CREDENTIAL_TYPE,
            BETTY_CREDENTIAL_NAME,
        );
    } catch {
        return undefined;
    }
}

function isValidHttpUrl(value: string): boolean {
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

async function persistBettyCredential(
    baseUrl: string,
    apiKey: string,
    existing: MJCredentialEntity | undefined,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    if (!baseUrl && !apiKey) {
        log(
            `⚠ No Betty API Base URL or API key provided. Create the "${BETTY_CREDENTIAL_NAME}" ` +
            `(${BETTY_CREDENTIAL_TYPE}) credential in MJ Credentials, or set BETTY_API_BASE_URL and BETTY_API_KEY.`,
        );
        return;
    }

    if (!baseUrl || !apiKey) {
        log(
            `⚠ Both Betty API Base URL and API key are required to save the "${BETTY_CREDENTIAL_NAME}" ` +
            `(${BETTY_CREDENTIAL_TYPE}) credential. Configure the missing value in MJ Credentials or set ` +
            'BETTY_API_BASE_URL and BETTY_API_KEY before first use.',
        );
        return;
    }

    if (!isValidHttpUrl(baseUrl)) {
        log(`⚠ Invalid Betty API Base URL ("${baseUrl}") — must be an http(s):// URL. Skipping credential save.`);
        return;
    }

    if (!process.env.MJ_BASE_ENCRYPTION_KEY) {
        log(
            `⚠ MJ_BASE_ENCRYPTION_KEY is not set — cannot store "${BETTY_CREDENTIAL_NAME}" encrypted. ` +
            'Set MJ_BASE_ENCRYPTION_KEY and re-run setup, or provide BETTY_API_BASE_URL and BETTY_API_KEY in MJAPI.',
        );
        return;
    }

    const values: Record<string, string> = {
        apiKey,
        endpoint: baseUrl,
    };
    const explicitVersion = process.env[BETTY_API_VERSION_ENV_VAR]?.trim().toLowerCase();
    if (explicitVersion === 'v1' || explicitVersion === 'legacy') {
        values.apiVersion = explicitVersion;
    }
    const detectedVersion = detectBettyApiVersion(baseUrl, explicitVersion === 'v1' || explicitVersion === 'legacy' ? explicitVersion : undefined);

    try {
        await CredentialEngine.Instance.Config(false, contextUser);
        if (existing) {
            await CredentialEngine.Instance.UpdateCredential(existing.ID, values, contextUser);
            log(`✓ Updated "${BETTY_CREDENTIAL_NAME}" (${BETTY_CREDENTIAL_TYPE}) credential (apiVersion=${detectedVersion}).`);
        } else {
            await CredentialEngine.Instance.StoreCredential(
                BETTY_CREDENTIAL_TYPE,
                BETTY_CREDENTIAL_NAME,
                values,
                {
                    description: 'Tenant-scoped Betty API endpoint URL and API key used by Betty Local Open App.',
                },
                contextUser,
            );
            log(`✓ Stored "${BETTY_CREDENTIAL_NAME}" (${BETTY_CREDENTIAL_TYPE}) credential (apiVersion=${detectedVersion}).`);
        }
    } catch (err) {
        LogError(`[betty-client] Failed to store "${BETTY_CREDENTIAL_NAME}" credential: ${err instanceof Error ? err.message : String(err)}`);
    }
}
