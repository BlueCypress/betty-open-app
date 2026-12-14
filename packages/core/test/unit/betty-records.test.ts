import { describe, it, expect, vi } from 'vitest';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { RunView } from '@memberjunction/core';
import {
    BETTY_AGENT_ID,
    BETTY_LOCAL_DRIVER_CLASS,
    ensureBettyRecords,
    removeBettyRecords,
} from '../../src/index.js';

function createFakeEntity(initial: Record<string, unknown> = {}) {
    const state: Record<string, unknown> = { ...initial };
    let dirty = false;
    const save = vi.fn().mockImplementation(async () => {
        dirty = false;
        return true;
    });
    const del = vi.fn().mockResolvedValue(true);

    return new Proxy(state, {
        get(target, prop) {
            if (prop === 'NewRecord') return () => { dirty = true; };
            if (prop === 'Save') return save;
            if (prop === 'Delete') return del;
            if (prop === 'Dirty') return dirty;
            if (prop === 'LatestResult') return { CompleteMessage: 'ok' };
            return target[String(prop)];
        },
        set(target, prop, value) {
            if (target[String(prop)] !== value) {
                target[String(prop)] = value;
                dirty = true;
            }
            return true;
        },
    });
}

describe('betty-records (UUID lookup, full-row self-heal, safe teardown)', () => {
    it('reconciles a core-downgraded Flow/Disabled Betty agent back to Loop/Active by stable UUID', async () => {
        const legacyAgent = createFakeEntity({
            ID: BETTY_AGENT_ID,
            Name: 'Betty',
            TypeID: 'OLD-FLOW-TYPE-ID',
            DriverClass: null,
            Status: 'Disabled',
            ModelSelectionMode: 'Agent Type',
            MessageMode: 'None',
        });

        const runViewMock = vi.fn().mockImplementation(async (params: { EntityName: string; ExtraFilter?: string }) => {
            if (params.EntityName === 'MJ: AI Agents') {
                return { Success: true, Results: [legacyAgent] };
            }
            if (params.EntityName === 'MJ: AI Agent Types') {
                return { Success: true, Results: [{ ID: 'LOOP-TYPE-ID' }] };
            }
            if (params.EntityName === 'MJ: AI Agent Categories') {
                return { Success: true, Results: [{ ID: 'ASSISTANT-CAT-ID' }] };
            }
            if (params.EntityName === 'MJ: Template Content Types') {
                return { Success: true, Results: [{ ID: 'TEXT-CONTENT-TYPE-ID' }] };
            }
            if (params.EntityName === 'MJ: AI Prompt Types') {
                return { Success: true, Results: [{ ID: 'CHAT-PROMPT-TYPE-ID' }] };
            }
            if (params.EntityName === 'MJ: Actions' && params.ExtraFilter?.includes("Name='Betty - ")) {
                return { Success: true, Results: [{ ID: 'BETTY-ACTION-ID' }] };
            }
            if (params.EntityName === 'MJ: AI Models') {
                // Only Gemini 3.5 Flash exists on this host — others must be skipped cleanly
                if (params.ExtraFilter?.includes('Gemini 3.5 Flash')) {
                    return { Success: true, Results: [{ ID: 'MODEL-GEMINI-35', Name: 'Gemini 3.5 Flash' }] };
                }
                return { Success: true, Results: [] };
            }
            return { Success: true, Results: [] };
        });

        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
            RunView: runViewMock,
        } as unknown as RunView);

        const createdEntities: Array<{ entityName: string; entity: Record<string, unknown> }> = [];
        const provider = {
            GetEntityObject: vi.fn().mockImplementation(async (entityName: string) => {
                const entity = createFakeEntity();
                createdEntities.push({ entityName, entity });
                return entity;
            }),
        } as unknown as IMetadataProvider;

        const logs: string[] = [];
        await ensureBettyRecords(provider, { ID: 'SYS-USER' } as UserInfo, (m) => logs.push(m));

        // Legacy UUID row must be fully reconciled back to Loop/Active/BettyLocalAgent
        expect(legacyAgent.Status).toBe('Active');
        expect(legacyAgent.TypeID).toBe('LOOP-TYPE-ID');
        expect(legacyAgent.DriverClass).toBe(BETTY_LOCAL_DRIVER_CLASS);
        expect(legacyAgent.ModelSelectionMode).toBe('Agent');
        expect(legacyAgent.MessageMode).toBe('All');
        expect(legacyAgent.Save).toHaveBeenCalledTimes(1);

        // Only the 1 present model was linked (missing models skipped)
        const modelLinks = createdEntities.filter((e) => e.entityName === 'MJ: AI Prompt Models');
        expect(modelLinks).toHaveLength(1);
        expect(modelLinks[0].entity.ModelID).toBe('MODEL-GEMINI-35');

        vi.restoreAllMocks();
    });

    it('disables (never deletes) the legacy Betty agent on teardown', async () => {
        const legacyAgent = createFakeEntity({
            ID: BETTY_AGENT_ID,
            Name: 'Betty',
            Status: 'Active',
        });

        const runViewMock = vi.fn().mockImplementation(async (params: { EntityName: string }) => {
            if (params.EntityName === 'MJ: AI Agents') {
                return { Success: true, Results: [legacyAgent] };
            }
            return { Success: true, Results: [] };
        });

        vi.spyOn(RunView, 'FromMetadataProvider').mockReturnValue({
            RunView: runViewMock,
        } as unknown as RunView);

        const provider = {} as IMetadataProvider;
        await removeBettyRecords(provider, { ID: 'SYS-USER' } as UserInfo, () => {});

        expect(legacyAgent.Status).toBe('Disabled');
        expect(legacyAgent.Save).toHaveBeenCalledTimes(1);
        expect(legacyAgent.Delete).not.toHaveBeenCalled();

        vi.restoreAllMocks();
    });
});
