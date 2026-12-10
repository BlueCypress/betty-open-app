import { LogStatus } from '@memberjunction/core';
import { BettyLocalAgent } from './betty-local-agent.js';
import { BettyMiddleware } from './betty-middleware.js';
import { BettyAskAction } from './actions/betty-ask.action.js';
import { BettySearchAction } from './actions/betty-search.action.js';
import { BettySummarizeAction } from './actions/betty-summarize.action.js';

export * from '@bluecypress/betty-client';
export * from '@bluecypress/betty-core';
export * from './conversation-history-filter.js';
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
