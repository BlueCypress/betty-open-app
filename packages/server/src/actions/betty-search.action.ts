import { BaseAction } from '@memberjunction/actions';
import type { ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { RegisterClass } from '@memberjunction/global';
import type { BettyClient } from '@bluecypress/betty-client';
import {
    createConfiguredBettyClient,
    getNumericParam,
    getStringParam,
    mapBettyErrorToActionResult,
    setOutputParam,
} from './betty-action-utils.js';

/**
 * `Betty - Search Knowledge Base` action — calls `POST /betty/v1/search` to retrieve ranked
 * organizational documents and snippets without composing a prose answer.
 */
@RegisterClass(BaseAction, 'BettySearchAction')
export class BettySearchAction extends BaseAction {
    protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const query = getStringParam(params, 'Query');
        if (!query) {
            return {
                Success: false,
                ResultCode: 'MISSING_PARAMETERS',
                Message: 'Query parameter is required.',
            };
        }
        const limit = getNumericParam(params, 'Limit');

        try {
            const { client, failure } = await this.resolveClient(params);
            if (failure || !client) {
                return failure!;
            }

            const result = await client.search({ query, limit, signal: params.AbortSignal });
            setOutputParam(params, 'Results', result.results);

            return {
                Success: true,
                ResultCode: 'SUCCESS',
                Message: JSON.stringify(
                    {
                        query: result.query,
                        resultCount: result.results.length,
                        results: result.results,
                    },
                    null,
                    2,
                ),
            };
        } catch (error: unknown) {
            return mapBettyErrorToActionResult(error, 'Betty - Search Knowledge Base');
        }
    }

    protected resolveClient(params: RunActionParams): Promise<{ client?: BettyClient; failure?: ActionResultSimple }> {
        return createConfiguredBettyClient(params);
    }
}
