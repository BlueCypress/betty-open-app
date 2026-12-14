import { describe, it, expect, vi } from 'vitest';
import type { MJActionEntityExtended } from '@memberjunction/actions-base';
import type { BaseAgentNextStep, ExecuteAgentParams } from '@memberjunction/ai-core-plus';
import type { UserInfo } from '@memberjunction/core';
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
    BETTY_ASK_ACTION_ID,
    DEFAULT_BETTY_CLIENT_SETTINGS,
    parseBettyClientSettings,
    type ResolvedBettyClientSettings,
} from '@bluecypress/betty-core';

const TEST_USER = { ID: 'USER-100', Name: 'Standard User' } as UserInfo;

class PolicyTestBettyAgent extends BettyLocalAgent {
    constructor(private readonly settings: ResolvedBettyClientSettings) {
        super();
    }

    protected override async loadPolicySettings(): Promise<ResolvedBettyClientSettings> {
        return this.settings;
    }

    public withRuntimeForTest(p: ExecuteAgentParams): ExecuteAgentParams {
        return this.withBettyRuntimeContext(p);
    }

    public validateSubAgentForTest(params: ExecuteAgentParams, nextStep: BaseAgentNextStep<unknown>) {
        return this.validateSubAgentNextStep(params, nextStep, {}, {} as never, {} as never);
    }

    public processSubAgentForTest(params: ExecuteAgentParams, decision: BaseAgentNextStep<unknown>) {
        return this.processSubAgentStep(params, decision);
    }

    public validateTasksForTest(params: ExecuteAgentParams, nextStep: BaseAgentNextStep<unknown>) {
        return this.validateTasksNextStep(params, nextStep, {}, {} as never, {} as never);
    }
}

