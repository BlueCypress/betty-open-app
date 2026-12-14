import { LogError, Metadata, RunView, type IMetadataProvider, type UserInfo } from '@memberjunction/core';

export type BettyDataSharingLevel = 'none' | 'local-read-only';

export const BETTY_CLIENT_SETTING_ENTITY_NAME = 'Betty Client: Settings';

export const BETTY_CLIENT_SETTING_KEYS = {
    AllowLocalDataReads: 'allowLocalDataReads',
    DataSharingLevel: 'dataSharingLevel',
    AllowedDelegatedAgents: 'allowedDelegatedAgents',
} as const;

/**
 * Normalizes an action or tool name so human display names (`"Betty - Ask"`, `"Scoped Search"`)
 * and MJ 6.3 sanitized tool names (`"betty_-_ask"`, `"scoped_search"`, `"execute_agent"`)
 * map to a single canonical comparison key.
 */
export function normalizeActionToolName(name: string): string {
    return name
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

/** Betty Cloud actions that are unconditionally allowed under Option B. */
export const BETTY_CLOUD_ACTION_NAMES: ReadonlySet<string> = new Set([
    normalizeActionToolName('Betty - Ask'),
    normalizeActionToolName('Betty - Search Knowledge Base'),
    normalizeActionToolName('Betty - Summarize Sources'),
    normalizeActionToolName('Betty - Summarize'),
]);

/** Local non-data utility/artifact actions that do not read local MJ database records. */
export const BETTY_SAFE_LOCAL_ACTION_NAMES: ReadonlySet<string> = new Set([
    normalizeActionToolName('Create Governed Artifact'),
    normalizeActionToolName('Inspect Governed Artifact'),
    normalizeActionToolName('Mutate Governed Artifact'),
    normalizeActionToolName('List Workspace Artifacts'),
    normalizeActionToolName('Find Candidate Agents'),
]);

export const EXECUTE_AGENT_CANONICAL_NAME = normalizeActionToolName('Execute Agent');

export const LOCAL_DATA_READ_ACTION_NAMES: ReadonlySet<string> = new Set([
    'scoped search',
    'get record',
    'get records',
    'run stored query',
    'run ad-hoc query',
    'execute code',
]);

export interface ResolvedBettyClientSettings {
    readonly AllowLocalDataReads: boolean;
    readonly DataSharingLevel: BettyDataSharingLevel;
    readonly AllowedDelegatedAgents: readonly string[];
}

/**
 * Strictly fail-closed defaults on new installs and upgrades:
 * local MJ database row reads and delegated local agents are OFF until an admin opts in.
 */
export const DEFAULT_BETTY_CLIENT_SETTINGS: ResolvedBettyClientSettings = {
    AllowLocalDataReads: false,
    DataSharingLevel: 'none',
    AllowedDelegatedAgents: [],
};

/** Fail-closed fallback returned whenever `betty_client.Setting` cannot be read. */
export const FAIL_CLOSED_BETTY_CLIENT_SETTINGS: ResolvedBettyClientSettings = {
    AllowLocalDataReads: false,
    DataSharingLevel: 'none',
    AllowedDelegatedAgents: [],
};

/** Short cache TTL (5s) so admin policy updates take effect without an MJAPI restart. */
const SETTINGS_CACHE_TTL_MS = 5_000;

interface CachedEntry {
    value: ResolvedBettyClientSettings;
    expiresAt: number;
}

const providerCache = new WeakMap<IMetadataProvider, CachedEntry>();

/** Clears the in-memory policy cache for a provider so the next read hits the DB. */
export function invalidateBettyClientSettingsCache(provider?: IMetadataProvider): void {
    const target = provider ?? Metadata.Provider;
    if (target) {
        providerCache.delete(target);
    }
}

/** Parses raw `(Key, Value)` rows from `betty_client.Setting` into typed, fail-closed policy settings. */
export function parseBettyClientSettings(
    rows: readonly { Key?: string | null; Value?: string | null }[],
): ResolvedBettyClientSettings {
    const byKey = new Map<string, string>();
    for (const row of rows) {
        if (row.Key && typeof row.Value === 'string') {
            byKey.set(row.Key.trim(), row.Value.trim());
        }
    }

    const rawLocalReads = byKey.get(BETTY_CLIENT_SETTING_KEYS.AllowLocalDataReads)?.toLowerCase();
    const allowLocalDataReads = rawLocalReads === 'true';

    const rawSharing = byKey.get(BETTY_CLIENT_SETTING_KEYS.DataSharingLevel)?.toLowerCase();
    let dataSharingLevel: BettyDataSharingLevel = 'none';
    if (rawSharing === 'local-read-only') {
        dataSharingLevel = 'local-read-only';
    } else if (rawSharing && rawSharing !== 'none') {
        LogError(
            `[betty-client] Unrecognized dataSharingLevel "${rawSharing}" in betty_client.Setting; failing closed to "none".`,
        );
        dataSharingLevel = 'none';
    }

    const allowedDelegatedAgents = parseAgentAllowlist(
        byKey.get(BETTY_CLIENT_SETTING_KEYS.AllowedDelegatedAgents),
    );

    return {
        AllowLocalDataReads: allowLocalDataReads && dataSharingLevel === 'local-read-only',
        DataSharingLevel: dataSharingLevel,
        AllowedDelegatedAgents: allowedDelegatedAgents,
    };
}

function parseAgentAllowlist(raw: string | undefined): string[] {
    if (!raw) {
        return [];
    }
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) {
            LogError('[betty-client] allowedDelegatedAgents must be a JSON array of agent names; failing closed to [].');
            return [];
        }
        return parsed
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .map((item) => item.trim());
    } catch {
        LogError('[betty-client] Could not parse allowedDelegatedAgents JSON; failing closed to [].');
        return [];
    }
}

