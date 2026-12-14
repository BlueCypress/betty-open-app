import { describe, it, expect, vi } from 'vitest';
import type { RunActionParams } from '@memberjunction/actions-base';
import type { UserInfo } from '@memberjunction/core';
import { BettyApiError, BettyClient, type BettySendMessageOptions } from '@bluecypress/betty-client';
import { BettyAskAction } from '../../src/actions/betty-ask.action.js';
import { BettySearchAction } from '../../src/actions/betty-search.action.js';
import { BettySummarizeAction } from '../../src/actions/betty-summarize.action.js';
import type { ConversationThreadStore } from '../../src/conversation-thread-store.js';

function makeParams(
    entries: Array<{ Name: string; Value: unknown; Type?: 'Input' | 'Output' | 'Both' }>,
    overrides?: Partial<RunActionParams>,
): RunActionParams {
    return {
        Action: {} as RunActionParams['Action'],
        ContextUser: { ID: 'USER-1234', Name: 'Test User' } as UserInfo,
        Filters: [],
        Params: entries.map((e) => ({ Name: e.Name, Value: e.Value, Type: e.Type ?? 'Input' })),
        ...overrides,
    };
}

const noopThreadStore: ConversationThreadStore = {
    findBettyConversationId: vi.fn().mockResolvedValue(undefined),
    saveBettyConversationId: vi.fn().mockResolvedValue(undefined),
    isOwnedByUser: vi.fn().mockResolvedValue(false),
};

class TestAskAction extends BettyAskAction {
    constructor(
        private readonly mockClient: BettyClient,
        private readonly mockThreadStore: ConversationThreadStore = noopThreadStore,
    ) {
        super();
    }
    protected override async resolveClient(): Promise<{ client: BettyClient }> {
        return { client: this.mockClient };
    }
    protected override getThreadStore(): ConversationThreadStore {
        return this.mockThreadStore;
    }
    public runForTest(params: RunActionParams) {
        return this.InternalRunAction(params);
    }
}

class TestSearchAction extends BettySearchAction {
    constructor(private readonly mockClient: BettyClient) {
        super();
    }
    protected override async resolveClient(): Promise<{ client: BettyClient }> {
        return { client: this.mockClient };
    }
    public runForTest(params: RunActionParams) {
        return this.InternalRunAction(params);
    }
}

class TestSummarizeAction extends BettySummarizeAction {
    constructor(private readonly mockClient: BettyClient) {
        super();
    }
    protected override async resolveClient(): Promise<{ client: BettyClient }> {
        return { client: this.mockClient };
    }
    public runForTest(params: RunActionParams) {
        return this.InternalRunAction(params);
    }
}

