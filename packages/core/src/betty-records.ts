import {
    LogError,
    RunView,
    type BaseEntity,
    type IMetadataProvider,
    type UserInfo,
} from '@memberjunction/core';
import {
    MJActionEntity,
    MJActionParamEntity,
    MJActionResultCodeEntity,
    MJAIAgentActionEntity,
    MJAIAgentClientToolEntity,
    MJAIAgentEntity,
    MJAIAgentPromptEntity,
    MJAIModelEntity,
    MJAIPromptEntity,
    MJAIPromptModelEntity,
    MJTemplateContentEntity,
    MJTemplateEntity,
} from '@memberjunction/core-entities';
import { EscapeSQLString, UUIDsEqual } from '@memberjunction/global';
import { CredentialEngine } from '@memberjunction/credentials';
import {
    BETTY_CREDENTIAL_NAME,
    BETTY_CREDENTIAL_TYPE,
} from './betty-config.js';
import { BETTY_LOCAL_SYSTEM_PROMPT } from './betty-local-prompt.js';

/**
 * Stable UUID of the legacy core `Betty` AI Agent originally seeded by MemberJunction core.
 * Reused (never deleted) so existing `AIAgentRun` and `ConversationDetail` foreign keys survive
 * the transition from MJ core to the Betty Local Open App.
 */
export const BETTY_AGENT_ID = '6C350E8D-5005-43C5-968C-D535202192CC';
export const BETTY_LOCAL_DRIVER_CLASS = 'BettyLocalAgent';
export const BETTY_LOCAL_PROMPT_NAME = 'Betty Local - System Prompt';
export const BETTY_LOCAL_TEMPLATE_NAME = 'Betty Local - System Prompt Template';

// Stable UUIDs generated via `uuidgen` for all Open App-owned __mj metadata rows.
export const BETTY_ASK_ACTION_ID = '8EBACB02-AC7A-4FE6-AC75-2EFDCD6090E9';
export const BETTY_SEARCH_ACTION_ID = '0311E92E-DB21-417A-8F15-8762B8DDF425';
export const BETTY_SUMMARIZE_ACTION_ID = 'FA1FDAD8-C9DD-4D0B-B740-5DD18DACA389';

export const BETTY_TEMPLATE_ID = '3FD3A034-DE7B-4897-9248-4E91744EF7E1';
export const BETTY_TEMPLATE_CONTENT_ID = '002B8234-70D7-4813-925E-22D2DE34AABE';
export const BETTY_PROMPT_ID = 'F871F519-973F-46F0-935C-4F897DFD8996';
export const BETTY_AGENT_PROMPT_ID = 'EEF8EFD4-A6FD-4EFA-BF84-F6594281EFF2';

export const BETTY_ADMIN_APP_ID = '1CDEB91B-407E-4F10-9A5E-3D62C0764865';
export const BETTY_ADMIN_ROLE_ID = 'D389CAEC-B317-4D81-9CA4-C0050EF70BE5';

export const BETTY_ASK_ACTION_NAME = 'Betty - Ask';
export const BETTY_SEARCH_ACTION_NAME = 'Betty - Search Knowledge Base';
export const BETTY_SUMMARIZE_ACTION_NAME = 'Betty - Summarize Sources';

interface ActionParamSeed {
    id: string;
    name: string;
    type: 'Input' | 'Output' | 'Both';
    valueType: 'Scalar' | 'Simple Object' | 'BaseEntity Sub-Class' | 'Other';
    isArray: boolean;
    isRequired: boolean;
    description: string;
}

interface ActionResultCodeSeed {
    id: string;
    resultCode: string;
    isSuccess: boolean;
    description: string;
}

interface ActionSeed {
    id: string;
    name: string;
    driverClass: string;
    description: string;
    iconClass: string;
    params: readonly ActionParamSeed[];
    resultCodes: readonly ActionResultCodeSeed[];
}