/**
 * Loads org-wide Betty Local policy settings from `betty_client.Setting` (`Betty Client: Settings`).
 *
 * Always fails closed (`AllowLocalDataReads: false`, `DataSharingLevel: 'none'`, `AllowedDelegatedAgents: []`)
 * if the entity is unavailable, the caller lacks access, or any query error occurs.
 */
export async function loadBettyClientSettings(
    contextUser: UserInfo,
    provider?: IMetadataProvider,
): Promise<ResolvedBettyClientSettings> {
    const activeProvider = provider ?? Metadata.Provider;
    if (!activeProvider) {
        return FAIL_CLOSED_BETTY_CLIENT_SETTINGS;
    }

    const now = Date.now();
    const cached = providerCache.get(activeProvider);
    if (cached && cached.expiresAt > now) {
        return cached.value;
    }

    const entityInfo = activeProvider.EntityByName(BETTY_CLIENT_SETTING_ENTITY_NAME);
    if (!entityInfo) {
        // Entity not yet in metadata (e.g. before CodeGen or fresh bootstrap) — fail closed.
        return FAIL_CLOSED_BETTY_CLIENT_SETTINGS;
    }

    try {
        const rv = RunView.FromMetadataProvider(activeProvider);
        const result = await rv.RunView<{ Key: string; Value: string | null }>(
            {
                EntityName: BETTY_CLIENT_SETTING_ENTITY_NAME,
                Fields: ['Key', 'Value'],
                ResultType: 'simple',
            },
            contextUser,
        );
        if (!result.Success) {
            LogError(`[betty-client] Failed to load policy settings: ${result.ErrorMessage ?? 'unknown error'}. Failing closed.`);
            return FAIL_CLOSED_BETTY_CLIENT_SETTINGS;
        }
        const parsed = parseBettyClientSettings(result.Results ?? []);
        providerCache.set(activeProvider, { value: parsed, expiresAt: now + SETTINGS_CACHE_TTL_MS });
        return parsed;
    } catch (err) {
        LogError(`[betty-client] Exception loading policy settings: ${err instanceof Error ? err.message : String(err)}. Failing closed.`);
        return FAIL_CLOSED_BETTY_CLIENT_SETTINGS;
    }
}

/** Returns true iff Betty Local is permitted to execute local MJ data read actions. */
export function canUseLocalDataTools(settings: ResolvedBettyClientSettings): boolean {
    return settings.AllowLocalDataReads && settings.DataSharingLevel === 'local-read-only';
}

/**
 * Returns true iff `actionName` is explicitly allowlisted to run without `AllowLocalDataReads`
 * (the 3 Betty Cloud actions plus safe artifact/discovery tools that never read local DB rows).
 */
export function isAlwaysAllowedBettyAction(actionName: string): boolean {
    const key = normalizeActionToolName(actionName);
    return BETTY_CLOUD_ACTION_NAMES.has(key) || BETTY_SAFE_LOCAL_ACTION_NAMES.has(key);
}

/** Returns true iff `actionName` refers to MJ's `Execute Agent` action (exact or sanitized). */
export function isExecuteAgentAction(actionName: string): boolean {
    return normalizeActionToolName(actionName) === EXECUTE_AGENT_CANONICAL_NAME;
}

/**
 * Fail-closed classification: ANY action that is neither explicitly allowlisted (Betty Cloud /
 * safe artifact tools) nor `Execute Agent` (gated separately by `allowedDelegatedAgents`) is
 * treated as a local data/execution action requiring `AllowLocalDataReads === true`.
 */
export function isLocalDataReadAction(actionName: string): boolean {
    const key = normalizeActionToolName(actionName);
    if (!key) {
        return true;
    }
    if (BETTY_CLOUD_ACTION_NAMES.has(key) || BETTY_SAFE_LOCAL_ACTION_NAMES.has(key)) {
        return false;
    }
    if (key === EXECUTE_AGENT_CANONICAL_NAME) {
        return false;
    }
    return true;
}

/**
 * Returns true iff Betty Local is permitted to invoke or hand off to `targetAgentName`.
 * Strictly checks `settings.AllowedDelegatedAgents` (case-insensitive) so row-reading
 * local agents like `Query Builder` cannot bypass `AllowLocalDataReads = false`.
 */
export function canDelegateToAgent(
    targetAgentName: string,
    settings: ResolvedBettyClientSettings,
): boolean {
    const normalizedTarget = targetAgentName.trim().toLowerCase();
    if (!normalizedTarget) {
        return false;
    }
    return settings.AllowedDelegatedAgents.some(
        (allowed) => allowed.trim().toLowerCase() === normalizedTarget,
    );
}
