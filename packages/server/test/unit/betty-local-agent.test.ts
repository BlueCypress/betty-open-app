import { describe, it, expect, vi } from 'vitest';
import type { ExecuteAgentParams } from '@memberjunction/ai-core-plus';
import {
    computeBranchKey,
    filterActiveBranchMessages,
    type BranchableConversationMessage,
} from '../../src/conversation-history-filter.js';
import {
    BettyLocalAgent,
    evaluateBettyActionPolicy,
    evaluateBettyHandoffPolicy,
    resolveBettyBranchKey,
} from '../../src/betty-local-agent.js';
import { extractBettyRuntimeContext } from '../../src/conversation-thread-store.js';
import {
    DEFAULT_BETTY_CLIENT_SETTINGS,
    parseBettyClientSettings,
} from '@bluecypress/betty-core';

describe('BettyLocalAgent policy enforcement', () => {
    it('blocks Scoped Search and Get Record under default fail-closed settings', () => {
        expect(evaluateBettyActionPolicy('Scoped Search', { Query: 'members' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
        expect(evaluateBettyActionPolicy('Get Record', { EntityName: 'Users' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
    });

    it('always allows Betty Cloud actions and governed artifact actions under default settings', () => {
        expect(evaluateBettyActionPolicy('Betty - Ask', { Question: 'PTO?' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Betty - Search Knowledge Base', { Query: 'PTO' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Create Governed Artifact', { Title: 'Memo' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
    });

    it('blocks Execute Agent calls to Query Builder (and any non-allowlisted agent) even when local data reads are off', () => {
        const qb = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentName: 'Query Builder' },
            DEFAULT_BETTY_CLIENT_SETTINGS,
        );
        expect(qb.allowed).toBe(false);

        const missingName = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentID: 'some-uuid' },
            DEFAULT_BETTY_CLIENT_SETTINGS,
        );
        expect(missingName.allowed).toBe(false);
    });

    it('allows opted-in local data reads and explicitly allowlisted delegated agents', () => {
        const optedIn = parseBettyClientSettings([
            { Key: 'allowLocalDataReads', Value: 'true' },
            { Key: 'dataSharingLevel', Value: 'local-read-only' },
            { Key: 'allowedDelegatedAgents', Value: '["Sage"]' },
        ]);

        expect(evaluateBettyActionPolicy('Scoped Search', { Query: 'events' }, optedIn).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Execute Agent', { AgentName: 'Sage' }, optedIn).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Execute Agent', { AgentName: 'Query Builder' }, optedIn).allowed).toBe(false);
        expect(evaluateBettyHandoffPolicy('Sage', optedIn).allowed).toBe(true);
        expect(evaluateBettyHandoffPolicy('Query Builder', optedIn).allowed).toBe(false);
    });
});

describe('conversation-history-filter (branch safety)', () => {
    it('filters out deleted, hidden, and superseded sibling regeneration branches', () => {
        const messages: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1', parentDetailID: null } },
            { role: 'assistant', content: 'Old A1', metadata: { conversationDetailID: 'd2-old', parentDetailID: 'd1' } },
            { role: 'assistant', content: 'Regenerated A1', metadata: { conversationDetailID: 'd2-new', parentDetailID: 'd1' } },
            { role: 'user', content: 'Q2', metadata: { conversationDetailID: 'd3', parentDetailID: 'd2-new' } },
            { role: 'assistant', content: 'Deleted', metadata: { conversationDetailID: 'd4', parentDetailID: 'd3', isDeleted: true } },
        ];

        const active = filterActiveBranchMessages(messages);
        expect(active.map((m) => m.metadata?.conversationDetailID)).toEqual(['d1', 'd2-new', 'd3']);
    });

    it('produces distinct branch keys when a conversation forks on regeneration', () => {
        const branchA: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
            { role: 'assistant', content: 'A1a', metadata: { conversationDetailID: 'd2-a', parentDetailID: 'd1' } },
        ];
        const branchB: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
            { role: 'assistant', content: 'A1b', metadata: { conversationDetailID: 'd2-b', parentDetailID: 'd1' } },
        ];

        expect(computeBranchKey(branchA)).not.toBe(computeBranchKey(branchB));
    });

    it('resolveBettyBranchKey prefers native ConversationBranchID and wires __bettyRuntime context', () => {
        expect(resolveBettyBranchKey({ ConversationBranchID: 'BRANCH-ABC-123' })).toBe('branch:branch-abc-123');

        const onProgress = vi.fn();
        const origContext = { existingFlag: true };
        const params = {
            conversationId: 'CONV-77',
            ConversationBranchID: 'BR-9',
            onProgress,
            context: origContext,
        } as unknown as ExecuteAgentParams;

        class TestBettyAgent extends BettyLocalAgent {
            public attachForTest(p: ExecuteAgentParams): void {
                this.attachBettyRuntimeContext(p);
            }
        }
        new TestBettyAgent().attachForTest(params);

        // Did not mutate caller's original context object
        expect((origContext as Record<string, unknown>).__bettyRuntime).toBeUndefined();

        const runtime = extractBettyRuntimeContext(params.context);
        expect(runtime.mjConversationId).toBe('CONV-77');
        expect(runtime.branchKey).toBe('branch:br-9');
        runtime.onProgress?.('Searching Betty...', 'retrieval');
        expect(onProgress).toHaveBeenCalledWith(
            expect.objectContaining({
                step: 'action_execution',
                message: 'Searching Betty...',
                displayMode: 'live',
            }),
        );
    });
});
