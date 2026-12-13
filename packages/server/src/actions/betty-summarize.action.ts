import { BaseAction } from '@memberjunction/actions';
import type { ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { RegisterClass } from '@memberjunction/global';
import type { BettyClient } from '@bluecypress/betty-client';
import {
    createConfiguredBettyClient,
    getStringArrayParam,
    getStringParam,
    mapBettyErrorToActionResult,
    setOutputParam,
} from './betty-action-utils.js';

/**
 * `Betty - Summarize Sources` action — calls `POST /betty/v1/search/summarize` to produce
 * query-focused summaries for 1-10 Betty content items returned by `Betty - Search Knowledge Base`.
 */
@RegisterClass(BaseAction, 'BettySummarizeAction')
export class BettySummarizeAction extends BaseAction {
    protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const query = getStringParam(params, 'Query');
        const contentItemIds = getStringArrayParam(params, 'ContentItemIDs');

        if (!query) {
            return {
                Success: false,
                ResultCode: 'MISSING_PARAMETERS',
                Message: 'Query parameter is required.',
            };
        }
        if (!contentItemIds || contentItemIds.length === 0) {
            return {
                Success: false,
                ResultCode: 'MISSING_PARAMETERS',
                Message: 'ContentItemIDs parameter is required (1-10 IDs).',
            };
        }

        try {
            const { client, failure } = await this.resolveClient(params);
            if (failure || !client) {
                return failure!;
            }

            const result = await client.summarize({ query, contentItemIds, signal: params.AbortSignal });
            setOutputParam(params, 'Summaries', result.summaries);

            return {
                Success: true,
                ResultCode: 'SUCCESS',
                Message: JSON.stringify(
                    {
                        query: result.query,
                        summaries: result.summaries,
                    },
                    null,
                    2,
                ),
            };
        } catch (error: unknown) {
            return mapBettyErrorToActionResult(error, 'Betty - Summarize Sources');
        }
    }

    protected resolveClient(params: RunActionParams): Promise<{ client?: BettyClient; failure?: ActionResultSimple }> {
        return createConfiguredBettyClient(params);
    }
}
