import {
    LogError,
    Metadata,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type UserInfo,
} from '@memberjunction/core';
import { UserCache } from '@memberjunction/generic-database-provider';
import { EscapeSQLString } from '@memberjunction/global';

export const BETTY_CONVERSATION_THREAD_ENTITY_NAME = 'Betty Client: Conversation Threads';

/**
 * Runtime context stamped by `BettyLocalAgent` onto `RunActionParams.Context.__bettyRuntime`
 * so `BettyAskAction` can resolve/persist branch-safe Betty Cloud thread IDs and relay live
 * SSE progress events to MJ Explorer.
 */
export interface BettyActionRuntimeContext {
    mjConversationId?: string;
    branchKey?: string;
    onProgress?: (message: string, stage?: string) => void;
}

export interface ConversationThreadRecord {
    ID?: string;
    UserID: string;
    MJConversationID: string;
    BranchKey: string;
    BettyConversationID: string;
}

export interface ConversationThreadStore {
    findBettyConversationId(
        mjConversationId: string,
        branchKey: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<string | undefined>;

    saveBettyConversationId(
        mjConversationId: string,
        branchKey: string,
        bettyConversationId: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<void>;

    /**
     * Verifies whether an explicit caller-supplied `BettyConversationID` belongs to `contextUser`
     * in `betty_client.ConversationThread` (prevents cross-user remote thread hijacking).
     */
    isOwnedByUser(
        bettyConversationId: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<boolean>;
}

/**
 * Confirms `contextUser` has read access to the target `MJ: Conversations` record under MJ's
 * own entity permissions & RLS before reading or persisting a `betty_client.ConversationThread`.
 */
async function userCanAccessConversation(
    mjConversationId: string,
    contextUser: UserInfo,
    provider: IMetadataProvider,
): Promise<boolean> {
    if (!provider.EntityByName('MJ: Conversations')) {
        return false;
    }
    const rv = RunView.FromMetadataProvider(provider);
    const res = await rv.RunView<{ ID: string }>(
        {
            EntityName: 'MJ: Conversations',
            ExtraFilter: `ID='${EscapeSQLString(mjConversationId)}'`,
            Fields: ['ID'],
            ResultType: 'simple',
            MaxRows: 1,
        },
        contextUser,
    );
    return Boolean(res.Success && res.Results && res.Results.length > 0);
}

/**
 * Resolves the privileged user used strictly for reading/writing user-scoped
 * `betty_client.ConversationThread` rows AFTER `contextUser` ownership has been verified.
 *
 * `betty_client.ConversationThread` grants zero direct `UI` permissions so standard users
 * cannot dump other users' remote Betty thread IDs via GraphQL `RunView`. Every query below
 * filters explicitly by `UserID='${EscapeSQLString(contextUser.ID)}'`.
 */
function resolveThreadStoreWriteUser(contextUser: UserInfo): UserInfo {
    return UserCache.Instance.GetSystemUser() ?? contextUser;
}

/**
 * Default entity-backed store over `betty_client.ConversationThread` (`Betty Client: Conversation Threads`).
 * Enforces user-scoped isolation (`UserID` + `MJ: Conversations` read check as `contextUser`) while
 * failing softly on transient DB errors so chat remains available.
 */
export const defaultConversationThreadStore: ConversationThreadStore = {
    async findBettyConversationId(
        mjConversationId: string,
        branchKey: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<string | undefined> {
        const activeProvider = provider ?? Metadata.Provider;
        const userId = contextUser?.ID?.trim();
        if (!userId || !activeProvider || !activeProvider.EntityByName(BETTY_CONVERSATION_THREAD_ENTITY_NAME)) {
            return undefined;
        }
        const conv = mjConversationId.trim();
        const branch = branchKey.trim();
        if (!conv || !branch) {
            return undefined;
        }

        try {
            if (!(await userCanAccessConversation(conv, contextUser, activeProvider))) {
                return undefined;
            }
            const storeUser = resolveThreadStoreWriteUser(contextUser);
            const rv = RunView.FromMetadataProvider(activeProvider);
            const res = await rv.RunView<ConversationThreadRecord>(
                {
                    EntityName: BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    ExtraFilter:
                        `UserID='${EscapeSQLString(userId)}' ` +
                        `AND MJConversationID='${EscapeSQLString(conv)}' ` +
                        `AND BranchKey='${EscapeSQLString(branch)}'`,
                    Fields: ['BettyConversationID'],
                    ResultType: 'simple',
                    MaxRows: 1,
                },
                storeUser,
            );
            if (!res.Success) {
                return undefined;
            }
            const id = res.Results?.[0]?.BettyConversationID?.trim();
            return id || undefined;
        } catch (err) {
            LogError(`[betty-server] Could not look up ConversationThread: ${err instanceof Error ? err.message : String(err)}`);
            return undefined;
        }
    },

    async saveBettyConversationId(
        mjConversationId: string,
        branchKey: string,
        bettyConversationId: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<void> {
        const activeProvider = provider ?? Metadata.Provider;
        const userId = contextUser?.ID?.trim();
        if (!userId || !activeProvider || !activeProvider.EntityByName(BETTY_CONVERSATION_THREAD_ENTITY_NAME)) {
            return;
        }
        const conv = mjConversationId.trim();
        const branch = branchKey.trim();
        const bettyId = bettyConversationId.trim();
        if (!conv || !branch || !bettyId) {
            return;
        }

        try {
            if (!(await userCanAccessConversation(conv, contextUser, activeProvider))) {
                LogError(`[betty-server] Refused saving ConversationThread: user ${userId} cannot access conversation ${conv}.`);
                return;
            }
            const storeUser = resolveThreadStoreWriteUser(contextUser);
            const rv = RunView.FromMetadataProvider(activeProvider);
            const existing = await rv.RunView<BaseEntity>(
                {
                    EntityName: BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    ExtraFilter:
                        `UserID='${EscapeSQLString(userId)}' ` +
                        `AND MJConversationID='${EscapeSQLString(conv)}' ` +
                        `AND BranchKey='${EscapeSQLString(branch)}'`,
                    ResultType: 'entity_object',
                    MaxRows: 1,
                },
                storeUser,
            );

            let row = existing.Success ? existing.Results?.[0] : undefined;
            if (row) {
                if (String(row.Get('BettyConversationID') ?? '').trim() === bettyId) {
                    return;
                }
                row.Set('BettyConversationID', bettyId);
            } else {
                row = await activeProvider.GetEntityObject<BaseEntity>(
                    BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    storeUser,
                );
                row.NewRecord();
                row.Set('UserID', userId);
                row.Set('MJConversationID', conv);
                row.Set('BranchKey', branch);
                row.Set('BettyConversationID', bettyId);
            }

            const saved = await row.Save();
            if (!saved) {
                LogError(
                    `[betty-server] Failed to save ConversationThread (${conv}, ${branch}): ` +
                        (row.LatestResult?.CompleteMessage ?? 'unknown error'),
                );
            }
        } catch (err) {
            LogError(`[betty-server] Exception saving ConversationThread: ${err instanceof Error ? err.message : String(err)}`);
        }
    },

    async isOwnedByUser(
        bettyConversationId: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<boolean> {
        const activeProvider = provider ?? Metadata.Provider;
        const userId = contextUser?.ID?.trim();
        const bettyId = bettyConversationId.trim();
        if (!userId || !bettyId || !activeProvider || !activeProvider.EntityByName(BETTY_CONVERSATION_THREAD_ENTITY_NAME)) {
            return false;
        }
        try {
            const storeUser = resolveThreadStoreWriteUser(contextUser);
            const rv = RunView.FromMetadataProvider(activeProvider);
            const res = await rv.RunView<{ ID: string }>(
                {
                    EntityName: BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    ExtraFilter:
                        `UserID='${EscapeSQLString(userId)}' ` +
                        `AND BettyConversationID='${EscapeSQLString(bettyId)}'`,
                    Fields: ['ID'],
                    ResultType: 'simple',
                    MaxRows: 1,
                },
                storeUser,
            );
            return Boolean(res.Success && res.Results && res.Results.length > 0);
        } catch (err) {
            LogError(`[betty-server] Could not verify ConversationThread ownership: ${err instanceof Error ? err.message : String(err)}`);
            return false;
        }
    },
};

/**
 * Extracts `__bettyRuntime` (and fallback `ConversationID`) from `RunActionParams.Context`.
 */
export function extractBettyRuntimeContext(context: unknown): BettyActionRuntimeContext {
    if (!context || typeof context !== 'object') {
        return {};
    }
    const record = context as Record<string, unknown>;
    const nested = record.__bettyRuntime;
    const runtime = nested && typeof nested === 'object' ? (nested as Record<string, unknown>) : undefined;

    const mjConversationId =
        (typeof runtime?.mjConversationId === 'string' && runtime.mjConversationId.trim()) ||
        (typeof record.ConversationID === 'string' && record.ConversationID.trim()) ||
        undefined;
    const branchKey =
        (typeof runtime?.branchKey === 'string' && runtime.branchKey.trim()) || undefined;
    const onProgress =
        typeof runtime?.onProgress === 'function'
            ? (runtime.onProgress as (message: string, stage?: string) => void)
            : undefined;

    return { mjConversationId, branchKey, onProgress };
}