const BETTY_ACTION_SEEDS: readonly ActionSeed[] = [
    {
        id: BETTY_ASK_ACTION_ID,
        name: BETTY_ASK_ACTION_NAME,
        driverClass: 'BettyAskAction',
        description:
            'Ask Betty Cloud an organizational knowledge question. Returns a grounded markdown answer with structured citations and thread correlation.',
        iconClass: 'fa-solid fa-book-open-reader',
        params: [
            {
                id: '06053794-5D10-4688-BAA9-E9101C1F5205',
                name: 'Question',
                type: 'Input',
                valueType: 'Scalar',
                isArray: false,
                isRequired: true,
                description: 'Clear, self-contained question for Betty Cloud (never include raw local PII).',
            },
            {
                id: 'E1C94B8A-F976-40EC-82D1-59DE299F9444',
                name: 'Context',
                type: 'Input',
                valueType: 'Scalar',
                isArray: false,
                isRequired: false,
                description: 'Optional non-sensitive situational context to help Betty tailor the answer.',
            },
            {
                id: '47040B7C-23BE-47A4-B614-3D45E5EF2C41',
                name: 'BettyConversationID',
                type: 'Both',
                valueType: 'Scalar',
                isArray: false,
                isRequired: false,
                description: 'Remote Betty Cloud conversationId for continuing an active on-branch thread.',
            },
            {
                id: 'CBB670C5-A766-4A37-8E12-EE1AE68EAB14',
                name: 'Response',
                type: 'Output',
                valueType: 'Scalar',
                isArray: false,
                isRequired: false,
                description: 'Betty Cloud answer in markdown.',
            },
            {
                id: 'B2DC1AB4-2836-40C0-AFC0-AADD7A2CCA79',
                name: 'References',
                type: 'Output',
                valueType: 'Simple Object',
                isArray: true,
                isRequired: false,
                description: 'Structured source citations ({ title, url, contentItemId }).',
            },
        ],
        resultCodes: [
            {
                id: '1921501D-6638-4A4E-A0D2-41D6103337A3',
                resultCode: 'SUCCESS',
                isSuccess: true,
                description: 'Betty Cloud returned a grounded answer.',
            },
            {
                id: '158FEA29-6E39-48D1-866E-BA342032130C',
                resultCode: 'MISSING_CONFIG',
                isSuccess: false,
                description: 'Betty API base URL or API key is not configured.',
            },
            {
                id: '17802954-B505-4CC2-B10D-8FDAFDC4B497',
                resultCode: 'BETTY_ERROR',
                isSuccess: false,
                description: 'Betty Cloud returned an error or could not be reached.',
            },
        ],
    },
    {
        id: BETTY_SEARCH_ACTION_ID,
        name: BETTY_SEARCH_ACTION_NAME,
        driverClass: 'BettySearchAction',
        description:
            'Search Betty Cloud for ranked organizational knowledge documents and snippets without generating a prose reply (Betty Public API v1 only).',
        iconClass: 'fa-solid fa-magnifying-glass',
        params: [
            {
                id: 'A0F81A48-0098-4AEA-B8FB-A91B15C0C705',
                name: 'Query',
                type: 'Input',
                valueType: 'Scalar',
                isArray: false,
                isRequired: true,
                description: 'Search query (2-500 characters).',
            },
            {
                id: 'B705EFC4-530F-4CE3-B4AF-00EDD84CFBBC',
                name: 'Limit',
                type: 'Input',
                valueType: 'Scalar',
                isArray: false,
                isRequired: false,
                description: 'Maximum number of documents to return (1-25, default 10).',
            },
            {
                id: '12BED26F-3129-42A2-AEB2-D542B1855473',
                name: 'Results',
                type: 'Output',
                valueType: 'Simple Object',
                isArray: true,
                isRequired: false,
                description: 'Ranked matching documents ({ title, url, contentItemId, snippet }).',
            },
        ],
        resultCodes: [
            {
                id: '6D0A2ED2-FC3E-412F-8D71-8D01F452F590',
                resultCode: 'SUCCESS',
                isSuccess: true,
                description: 'Betty Cloud returned ranked search results.',
            },
            {
                id: '18AB652E-4F3C-4DC3-9ECB-BD576740FDD4',
                resultCode: 'UNSUPPORTED_IN_LEGACY',
                isSuccess: false,
                description: 'Betty Search requires Betty Cloud Public API v1.',
            },
        ],
    },
    {
        id: BETTY_SUMMARIZE_ACTION_ID,
        name: BETTY_SUMMARIZE_ACTION_NAME,
        driverClass: 'BettySummarizeAction',
        description:
            'Generate query-focused summaries of 1-10 Betty contentItemIds returned by Betty - Search Knowledge Base (Betty Public API v1 only).',
        iconClass: 'fa-solid fa-file-lines',
        params: [
            {
                id: '74ACEEC6-1DA7-49ED-9575-1630FE987D07',
                name: 'Query',
                type: 'Input',
                valueType: 'Scalar',
                isArray: false,
                isRequired: true,
                description: 'Question or topic the summaries should focus on (2-500 characters).',
            },
            {
                id: '26C4A45B-68BD-4B6E-9C87-391B8C2EFA07',
                name: 'ContentItemIDs',
                type: 'Input',
                valueType: 'Scalar',
                isArray: true,
                isRequired: true,
                description: '1-10 Betty contentItemId values returned by Betty - Search Knowledge Base.',
            },
            {
                id: '46954506-A040-4D9C-80E9-F8D3DBB2FD9E',
                name: 'Summaries',
                type: 'Output',
                valueType: 'Simple Object',
                isArray: true,
                isRequired: false,
                description: 'Query-focused summaries ({ contentItemId, title, url, summary }).',
            },
        ],
        resultCodes: [
            {
                id: 'E7F6C629-EFC9-483C-B5F2-87C955782CE1',
                resultCode: 'SUCCESS',
                isSuccess: true,
                description: 'Betty Cloud returned summaries for the requested content items.',
            },
            {
                id: '3978EEF5-CC39-4A61-AD5D-2228036A2F88',
                resultCode: 'UNSUPPORTED_IN_LEGACY',
                isSuccess: false,
                description: 'Betty Summarize requires Betty Cloud Public API v1.',
            },
        ],
    },
];

