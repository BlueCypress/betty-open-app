import { CommonModule } from '@angular/common';
import { Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { BaseEntity, CompositeKey, RunView } from '@memberjunction/core';
import { ResourceData } from '@memberjunction/core-entities';
import { RegisterClass } from '@memberjunction/global';
import { BaseResourceComponent } from '@memberjunction/ng-shared';
import { MJButtonDirective } from '@memberjunction/ng-ui-components';
import {
    BETTY_ADMIN_SETTING_ENTITY_NAME,
    CheckBettySettingsCapabilities,
    ComputeBettySettingsUpserts,
    DEFAULT_BETTY_ADMIN_FORM_STATE,
    DedupeAgentNames,
    FindSelectedRowReadingAgents,
    HasUnsavedBettySettingsChanges,
    IsRowReadingAgent,
    NormalizeBettyPolicyToggle,
    ParseBettySettingsFormState,
    type BettyAdminSettingsFormState,
    type BettySettingRowRecord,
    type BettySettingsCapabilities,
} from './betty-admin-settings.logic.js';

export interface SelectableAgentOption {
    ID: string;
    Name: string;
    Description: string;
    IsRowReader: boolean;
}

/**
 * Betty Admin — Settings page (`BettyAdminSettingsResource`).
 *
 * Lets org admins review and update `betty_client.Setting` (`Betty Client: Settings`)
 * directly in MJ Explorer without touching config files or SQL:
 * - Local MJ data reads opt-in (`allowLocalDataReads` + `dataSharingLevel`)
 * - Delegated local agent allowlist (`allowedDelegatedAgents`) with explicit warnings
 *   for row-reading agents like `Query Builder`
 */
@RegisterClass(BaseResourceComponent, 'BettyAdminSettingsResource')
@Component({
    standalone: true,
    selector: 'betty-admin-settings-resource',
    imports: [CommonModule, FormsModule, MJButtonDirective],
    templateUrl: './betty-admin-settings-resource.component.html',
    styleUrls: ['./betty-admin-settings-resource.component.css'],
})
export class BettyAdminSettingsResourceComponent extends BaseResourceComponent implements OnInit {
    public IsLoading = true;
    public IsSaving = false;
    public LoadError: string | null = null;
    public SaveError: string | null = null;
    public SaveSuccess: string | null = null;
    public ParseWarnings: readonly string[] = [];

    public Capabilities: BettySettingsCapabilities = {
        CanView: false,
        CanSave: false,
        DisabledReason: null,
    };

    public FormState: BettyAdminSettingsFormState = {
        ...DEFAULT_BETTY_ADMIN_FORM_STATE,
        AllowedDelegatedAgents: [],
    };
    public AvailableAgents: SelectableAgentOption[] = [];

    private baselineState: BettyAdminSettingsFormState = {
        ...DEFAULT_BETTY_ADMIN_FORM_STATE,
        AllowedDelegatedAgents: [],
    };
    private existingRows: BettySettingRowRecord[] = [];

    public get HasUnsavedChanges(): boolean {
        return HasUnsavedBettySettingsChanges(this.baselineState, this.FormState);
    }

    public get SelectedRowReadingAgents(): string[] {
        return FindSelectedRowReadingAgents(this.FormState.AllowedDelegatedAgents);
    }

    public override ngOnInit(): void {
        super.ngOnInit();
        void this.LoadData();
    }

    public override async GetResourceDisplayName(_data: ResourceData): Promise<string> {
        return 'Betty Settings';
    }

    public override async GetResourceIconClass(_data: ResourceData): Promise<string> {
        return 'fa-solid fa-gear';
    }

    public async LoadData(): Promise<void> {
        this.IsLoading = true;
        this.LoadError = null;
        this.SaveError = null;
        this.SaveSuccess = null;
        this.NotifyLoadStarted();

        try {
            const md = this.ProviderToUse;
            const currentUser = md.CurrentUser;
            const settingEntity = md.EntityByName(BETTY_ADMIN_SETTING_ENTITY_NAME);
            const perms = currentUser ? settingEntity?.GetUserPermisions(currentUser) : null;
            this.Capabilities = CheckBettySettingsCapabilities(perms);

            if (!this.Capabilities.CanView) {
                this.existingRows = [];
                this.AvailableAgents = [];
                return;
            }

            const rv = RunView.FromMetadataProvider(md);
            const [settingsRes, agentsRes] = await rv.RunViews([
                {
                    EntityName: BETTY_ADMIN_SETTING_ENTITY_NAME,
                    Fields: ['ID', 'Key', 'Value'],
                    ResultType: 'simple',
                },
                {
                    EntityName: 'MJ: AI Agents',
                    ExtraFilter: "Status='Active' AND Name <> 'Betty'",
                    Fields: ['ID', 'Name', 'Description'],
                    OrderBy: 'Name ASC',
                    ResultType: 'simple',
                },
            ]);

            if (!settingsRes.Success) {
                this.LoadError = settingsRes.ErrorMessage || 'Failed to load Betty Client: Settings.';
                return;
            }

            this.existingRows = (settingsRes.Results as BettySettingRowRecord[]) ?? [];
            const parsed = ParseBettySettingsFormState(this.existingRows);
            this.ParseWarnings = parsed.Warnings;
            this.FormState = {
                ...parsed.State,
                AllowedDelegatedAgents: [...parsed.State.AllowedDelegatedAgents],
            };
            this.baselineState = {
                ...parsed.State,
                AllowedDelegatedAgents: [...parsed.State.AllowedDelegatedAgents],
            };

            const agentRows = (agentsRes.Success ? (agentsRes.Results as Array<{ ID: string; Name: string; Description?: string | null }>) : []) ?? [];
            this.AvailableAgents = agentRows.map((a) => ({
                ID: a.ID,
                Name: a.Name,
                Description: a.Description ?? '',
                IsRowReader: IsRowReadingAgent(a.Name),
            }));
        } catch (err: unknown) {
            this.LoadError = err instanceof Error ? err.message : String(err);
        } finally {
            this.IsLoading = false;
            this.NotifyLoadComplete();
        }
    }

    public OnLocalDataReadsToggle(checked: boolean): void {
        this.SaveSuccess = null;
        this.SaveError = null;
        this.FormState = NormalizeBettyPolicyToggle(this.FormState, checked);
    }

    public IsAgentAllowed(agentName: string): boolean {
        const lower = agentName.trim().toLowerCase();
        return this.FormState.AllowedDelegatedAgents.some((a) => a.trim().toLowerCase() === lower);
    }

    public OnAgentToggle(agentName: string, checked: boolean): void {
        this.SaveSuccess = null;
        this.SaveError = null;
        const lower = agentName.trim().toLowerCase();
        const next = checked
            ? DedupeAgentNames([...this.FormState.AllowedDelegatedAgents, agentName])
            : this.FormState.AllowedDelegatedAgents.filter((a) => a.trim().toLowerCase() !== lower);
        this.FormState = {
            ...this.FormState,
            AllowedDelegatedAgents: next,
        };
    }

    public OnReset(): void {
        this.SaveError = null;
        this.SaveSuccess = null;
        this.FormState = {
            ...this.baselineState,
            AllowedDelegatedAgents: [...this.baselineState.AllowedDelegatedAgents],
        };
    }

    public async OnSave(): Promise<void> {
        if (!this.Capabilities.CanSave || this.IsSaving) {
            return;
        }

        const upserts = ComputeBettySettingsUpserts(this.existingRows, this.FormState);
        if (upserts.length === 0) {
            this.SaveSuccess = 'No changes to save.';
            return;
        }

        this.IsSaving = true;
        this.SaveError = null;
        this.SaveSuccess = null;

        try {
            const md = this.ProviderToUse;
            const currentUser = md.CurrentUser;
            for (const change of upserts) {
                const entity = await md.GetEntityObject<BaseEntity>(BETTY_ADMIN_SETTING_ENTITY_NAME, currentUser);
                if (change.ID) {
                    const loaded = await entity.InnerLoad(CompositeKey.FromID(change.ID));
                    if (!loaded) {
                        throw new Error(`Could not load setting "${change.Key}" (${change.ID}).`);
                    }
                } else {
                    entity.NewRecord();
                }
                entity.Set('Key', change.Key);
                entity.Set('Value', change.Value);
                const saved = await entity.Save();
                if (!saved) {
                    throw new Error(entity.LatestResult?.CompleteMessage || `Failed to save setting "${change.Key}".`);
                }
            }

            await this.LoadData();
            this.SaveSuccess = 'Betty Local policy settings saved. Changes take effect within 5 seconds without restarting MJAPI.';
        } catch (err: unknown) {
            this.SaveError = err instanceof Error ? err.message : String(err);
        } finally {
            this.IsSaving = false;
        }
    }
}