describe('Betty Cloud actions', () => {
    it('BettyAskAction returns Response, References, and BettyConversationID outputs', async () => {
        const client = {
            sendMessage: vi.fn().mockResolvedValue({
                conversationId: 'betty-conv-1',
                messageId: 'betty-msg-1',
                response: 'Renewal is due June 30.',
                references: [{ title: 'Membership Policy', url: 'https://acme.org/membership', contentItemId: 'ci-7' }],
            }),
        } as unknown as BettyClient;

        const action = new TestAskAction(client);
        const params = makeParams([
            { Name: 'Question', Value: 'When is renewal due?' },
            { Name: 'Context', Value: 'Annual renewal' },
        ]);

        const res = await action.runForTest(params);
        expect(res.Success).toBe(true);
        expect(res.ResultCode).toBe('SUCCESS');
        expect(params.Params.find((p) => p.Name === 'Response')?.Value).toBe('Renewal is due June 30.');
        expect(params.Params.find((p) => p.Name === 'BettyConversationID')?.Value).toBe('betty-conv-1');
        expect(client.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                message: 'When is renewal due?',
                endUserId: 'USER-1234',
                context: { text: 'Annual renewal' },
                stream: false,
            }),
        );
    });

    it('BettyAskAction resolves & persists branch-scoped BettyConversationID, relays SSE progress, and forwards AbortSignal', async () => {
        const threadStore: ConversationThreadStore = {
            findBettyConversationId: vi.fn().mockResolvedValue('betty-branch-conv-42'),
            saveBettyConversationId: vi.fn().mockResolvedValue(undefined),
            isOwnedByUser: vi.fn().mockResolvedValue(true),
        };
        const progressUpdates: Array<{ msg: string; stage?: string }> = [];
        const ac = new AbortController();

        const client = {
            sendMessage: vi.fn().mockImplementation(async (opts: BettySendMessageOptions) => {
                opts.onProgress?.({ message: 'Searching Betty knowledge base...', stage: 'retrieval' });
                return {
                    conversationId: 'betty-branch-conv-42',
                    messageId: 'betty-msg-99',
                    response: 'Grounded answer.',
                    references: [],
                };
            }),
        } as unknown as BettyClient;

        const action = new TestAskAction(client, threadStore);
        const params = makeParams(
            [{ Name: 'Question', Value: 'Follow-up on PTO' }],
            {
                AbortSignal: ac.signal,
                Context: {
                    __bettyRuntime: {
                        mjConversationId: 'MJ-CONV-1',
                        branchKey: 'branch:br-2',
                        onProgress: (msg: string, stage?: string) => progressUpdates.push({ msg, stage }),
                    },
                },
            },
        );

        const res = await action.runForTest(params);
        expect(res.Success).toBe(true);
        expect(threadStore.findBettyConversationId).toHaveBeenCalledWith(
            'MJ-CONV-1',
            'branch:br-2',
            params.ContextUser,
            undefined,
        );
        expect(client.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({
                conversationId: 'betty-branch-conv-42',
                signal: ac.signal,
                stream: true,
            }),
        );
        expect(progressUpdates).toEqual([{ msg: 'Searching Betty knowledge base...', stage: 'retrieval' }]);
        expect(threadStore.saveBettyConversationId).toHaveBeenCalledWith(
            'MJ-CONV-1',
            'branch:br-2',
            'betty-branch-conv-42',
            params.ContextUser,
            undefined,
        );
    });

    it('BettyAskAction rejects missing ContextUser, ignores spoofed BettyConversationID in conversation, and blocks unowned standalone IDs', async () => {
        const client = {
            sendMessage: vi.fn().mockResolvedValue({
                conversationId: 'betty-server-owned',
                messageId: 'betty-msg-1',
                response: 'Safe answer.',
                references: [],
            }),
        } as unknown as BettyClient;

        const threadStore: ConversationThreadStore = {
            findBettyConversationId: vi.fn().mockResolvedValue('betty-server-owned'),
            saveBettyConversationId: vi.fn().mockResolvedValue(undefined),
            isOwnedByUser: vi.fn().mockResolvedValue(false),
        };

        const action = new TestAskAction(client, threadStore);

        // 1. Missing ContextUser fails closed
        const noUser = await action.runForTest(
            makeParams([{ Name: 'Question', Value: 'Hello' }], { ContextUser: undefined as unknown as UserInfo }),
        );
        expect(noUser.Success).toBe(false);
        expect(noUser.ResultCode).toBe('UNAUTHORIZED');

        // 2. Spoofed BettyConversationID param is ignored when MJ conversation runtime context is present
        const inConv = await action.runForTest(
            makeParams(
                [
                    { Name: 'Question', Value: 'Hello' },
                    { Name: 'BettyConversationID', Value: 'victim-betty-thread-999' },
                ],
                {
                    Context: {
                        __bettyRuntime: {
                            mjConversationId: 'MJ-CONV-1',
                            branchKey: 'branch:br-1',
                        },
                    },
                },
            ),
        );
        expect(inConv.Success).toBe(true);
        expect(client.sendMessage).toHaveBeenCalledWith(
            expect.objectContaining({ conversationId: 'betty-server-owned' }),
        );

        // 3. Standalone call passing unowned BettyConversationID fails closed
        const spoofedStandalone = await action.runForTest(
            makeParams([
                { Name: 'Question', Value: 'Hello' },
                { Name: 'BettyConversationID', Value: 'victim-betty-thread-999' },
            ]),
        );
        expect(spoofedStandalone.Success).toBe(false);
        expect(spoofedStandalone.ResultCode).toBe('UNAUTHORIZED');
        expect(threadStore.isOwnedByUser).toHaveBeenCalledWith(
            'victim-betty-thread-999',
            expect.objectContaining({ ID: 'USER-1234' }),
            undefined,
        );
    });

    it('BettySearchAction maps legacy unsupported errors and forwards AbortSignal', async () => {
        const ac = new AbortController();
        const client = {
            search: vi.fn().mockRejectedValue(new BettyApiError('unsupported_in_legacy', 'Not supported on legacy')),
        } as unknown as BettyClient;

        const action = new TestSearchAction(client);
        const res = await action.runForTest(makeParams([{ Name: 'Query', Value: 'policies' }], { AbortSignal: ac.signal }));
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('UNSUPPORTED_IN_LEGACY');
        expect(client.search).toHaveBeenCalledWith(expect.objectContaining({ query: 'policies', signal: ac.signal }));
    });

    it('BettySummarizeAction validates ContentItemIDs, forwards AbortSignal, and returns Summaries output', async () => {
        const ac = new AbortController();
        const client = {
            summarize: vi.fn().mockResolvedValue({
                query: 'procurement',
                summaries: [{ contentItemId: 'ci-1', title: 'Vendor Policy', summary: 'Risk review required.' }],
            }),
        } as unknown as BettyClient;

        const action = new TestSummarizeAction(client);
        const missing = await action.runForTest(makeParams([{ Name: 'Query', Value: 'procurement' }]));
        expect(missing.Success).toBe(false);
        expect(missing.ResultCode).toBe('MISSING_PARAMETERS');

        const params = makeParams(
            [
                { Name: 'Query', Value: 'procurement' },
                { Name: 'ContentItemIDs', Value: ['ci-1'] },
            ],
            { AbortSignal: ac.signal },
        );
        const res = await action.runForTest(params);
        expect(res.Success).toBe(true);
        expect(params.Params.find((p) => p.Name === 'Summaries')?.Value).toHaveLength(1);
        expect(client.summarize).toHaveBeenCalledWith(
            expect.objectContaining({ query: 'procurement', contentItemIds: ['ci-1'], signal: ac.signal }),
        );
    });
});
