import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LogStatus } from '@memberjunction/core';
import { BettyLocalAgent } from './betty-local-agent.js';
import { BettyMiddleware } from './betty-middleware.js';
import { BettyAskAction } from './actions/betty-ask.action.js';
import { BettySearchAction } from './actions/betty-search.action.js';
import { BettySummarizeAction } from './actions/betty-summarize.action.js';

const here = fileURLToPath(new URL('.', import.meta.url));

/**
 * GraphQL resolver globs consumed by MJAPI `ServerBootstrap` when `@bluecypress/betty-server`
 * is loaded via `dynamicPackages.server[]`. Required because `mj app install` excludes
 * `betty_client` from host CodeGen (`AddExcludeSchema`), so without `RESOLVER_PATHS` Explorer
 * reads (`RunView`) work while mutations (`CreatebettyclientSetting`/`UpdatebettyclientSetting`)
 * do not exist in the GraphQL schema.
 */
export const RESOLVER_PATHS: string[] = [resolve(here, 'generated/generated.{js,ts}')];

export * from './conversation-history-filter.js';
export * from './conversation-thread-store.js';
export * from './betty-local-agent.js';
export * from './betty-middleware.js';
export * from './actions/betty-ask.action.js';
export * from './actions/betty-search.action.js';
export * from './actions/betty-summarize.action.js';

/**
 * Open App server bootstrap entry point referenced by `mj-app.json` as
 * `packages.server[].startupExport`. References every decorated class so bundlers
 * cannot tree-shake their `@RegisterClass` side effects.
 */
export function registerBetty(): void {
    void BettyLocalAgent;
    void BettyMiddleware;
    void BettyAskAction;
    void BettySearchAction;
    void BettySummarizeAction;
    LogStatus('[betty-client] Betty Local Open App server package registered (BettyLocalAgent + 3 actions + middleware).');
}
