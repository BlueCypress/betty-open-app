import { createHash } from 'node:crypto';

export interface BranchableConversationMessage {
    role: string;
    content: unknown;
    metadata?: {
        /** Native MJ 6.3 `ConversationEngine.detailToContextMessage` property name. */
        conversationDetailId?: string;
        /** Legacy/alias property name supported for custom callers. */
        conversationDetailID?: string;
        /** Native MJ 6.3 `ConversationEngine.detailToContextMessage` property name. */
        parentId?: string | null;
        /** Legacy/alias property name supported for custom callers. */
        parentDetailID?: string | null;
        isHidden?: boolean;
        isDeleted?: boolean;
        isSuperseded?: boolean;
        branchRootID?: string | null;
        branchRootId?: string | null;
        [key: string]: unknown;
    };
}

function getDetailId(msg: BranchableConversationMessage): string | undefined {
    const raw = msg.metadata?.conversationDetailId ?? msg.metadata?.conversationDetailID;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim().toLowerCase() : undefined;
}

function getParentId(msg: BranchableConversationMessage): string | undefined {
    const raw = msg.metadata?.parentId ?? msg.metadata?.parentDetailID;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim().toLowerCase() : undefined;
}

function getBranchRootId(msg: BranchableConversationMessage): string | undefined {
    const raw = msg.metadata?.branchRootId ?? msg.metadata?.branchRootID;
    return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim().toLowerCase() : undefined;
}

/**
 * Filters a raw MJ conversation message list down to live, on-branch turns only
 * (excluding soft-deleted, hidden, or superseded regeneration branches).
 *
 * Supports MJ 6.3's native `metadata.conversationDetailId` / `metadata.parentId` as well as
 * `conversationDetailID` / `parentDetailID`, walking backward from the latest live message
 * along its ancestor chain so edited or regenerated sibling branches never leak into Betty Cloud.
 */
export function filterActiveBranchMessages<T extends BranchableConversationMessage>(
    messages: readonly T[],
): T[] {
    const live = messages.filter(
        (m) => !m.metadata?.isDeleted && !m.metadata?.isHidden && !m.metadata?.isSuperseded,
    );
    if (live.length <= 1) {
        return [...live];
    }

    const byId = new Map<string, T>();
    let hasLineage = false;
    for (const msg of live) {
        const id = getDetailId(msg);
        if (id) {
            byId.set(id, msg);
            if (getParentId(msg)) {
                hasLineage = true;
            }
        }
    }

    if (!hasLineage) {
        return [...live];
    }

    // Walk backward from the latest live message with an ID along its parentId chain.
    const leaf = [...live].reverse().find((m) => getDetailId(m) !== undefined);
    if (!leaf) {
        return [...live];
    }

    const onBranchIds = new Set<string>();
    const visited = new Set<string>();
    let cursor: T | undefined = leaf;
    while (cursor) {
        const id = getDetailId(cursor);
        if (!id || visited.has(id)) {
            break;
        }
        visited.add(id);
        onBranchIds.add(id);
        const parentId = getParentId(cursor);
        cursor = parentId ? byId.get(parentId) : undefined;
    }

    return live.filter((m) => {
        const id = getDetailId(m);
        // Keep system/synthetic messages without a conversationDetailId alongside the active branch.
        return !id || onBranchIds.has(id);
    });
}

/**
 * Computes a deterministic branch key for an active message chain so `betty_client.ConversationThread`
 * maps `(UserID, MJConversationID, BranchKey) -> BettyConversationID`.
 *
 * Stability & isolation rules:
 * 1. If any message carries `metadata.branchRootId` / `branchRootID`, hash the **latest**
 *    branch root — constant across turns on that branch and unique across forks.
 * 2. Otherwise, hash the **root ancestor** (`conversationDetailId` / `conversationDetailID` of the
 *    earliest message on the active branch) — constant across Turn 1 `[U1]`, Turn 2 `[U1, A1, U2]`,
 *    Turn N while producing a new key if the root turn is edited/replaced. (In MJ 6.3, branched
 *    conversations also pass `ExecuteAgentParams.ConversationBranchID`, which `resolveBettyBranchKey`
 *    prefers ahead of this fallback.)
 */
export function computeBranchKey(activeMessages: readonly BranchableConversationMessage[]): string {
    let latestBranchRootId: string | undefined;
    let firstMessageToken: string | undefined;

    for (const msg of activeMessages) {
        const branchRoot = getBranchRootId(msg);
        if (branchRoot) {
            latestBranchRootId = branchRoot;
        }
        if (!firstMessageToken) {
            const detailId = getDetailId(msg);
            if (detailId) {
                firstMessageToken = `${msg.role}:${detailId}`;
            }
        }
    }

    if (latestBranchRootId) {
        return createHash('sha256').update(`root:${latestBranchRootId}`, 'utf8').digest('hex').slice(0, 32);
    }
    if (!firstMessageToken) {
        return 'default';
    }
    return createHash('sha256').update(firstMessageToken, 'utf8').digest('hex').slice(0, 32);
}
