import { BaseAction } from '@memberjunction/actions';
import type { ActionResultSimple, RunActionParams } from '@memberjunction/actions-base';
import { RegisterClass } from '@memberjunction/global';
import type { BettyClient } from '@bluecypress/betty-client';
import {
    defaultConversationThreadStore,
    extractBettyRuntimeContext,
    type ConversationThreadStore,
} from '../conversation-thread-store.js';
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
 *
 * When invoked inside `BettyLocalAgent`:
 * - Resolves and persists `(MJConversationID, BranchKey) -> BettyConversationID` via
 *   `betty_client.ConversationThread` so message regenerations/edits start clean remote threads.
 * - Uses SSE streaming (`stream: true`) when a live progress callback is present, relaying
 *   Betty Cloud `progress` events to MJ Explorer.
 * - Forwards `params.AbortSignal` to cancel in-flight HTTP/SSE requests on timeout/abort.
 */
@RegisterClass(BaseAction, 'BettyAskAction')
export class BettyAskAction extends BaseAction {
    protected async InternalRunAction(params: RunActionParams): Promise<ActionResultSimple> {
        if (!params.ContextUser?.ID) {
            return {
                Success: false,
                ResultCode: 'UNAUTHORIZED',
                Message: 'Betty - Ask requires an authenticated ContextUser.',
            };
        }

        const question = getStringParam(params, 'Question');
        if (!question) {
            return {
                Success: false,
                ResultCode: 'MISSING_PARAMETERS',
                Message: 'Question parameter is required.',
            };
        }

        const contextText = getStringParam(params, 'Context');
        const runtime = extractBettyRuntimeContext(params.Context);
        const threadStore = this.getThreadStore();

        let bettyConversationId: string | undefined;
        if (runtime.mjConversationId && runtime.branchKey) {
            // Always resolve server-side from the caller-verified (UserID, MJConversationID, BranchKey) mapping;
            // never trust an LLM/caller-supplied BettyConversationID override inside an MJ conversation.
            bettyConversationId = await threadStore.findBettyConversationId(
                runtime.mjConversationId,
                runtime.branchKey,
                params.ContextUser,
                params.Provider,
            );
        } else {
            const requestedConversationId = getStringParam(params, 'BettyConversationID');
            if (requestedConversationId) {
                const owned = await threadStore.isOwnedByUser(
                    requestedConversationId,
                    params.ContextUser,
                    params.Provider,
                );
                if (!owned) {
                    return {
                        Success: false,
                        ResultCode: 'UNAUTHORIZED',
                        Message: 'BettyConversationID is not owned by the current user.',
                    };
                }
                bettyConversationId = requestedConversationId;
            }
        }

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
                signal: params.AbortSignal,
                stream: Boolean(runtime.onProgress),
                onProgress: runtime.onProgress
                    ? (evt) => runtime.onProgress!(evt.message, evt.stage)
                    : undefined,
            });

            if (result.conversationId && runtime.mjConversationId && runtime.branchKey && params.ContextUser) {
                await threadStore.saveBettyConversationId(
                    runtime.mjConversationId,
                    runtime.branchKey,
                    result.conversationId,
                    params.ContextUser,
                    params.Provider,
                );
            }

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

    protected getThreadStore(): ConversationThreadStore {
        return defaultConversationThreadStore;
    }
}
