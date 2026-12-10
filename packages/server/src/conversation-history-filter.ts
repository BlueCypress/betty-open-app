import { createHash } from 'node:crypto';

export interface BranchableConversationMessage {
    role: string;
    content: unknown;
    metadata?: {
        conversationDetailID?: string;
        parentDetailID?: string | null;
        isHidden?: boolean;
        isDeleted?: boolean;
        isSuperseded?: boolean;
        branchRootID?: string | null;
        [key: string]: unknown;
    };
}

/**
 * Filters a raw MJ conversation message list down to live, on-branch turns only
 * (excluding soft-deleted, hidden, or superseded regeneration branches).
 *
 * When messages carry `conversationDetailID` and `parentDetailID`, walks backward
 * from the latest live message to keep only its direct ancestor chain so edited or
 * regenerated sibling branches never leak into Betty Cloud context.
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
        const id = msg.metadata?.conversationDetailID;
        if (typeof id === 'string' && id.trim().length > 0) {
            byId.set(id.trim().toLowerCase(), msg);
            if (typeof msg.metadata?.parentDetailID === 'string' && msg.metadata.parentDetailID.trim().length > 0) {
                hasLineage = true;
            }
        }
    }

    if (!hasLineage) {
        return [...live];
    }

    // Walk backward from the latest live message with an ID along its parentDetailID chain.
    const leaf = [...live].reverse().find((m) => typeof m.metadata?.conversationDetailID === 'string');
    if (!leaf?.metadata?.conversationDetailID) {
        return [...live];
    }

    const onBranchIds = new Set<string>();
    const visited = new Set<string>();
    let cursor: T | undefined = leaf;
    while (cursor) {
        const id: string | undefined = cursor.metadata?.conversationDetailID?.trim().toLowerCase();
        if (!id || visited.has(id)) {
            break;
        }
        visited.add(id);
        onBranchIds.add(id);
        const parentId: string | undefined = cursor.metadata?.parentDetailID?.trim().toLowerCase();
        cursor = parentId ? byId.get(parentId) : undefined;
    }

    return live.filter((m) => {
        const id = m.metadata?.conversationDetailID?.trim().toLowerCase();
        // Keep system/synthetic messages without a conversationDetailID alongside the active branch.
        return !id || onBranchIds.has(id);
    });
}

/**
 * Computes a deterministic branch key for an active message chain so `betty_client.ConversationThread`
 * maps `(MJConversationID, BranchKey) -> BettyConversationID`.
 *
 * When a user regenerates or edits an earlier turn, the root ancestor sequence before the latest
 * turn changes (or starts a new branch root), producing a distinct branch key so Betty Cloud
 * never reuses a stale sibling branch's server-side thread.
 */
export function computeBranchKey(activeMessages: readonly BranchableConversationMessage[]): string {
    const lineageTokens: string[] = [];
    for (const msg of activeMessages) {
        if (msg.metadata?.branchRootID) {
            lineageTokens.push(`root:${msg.metadata.branchRootID.trim().toLowerCase()}`);
        } else if (msg.metadata?.conversationDetailID) {
            lineageTokens.push(`${msg.role}:${msg.metadata.conversationDetailID.trim().toLowerCase()}`);
        }
    }
    if (lineageTokens.length === 0) {
        return 'default';
    }
    // Use the first branch point (root + parent chain excluding only the brand-new trailing user turn
    // if there are multiple turns) so consecutive turns on the SAME branch share a key while a fork changes it.
    const seed = lineageTokens.length > 1 ? lineageTokens.slice(0, 2).join('|') : lineageTokens[0];
    return createHash('sha256').update(seed, 'utf8').digest('hex').slice(0, 32);
}
