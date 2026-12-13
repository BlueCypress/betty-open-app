import { describe, it, expect } from 'vitest';
import {
    CheckBettySettingsCapabilities,
    ComputeBettySettingsUpserts,
    DEFAULT_BETTY_ADMIN_FORM_STATE,
    FindSelectedRowReadingAgents,
    HasUnsavedBettySettingsChanges,
    IsRowReadingAgent,
    NormalizeBettyPolicyToggle,
    ParseBettySettingsFormState,
    type BettySettingRowRecord,
} from '../../src/betty-admin-settings.logic.js';

describe('betty-admin-settings.logic', () => {
    it('enforces read and update permissions in CheckBettySettingsCapabilities', () => {
        expect(CheckBettySettingsCapabilities(null)).toMatchObject({ CanView: false, CanSave: false });
        expect(CheckBettySettingsCapabilities({ CanRead: true, CanUpdate: false })).toMatchObject({
            CanView: true,
            CanSave: false,
        });
        expect(CheckBettySettingsCapabilities({ CanRead: true, CanUpdate: true })).toEqual({
            CanView: true,
            CanSave: true,
            DisabledReason: null,
        });
    });

    it('parses fail-closed defaults and surfaces warnings on corrupt or inconsistent rows', () => {
        const clean = ParseBettySettingsFormState([
            { ID: '1', Key: 'allowLocalDataReads', Value: 'false' },
            { ID: '2', Key: 'dataSharingLevel', Value: 'none' },
            { ID: '3', Key: 'allowedDelegatedAgents', Value: '[]' },
        ]);
        expect(clean.State).toEqual(DEFAULT_BETTY_ADMIN_FORM_STATE);
        expect(clean.Warnings).toEqual([]);

        const bad = ParseBettySettingsFormState([
            { ID: '1', Key: 'allowLocalDataReads', Value: 'true' },
            { ID: '2', Key: 'dataSharingLevel', Value: 'invalid-mode' },
            { ID: '3', Key: 'allowedDelegatedAgents', Value: '{not-json' },
        ]);
        expect(bad.State.AllowLocalDataReads).toBe(false);
        expect(bad.State.DataSharingLevel).toBe('none');
        expect(bad.State.AllowedDelegatedAgents).toEqual([]);
        expect(bad.Warnings.length).toBeGreaterThanOrEqual(2);
    });

    it('keeps allowLocalDataReads and dataSharingLevel synchronized when toggled', () => {
        const on = NormalizeBettyPolicyToggle(DEFAULT_BETTY_ADMIN_FORM_STATE, true);
        expect(on.AllowLocalDataReads).toBe(true);
        expect(on.DataSharingLevel).toBe('local-read-only');

        const off = NormalizeBettyPolicyToggle(on, false);
        expect(off.AllowLocalDataReads).toBe(false);
        expect(off.DataSharingLevel).toBe('none');
    });

    it('flags known row-reading agents like Query Builder', () => {
        expect(IsRowReadingAgent('Query Builder')).toBe(true);
        expect(IsRowReadingAgent('Database Research Agent')).toBe(true);
        expect(IsRowReadingAgent('Sage')).toBe(false);
        expect(FindSelectedRowReadingAgents(['Sage', 'Query Builder'])).toEqual(['Query Builder']);
    });

    it('computes minimal diffs and detects unsaved changes accurately', () => {
        const existing: BettySettingRowRecord[] = [
            { ID: 'id-1', Key: 'allowLocalDataReads', Value: 'false' },
            { ID: 'id-2', Key: 'dataSharingLevel', Value: 'none' },
            { ID: 'id-3', Key: 'allowedDelegatedAgents', Value: '[]' },
        ];

        expect(ComputeBettySettingsUpserts(existing, DEFAULT_BETTY_ADMIN_FORM_STATE)).toEqual([]);

        const next = {
            AllowLocalDataReads: true,
            DataSharingLevel: 'local-read-only' as const,
            AllowedDelegatedAgents: ['Sage', 'sage'],
        };
        expect(HasUnsavedBettySettingsChanges(DEFAULT_BETTY_ADMIN_FORM_STATE, next)).toBe(true);
        expect(ComputeBettySettingsUpserts(existing, next)).toEqual([
            { ID: 'id-1', Key: 'allowLocalDataReads', Value: 'true' },
            { ID: 'id-2', Key: 'dataSharingLevel', Value: 'local-read-only' },
            { ID: 'id-3', Key: 'allowedDelegatedAgents', Value: '["Sage"]' },
        ]);
    });
});
