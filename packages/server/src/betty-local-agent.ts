import { BaseAgent } from '@memberjunction/ai-agents';
import type {
    BaseAgentNextStep,
    ExecuteAgentParams,
    MJAIAgentRunEntityExtended,
    MJAIAgentRunStepEntityExtended,
} from '@memberjunction/ai-core-plus';
import { LogStatus } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import {
    BETTY_ASK_ACTION_NAME,
    BETTY_LOCAL_DRIVER_CLASS,
    canDelegateToAgent,
    canUseLocalDataTools,
    isLocalDataReadAction,
    loadBettyClientSettings,
    type ResolvedBettyClientSettings,
} from '@bluecypress/betty-core';
import {
    computeBranchKey,
    filterActiveBranchMessages,
    type BranchableConversationMessage,
} from './conversation-history-filter.js';
import type { BettyActionRuntimeContext } from './conversation-thread-store.js';

export interface PolicyEvaluationResult {
    allowed: boolean;
    reason?: string;
}

/**
 * Pure policy evaluator for any action Betty Local attempts to invoke.
 *
 * Enforces two fail-closed boundaries from `betty_client.Setting`:
 * 1. Local MJ data-reading actions (`Scoped Search`, `Get Record`, etc.) are blocked unless
 *    `AllowLocalDataReads === true && DataSharingLevel === 'local-read-only'`.
 * 2. `Execute Agent` calls are blocked unless the requested target agent is explicitly listed
 *    in `AllowedDelegatedAgents` — preventing row-reading agents like `Query Builder` from
 *    bypassing the local data switch.
 */
export function evaluateBettyActionPolicy(
    actionName: string,
    actionParams: Record<string, unknown> | undefined,
    settings: ResolvedBettyClientSettings,
): PolicyEvaluationResult {
    const normalized = actionName.trim().toLowerCase();

    if (isLocalDataReadAction(normalized) && !canUseLocalDataTools(settings)) {
        return {
            allowed: false,
            reason:
                `Action "${actionName}" is disabled by this instance's Betty Local policy ` +
                `(allowLocalDataReads=${settings.AllowLocalDataReads}, dataSharingLevel=${settings.DataSharingLevel}). ` +
                'An administrator must opt in via betty_client.Setting before Betty Local can read local MJ records.',
        };
    }

    if (normalized === 'execute agent') {
        const targetName = extractTargetAgentName(actionParams);
        if (!targetName) {
            return {
                allowed: false,
                reason:
                    'Execute Agent requires an explicit AgentName that is present in Betty Local\'s allowedDelegatedAgents policy.',
            };
        }
        if (!canDelegateToAgent(targetName, settings)) {
            return {
                allowed: false,
                reason:
                    `Delegating to agent "${targetName}" via Execute Agent is blocked by Betty Local policy ` +
                    '(not listed in betty_client.Setting.allowedDelegatedAgents).',
            };
        }
    }

    return { allowed: true };
}

/** Pure policy evaluator for conversation handoffs initiated by Betty Local. */
export function evaluateBettyHandoffPolicy(
    targetAgentName: string | undefined,
    settings: ResolvedBettyClientSettings,
): PolicyEvaluationResult {
    const trimmed = targetAgentName?.trim() ?? '';
    if (!trimmed) {
        return {
            allowed: false,
            reason: 'Handoff target agent could not be resolved against Betty Local\'s allowedDelegatedAgents policy.',
        };
    }
    if (!canDelegateToAgent(trimmed, settings)) {
        return {
            allowed: false,
            reason:
                `Handoff to agent "${trimmed}" is blocked by Betty Local policy ` +
                '(not listed in betty_client.Setting.allowedDelegatedAgents).',
        };
    }
    return { allowed: true };
}

/**
 * Derives a deterministic branch key for an agent execution so Betty Cloud threads stay
 * isolated across Explorer regenerations and edits.
 *
 * Uses MJ 6.3's native `ConversationBranchID` when present, falling back to hashing the
 * live on-branch message lineage via {@link computeBranchKey}.
 */
