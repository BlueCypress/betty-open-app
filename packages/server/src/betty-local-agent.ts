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
    BETTY_LOCAL_DRIVER_CLASS,
    canDelegateToAgent,
    canUseLocalDataTools,
    isLocalDataReadAction,
    loadBettyClientSettings,
    type ResolvedBettyClientSettings,
} from '@bluecypress/betty-core';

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
 * Extends MJ's standard Loop `BaseAgent` with fail-closed runtime policy enforcement over
 * `betty_client.Setting`:
 * - Blocks local MJ data-read actions (`Scoped Search`, `Get Record`, etc.) unless opted in.
 * - Blocks `Execute Agent` calls and handoffs to any agent outside `allowedDelegatedAgents`
 *   (closing the `Query Builder` row-read bypass).
 * - Leaves Betty Cloud tools (`Betty - Ask`, `Betty - Search Knowledge Base`, `Betty - Summarize Sources`),
 *   native MJ Docs/Slides/Sheets artifact tools, and Explorer navigation always available.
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

    protected loadPolicySettings(params: ExecuteAgentParams): Promise<ResolvedBettyClientSettings> {
        return loadBettyClientSettings(params.contextUser!);
    }
}