/** Ordered candidate LLM names resolved by name against the client's MJ DB (missing models are skipped). */
const PREFERRED_MODEL_CANDIDATES: readonly { id: string; modelName: string; priority: number }[] = [
    { id: '0FA7522F-1AF9-4CB4-9BA8-F26CAB73571F', modelName: 'Gemini 3.5 Flash', priority: 1 },
    { id: 'EB56AB42-BD69-409D-B82F-24CD67FB14FE', modelName: 'Claude Sonnet 4.6', priority: 2 },
    { id: '3A305C44-1C5E-4724-9550-CB649A81C769', modelName: 'GPT 5', priority: 3 },
    { id: 'EE4BE860-001F-46D9-BC01-E09CD34AA212', modelName: 'Claude 4.5 Sonnet', priority: 4 },
    { id: 'B9DFAF35-B688-4CE9-9181-50104D1F0B40', modelName: 'GPT 4.1', priority: 5 },
    { id: 'A1663DCE-FBFA-40DA-AABB-A44DE25A1799', modelName: 'Gemini 2.5 Flash', priority: 6 },
];

/** Actions bound to the Betty Local Loop agent (policy-gated at runtime in BettyLocalAgent). */
const BETTY_AGENT_ACTION_BINDINGS: readonly { id: string; actionName: string }[] = [
    { id: '1BEDE947-E9E4-4AA9-90E2-47950223059B', actionName: BETTY_ASK_ACTION_NAME },
    { id: 'FF29086D-A6BE-4404-8A09-AD1FA8EFEF9E', actionName: BETTY_SEARCH_ACTION_NAME },
    { id: 'BEB0D8A0-37A2-46CC-B0F0-82578C4E8EED', actionName: BETTY_SUMMARIZE_ACTION_NAME },
];

/** Additional MJ core actions bound by name when present on the host instance. */
const OPTIONAL_HOST_ACTION_NAMES: readonly string[] = [
    'Create Governed Artifact',
    'Inspect Governed Artifact',
    'Mutate Governed Artifact',
    'List Workspace Artifacts',
    'Find Candidate Agents',
    'Execute Agent',
    'Scoped Search',
    'Get Record',
];

const CLIENT_TOOL_NAMES: readonly string[] = [
    'NavigateToApp',
    'NavigateToRecord',
    'OpenBrowserTab',
];

const BETTY_LOCAL_PROMPT_PARAMS = JSON.stringify({
    includeArtifactToolsDocs: true,
    enableHandoff: true,
    includeScratchpadDocs: true,
    includeForEachDocs: false,
    includeWhileDocs: false,
    includeVariableRefsDocs: false,
});

/**
 * Idempotently creates or reconciles all Betty Local metadata records in `__mj`:
 * - 3 Betty Cloud actions + params + result codes
 * - Template + TemplateContent + AI Prompt + by-name AI Prompt Models
 * - Full-row reconciliation of the `Betty` AI Agent (looked up strictly by `BETTY_AGENT_ID`)
 * - AI Agent Prompt, AI Agent Actions, and AI Agent Client Tools links
 *
 * Safe to run on `postInstallModule`, `postUpgradeModule`, and on every MJAPI boot via
 * `BettyMiddleware` so an MJ core upgrade that resets the legacy UUID back to `Flow`/`Disabled`
 * is automatically repaired.
 */