export function resolveBettyBranchKey(params: Pick<ExecuteAgentParams, 'ConversationBranchID' | 'conversationMessages'>): string {
    if (params.ConversationBranchID?.trim()) {
        return `branch:${params.ConversationBranchID.trim().toLowerCase()}`;
    }

    const rawMessages = params.conversationMessages ?? [];
    const history: BranchableConversationMessage[] = rawMessages.map((msg) => {
        const rec = msg as unknown as {
            role: string;
            content: unknown;
            metadata?: BranchableConversationMessage['metadata'];
        };
        return {
            role: rec.role,
            content: rec.content,
            metadata: rec.metadata,
        };
    });

    return computeBranchKey(filterActiveBranchMessages(history));
}

function extractTargetAgentName(actionParams: Record<string, unknown> | undefined): string | undefined {
    if (!actionParams) {
        return undefined;
    }
    for (const [key, value] of Object.entries(actionParams)) {
        if (key.trim().toLowerCase() === 'agentname' && typeof value === 'string' && value.trim().length > 0) {
            return value.trim();
        }
    }
    return undefined;
}

/**
 * `BettyLocalAgent` — Local MJ Loop agent registered via `@RegisterClass(BaseAgent, 'BettyLocalAgent')`.
 *
 * Extends MJ's standard Loop `BaseAgent` with:
 * - Fail-closed runtime policy enforcement over `betty_client.Setting` (blocking local MJ data reads
 *   and `Execute Agent`/handoff targets outside `allowedDelegatedAgents`).
 * - Branch-safe Betty Cloud thread context + live SSE progress callback wiring onto `params.context.__bettyRuntime`
 *   when dispatching `Betty - Ask`.
 */
@RegisterClass(BaseAgent, BETTY_LOCAL_DRIVER_CLASS)
export class BettyLocalAgent extends BaseAgent {
    protected override async validateActionsNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        const actions = nextStep.actions ?? [];
        if (actions.length > 0 && params.contextUser) {
            const settings = await this.loadPolicySettings(params);
            let invokesBettyAsk = false;
            for (const act of actions) {
                const verdict = evaluateBettyActionPolicy(
                    act.name,
                    act.params as Record<string, unknown> | undefined,
                    settings,
                );
                if (!verdict.allowed) {
                    LogStatus(`[BettyLocalAgent] Blocked action "${act.name}": ${verdict.reason}`);
                    return {
                        step: 'Retry',
                        terminate: false,
                        reasoning: verdict.reason ?? `Action "${act.name}" blocked by Betty Local policy.`,
                        message: verdict.reason,
                        previousPayload: currentPayload,
                        newPayload: nextStep.newPayload ?? currentPayload,
                    };
                }
                if (act.name.trim().toLowerCase() === BETTY_ASK_ACTION_NAME.toLowerCase()) {
                    invokesBettyAsk = true;
                }
            }

            if (invokesBettyAsk) {
                this.attachBettyRuntimeContext(params);
            }
        }
        return super.validateActionsNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    protected override async validateHandoffNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        if (params.contextUser) {
            const settings = await this.loadPolicySettings(params);
            const targetName = nextStep.handoff?.agentName ?? nextStep.subAgent?.name;
            const verdict = evaluateBettyHandoffPolicy(targetName, settings);
            if (!verdict.allowed) {
                LogStatus(`[BettyLocalAgent] Blocked handoff: ${verdict.reason}`);
                return {
                    step: 'Retry',
                    terminate: false,
                    reasoning: verdict.reason ?? 'Handoff blocked by Betty Local policy.',
                    message: verdict.reason,
                    previousPayload: currentPayload,
                    newPayload: nextStep.newPayload ?? currentPayload,
                };
            }
        }
        return super.validateHandoffNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    protected attachBettyRuntimeContext(params: ExecuteAgentParams): void {
        const runtime: BettyActionRuntimeContext = {
            mjConversationId: params.conversationId,
            branchKey: resolveBettyBranchKey(params),
            onProgress: params.onProgress
                ? (message, stage) => {
                      params.onProgress!({
                          step: 'action_execution',
                          message,
                          displayMode: 'live',
                          metadata: stage ? { source: BETTY_ASK_ACTION_NAME, stage } : { source: BETTY_ASK_ACTION_NAME },
                      });
                  }
                : undefined,
        };
        const baseContext =
            params.context && typeof params.context === 'object'
                ? { ...(params.context as Record<string, unknown>) }
                : {};
        baseContext.__bettyRuntime = runtime;
        params.context = baseContext;
    }

    protected loadPolicySettings(params: ExecuteAgentParams): Promise<ResolvedBettyClientSettings> {
        return loadBettyClientSettings(params.contextUser!, this.ProviderToUse);
    }
}
