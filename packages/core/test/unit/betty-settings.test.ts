import { describe, it, expect } from 'vitest';
import {
    canDelegateToAgent,
    canUseLocalDataTools,
    DEFAULT_BETTY_CLIENT_SETTINGS,
    isLocalDataReadAction,
    parseBettyClientSettings,
} from '../../src/index.js';

describe('betty-settings (fail-closed policy)', () => {
    it('defaults strictly to local data OFF and empty delegated agent allowlist', () => {
        expect(DEFAULT_BETTY_CLIENT_SETTINGS.AllowLocalDataReads).toBe(false);
        expect(DEFAULT_BETTY_CLIENT_SETTINGS.DataSharingLevel).toBe('none');
        expect(DEFAULT_BETTY_CLIENT_SETTINGS.AllowedDelegatedAgents).toEqual([]);
        expect(canUseLocalDataTools(DEFAULT_BETTY_CLIENT_SETTINGS)).toBe(false);
        expect(canDelegateToAgent('Query Builder', DEFAULT_BETTY_CLIENT_SETTINGS)).toBe(false);
        expect(canDelegateToAgent('Sage', DEFAULT_BETTY_CLIENT_SETTINGS)).toBe(false);
    });

    it('requires BOTH allowLocalDataReads=true AND dataSharingLevel=local-read-only', () => {
        const onlyFlag = parseBettyClientSettings([
            { Key: 'allowLocalDataReads', Value: 'true' },
            { Key: 'dataSharingLevel', Value: 'none' },
        ]);
        expect(canUseLocalDataTools(onlyFlag)).toBe(false);

        const onlySharing = parseBettyClientSettings([
            { Key: 'allowLocalDataReads', Value: 'false' },
            { Key: 'dataSharingLevel', Value: 'local-read-only' },
        ]);
        expect(canUseLocalDataTools(onlySharing)).toBe(false);

        const bothEnabled = parseBettyClientSettings([
            { Key: 'allowLocalDataReads', Value: 'true' },
            { Key: 'dataSharingLevel', Value: 'local-read-only' },
        ]);
        expect(canUseLocalDataTools(bothEnabled)).toBe(true);
    });

    it('fails closed on unrecognized dataSharingLevel or malformed allowedDelegatedAgents JSON', () => {
        const bad = parseBettyClientSettings([
            { Key: 'allowLocalDataReads', Value: 'true' },
            { Key: 'dataSharingLevel', Value: 'everything-goes' },
            { Key: 'allowedDelegatedAgents', Value: 'not-valid-json' },
        ]);
        expect(bad.DataSharingLevel).toBe('none');
        expect(bad.AllowLocalDataReads).toBe(false);
        expect(bad.AllowedDelegatedAgents).toEqual([]);
    });

    it('matches allowedDelegatedAgents case-insensitively and classifies local data read actions', () => {
        const settings = parseBettyClientSettings([
            { Key: 'allowedDelegatedAgents', Value: '["Sage", "Infographic Agent"]' },
        ]);
        expect(canDelegateToAgent('sage', settings)).toBe(true);
        expect(canDelegateToAgent('Infographic Agent', settings)).toBe(true);
        expect(canDelegateToAgent('Query Builder', settings)).toBe(false);

        expect(isLocalDataReadAction('Scoped Search')).toBe(true);
        expect(isLocalDataReadAction('scoped_search')).toBe(true);
        expect(isLocalDataReadAction('Get Record')).toBe(true);
        expect(isLocalDataReadAction('get_record')).toBe(true);
        expect(isLocalDataReadAction('Run Ad-hoc Query')).toBe(true);
        // Fail-closed: any unknown or custom local host action requires AllowLocalDataReads
        expect(isLocalDataReadAction('Custom Export Contacts')).toBe(true);
        // Explicitly allowlisted Betty Cloud + artifact tools
        expect(isLocalDataReadAction('Betty - Ask')).toBe(false);
        expect(isLocalDataReadAction('betty_-_ask')).toBe(false);
        expect(isLocalDataReadAction('Create Governed Artifact')).toBe(false);
        expect(isLocalDataReadAction('create_governed_artifact')).toBe(false);
        // Execute Agent is gated separately by allowedDelegatedAgents
        expect(isLocalDataReadAction('Execute Agent')).toBe(false);
        expect(isLocalDataReadAction('execute_agent')).toBe(false);
    });
});