export async function ensureBettyRecords(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    await ensureBettyActions(provider, contextUser, log);
    await ensureBettyPromptStack(provider, contextUser, log);
    await ensureBettyAgent(provider, contextUser, log);
    await ensureBettyAgentLinks(provider, contextUser, log);
}

/**
 * Cleans up all Open App-owned `__mj` metadata records and credentials on `mj app remove`.
 *
 * Per Skip's lesson: NEVER deletes the legacy `Betty` `AIAgent` row (which would cascade
 * through `AIAgentRun` and null `ConversationDetail.AgentID`) — flips it back to `Disabled`.
 */
export async function removeBettyRecords(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const rv = RunView.FromMetadataProvider(provider);

    // 1. Disable legacy Betty agent (never delete to preserve run history FKs)
    const agentRes = await rv.RunView<MJAIAgentEntity>(
        {
            EntityName: 'MJ: AI Agents',
            ExtraFilter: `ID='${BETTY_AGENT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    const agent = agentRes.Success ? agentRes.Results?.[0] : undefined;
    if (agent) {
        agent.Status = 'Disabled';
        if (await agent.Save()) {
            log('✓ Disabled legacy Betty AI Agent record (preserved for run history).');
        } else {
            LogError(`[betty-client] Could not disable Betty agent: ${agent.LatestResult?.CompleteMessage ?? 'unknown error'}`);
        }
    }

    // 2. Remove Open App-owned links & prompt/action rows in FK-safe order
    await deleteMatching(provider, 'MJ: AI Agent Prompts', `ID='${BETTY_AGENT_PROMPT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: AI Agent Actions', `AgentID='${BETTY_AGENT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: AI Agent Client Tools', `AgentID='${BETTY_AGENT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: AI Prompt Models', `PromptID='${BETTY_PROMPT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: AI Prompts', `ID='${BETTY_PROMPT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Template Contents', `ID='${BETTY_TEMPLATE_CONTENT_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Templates', `ID='${BETTY_TEMPLATE_ID}'`, contextUser, log);

    for (const actionSeed of BETTY_ACTION_SEEDS) {
        await deleteMatching(provider, 'MJ: Action Params', `ActionID='${actionSeed.id}'`, contextUser, log);
        await deleteMatching(provider, 'MJ: Action Result Codes', `ActionID='${actionSeed.id}'`, contextUser, log);
        await deleteMatching(provider, 'MJ: Actions', `ID='${actionSeed.id}'`, contextUser, log);
    }

    // 3. Remove stored Betty API credential if present
    try {
        await CredentialEngine.Instance.Config(false, contextUser);
        const cred = CredentialEngine.Instance.GetCredentialByName(
            BETTY_CREDENTIAL_TYPE,
            BETTY_CREDENTIAL_NAME,
        );
        if (cred) {
            await deleteMatching(provider, 'MJ: Credentials', `ID='${cred.ID}'`, contextUser, log);
        }
    } catch (err) {
        log(`  ⚠ Could not remove "${BETTY_CREDENTIAL_NAME}" credential: ${err instanceof Error ? err.message : String(err)}`);
    }

    // 4. Clean up Betty Admin application and Betty Administrator role (SQL Server & PostgreSQL parity)
    await deleteMatching(provider, 'MJ: Application Entities', `ApplicationID='${BETTY_ADMIN_APP_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Application Roles', `ApplicationID='${BETTY_ADMIN_APP_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: User Applications', `ApplicationID='${BETTY_ADMIN_APP_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Applications', `ID='${BETTY_ADMIN_APP_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Entity Permissions', `RoleID='${BETTY_ADMIN_ROLE_ID}'`, contextUser, log);
    await deleteMatching(provider, 'MJ: Roles', `ID='${BETTY_ADMIN_ROLE_ID}'`, contextUser, log);
}

async function ensureBettyActions(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const rv = RunView.FromMetadataProvider(provider);
    const categoryId = await lookupSingleIdByName(rv, 'MJ: Action Categories', 'AI', contextUser);

    for (const seed of BETTY_ACTION_SEEDS) {
        const existingRes = await rv.RunView<MJActionEntity>(
            {
                EntityName: 'MJ: Actions',
                ExtraFilter: `ID='${seed.id}'`,
                ResultType: 'entity_object',
            },
            contextUser,
        );
        let action = existingRes.Success ? existingRes.Results?.[0] : undefined;
        let isNew = false;
        if (!action) {
            action = await provider.GetEntityObject<MJActionEntity>('MJ: Actions', contextUser);
            action.NewRecord();
            action.ID = seed.id;
            isNew = true;
        }
        action.Name = seed.name;
        action.Description = seed.description;
        action.Type = 'Custom';
        action.DriverClass = seed.driverClass;
        action.Status = 'Active';
        action.IconClass = seed.iconClass;
        action.CodeApprovalStatus = 'Approved';
        if (categoryId) {
            action.CategoryID = categoryId;
        }
        if (isNew || action.Dirty) {
            await saveEntityOrThrow(action, `action "${seed.name}"`);
            log(`✓ ${isNew ? 'Created' : 'Reconciled'} action "${seed.name}".`);
        }

        for (const p of seed.params) {
            const pRes = await rv.RunView<MJActionParamEntity>(
                {
                    EntityName: 'MJ: Action Params',
                    ExtraFilter: `ID='${p.id}'`,
                    ResultType: 'entity_object',
                },
                contextUser,
            );
            let param = pRes.Success ? pRes.Results?.[0] : undefined;
            const paramIsNew = !param;
            if (!param) {
                param = await provider.GetEntityObject<MJActionParamEntity>('MJ: Action Params', contextUser);
                param.NewRecord();
                param.ID = p.id;
            }
            param.ActionID = seed.id;
            param.Name = p.name;
            param.Type = p.type;
            param.ValueType = p.valueType;
            param.IsArray = p.isArray;
            param.IsRequired = p.isRequired;
            param.Description = p.description;
            if (paramIsNew || param.Dirty) {
                await saveEntityOrThrow(param, `action param "${seed.name}.${p.name}"`);
            }
        }

        for (const rc of seed.resultCodes) {
            const rcRes = await rv.RunView<MJActionResultCodeEntity>(
                {
                    EntityName: 'MJ: Action Result Codes',
                    ExtraFilter: `ID='${rc.id}'`,
                    ResultType: 'entity_object',
                },
                contextUser,
            );
            let row = rcRes.Success ? rcRes.Results?.[0] : undefined;
            const rcIsNew = !row;
            if (!row) {
                row = await provider.GetEntityObject<MJActionResultCodeEntity>('MJ: Action Result Codes', contextUser);
                row.NewRecord();
                row.ID = rc.id;
            }
            row.ActionID = seed.id;
            row.ResultCode = rc.resultCode;
            row.IsSuccess = rc.isSuccess;
            row.Description = rc.description;
            if (rcIsNew || row.Dirty) {
                await saveEntityOrThrow(row, `action result code "${seed.name}.${rc.resultCode}"`);
            }
        }
    }
}

async function ensureBettyPromptStack(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const rv = RunView.FromMetadataProvider(provider);

    // Template
    const tplRes = await rv.RunView<MJTemplateEntity>(
        { EntityName: 'MJ: Templates', ExtraFilter: `ID='${BETTY_TEMPLATE_ID}'`, ResultType: 'entity_object' },
        contextUser,
    );
    let tpl = tplRes.Success ? tplRes.Results?.[0] : undefined;
    const tplIsNew = !tpl;
    if (!tpl) {
        tpl = await provider.GetEntityObject<MJTemplateEntity>('MJ: Templates', contextUser);
        tpl.NewRecord();
        tpl.ID = BETTY_TEMPLATE_ID;
    }
    tpl.Name = BETTY_LOCAL_TEMPLATE_NAME;
    tpl.Description = 'System prompt template for the Betty Local MJ Loop agent.';
    tpl.IsActive = true;
    tpl.UserID = contextUser.ID;
    if (tplIsNew || tpl.Dirty) {
        await saveEntityOrThrow(tpl, `template "${BETTY_LOCAL_TEMPLATE_NAME}"`);
        log(`✓ ${tplIsNew ? 'Created' : 'Reconciled'} template "${BETTY_LOCAL_TEMPLATE_NAME}".`);
    }

    // Template Content
    const contentTypeId = await requireSingleIdByName(rv, 'MJ: Template Content Types', 'Text', contextUser);
    const tcRes = await rv.RunView<MJTemplateContentEntity>(
        { EntityName: 'MJ: Template Contents', ExtraFilter: `ID='${BETTY_TEMPLATE_CONTENT_ID}'`, ResultType: 'entity_object' },
        contextUser,
    );
    let tc = tcRes.Success ? tcRes.Results?.[0] : undefined;
    const tcIsNew = !tc;
    if (!tc) {
        tc = await provider.GetEntityObject<MJTemplateContentEntity>('MJ: Template Contents', contextUser);
        tc.NewRecord();
        tc.ID = BETTY_TEMPLATE_CONTENT_ID;
    }
    tc.TemplateID = BETTY_TEMPLATE_ID;
    tc.TypeID = contentTypeId;
    tc.TemplateText = BETTY_LOCAL_SYSTEM_PROMPT;
    tc.Priority = 1;
    tc.IsActive = true;
    if (tcIsNew || tc.Dirty) {
        await saveEntityOrThrow(tc, `template content "${BETTY_LOCAL_TEMPLATE_NAME}"`);
    }

    // AI Prompt
    const promptTypeId = await requireSingleIdByName(rv, 'MJ: AI Prompt Types', 'Chat', contextUser);
    const promptRes = await rv.RunView<MJAIPromptEntity>(
        { EntityName: 'MJ: AI Prompts', ExtraFilter: `ID='${BETTY_PROMPT_ID}'`, ResultType: 'entity_object' },
        contextUser,
    );
    let prompt = promptRes.Success ? promptRes.Results?.[0] : undefined;
    const promptIsNew = !prompt;
    if (!prompt) {
        prompt = await provider.GetEntityObject<MJAIPromptEntity>('MJ: AI Prompts', contextUser);
        prompt.NewRecord();
        prompt.ID = BETTY_PROMPT_ID;
    }
    prompt.Name = BETTY_LOCAL_PROMPT_NAME;
    prompt.Description = 'System prompt for the Betty Local Loop agent.';
    prompt.TemplateID = BETTY_TEMPLATE_ID;
    prompt.TypeID = promptTypeId;
    prompt.Status = 'Active';
    prompt.ResponseFormat = 'JSON';
    prompt.PromptRole = 'System';
    prompt.PromptPosition = 'First';
    if (promptIsNew || prompt.Dirty) {
        await saveEntityOrThrow(prompt, `AI Prompt "${BETTY_LOCAL_PROMPT_NAME}"`);
        log(`✓ ${promptIsNew ? 'Created' : 'Reconciled'} AI Prompt "${BETTY_LOCAL_PROMPT_NAME}".`);
    }

    // By-name AI Prompt Models lookup: skip any model missing in this client's MJ version.
    await ensurePromptModelsByName(provider, rv, contextUser, log);
}

async function ensurePromptModelsByName(
    provider: IMetadataProvider,
    rv: RunView,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const existingLinksRes = await rv.RunView<MJAIPromptModelEntity>(
        {
            EntityName: 'MJ: AI Prompt Models',
            ExtraFilter: `PromptID='${BETTY_PROMPT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    const existingLinks = existingLinksRes.Success ? (existingLinksRes.Results ?? []) : [];

    for (const candidate of PREFERRED_MODEL_CANDIDATES) {
        const modelRes = await rv.RunView<MJAIModelEntity>(
            {
                EntityName: 'MJ: AI Models',
                ExtraFilter: `Name='${EscapeSQLString(candidate.modelName)}' AND IsActive=1`,
                ResultType: 'simple',
                Fields: ['ID', 'Name'],
                MaxRows: 1,
            },
            contextUser,
        );
        const modelRow = modelRes.Success ? modelRes.Results?.[0] : undefined;
        if (!modelRow) {
            continue;
        }
        const alreadyLinked = existingLinks.some((link) => UUIDsEqual(link.ModelID, modelRow.ID));
        if (alreadyLinked) {
            continue;
        }
        const link = await provider.GetEntityObject<MJAIPromptModelEntity>('MJ: AI Prompt Models', contextUser);
        link.NewRecord();
        link.ID = candidate.id;
        link.PromptID = BETTY_PROMPT_ID;
        link.ModelID = modelRow.ID;
        link.Priority = candidate.priority;
        link.Status = 'Active';
        await saveEntityOrThrow(link, `prompt model link "${candidate.modelName}"`);
        log(`✓ Linked model "${candidate.modelName}" (priority ${candidate.priority}) to "${BETTY_LOCAL_PROMPT_NAME}".`);
    }
}

async function ensureBettyAgent(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const rv = RunView.FromMetadataProvider(provider);
    const loopTypeId = await requireSingleIdByName(rv, 'MJ: AI Agent Types', 'Loop', contextUser);
    const categoryId = await lookupSingleIdByName(rv, 'MJ: AI Agent Categories', 'Assistant', contextUser);

    // Strictly look up by stable UUID (never by Name + DriverClass, which breaks when upgrading Flow -> Loop).
    const existingRes = await rv.RunView<MJAIAgentEntity>(
        {
            EntityName: 'MJ: AI Agents',
            ExtraFilter: `ID='${BETTY_AGENT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    let agent = existingRes.Success ? existingRes.Results?.[0] : undefined;
    const isNew = !agent;
    if (!agent) {
        agent = await provider.GetEntityObject<MJAIAgentEntity>('MJ: AI Agents', contextUser);
        agent.NewRecord();
        agent.ID = BETTY_AGENT_ID;
    }

    // Reconcile EVERY owned field so MJ core upgrades cannot silently revert Loop -> Flow or Active -> Disabled.
    agent.Name = 'Betty';
    agent.Description =
        'Organizational knowledge assistant powered by Betty Cloud, running locally as a MemberJunction Loop agent with native MJ Docs/Slides/Sheets artifact tools and policy-governed local tools.';
    agent.TypeID = loopTypeId;
    if (categoryId) {
        agent.CategoryID = categoryId;
    }
    agent.DriverClass = BETTY_LOCAL_DRIVER_CLASS;
    agent.Status = 'Active';
    agent.ModelSelectionMode = 'Agent';
    agent.MessageMode = 'All';
    agent.ChatHandlingOption = null;
    agent.ArtifactCreationMode = 'System Only';
    agent.ExposeAsAction = true;
    agent.InjectNotes = true;
    agent.IconClass = 'fa-solid fa-book-open';
    agent.AgentTypePromptParams = BETTY_LOCAL_PROMPT_PARAMS;

    if (isNew || agent.Dirty) {
        await saveEntityOrThrow(agent, `Betty Local AI Agent (${BETTY_AGENT_ID})`);
        log(`✓ ${isNew ? 'Created' : 'Reconciled'} Betty Local AI Agent (${BETTY_AGENT_ID}, Loop/${BETTY_LOCAL_DRIVER_CLASS}).`);
    }
}

async function ensureBettyAgentLinks(
    provider: IMetadataProvider,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    const rv = RunView.FromMetadataProvider(provider);

    // 1. AI Agent Prompt link
    const apRes = await rv.RunView<MJAIAgentPromptEntity>(
        {
            EntityName: 'MJ: AI Agent Prompts',
            ExtraFilter: `ID='${BETTY_AGENT_PROMPT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    let agentPrompt = apRes.Success ? apRes.Results?.[0] : undefined;
    const apIsNew = !agentPrompt;
    if (!agentPrompt) {
        agentPrompt = await provider.GetEntityObject<MJAIAgentPromptEntity>('MJ: AI Agent Prompts', contextUser);
        agentPrompt.NewRecord();
        agentPrompt.ID = BETTY_AGENT_PROMPT_ID;
    }
    agentPrompt.AgentID = BETTY_AGENT_ID;
    agentPrompt.PromptID = BETTY_PROMPT_ID;
    agentPrompt.ExecutionOrder = 0;
    agentPrompt.Status = 'Active';
    if (apIsNew || agentPrompt.Dirty) {
        await saveEntityOrThrow(agentPrompt, 'Betty Local AI Agent Prompt link');
    }

    // 2. Existing action bindings on Betty agent
    const existingActionsRes = await rv.RunView<MJAIAgentActionEntity>(
        {
            EntityName: 'MJ: AI Agent Actions',
            ExtraFilter: `AgentID='${BETTY_AGENT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    const existingAgentActions = existingActionsRes.Success ? (existingActionsRes.Results ?? []) : [];

    // 2a. Betty's own 3 actions (fixed IDs)
    for (const binding of BETTY_AGENT_ACTION_BINDINGS) {
        const actionId = await lookupSingleIdByName(rv, 'MJ: Actions', binding.actionName, contextUser);
        if (!actionId) {
            throw new Error(`[betty-client] Required action "${binding.actionName}" not found in MJ: Actions.`);
        }
        let link = existingAgentActions.find((a) => UUIDsEqual(a.ID, binding.id) || UUIDsEqual(a.ActionID, actionId));
        const linkIsNew = !link;
        if (!link) {
            link = await provider.GetEntityObject<MJAIAgentActionEntity>('MJ: AI Agent Actions', contextUser);
            link.NewRecord();
            link.ID = binding.id;
        }
        link.AgentID = BETTY_AGENT_ID;
        link.ActionID = actionId;
        link.Status = 'Active';
        if (linkIsNew || link.Dirty) {
            await saveEntityOrThrow(link, `Betty agent action link "${binding.actionName}"`);
        }
    }

    // 2b. Host MJ core actions (artifacts, Execute Agent, Scoped Search, Get Record — runtime-gated by policy)
    for (const actionName of OPTIONAL_HOST_ACTION_NAMES) {
        const actionId = await lookupSingleIdByName(rv, 'MJ: Actions', actionName, contextUser);
        if (!actionId) continue;
        const existing = existingAgentActions.find((a) => UUIDsEqual(a.ActionID, actionId));
        if (existing) {
            if (existing.Status !== 'Active') {
                existing.Status = 'Active';
                await saveEntityOrThrow(existing, `host action link "${actionName}"`);
            }
            continue;
        }
        const link = await provider.GetEntityObject<MJAIAgentActionEntity>('MJ: AI Agent Actions', contextUser);
        link.NewRecord();
        link.AgentID = BETTY_AGENT_ID;
        link.ActionID = actionId;
        link.Status = 'Active';
        await saveEntityOrThrow(link, `host action link "${actionName}"`);
        log(`✓ Bound host action "${actionName}" to Betty Local.`);
    }

    // 3. Client Tools
    const existingToolsRes = await rv.RunView<MJAIAgentClientToolEntity>(
        {
            EntityName: 'MJ: AI Agent Client Tools',
            ExtraFilter: `AgentID='${BETTY_AGENT_ID}'`,
            ResultType: 'entity_object',
        },
        contextUser,
    );
    const existingTools = existingToolsRes.Success ? (existingToolsRes.Results ?? []) : [];

    for (let i = 0; i < CLIENT_TOOL_NAMES.length; i++) {
        const toolName = CLIENT_TOOL_NAMES[i];
        const toolDefId = await lookupSingleIdByName(rv, 'MJ: AI Client Tool Definitions', toolName, contextUser);
        if (!toolDefId) continue;
        if (existingTools.some((t) => UUIDsEqual(t.ClientToolDefinitionID, toolDefId))) {
            continue;
        }
        const link = await provider.GetEntityObject<MJAIAgentClientToolEntity>('MJ: AI Agent Client Tools', contextUser);
        link.NewRecord();
        link.AgentID = BETTY_AGENT_ID;
        link.ClientToolDefinitionID = toolDefId;
        link.IsRequired = false;
        link.Priority = i;
        await saveEntityOrThrow(link, `client tool link "${toolName}"`);
    }
}

async function saveEntityOrThrow(entity: BaseEntity, label: string): Promise<void> {
    const saved = await entity.Save();
    if (!saved) {
        const detail = entity.LatestResult?.CompleteMessage ?? 'unknown error';
        const msg = `[betty-client] Failed to save ${label}: ${detail}`;
        LogError(msg);
        throw new Error(msg);
    }
}

async function requireSingleIdByName(
    rv: RunView,
    entityName: string,
    name: string,
    contextUser: UserInfo,
): Promise<string> {
    const id = await lookupSingleIdByName(rv, entityName, name, contextUser);
    if (!id) {
        const msg = `[betty-client] Required metadata record "${name}" not found in "${entityName}".`;
        LogError(msg);
        throw new Error(msg);
    }
    return id;
}

async function lookupSingleIdByName(
    rv: RunView,
    entityName: string,
    name: string,
    contextUser: UserInfo,
): Promise<string | undefined> {
    const res = await rv.RunView<{ ID: string }>(
        {
            EntityName: entityName,
            ExtraFilter: `Name='${EscapeSQLString(name)}'`,
            Fields: ['ID'],
            ResultType: 'simple',
            MaxRows: 1,
        },
        contextUser,
    );
    return res.Success ? res.Results?.[0]?.ID : undefined;
}

async function deleteMatching(
    provider: IMetadataProvider,
    entityName: string,
    filter: string,
    contextUser: UserInfo,
    log: (message: string) => void,
): Promise<void> {
    try {
        const rv = RunView.FromMetadataProvider(provider);
        const res = await rv.RunView<BaseEntity>(
            { EntityName: entityName, ExtraFilter: filter, ResultType: 'entity_object' },
            contextUser,
        );
        for (const rec of res.Results ?? []) {
            if (await rec.Delete()) {
                log(`✓ Removed ${entityName} record.`);
            } else {
                log(`  ⚠ Could not delete ${entityName} record (may be referenced by history) — leaving in place.`);
            }
        }
    } catch (err) {
        log(`  ⚠ Error removing ${entityName}: ${err instanceof Error ? err.message : String(err)}`);
    }
}
