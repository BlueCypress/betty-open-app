import { describe, it, expect, vi } from 'vitest';
import type { RunActionParams } from '@memberjunction/actions-base';
import type { UserInfo } from '@memberjunction/core';
import { BettyApiError, BettyClient } from '@bluecypress/betty-client';
import { BettyAskAction } from '../../src/actions/betty-ask.action.js';
import { BettySearchAction } from '../../src/actions/betty-search.action.js';
import { BettySummarizeAction } from '../../src/actions/betty-summarize.action.js';

function makeParams(entries: Array<{ Name: string; Value: unknown; Type?: 'Input' | 'Output' | 'Both' }>): RunActionParams {
    return {
        Action: {} as RunActionParams['Action'],
        ContextUser: { ID: 'USER-1234', Name: 'Test User' } as UserInfo,
        Filters: [],
        Params: entries.map((e) => ({ Name: e.Name, Value: e.Value, Type: e.Type ?? 'Input' })),
    };
}

class TestAskAction extends BettyAskAction {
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
            }),
        );
    });

    it('BettySearchAction maps legacy unsupported errors to UNSUPPORTED_IN_LEGACY', async () => {
        const client = {
            search: vi.fn().mockRejectedValue(new BettyApiError('unsupported_in_legacy', 'Not supported on legacy')),
        } as unknown as BettyClient;

        const action = new TestSearchAction(client);
        const res = await action.runForTest(makeParams([{ Name: 'Query', Value: 'policies' }]));
        expect(res.Success).toBe(false);
        expect(res.ResultCode).toBe('UNSUPPORTED_IN_LEGACY');
    });

    it('BettySummarizeAction validates ContentItemIDs and returns Summaries output', async () => {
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

        const params = makeParams([
            { Name: 'Query', Value: 'procurement' },
            { Name: 'ContentItemIDs', Value: ['ci-1'] },
        ]);
        const res = await action.runForTest(params);
        expect(res.Success).toBe(true);
        expect(params.Params.find((p) => p.Name === 'Summaries')?.Value).toHaveLength(1);
    });
});