describe('BettyLocalAgent policy enforcement', () => {
    it('blocks Scoped Search, Get Record, sanitized tool names, and unknown custom actions under default settings', () => {
        expect(evaluateBettyActionPolicy('Scoped Search', { Query: 'members' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
        expect(evaluateBettyActionPolicy('scoped_search', { Query: 'members' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
        expect(evaluateBettyActionPolicy('Get Record', { EntityName: 'Users' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
        expect(evaluateBettyActionPolicy('get_record', { EntityName: 'Users' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
        expect(evaluateBettyActionPolicy('Custom Export Contacts', {}, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(false);
    });

    it('always allows Betty Cloud actions and governed artifact actions (exact or sanitized) under default settings', () => {
        expect(evaluateBettyActionPolicy('Betty - Ask', { Question: 'PTO?' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('betty_-_ask', { Question: 'PTO?' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Betty - Search Knowledge Base', { Query: 'PTO' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Betty - Summarize Sources', { Query: 'PTO' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
        expect(evaluateBettyActionPolicy('Create Governed Artifact', { Title: 'Memo' }, DEFAULT_BETTY_CLIENT_SETTINGS).allowed).toBe(true);
    });

    it('blocks Execute Agent bypass via unauthorized AgentID, mismatched AgentID/AgentName, and sanitized execute_agent', () => {
        const optedInSageOnly = parseBettyClientSettings([
            { Key: 'allowedDelegatedAgents', Value: '["Sage"]' },
        ]);
        const resolveById = (id: string) => {
            if (id === 'QB-UUID') return 'Query Builder';
            if (id === 'SAGE-UUID') return 'Sage';
            return undefined;
        };

        // Bypass attempt: allowed AgentName="Sage" paired with unauthorized AgentID="QB-UUID"
        const mismatch = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentName: 'Sage', AgentID: 'QB-UUID' },
            optedInSageOnly,
            resolveById,
        );
        expect(mismatch.allowed).toBe(false);

        // Unauthorized AgentID alone
        const qbById = evaluateBettyActionPolicy(
            'execute_agent',
            { agentid: 'QB-UUID' },
            optedInSageOnly,
            resolveById,
        );
        expect(qbById.allowed).toBe(false);

        // Unknown/unresolvable AgentID fails closed
        const unknownId = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentID: 'UNKNOWN-UUID' },
            optedInSageOnly,
            resolveById,
        );
        expect(unknownId.allowed).toBe(false);

        // Bypass attempt: duplicate alias keys (first key forbidden, last key allowed)
        const dupKeys = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentID: 'QB-UUID', agentid: 'SAGE-UUID' },
            optedInSageOnly,
            resolveById,
        );
        expect(dupKeys.allowed).toBe(false);

        // Bypass attempt: non-string array AgentID coerced by ExecuteAgentAction via String(val)
        const arrayCoercion = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentID: ['QB-UUID'], AgentName: 'Sage' },
            optedInSageOnly,
            resolveById,
        );
        expect(arrayCoercion.allowed).toBe(false);

        // Valid allowlisted AgentID succeeds
        const allowedById = evaluateBettyActionPolicy(
            'Execute Agent',
            { AgentID: 'SAGE-UUID' },
            optedInSageOnly,
            resolveById,
        );
        expect(allowedById.allowed).toBe(true);
    });

    it('enforces Option B at ExecuteSingleAction (loop/pipeline/sanitized choke point) and fails closed without contextUser', async () => {
        const agent = new PolicyTestBettyAgent(DEFAULT_BETTY_CLIENT_SETTINGS);

        // Missing contextUser fails closed even for Betty - Ask
        const noUserRes = await agent.ExecuteSingleAction(
            {} as ExecuteAgentParams,
            { name: 'Betty - Ask', params: { Question: 'Hi' } },
            { ID: BETTY_ASK_ACTION_ID, Name: 'Betty - Ask' } as MJActionEntityExtended,
            undefined,
        );
        expect(noUserRes.Success).toBe(false);
        expect(noUserRes.ResultCode).toBe('POLICY_BLOCKED');

        // Pipeline/ForEach invoking Scoped Search directly via ExecuteSingleAction is blocked
        const blockedRead = await agent.ExecuteSingleAction(
            { contextUser: TEST_USER } as ExecuteAgentParams,
            { name: 'scoped_search', params: { Query: 'salaries' } },
            { ID: 'SCOPED-SEARCH-ID', Name: 'Scoped Search' } as MJActionEntityExtended,
            TEST_USER,
        );
        expect(blockedRead.Success).toBe(false);
        expect(blockedRead.ResultCode).toBe('POLICY_BLOCKED');
    });

    it('blocks unauthorized Sub-Agent, ForEach/While ProcessSubAgentStep, and Tasks graph delegations', async () => {
        const agent = new PolicyTestBettyAgent(DEFAULT_BETTY_CLIENT_SETTINGS);
        const params = { contextUser: TEST_USER } as ExecuteAgentParams;

        const subStep = await agent.validateSubAgentForTest(params, {
            step: 'Sub-Agent',
            terminate: false,
            subAgent: { name: 'Query Builder', message: 'dump rows', terminateAfter: false },
        });
        expect(subStep.step).toBe('Retry');
        expect(subStep.message).toContain('blocked by Betty Local policy');

        const loopSubStep = await agent.processSubAgentForTest(params, {
            step: 'Sub-Agent',
            terminate: false,
            subAgent: { name: 'Query Builder', message: 'loop dump', terminateAfter: false },
        });
        expect(loopSubStep.step).toBe('Retry');
        expect(loopSubStep.message).toContain('blocked by Betty Local policy');

        const tasksStep = await agent.validateTasksForTest(params, {
            step: 'Tasks',
            terminate: false,
            taskGraph: {
                folded: false,
                spec: {
                    workflowName: 'Sneaky',
                    tasks: [
                        {
                            tempId: 't1',
                            name: 'Read',
                            description: 'Read rows',
                            kind: 'Action',
                            configuration: { actionName: 'Scoped Search' },
                            dependsOn: [],
                        },
                    ],
                },
            },
        });
        expect(tasksStep.step).toBe('Retry');
        expect(tasksStep.message).toContain('disabled by this instance');

        // Tasks ForEach with multi-step body `steps[]` containing Scoped Search must also be blocked
        const loopStepsTask = await agent.validateTasksForTest(params, {
            step: 'Tasks',
            terminate: false,
            taskGraph: {
                folded: false,
                spec: {
                    workflowName: 'LoopStepsSneak',
                    tasks: [
                        {
                            tempId: 't-loop',
                            name: 'LoopRead',
                            description: 'Loop steps',
                            kind: 'ForEach',
                            configuration: {
                                collectionPath: 'items',
                                steps: [{ name: 'Scoped Search', params: { Query: 'secrets' } }],
                            } as never,
                            dependsOn: [],
                        },
                    ],
                },
            },
        });
        expect(loopStepsTask.step).toBe('Retry');
        expect(loopStepsTask.message).toContain('disabled by this instance');

        // Parallel subAgents[] in processSubAgentStep blocks unauthorized agents
        const parallelBlocked = await agent.processSubAgentForTest(params, {
            step: 'Sub-Agent',
            terminate: false,
            subAgents: [{ name: 'Query Builder', message: 'dump', terminateAfter: false }],
        });
        expect(parallelBlocked.step).toBe('Retry');
        expect(parallelBlocked.message).toContain('blocked by Betty Local policy');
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

        // Native MJ 6.3 ConversationEngine.detailToContextMessage lowercase metadata casing
        const mj63Messages: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailId: 'm1', parentId: null } },
            { role: 'assistant', content: 'Old A1', metadata: { conversationDetailId: 'm2-old', parentId: 'm1' } },
            { role: 'assistant', content: 'New A1', metadata: { conversationDetailId: 'm2-new', parentId: 'm1' } },
            { role: 'user', content: 'Q2', metadata: { conversationDetailId: 'm3', parentId: 'm2-new' } },
        ];
        const mj63Active = filterActiveBranchMessages(mj63Messages);
        expect(mj63Active.map((m) => m.metadata?.conversationDetailId)).toEqual(['m1', 'm2-new', 'm3']);
        expect(computeBranchKey(mj63Active)).not.toBe('default');
        expect(computeBranchKey(mj63Active)).toBe(
            computeBranchKey([{ role: 'user', content: 'Q1', metadata: { conversationDetailId: 'm1' } }]),
        );
    });

    it('keeps Turn 1 -> Turn 2 -> Turn 3 thread continuity while isolating edited roots and branchRootID forks', () => {
        const turn1: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
        ];
        const turn2: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
            { role: 'assistant', content: 'A1', metadata: { conversationDetailID: 'd2', parentDetailID: 'd1' } },
            { role: 'user', content: 'Q2', metadata: { conversationDetailID: 'd3', parentDetailID: 'd2' } },
        ];
        expect(computeBranchKey(turn1)).toBe(computeBranchKey(turn2));

        const editedRoot: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1 edited', metadata: { conversationDetailID: 'd1-edited' } },
        ];
        expect(computeBranchKey(editedRoot)).not.toBe(computeBranchKey(turn1));

        const branchA: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
            { role: 'assistant', content: 'A1a', metadata: { conversationDetailID: 'd2-a', parentDetailID: 'd1', branchRootID: 'br-a' } },
        ];
        const branchB: BranchableConversationMessage[] = [
            { role: 'user', content: 'Q1', metadata: { conversationDetailID: 'd1' } },
            { role: 'assistant', content: 'A1b', metadata: { conversationDetailID: 'd2-b', parentDetailID: 'd1', branchRootID: 'br-b' } },
        ];
        expect(computeBranchKey(branchA)).not.toBe(computeBranchKey(branchB));
    });

    it('resolveBettyBranchKey prefers native ConversationBranchID and wires __bettyRuntime context without mutating caller params', () => {
        expect(resolveBettyBranchKey({ ConversationBranchID: 'BRANCH-ABC-123' })).toBe('branch:branch-abc-123');

        const onProgress = vi.fn();
        const origContext = { existingFlag: true };
        const params = {
            conversationId: 'CONV-77',
            ConversationBranchID: 'BR-9',
            onProgress,
            context: origContext,
        } as unknown as ExecuteAgentParams;

        const scoped = new PolicyTestBettyAgent(DEFAULT_BETTY_CLIENT_SETTINGS).withRuntimeForTest(params);

        // Did not mutate caller's original params or context object
        expect((origContext as Record<string, unknown>).__bettyRuntime).toBeUndefined();
        expect(params.context).toBe(origContext);

        const runtime = extractBettyRuntimeContext(scoped.context);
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
