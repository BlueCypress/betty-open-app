import { BettyAdminSettingsResourceComponent } from './betty-admin-settings-resource.component.js';

export * from './betty-admin-settings.logic.js';
export * from './betty-admin-settings-resource.component.js';

/**
 * Open App client bootstrap entry point referenced by `mj-app.json` as
 * `packages.client[].startupExport`. Retains `@RegisterClass(BaseResourceComponent, 'BettyAdminSettingsResource')`
 * against bundler tree-shaking.
 */
export function LoadBettyAdminResources(): void {
    void BettyAdminSettingsResourceComponent;
}
