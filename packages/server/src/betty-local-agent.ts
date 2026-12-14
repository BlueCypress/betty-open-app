import { BaseAgent, type ExecuteSingleActionOptions } from '@memberjunction/ai-agents';
import { ActionEngineBase, type ActionResult, type MJActionEntityExtended } from '@memberjunction/actions-base';
import { AIEngineBase } from '@memberjunction/ai-engine-base';
import type {
    AgentAction,
    BaseAgentNextStep,
    ExecuteAgentParams,
    MJAIAgentRunEntityExtended,
    MJAIAgentRunStepEntityExtended,
} from '@memberjunction/ai-core-plus';
import { LogStatus, type UserInfo } from '@memberjunction/core';
import { RegisterClass, UUIDsEqual } from '@memberjunction/global';
import {
    BETTY_ASK_ACTION_ID,
    BETTY_ASK_ACTION_NAME,
    BETTY_LOCAL_DRIVER_CLASS,
    canDelegateToAgent,
    canUseLocalDataTools,
    isAlwaysAllowedBettyAction,
    isExecuteAgentAction,
    loadBettyClientSettings,
    normalizeActionToolName,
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

export type AgentNameByIdResolver = (agentId: string) => string | undefined;

function defaultResolveAgentNameById(agentId: string): string | undefined {
    const trimmed = agentId.trim();
    if (!trimmed) {
        return undefined;
    }
    const found = AIEngineBase.Instance.Agents?.find((a) => UUIDsEqual(a.ID, trimmed));
    return found?.Name?.trim() || undefined;
}

function defaultResolveCanonicalActionName(rawName: string): string {
    const trimmed = rawName.trim();
    if (!trimmed) {
        return '';
    }
    const normalizedInput = normalizeActionToolName(trimmed);
    const actions = ActionEngineBase.Instance.Actions ?? [];
    for (const act of actions) {
        if (!act.Name) continue;
        if (act.Name.trim().toLowerCase() === trimmed.toLowerCase()) {
            return act.Name;
        }
        if (normalizeActionToolName(act.Name) === normalizedInput) {
            return act.Name;
        }
    }
    return trimmed;
}

/**
 * Pure fail-closed policy evaluator for any action Betty Local attempts to invoke.
 *
 * Enforces two boundaries from `betty_client.Setting`:
 * 1. `Execute Agent` calls inspect BOTH `agentid` and `agentname` (since MJ `ExecuteAgentAction`
 *    gives `agentid` precedence over `agentname`). Both must resolve to a single agent listed in
 *    `AllowedDelegatedAgents`; mismatches or unresolved IDs fail closed.
 * 2. Strict allowlist: only Betty's 3 Cloud actions and safe non-data artifact/discovery tools run
 *    unconditionally. EVERY other action (including `Scoped Search`, `Get Record`, `Run Stored Query`,
 *    `Run Ad-Hoc Query`, `Execute Code`, or any custom host action bound to Betty) requires
 *    `AllowLocalDataReads === true && DataSharingLevel === 'local-read-only'`.
 */
export function evaluateBettyActionPolicy(
    actionName: string,
    actionParams: Record<string, unknown> | undefined,
    settings: ResolvedBettyClientSettings,
    resolveAgentById: AgentNameByIdResolver = defaultResolveAgentNameById,
): PolicyEvaluationResult {
    const canonicalName = defaultResolveCanonicalActionName(actionName);

    if (isExecuteAgentAction(canonicalName)) {
        const extracted = extractExecuteAgentTarget(actionParams);
        if (extracted.error) {
            return { allowed: false, reason: extracted.error };
        }
        return evaluateDelegationTarget(
            extracted.agentName,
            extracted.agentId,
            settings,
            resolveAgentById,
            'Execute Agent',
        );
    }

    if (!isAlwaysAllowedBettyAction(canonicalName) && !canUseLocalDataTools(settings)) {
        return {
            allowed: false,
            reason:
                `Action "${canonicalName || actionName}" is disabled by this instance's Betty Local policy ` +
                `(allowLocalDataReads=${settings.AllowLocalDataReads}, dataSharingLevel=${settings.DataSharingLevel}). ` +
                'An administrator must opt in via betty_client.Setting before Betty Local can execute local data actions.',
        };
    }

    return { allowed: true };
}

/** Pure fail-closed policy evaluator for conversation handoffs and sub-agent delegations. */
export function evaluateBettyHandoffPolicy(
    targetAgentName: string | undefined,
    settings: ResolvedBettyClientSettings,
    targetAgentId?: string,
    resolveAgentById: AgentNameByIdResolver = defaultResolveAgentNameById,
): PolicyEvaluationResult {
    return evaluateDelegationTarget(targetAgentName, targetAgentId, settings, resolveAgentById, 'Handoff / Sub-Agent');
}

function evaluateDelegationTarget(
    targetAgentName: string | undefined,
    targetAgentId: string | undefined,
    settings: ResolvedBettyClientSettings,
    resolveAgentById: AgentNameByIdResolver,
    channelLabel: string,
): PolicyEvaluationResult {
    const trimmedName = targetAgentName?.trim() || undefined;
    const trimmedId = targetAgentId?.trim() || undefined;

    if (!trimmedName && !trimmedId) {
        return {
            allowed: false,
            reason: `${channelLabel} requires an explicit target agent present in Betty Local's allowedDelegatedAgents policy.`,
        };
    }

    let effectiveName = trimmedName;
    if (trimmedId) {
        const resolvedById = resolveAgentById(trimmedId);
        if (!resolvedById) {
            return {
                allowed: false,
                reason: `${channelLabel} target AgentID "${trimmedId}" could not be resolved against Betty Local's allowedDelegatedAgents policy.`,
            };
        }
        if (trimmedName && resolvedById.trim().toLowerCase() !== trimmedName.toLowerCase()) {
            return {
                allowed: false,
                reason:
                    `${channelLabel} rejected mismatched AgentID ("${trimmedId}" -> "${resolvedById}") ` +
                    `and AgentName ("${trimmedName}").`,
            };
        }
        effectiveName = resolvedById;
    }

    if (!effectiveName || !canDelegateToAgent(effectiveName, settings)) {
        return {
            allowed: false,
            reason:
                `Delegating to agent "${effectiveName ?? trimmedId}" via ${channelLabel} is blocked by Betty Local policy ` +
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
export function resolveBettyBranchKey(
    params: Pick<ExecuteAgentParams, 'ConversationBranchID' | 'conversationMessages'>,
): string {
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

function extractExecuteAgentTarget(
    actionParams: Record<string, unknown> | undefined,
): { agentId?: string; agentName?: string; error?: string } {
    if (!actionParams) {
        return {};
    }
    const agentIds: string[] = [];
    const agentNames: string[] = [];
    for (const [key, value] of Object.entries(actionParams)) {
        if (value == null) {
            continue;
        }
        const normalizedKey = normalizeActionToolName(key).replaceAll(' ', '');
        if (normalizedKey !== 'agentid' && normalizedKey !== 'agentname') {
            continue;
        }
        // Fail closed on non-string values (e.g. ["<UUID>"]) because ExecuteAgentAction coerces
        // via String(value).trim(), which would bypass a string-only check.
        if (typeof value !== 'string') {
            return {
                error: `Execute Agent rejected non-string "${key}" parameter value.`,
            };
        }
        const trimmed = value.trim();
        if (!trimmed) {
            continue;
        }
        if (normalizedKey === 'agentid') {
            agentIds.push(trimmed);
        } else {
            agentNames.push(trimmed);
        }
    }
    // Fail closed on duplicate case/punctuation alias keys (e.g. { AgentID: 'bad', agentid: 'good' })
    // because ExecuteAgentAction uses first-match `.find()` while objects preserve all distinct keys.
    if (agentIds.length > 1) {
        return { error: 'Execute Agent rejected ambiguous duplicate AgentID parameters.' };
    }
    if (agentNames.length > 1) {
        return { error: 'Execute Agent rejected ambiguous duplicate AgentName parameters.' };
    }
    return { agentId: agentIds[0], agentName: agentNames[0] };
}

function isBettyAskEntity(actionEntity: Pick<MJActionEntityExtended, 'ID' | 'Name'>): boolean {
    if (actionEntity.ID && UUIDsEqual(actionEntity.ID, BETTY_ASK_ACTION_ID)) {
        return true;
    }
    return normalizeActionToolName(actionEntity.Name ?? '') === normalizeActionToolName(BETTY_ASK_ACTION_NAME);
}

/**
 * `BettyLocalAgent` — Local MJ Loop agent registered via `@RegisterClass(BaseAgent, 'BettyLocalAgent')`.
 *
 * Extends MJ's standard Loop `BaseAgent` with fail-closed Option B enforcement across EVERY MJ 6.3
 * dispatch path:
 * - `ExecuteSingleAction` (canonical choke point for `Actions`, `Pipeline`, `ForEach`, `While`,
 *   sanitized tool names, and fuzzy/substring matches — checks the resolved `actionEntity`)
 * - `validateActionsNextStep`, `validateSubAgentNextStep`, `processSubAgentStep`,
 *   `validateTasksNextStep`, and `validateHandoffNextStep`
 * - Non-mutating `__bettyRuntime` context injection (branch-safe conversation ID + live SSE progress)
 *   for `Betty - Ask`.
 */
@RegisterClass(BaseAgent, BETTY_LOCAL_DRIVER_CLASS)
export class BettyLocalAgent extends BaseAgent {
    public override async ExecuteSingleAction(
        params: ExecuteAgentParams,
        action: AgentAction,
        actionEntity: MJActionEntityExtended,
        contextUser?: UserInfo,
        options?: ExecuteSingleActionOptions,
    ): Promise<ActionResult> {
        const effectiveUser = contextUser ?? params.contextUser;
        if (!effectiveUser) {
            const reason = 'Betty Local requires an authenticated contextUser to evaluate data-egress policy.';
            LogStatus(`[BettyLocalAgent] Blocked action "${actionEntity?.Name ?? action.name}": ${reason}`);
            return {
                RunParams: {
                    Action: actionEntity,
                    ContextUser: undefined as unknown as UserInfo,
                    Filters: [],
                    Params: [],
                },
                Success: false,
                ResultCode: 'POLICY_BLOCKED',
                Message: reason,
                Params: [],
            };
        }

        const settings = await this.loadPolicySettings(effectiveUser);
        const verdict = evaluateBettyActionPolicy(
            actionEntity?.Name ?? action.name,
            action.params as Record<string, unknown> | undefined,
            settings,
        );
        if (!verdict.allowed) {
            LogStatus(`[BettyLocalAgent] Blocked action "${actionEntity?.Name ?? action.name}": ${verdict.reason}`);
            return {
                RunParams: {
                    Action: actionEntity,
                    ContextUser: effectiveUser,
                    Filters: [],
                    Params: [],
                },
                Success: false,
                ResultCode: 'POLICY_BLOCKED',
                Message: verdict.reason ?? `Action "${actionEntity?.Name ?? action.name}" blocked by Betty Local policy.`,
                Params: [],
            };
        }

        const scopedParams = isBettyAskEntity(actionEntity)
            ? this.withBettyRuntimeContext(params)
            : params;

        return super.ExecuteSingleAction(scopedParams, action, actionEntity, effectiveUser, options);
    }

    protected override async validateActionsNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        const actions = nextStep.actions ?? [];
        if (actions.length > 0) {
            if (!params.contextUser) {
                const reason = 'Betty Local requires an authenticated contextUser to evaluate data-egress policy.';
                LogStatus(`[BettyLocalAgent] Blocked actions step: ${reason}`);
                return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
            }
            const settings = await this.loadPolicySettings(params.contextUser);
            for (const act of actions) {
                const verdict = evaluateBettyActionPolicy(
                    act.name,
                    act.params as Record<string, unknown> | undefined,
                    settings,
                );
                if (!verdict.allowed) {
                    const reason = verdict.reason ?? `Action "${act.name}" blocked by Betty Local policy.`;
                    LogStatus(`[BettyLocalAgent] Blocked action "${act.name}": ${reason}`);
                    return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                }
            }
        }
        return super.validateActionsNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    protected override async validateSubAgentNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        const requestedSubAgents = nextStep.subAgents?.length
            ? nextStep.subAgents
            : nextStep.subAgent
              ? [nextStep.subAgent]
              : [];
        for (const sub of requestedSubAgents) {
            const blocked = await this.checkSubAgentOrHandoffPolicy(
                params,
                nextStep,
                currentPayload,
                sub.name,
                undefined,
            );
            if (blocked) {
                return blocked;
            }
        }
        return super.validateSubAgentNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    protected override async processSubAgentStep<SC = unknown, SR = unknown>(
        params: ExecuteAgentParams<SC>,
        previousDecision: BaseAgentNextStep<SR, SC>,
        parentStepId?: string,
        subAgentPayloadOverride?: unknown,
        stepCount: number = 0,
    ): Promise<BaseAgentNextStep<SR, SC>> {
        const requestedSubAgents = previousDecision.subAgents?.length
            ? previousDecision.subAgents
            : previousDecision.subAgent
              ? [previousDecision.subAgent]
              : [];
        for (const sub of requestedSubAgents) {
            const blocked = await this.checkSubAgentOrHandoffPolicy(
                params as unknown as ExecuteAgentParams,
                previousDecision as unknown as BaseAgentNextStep<SR>,
                previousDecision.previousPayload as SR,
                sub.name,
                undefined,
            );
            if (blocked) {
                return blocked as unknown as BaseAgentNextStep<SR, SC>;
            }
        }
        return super.processSubAgentStep(params, previousDecision, parentStepId, subAgentPayloadOverride, stepCount);
    }

    protected override async validateHandoffNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        const blocked = await this.checkSubAgentOrHandoffPolicy(
            params,
            nextStep,
            currentPayload,
            nextStep.handoff?.agentName ?? nextStep.subAgent?.name,
            undefined,
        );
        if (blocked) {
            return blocked;
        }
        return super.validateHandoffNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    protected override async validateTasksNextStep<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        agentRun: MJAIAgentRunEntityExtended,
        currentStep: MJAIAgentRunStepEntityExtended,
    ): Promise<BaseAgentNextStep<P>> {
        if (!params.contextUser) {
            const reason = 'Betty Local requires an authenticated contextUser to evaluate task-graph policy.';
            LogStatus(`[BettyLocalAgent] Blocked tasks step: ${reason}`);
            return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
        }
        const settings = await this.loadPolicySettings(params.contextUser);
        const nodes = nextStep.taskGraph?.spec?.tasks ?? [];
        for (const node of nodes) {
            const cfg = node.configuration;
            if (node.kind === 'Agent' && 'agentName' in cfg && typeof cfg.agentName === 'string') {
                const verdict = evaluateBettyHandoffPolicy(cfg.agentName, settings);
                if (!verdict.allowed) {
                    const reason = verdict.reason ?? 'Task agent delegation blocked by Betty Local policy.';
                    LogStatus(`[BettyLocalAgent] Blocked task agent node: ${reason}`);
                    return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                }
            } else if ((node.kind === 'Action' || node.kind === 'Enqueue') && 'actionName' in cfg && typeof cfg.actionName === 'string') {
                const verdict = evaluateBettyActionPolicy(cfg.actionName, undefined, settings);
                if (!verdict.allowed) {
                    const reason = verdict.reason ?? `Task action "${cfg.actionName}" blocked by Betty Local policy.`;
                    LogStatus(`[BettyLocalAgent] Blocked task action node: ${reason}`);
                    return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                }
            } else if (node.kind === 'ForEach' || node.kind === 'While') {
                if ('subAgent' in cfg && cfg.subAgent?.name) {
                    const verdict = evaluateBettyHandoffPolicy(cfg.subAgent.name, settings);
                    if (!verdict.allowed) {
                        const reason = verdict.reason ?? 'Loop sub-agent delegation blocked by Betty Local policy.';
                        LogStatus(`[BettyLocalAgent] Blocked loop sub-agent node: ${reason}`);
                        return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                    }
                }
                if ('action' in cfg && cfg.action?.name) {
                    const verdict = evaluateBettyActionPolicy(
                        cfg.action.name,
                        cfg.action.params as Record<string, unknown> | undefined,
                        settings,
                    );
                    if (!verdict.allowed) {
                        const reason = verdict.reason ?? `Loop action "${cfg.action.name}" blocked by Betty Local policy.`;
                        LogStatus(`[BettyLocalAgent] Blocked loop action node: ${reason}`);
                        return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                    }
                }
                if ('steps' in cfg && Array.isArray(cfg.steps)) {
                    for (const step of cfg.steps) {
                        const stepName = typeof step?.name === 'string' ? step.name : '';
                        if (!stepName) {
                            continue;
                        }
                        const verdict = evaluateBettyActionPolicy(
                            stepName,
                            step.params as Record<string, unknown> | undefined,
                            settings,
                        );
                        if (!verdict.allowed) {
                            const reason = verdict.reason ?? `Loop step action "${stepName}" blocked by Betty Local policy.`;
                            LogStatus(`[BettyLocalAgent] Blocked loop step action: ${reason}`);
                            return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
                        }
                    }
                }
            }
        }
        return super.validateTasksNextStep(params, nextStep, currentPayload, agentRun, currentStep);
    }

    private async checkSubAgentOrHandoffPolicy<P>(
        params: ExecuteAgentParams,
        nextStep: BaseAgentNextStep<P>,
        currentPayload: P,
        targetName: string | undefined,
        targetId: string | undefined,
    ): Promise<BaseAgentNextStep<P> | undefined> {
        if (!params.contextUser) {
            const reason = 'Betty Local requires an authenticated contextUser to evaluate delegation policy.';
            LogStatus(`[BettyLocalAgent] Blocked delegation: ${reason}`);
            return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
        }
        const settings = await this.loadPolicySettings(params.contextUser);
        const verdict = evaluateBettyHandoffPolicy(targetName, settings, targetId);
        if (!verdict.allowed) {
            const reason = verdict.reason ?? 'Delegation blocked by Betty Local policy.';
            LogStatus(`[BettyLocalAgent] Blocked delegation: ${reason}`);
            return this.buildPolicyBlockedRetryStep(currentPayload, nextStep, reason);
        }
        return undefined;
    }

    private buildPolicyBlockedRetryStep<P>(
        currentPayload: P,
        nextStep: BaseAgentNextStep<P>,
        reason: string,
    ): BaseAgentNextStep<P> {
        return {
            step: 'Retry',
            terminate: false,
            reasoning: reason,
            message: reason,
            previousPayload: currentPayload,
            newPayload: nextStep.newPayload ?? currentPayload,
        };
    }

    /**
     * Returns a shallow copy of `params` with `params.context.__bettyRuntime` populated
     * without mutating the caller's original `params` or `params.context` object.
     */
    protected withBettyRuntimeContext(params: ExecuteAgentParams): ExecuteAgentParams {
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
        return {
            ...params,
            context: baseContext,
        };
    }

    protected loadPolicySettings(contextUser: UserInfo): Promise<ResolvedBettyClientSettings> {
        return loadBettyClientSettings(contextUser, this.ProviderToUse);
    }
}
