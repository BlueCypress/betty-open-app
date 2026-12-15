import { existsSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';

// @memberjunction/server runs LoadConfig() on module import; provide dummy values for schema verification.
vi.hoisted(() => {
    process.env.DB_DATABASE ??= 'test_db';
    process.env.DB_USERNAME ??= 'test_user';
    process.env.DB_PASSWORD ??= 'test_pass';
    process.env.DB_HOST ??= 'localhost';
});

describe('RESOLVER_PATHS & betty_client TypeGraphQL CRUD resolvers', () => {
    it('exports RESOLVER_PATHS pointing to generated resolvers and exposes Create/Update/Delete mutations', async () => {
        const indexMod = await import('../../src/index.js');
        expect(indexMod.RESOLVER_PATHS).toHaveLength(1);

        const resolverGlob = indexMod.RESOLVER_PATHS[0];
        const tsPath = resolverGlob.replace('.{js,ts}', '.ts');
        expect(existsSync(tsPath)).toBe(true);

        const resolversMod = await import('../../src/generated/generated.js');
        expect(resolversMod.bettyclientSettingResolver).toBeDefined();
        expect(typeof resolversMod.bettyclientSettingResolver.prototype.CreatebettyclientSetting).toBe('function');
        expect(typeof resolversMod.bettyclientSettingResolver.prototype.UpdatebettyclientSetting).toBe('function');
        expect(typeof resolversMod.bettyclientSettingResolver.prototype.DeletebettyclientSetting).toBe('function');
        expect(typeof resolversMod.bettyclientSettingResolver.prototype.RunbettyclientSettingDynamicView).toBe('function');

        expect(resolversMod.bettyclientConversationThreadResolver).toBeDefined();
        expect(typeof resolversMod.bettyclientConversationThreadResolver.prototype.CreatebettyclientConversationThread).toBe('function');
        expect(typeof resolversMod.bettyclientConversationThreadResolver.prototype.UpdatebettyclientConversationThread).toBe('function');
        expect(typeof resolversMod.bettyclientConversationThreadResolver.prototype.DeletebettyclientConversationThread).toBe('function');
    }, 20_000);

    it('compiles Update input classes without own undefined OldValues___ properties (useDefineForClassFields: false)', async () => {
        // Test the actual tsc-emitted dist artifact: with useDefineForClassFields: true (ES2022 default),
        // TypeGraphQL instantiating Update*Input produces own key `OldValues___: undefined`, crashing
        // MJServer's ResolverBase.ReverseMapInputFieldNames when callers omit OldValues___.
        const distMod = await import('../../dist/generated/betty-client.resolvers.js');
        const settingInput = new distMod.UpdatebettyclientSettingInput();
        const threadInput = new distMod.UpdatebettyclientConversationThreadInput();

        expect(Object.keys(settingInput)).not.toContain('OldValues___');
        expect(Object.keys(settingInput)).not.toContain('RestoreContext___');
        expect(Object.keys(threadInput)).not.toContain('OldValues___');
        expect(Object.keys(threadInput)).not.toContain('RestoreContext___');
    });
});
