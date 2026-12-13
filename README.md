# Betty Local Open App (`BlueCypress/betty-open-app`)

A MemberJunction Open App that installs **Betty Local** onto an MJ instance — upgrading `@Betty` from the deprecated single-step core `Flow` agent into a full local MJ `Loop` agent backed by **Betty Cloud’s Public API (`/betty/v1/*`)**, with native **MJ Docs / Slides / Sheets** artifact tools, Explorer client tools, live SSE progress streaming, branch-safe conversation threading, a **Betty Admin** Explorer settings screen, and fail-closed policy governance over local data reads and delegated agents.

## Packages

| Package | Role |
|---|---|
| [`@bluecypress/betty-client`](./packages/client) | Standalone zero-MJ HTTP/SSE client for Betty Cloud Public API v1 (`/betty/v1/messages`, `/search`, `/search/summarize`) plus legacy `betty-api.tasio.co` fallback. Directly reusable by multi-tenant integrations (e.g. Izzy). |
| [`@bluecypress/betty-core`](./packages/core) | Encrypted `CredentialEngine` connection resolution (`"Betty API"` / `API Key with Endpoint`), fail-closed policy settings (`betty_client.Setting`), entity-layer metadata seeding/reconciliation, and in-process `setup` / `upgrade` / `teardown` hooks. |
| [`@bluecypress/betty-server`](./packages/server) | Runtime package loaded via `dynamicPackages.server` (`startupExport: "registerBetty"`): `BettyLocalAgent` (`Loop`), 3 Betty Cloud actions (`Betty - Ask`, `Betty - Search Knowledge Base`, `Betty - Summarize Sources`) with AbortSignal & live SSE progress relay, branch-safe `ConversationThread` persistence, and `BettyMiddleware` boot self-heal. |
| [`@bluecypress/betty-ng-client`](./packages/ng-client) | Angular 21 Explorer admin UI (`BettyAdminSettingsResource`) for the **Betty Admin** application (`Betty Administrator` & `Developer` roles), letting admins manage `betty_client.Setting` policy and delegated-agent allowlists with explicit row-reading risk warnings. |

## Installation

### Prerequisites
1. MemberJunction `>= 6.3.0-edge.0`
2. `MJ_BASE_ENCRYPTION_KEY` configured in your MJAPI environment (for encrypting the stored `"Betty API"` credential)
3. A tenant-scoped Betty API key (`betty:chat` and `betty:search` scopes) and your Betty API Base URL (`https://<host>/betty/v1`)

### Install

```bash
mj app install https://github.com/BlueCypress/betty-open-app --verbose
```

The installer:
1. Creates the `betty_client` schema and runs standalone SQL Server or PostgreSQL migrations (`Setting` + `ConversationThread` tables with inline CodeGen metadata/views/CRUD sprocs, plus the `Betty Admin` Explorer application and `Betty Administrator` role).
2. Installs `@bluecypress/betty-server` and `@bluecypress/betty-ng-client` and registers `registerBetty` + `LoadBettyAdminResources`.
3. Runs the setup hook (`@bluecypress/betty-core/setup`):
   - Collects **Betty API Base URL** (no default, preventing cross-tenant misconfiguration) and **Betty API Key** (masked interactively, or from `BETTY_API_BASE_URL` / `BETTY_API_KEY` in CI).
   - Stores both `endpoint` and `apiKey` together in MJ’s encrypted `CredentialEngine` under `"Betty API"` (type `API Key with Endpoint`), editable in MJ Explorer without touching config files.
   - Leaves local MJ data reads and delegated agents strictly **OFF** (fail-closed) in `betty_client.Setting`.
   - Claims the legacy Betty UUID (`6C350E8D-5005-43C5-968C-D535202192CC`), upgrades it to `Loop` / `BettyLocalAgent`, and seeds its actions, prompt, and by-name multi-vendor `AI Prompt Models`.

For CI-driven installs via MJ Central (`mj-app-manage.yml`), see [CONFIGURATION.md](./CONFIGURATION.md#mj-central-ci-forwarding-mj-app-manageyml). For upgrading and uninstalling, see [UPGRADING.md](./UPGRADING.md).

## Governance & Privacy Defaults

All local database access and agent delegation start **OFF (fail-closed)** on new installs and upgrades (no install-time opt-in prompt), stored in `betty_client.Setting` and editable via **Betty Admin → Settings**:

| Key | Default | Effect |
|---|---|---|
| `allowLocalDataReads` | `'false'` | Controls `Scoped Search` / `Get Record` (requires `dataSharingLevel = 'local-read-only'`). |
| `dataSharingLevel` | `'none'` | `'none'` or `'local-read-only'`. |
| `allowedDelegatedAgents` | `'[]'` | JSON allowlist of local agent names permitted via `Execute Agent` / handoff (prevents row-reading agents like `Query Builder` from bypassing `allowLocalDataReads`). |

## Development

```bash
npm install --legacy-peer-deps
npm run build
npm test
npm run validate:manifest
```
