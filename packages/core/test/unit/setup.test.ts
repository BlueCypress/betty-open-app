import { describe, it, expect, afterEach, vi } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { IMetadataProvider, UserInfo } from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import * as bettyRecords from '../../src/betty-records.js';
import {
    BETTY_API_KEY_ENV_VAR,
    BETTY_BASE_URL_ENV_VAR,
    BETTY_CREDENTIAL_NAME,
    BETTY_CREDENTIAL_TYPE,
} from '../../src/betty-config.js';
import setup from '../../src/setup.js';

const FAKE_USER = { ID: 'USER-1234', Name: 'Admin' } as UserInfo;
const FAKE_PROVIDER = {} as IMetadataProvider;

describe('setup hook (Option B + CredentialEngine JSON)', () => {
    const tempDirs: string[] = [];
    const origUrl = process.env[BETTY_BASE_URL_ENV_VAR];
    const origKey = process.env[BETTY_API_KEY_ENV_VAR];
    const origEnc = process.env.MJ_BASE_ENCRYPTION_KEY;

    afterEach(() => {
        vi.restoreAllMocks();
        if (origUrl === undefined) delete process.env[BETTY_BASE_URL_ENV_VAR];
        else process.env[BETTY_BASE_URL_ENV_VAR] = origUrl;

        if (origKey === undefined) delete process.env[BETTY_API_KEY_ENV_VAR];
        else process.env[BETTY_API_KEY_ENV_VAR] = origKey;

        if (origEnc === undefined) delete process.env.MJ_BASE_ENCRYPTION_KEY;
        else process.env.MJ_BASE_ENCRYPTION_KEY = origEnc;

        while (tempDirs.length > 0) {
            rmSync(tempDirs.pop()!, { recursive: true, force: true });
        }
    });

    it('stores endpoint and apiKey together in CredentialEngine from CI env vars without creating betty.config.cjs', async () => {
        const repoRoot = mkdtempSync(join(tmpdir(), 'betty-setup-'));
        tempDirs.push(repoRoot);

        process.env[BETTY_BASE_URL_ENV_VAR] = 'https://acme.betty.app/betty/v1';
        process.env[BETTY_API_KEY_ENV_VAR] = 'betty_sk_test_123';
        process.env.MJ_BASE_ENCRYPTION_KEY = 'test-encryption-key';

        vi.spyOn(CredentialEngine.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(CredentialEngine.Instance, 'GetCredentialByName').mockReturnValue(undefined);
        const storeSpy = vi.spyOn(CredentialEngine.Instance, 'StoreCredential').mockResolvedValue({} as never);
        const ensureSpy = vi.spyOn(bettyRecords, 'ensureBettyRecords').mockResolvedValue(undefined);

        const logs: string[] = [];
        await setup({
            App: { ID: 'APP-1', Name: 'betty-client' },
            RepoRoot: repoRoot,
            Provider: FAKE_PROVIDER,
            ContextUser: FAKE_USER,
            Callbacks: { OnLog: (m) => logs.push(m) },
            Manifest: {},
        });

        expect(storeSpy).toHaveBeenCalledWith(
            BETTY_CREDENTIAL_TYPE,
            BETTY_CREDENTIAL_NAME,
            {
                apiKey: 'betty_sk_test_123',
                endpoint: 'https://acme.betty.app/betty/v1',
            },
            expect.objectContaining({ description: expect.any(String) }),
            FAKE_USER,
        );
        expect(existsSync(join(repoRoot, 'betty.config.cjs'))).toBe(false);
        expect(ensureSpy).toHaveBeenCalledTimes(1);
        expect(logs.some((l) => l.includes('OFF by default'))).toBe(true);
    });

    it('preserves existing stored apiKey when left blank during interactive re-run and never prompts for local data opt-in', async () => {
        const repoRoot = mkdtempSync(join(tmpdir(), 'betty-setup-'));
        tempDirs.push(repoRoot);

        delete process.env[BETTY_BASE_URL_ENV_VAR];
        delete process.env[BETTY_API_KEY_ENV_VAR];
        process.env.MJ_BASE_ENCRYPTION_KEY = 'test-encryption-key';

        vi.spyOn(CredentialEngine.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(CredentialEngine.Instance, 'GetCredentialByName').mockReturnValue({ ID: 'CRED-1' } as never);
        vi.spyOn(CredentialEngine.Instance, 'GetCredential').mockResolvedValue({
            credential: {} as never,
            values: {
                apiKey: 'existing-secret-key',
                endpoint: 'https://old.betty.app/betty/v1',
            },
            source: 'database',
            expiration: { status: 'none', usable: true } as never,
        });
        const updateSpy = vi.spyOn(CredentialEngine.Instance, 'UpdateCredential').mockResolvedValue(undefined);
        vi.spyOn(bettyRecords, 'ensureBettyRecords').mockResolvedValue(undefined);

        const onPromptInput = vi.fn().mockResolvedValue('https://new.betty.app/betty/v1');
        const onPromptPassword = vi.fn().mockResolvedValue('');
        await setup({
            App: { ID: 'APP-1', Name: 'betty-client' },
            RepoRoot: repoRoot,
            Provider: FAKE_PROVIDER,
            ContextUser: FAKE_USER,
            Callbacks: {
                OnLog: () => {},
                OnPromptInput: onPromptInput,
                OnPromptPassword: onPromptPassword,
            },
            Manifest: {},
        });

        expect(onPromptInput).toHaveBeenCalledTimes(1);
        expect(onPromptPassword).toHaveBeenCalledTimes(1);
        expect(updateSpy).toHaveBeenCalledWith(
            'CRED-1',
            {
                apiKey: 'existing-secret-key',
                endpoint: 'https://new.betty.app/betty/v1',
            },
            FAKE_USER,
        );
    });
});
