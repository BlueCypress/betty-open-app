/**
 * Betty Local Open App — in-process pre-remove teardown hook (`hooks.preRemoveModule`).
 *
 * `RemoveApp()` only drops the app's own schema (`betty_client`) and does NOT clean up
 * rows written into `__mj`. This hook removes Open App-owned `__mj` metadata & credentials
 * and sets the legacy `Betty` agent back to `Disabled` (never deleting it).
 */
import { LogStatus, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { removeBettyRecords } from './betty-records.js';
import type { BettyHookPayload } from './setup.js';

export default async function teardown(payload: BettyHookPayload): Promise<void> {
    const provider = payload.Provider as IMetadataProvider;
    const contextUser = payload.ContextUser as UserInfo;
    const log = (message: string) => (payload.Callbacks?.OnLog ? payload.Callbacks.OnLog(message) : LogStatus(message));

    log('Removing Betty Local Open App metadata records...');
    await removeBettyRecords(provider, contextUser, log);
    log('✓ Betty Local Open App teardown complete.');
}
