import { BaseAction } from '@memberjunction/actions';
import type { ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { RegisterClass } from '@memberjunction/global';
import type { BettyClient } from '@bluecypress/betty-client';
import {
    createConfiguredBettyClient,
    getStringParam,
    mapBettyErrorToActionResult,
    setOutputParam,
} from './betty-action-utils.js';

/**
 * `Betty - Ask` action — sends a question to Betty Cloud (`POST /betty/v1/messages`, with
 * automatic legacy `betty-api.tasio.co` fallback) and returns the grounded markdown response
 * plus structured source references.
 */
@RegisterClass(BaseAction, 'BettyAskAction')
export class BettyAskAction extends BaseAction {
    protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        const question = getStringParam(params, 'Question');
        if (!question) {
            return {
                Success: false,
                ResultCode: 'MISSING_PARAMETERS',
                Message: 'Question parameter is required.',
            };
        }

        const contextText = getStringParam(params, 'Context');
        const bettyConversationId = getStringParam(params, 'BettyConversationID');

        try {
            const { client, failure } = await this.resolveClient(params);
            if (failure || !client) {
                return failure!;
            }

            const result = await client.sendMessage({
                message: question,
                conversationId: bettyConversationId,
                endUserId: params.ContextUser?.ID,
                context: contextText ? { text: contextText } : undefined,
            });

            setOutputParam(params, 'Response', result.response);
            setOutputParam(params, 'References', result.references);
            if (result.conversationId) {
                setOutputParam(params, 'BettyConversationID', result.conversationId);
            }

            return {
                Success: true,
                ResultCode: 'SUCCESS',
                Message: JSON.stringify(
                    {
                        response: result.response,
                        references: result.references,
                        conversationId: result.conversationId,
                        messageId: result.messageId,
                    },
                    null,
                    2,
                ),
            };
        } catch (error: unknown) {
            return mapBettyErrorToActionResult(error, 'Betty - Ask');
        }
    }

    protected resolveClient(params: RunActionParams): Promise<{ client?: BettyClient; failure?: ActionResultSimple }> {
        return createConfiguredBettyClient(params);
    }
}
