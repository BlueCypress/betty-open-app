/**
 * Pure, browser-safe domain logic for the Betty Admin Settings screen.
 * Keeps every policy invariant, row-reading risk check, permission check, and diff
 * calculation 100% unit-testable without Angular TestBed or DOM dependencies.
 */

export type BettyDataSharingLevel = 'none' | 'local-read-only';

export const BETTY_ADMIN_SETTING_ENTITY_NAME = 'Betty Client: Settings';
export const BETTY_ADMINISTRATOR_ROLE_NAME = 'Betty Administrator';

export const BETTY_ADMIN_SETTING_KEYS = {
    AllowLocalDataReads: 'allowLocalDataReads',
    DataSharingLevel: 'dataSharingLevel',
    AllowedDelegatedAgents: 'allowedDelegatedAgents',
} as const;

/**
 * Local MJ agents known to query and return database rows to an LLM.
 * Admins receive an explicit egress warning if any of these are added to `allowedDelegatedAgents`.
 */
export const KNOWN_ROW_READING_AGENTS: ReadonlySet<string> = new Set([
    'query builder',
    'database research agent',
    'data exploration agent',
    'sql agent',
]);

export interface BettySettingRowRecord {
    ID: string;
    Key: string;
    Value: string | null;
}

export interface BettyAdminSettingsFormState {
    AllowLocalDataReads: boolean;
    DataSharingLevel: BettyDataSharingLevel;
    AllowedDelegatedAgents: string[];
}

export interface ParsedSettingsResult {
    State: BettyAdminSettingsFormState;
    Warnings: string[];
}

export interface BettySettingsCapabilities {
    CanView: boolean;
    CanSave: boolean;
    DisabledReason: string | null;
}

export interface BettySettingUpsert {
    ID?: string;
    Key: string;
    Value: string;
}

export interface EntityPermissionSnapshot {
    CanRead?: boolean;
    CanCreate?: boolean;
    CanUpdate?: boolean;
}

export const DEFAULT_BETTY_ADMIN_FORM_STATE: BettyAdminSettingsFormState = {
    AllowLocalDataReads: false,
    DataSharingLevel: 'none',
    AllowedDelegatedAgents: [],
};

/** Evaluates whether the signed-in user can view and/or edit `Betty Client: Settings`. */
export function CheckBettySettingsCapabilities(
    perms: EntityPermissionSnapshot | null | undefined,
): BettySettingsCapabilities {
    if (!perms || !perms.CanRead) {
        return {
            CanView: false,
            CanSave: false,
            DisabledReason: 'You do not have permission to view Betty Local settings. Ask an administrator for the Betty Administrator or Developer role.',
        };
    }
    if (!perms.CanUpdate) {
        return {
            CanView: true,
            CanSave: false,
            DisabledReason: 'Read-only access: updating Betty Local policy requires Update permission on Betty Client: Settings.',
        };
    }
    return {
        CanView: true,
        CanSave: true,
        DisabledReason: null,
    };
}

/** Parses raw `betty_client.Setting` rows into form state, surfacing any corrupt values as warnings. */
export function ParseBettySettingsFormState(
    rows: readonly BettySettingRowRecord[],
): ParsedSettingsResult {
    const byKey = new Map<string, string>();
    for (const row of rows) {
        if (row.Key && typeof row.Value === 'string') {
            byKey.set(row.Key.trim().toLowerCase(), row.Value.trim());
        }
    }

    const warnings: string[] = [];

    const rawAllow = byKey.get(BETTY_ADMIN_SETTING_KEYS.AllowLocalDataReads.toLowerCase())?.toLowerCase();
    const allowFlag = rawAllow === 'true';

    const rawSharing = byKey.get(BETTY_ADMIN_SETTING_KEYS.DataSharingLevel.toLowerCase())?.toLowerCase();
    let dataSharingLevel: BettyDataSharingLevel = 'none';
    if (rawSharing === 'local-read-only') {
        dataSharingLevel = 'local-read-only';
    } else if (rawSharing && rawSharing !== 'none') {
        warnings.push(`Unrecognized dataSharingLevel "${rawSharing}" in database; treated as "none" (fail-closed).`);
    }

    if (allowFlag && dataSharingLevel !== 'local-read-only') {
        warnings.push('allowLocalDataReads is true while dataSharingLevel is "none"; local reads remain blocked until both are enabled.');
    }

    const rawAgents = byKey.get(BETTY_ADMIN_SETTING_KEYS.AllowedDelegatedAgents.toLowerCase());
    let allowedAgents: string[] = [];
    if (rawAgents) {
        try {
            const parsed = JSON.parse(rawAgents) as unknown;
            if (Array.isArray(parsed)) {
                allowedAgents = DedupeAgentNames(
                    parsed.filter((item): item is string => typeof item === 'string'),
                );
            } else {
                warnings.push('allowedDelegatedAgents is not a JSON array; reset to empty list in form.');
            }
        } catch {
            warnings.push('allowedDelegatedAgents contains invalid JSON; reset to empty list in form.');
        }
    }

    return {
        State: {
            AllowLocalDataReads: allowFlag && dataSharingLevel === 'local-read-only',
            DataSharingLevel: dataSharingLevel,
            AllowedDelegatedAgents: allowedAgents,
        },
        Warnings: warnings,
    };
}

