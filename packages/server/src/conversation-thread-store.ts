import {
    LogError,
    Metadata,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type UserInfo,
} from '@memberjunction/core';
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
}

/**
 * Default entity-backed store over `betty_client.ConversationThread` (`Betty Client: Conversation Threads`).
 * Fails softly (logs and returns undefined) so a missing entity or transient DB error never breaks chat.
 */
export const defaultConversationThreadStore: ConversationThreadStore = {
    async findBettyConversationId(
        mjConversationId: string,
        branchKey: string,
        contextUser: UserInfo,
        provider?: IMetadataProvider,
    ): Promise<string | undefined> {
        const activeProvider = provider ?? Metadata.Provider;
        if (!activeProvider || !activeProvider.EntityByName(BETTY_CONVERSATION_THREAD_ENTITY_NAME)) {
            return undefined;
        }
        const safeConv = EscapeSQLString(mjConversationId.trim());
        const safeBranch = EscapeSQLString(branchKey.trim());
        if (!safeConv || !safeBranch) {
            return undefined;
        }

        try {
            const rv = RunView.FromMetadataProvider(activeProvider);
            const res = await rv.RunView<ConversationThreadRecord>(
                {
                    EntityName: BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    ExtraFilter: `MJConversationID='${safeConv}' AND BranchKey='${safeBranch}'`,
                    Fields: ['BettyConversationID'],
                    ResultType: 'simple',
                    MaxRows: 1,
                },
                contextUser,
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
        if (!activeProvider || !activeProvider.EntityByName(BETTY_CONVERSATION_THREAD_ENTITY_NAME)) {
            return;
        }
        const conv = mjConversationId.trim();
        const branch = branchKey.trim();
        const bettyId = bettyConversationId.trim();
        if (!conv || !branch || !bettyId) {
            return;
        }

        try {
            const rv = RunView.FromMetadataProvider(activeProvider);
            const existing = await rv.RunView<BaseEntity>(
                {
                    EntityName: BETTY_CONVERSATION_THREAD_ENTITY_NAME,
                    ExtraFilter: `MJConversationID='${EscapeSQLString(conv)}' AND BranchKey='${EscapeSQLString(branch)}'`,
                    ResultType: 'entity_object',
                    MaxRows: 1,
                },
                contextUser,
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
                    contextUser,
                );
                row.NewRecord();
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

    return {
        mjConversationId,
        branchKey,
        onProgress,
    };
}
