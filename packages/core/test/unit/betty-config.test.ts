import { describe, it, expect, afterEach, vi } from 'vitest';
import type { UserInfo } from '@memberjunction/core';
import { CredentialEngine } from '@memberjunction/credentials';
import {
    BETTY_API_KEY_ENV_VAR,
    BETTY_API_VERSION_ENV_VAR,
    BETTY_BASE_URL_ENV_VAR,
    BETTY_CREDENTIAL_NAME,
    getBettyEnvConfig,
    resolveBettyConnection,
} from '../../src/index.js';

const FAKE_USER = { ID: 'USER-1234', Name: 'Test User' } as UserInfo;

describe('betty-config', () => {
    const origUrl = process.env[BETTY_BASE_URL_ENV_VAR];
    const origKey = process.env[BETTY_API_KEY_ENV_VAR];
    const origVer = process.env[BETTY_API_VERSION_ENV_VAR];

    afterEach(() => {
        vi.restoreAllMocks();
        if (origUrl === undefined) delete process.env[BETTY_BASE_URL_ENV_VAR];
        else process.env[BETTY_BASE_URL_ENV_VAR] = origUrl;

        if (origKey === undefined) delete process.env[BETTY_API_KEY_ENV_VAR];
        else process.env[BETTY_API_KEY_ENV_VAR] = origKey;

        if (origVer === undefined) delete process.env[BETTY_API_VERSION_ENV_VAR];
        else process.env[BETTY_API_VERSION_ENV_VAR] = origVer;
    });

    it('provides NO default baseUrl when neither CredentialEngine nor env vars are set', async () => {
        delete process.env[BETTY_BASE_URL_ENV_VAR];
        delete process.env[BETTY_API_KEY_ENV_VAR];
        delete process.env[BETTY_API_VERSION_ENV_VAR];

        vi.spyOn(CredentialEngine.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(CredentialEngine.Instance, 'GetCredential').mockRejectedValue(new Error('not found'));

        const envCfg = getBettyEnvConfig();
        expect(envCfg.baseUrl).toBeUndefined();
        expect(envCfg.apiKey).toBeUndefined();
        expect(envCfg.apiVersion).toBe('v1');

        const conn = await resolveBettyConnection(FAKE_USER);
        expect(conn.baseUrl).toBeUndefined();
        expect(conn.apiKey).toBeUndefined();
        expect(conn.apiVersion).toBe('v1');
    });

    it('reads both endpoint and apiKey from CredentialEngine JSON (editable over env fallback)', async () => {
        process.env[BETTY_BASE_URL_ENV_VAR] = 'https://env-fallback.betty.app/betty/v1';
        process.env[BETTY_API_KEY_ENV_VAR] = 'env-key';
        delete process.env[BETTY_API_VERSION_ENV_VAR];

        vi.spyOn(CredentialEngine.Instance, 'Config').mockResolvedValue(undefined);
        const getCredSpy = vi.spyOn(CredentialEngine.Instance, 'GetCredential').mockResolvedValue({
            credential: {} as never,
            values: {
                apiKey: 'stored-secret-key',
                endpoint: 'https://acme.betty.app/betty/v1',
            },
            source: 'database',
            expiration: { status: 'none', usable: true } as never,
        });

        const conn = await resolveBettyConnection(FAKE_USER);
        expect(getCredSpy).toHaveBeenCalledWith(
            BETTY_CREDENTIAL_NAME,
            expect.objectContaining({ contextUser: FAKE_USER, subsystem: 'BettyClient' }),
        );
        expect(conn.baseUrl).toBe('https://acme.betty.app/betty/v1');
        expect(conn.apiKey).toBe('stored-secret-key');
        expect(conn.apiVersion).toBe('v1');
    });

    it('accepts baseUrl key alias in CredentialEngine JSON and auto-detects legacy host', async () => {
        delete process.env[BETTY_BASE_URL_ENV_VAR];
        delete process.env[BETTY_API_KEY_ENV_VAR];
        delete process.env[BETTY_API_VERSION_ENV_VAR];

        vi.spyOn(CredentialEngine.Instance, 'Config').mockResolvedValue(undefined);
        vi.spyOn(CredentialEngine.Instance, 'GetCredential').mockResolvedValue({
            credential: {} as never,
            values: {
                apiKey: 'legacy-key',
                baseUrl: 'https://betty-api.tasio.co',
            },
            source: 'database',
            expiration: { status: 'none', usable: true } as never,
        });

        const conn = await resolveBettyConnection(FAKE_USER);
        expect(conn.baseUrl).toBe('https://betty-api.tasio.co');
        expect(conn.apiKey).toBe('legacy-key');
        expect(conn.apiVersion).toBe('legacy');
    });

    it('falls back to BETTY_API_BASE_URL and BETTY_API_KEY env vars when CredentialEngine is unavailable', async () => {
        process.env[BETTY_BASE_URL_ENV_VAR] = 'https://betty-api.tasio.co';
        process.env[BETTY_API_KEY_ENV_VAR] = 'env-only-key';
        delete process.env[BETTY_API_VERSION_ENV_VAR];

        vi.spyOn(CredentialEngine.Instance, 'Config').mockRejectedValue(new Error('DB offline'));

        const conn = await resolveBettyConnection(FAKE_USER);
        expect(conn.baseUrl).toBe('https://betty-api.tasio.co');
        expect(conn.apiKey).toBe('env-only-key');
        expect(conn.apiVersion).toBe('legacy');
    });
});