/** Keeps `AllowLocalDataReads` and `DataSharingLevel` synchronized when toggled in the UI. */
export function NormalizeBettyPolicyToggle(
    state: BettyAdminSettingsFormState,
    allowLocalDataReads: boolean,
): BettyAdminSettingsFormState {
    return {
        AllowLocalDataReads: allowLocalDataReads,
        DataSharingLevel: allowLocalDataReads ? 'local-read-only' : 'none',
        AllowedDelegatedAgents: [...state.AllowedDelegatedAgents],
    };
}

/** Returns true iff `agentName` is a known row-reading local agent (e.g. Query Builder). */
export function IsRowReadingAgent(agentName: string): boolean {
    return KNOWN_ROW_READING_AGENTS.has(agentName.trim().toLowerCase());
}

/** Returns any row-reading agents currently selected in `allowedDelegatedAgents`. */
export function FindSelectedRowReadingAgents(allowedAgents: readonly string[]): string[] {
    return allowedAgents.filter((name) => IsRowReadingAgent(name));
}

/** Deduplicates and trims agent names case-insensitively while preserving display casing. */
export function DedupeAgentNames(names: readonly string[]): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of names) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        const lower = trimmed.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        out.push(trimmed);
    }
    return out;
}

/** Computes the exact minimal set of `betty_client.Setting` updates/inserts needed to persist `nextState`. */
export function ComputeBettySettingsUpserts(
    existingRows: readonly BettySettingRowRecord[],
    nextState: BettyAdminSettingsFormState,
): BettySettingUpsert[] {
    const effectiveSharing: BettyDataSharingLevel = nextState.AllowLocalDataReads ? 'local-read-only' : 'none';
    const desired: Array<[string, string]> = [
        [BETTY_ADMIN_SETTING_KEYS.AllowLocalDataReads, nextState.AllowLocalDataReads ? 'true' : 'false'],
        [BETTY_ADMIN_SETTING_KEYS.DataSharingLevel, effectiveSharing],
        [BETTY_ADMIN_SETTING_KEYS.AllowedDelegatedAgents, JSON.stringify(DedupeAgentNames(nextState.AllowedDelegatedAgents))],
    ];

    const byKey = new Map<string, BettySettingRowRecord>();
    for (const row of existingRows) {
        byKey.set(row.Key.trim().toLowerCase(), row);
    }

    const upserts: BettySettingUpsert[] = [];
    for (const [key, value] of desired) {
        const match = byKey.get(key.toLowerCase());
        if (!match) {
            upserts.push({ Key: key, Value: value });
        } else if (match.Key !== key || (match.Value ?? '').trim() !== value) {
            upserts.push({ ID: match.ID, Key: key, Value: value });
        }
    }
    return upserts;
}

/** Returns true iff `current` differs from `baseline` and has unsaved edits. */
export function HasUnsavedBettySettingsChanges(
    baseline: BettyAdminSettingsFormState,
    current: BettyAdminSettingsFormState,
): boolean {
    if (baseline.AllowLocalDataReads !== current.AllowLocalDataReads) return true;
    if (baseline.DataSharingLevel !== current.DataSharingLevel) return true;
    const baseList = DedupeAgentNames(baseline.AllowedDelegatedAgents);
    const curList = DedupeAgentNames(current.AllowedDelegatedAgents);
    if (baseList.length !== curList.length) return true;
    return baseList.some((name, idx) => name !== curList[idx]);
}
