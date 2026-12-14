import { LogError, LogStatus, Metadata } from '@memberjunction/core';
import { RegisterClass } from '@memberjunction/global';
import { BaseServerMiddleware, type ServerMiddlewareContext } from '@memberjunction/server';
import { UserCache } from '@memberjunction/generic-database-provider';
import {
    BETTY_CREDENTIAL_NAME,
    BETTY_CREDENTIAL_TYPE,
    ensureBettyRecords,
    resolveBettyConnection,
} from '@bluecypress/betty-core';

// Side-effect imports so all @RegisterClass decorators execute when middleware loads.
import './betty-local-agent.js';
import './actions/betty-ask.action.js';
import './actions/betty-search.action.js';
import './actions/betty-summarize.action.js';

/**
 * Betty Local boot middleware (`@RegisterClass(BaseServerMiddleware, 'betty')`).
 *
 * Runs at MJAPI startup (after DB, Metadata, and UserCache are ready) to:
 * 1. Reconcile EVERY owned field on the legacy `Betty` AI Agent UUID (`6C350E8D-5005-43C5-968C-D535202192CC`),
 *    protecting against MJ core metadata upgrades that reset the row back to `Flow` / `Disabled`.
 * 2. Warn loudly if the `"Betty API"` credential (`API Key with Endpoint`) and env fallbacks are missing.
 */
@RegisterClass(BaseServerMiddleware, 'betty')
export class BettyMiddleware extends BaseServerMiddleware {
    public override get Label(): string {
        return 'betty-client';
    }

    public override get Enabled(): boolean {
        return true;
    }

    public override async Initialize(_context?: ServerMiddlewareContext): Promise<void> {
        const systemUser = UserCache.Instance.GetSystemUser();
        if (!systemUser) {
            LogError('[betty-client] System user unavailable during startup — skipping Betty Local metadata self-heal.');
            return;
        }

        const provider = Metadata.Provider;
        try {
            await ensureBettyRecords(provider, systemUser, (msg) => LogStatus(`[betty-client] ${msg}`));
        } catch (err) {
            LogError(`[betty-client] Boot metadata reconciliation failed: ${err instanceof Error ? err.message : String(err)}`);
        }

        const conn = await resolveBettyConnection(systemUser);
        if (!conn.baseUrl) {
            LogError(
                `[betty-client] Betty API endpoint URL is not configured in CredentialEngine ("${BETTY_CREDENTIAL_NAME}" / ${BETTY_CREDENTIAL_TYPE}) ` +
                'or BETTY_API_BASE_URL env var. Betty calls will fail until configured.',
            );
        }
        if (!conn.apiKey) {
            LogError(
                `[betty-client] Betty API key is not configured in CredentialEngine ("${BETTY_CREDENTIAL_NAME}" / ${BETTY_CREDENTIAL_TYPE}) ` +
                'or BETTY_API_KEY env var.',
            );
        }
        if (conn.baseUrl && conn.apiKey) {
            LogStatus(`[betty-client] Betty Local ready (apiVersion=${conn.apiVersion}).`);
        }
    }
}
