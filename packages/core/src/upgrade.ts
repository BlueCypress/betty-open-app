/**
 * Betty Local Open App — in-process post-upgrade hook (`hooks.postUpgradeModule`).
 *
 * `postInstallModule` does NOT run on `mj app upgrade`. This hook reconciles Betty's
 * `__mj` records headlessly on upgrade while leaving existing credentials and admin
 * policy choices in `betty_client.Setting` untouched.
 */
import { LogStatus, type IMetadataProvider, type UserInfo } from '@memberjunction/core';
import { ensureBettyRecords } from './betty-records.js';
import type { BettyHookPayload } from './setup.js';

export default async function upgrade(payload: BettyHookPayload): Promise<void> {
    const provider = payload.Provider as IMetadataProvider;
    const contextUser = payload.ContextUser as UserInfo;
    const log = (message: string) => (payload.Callbacks?.OnLog ? payload.Callbacks.OnLog(message) : LogStatus(message));

    log('Reconciling Betty Local Open App metadata after upgrade...');
    await ensureBettyRecords(provider, contextUser, log);
    log('✓ Betty Local Open App upgrade reconciliation complete.');
}
