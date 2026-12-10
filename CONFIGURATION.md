# Betty Local Configuration

Betty Local separates configuration into two distinct stores:

## 1. Connection & Secrets — MJ Encrypted Credential Store (+ Env Fallback)
Both the Betty API endpoint URL and API key live together in a single encrypted MJ Credential so admins can view and update either field directly in MJ Explorer without touching config files or redeploying:

- **Credential Name:** `Betty API`
- **Credential Type:** `API Key with Endpoint` (MJ core built-in type)
- **JSON Payload:**
  ```json
  {
    "apiKey": "<tenant-scoped-betty-api-key>",
    "endpoint": "https://<your-host>/betty/v1"
  }
  ```
  - Optional `"apiVersion": "v1" | "legacy"` can also be included; when omitted, it is auto-detected from `endpoint` (`betty-api.tasio.co` → `legacy`, all other hosts → `v1`).
  - Both `"endpoint"` (standard `API Key with Endpoint` schema field) and `"baseUrl"` are accepted on read.
- **Required Betty Cloud API key scopes:** `betty:chat` and `betty:search`.
- **Encryption prerequisite:** `MJ_BASE_ENCRYPTION_KEY` must be configured in MJAPI to encrypt/decrypt credentials.

### Environment Variable Fallback
When the `"Betty API"` credential is not yet stored (or a field is omitted), Betty Local falls back to environment variables:

- `BETTY_API_BASE_URL` — Betty Public API v1 root (`https://<host>/betty/v1`) or legacy host (`https://betty-api.tasio.co`). **No default is built in** to prevent cross-tenant misconfiguration.
- `BETTY_API_KEY` — Tenant-scoped Betty API key.
- `BETTY_API_VERSION` — `'v1'` or `'legacy'` (auto-detected from the endpoint URL when omitted).

### MJ Central CI Forwarding (`mj-app-manage.yml`)
When installing or upgrading Betty Local via MJ Central's `mj-app-manage.yml` workflow, forward both secrets into the `Run MJ App command` step so `@bluecypress/betty-core/setup` seeds the `"Betty API"` credential automatically at install time:

```yaml
# Betty Local Open App setup hook (@bluecypress/betty-core/setup) reads
# BETTY_API_KEY and BETTY_API_BASE_URL at install time to store the
# tenant's connection in the MJ credential store. Empty when Betty isn't
# configured — the hook defers.
BETTY_API_KEY: ${{ secrets[format('BETTY_API_KEY_{0}', steps.env.outputs.BRANCH_ENV)] }}
BETTY_API_BASE_URL: ${{ secrets[format('BETTY_API_BASE_URL_{0}', steps.env.outputs.BRANCH_ENV)] }}
```

## 2. Org-Wide Policy — `betty_client.Setting` Table
Admin policy lives in the database (`betty_client.Setting`), read with a 5-second cache and **strictly fail-closed defaults (Option B — no install-time prompt)**:

| Key | Default | Allowed Values | What It Controls |
|---|---|---|---|
| `allowLocalDataReads` | `'false'` | `'true'` \| `'false'` | Opt-in gate for local MJ data tools (`Scoped Search`, `Get Record`). |
| `dataSharingLevel` | `'none'` | `'none'` \| `'local-read-only'` | Must be `'local-read-only'` alongside `allowLocalDataReads = 'true'` before local data reads are permitted. |
| `allowedDelegatedAgents` | `'[]'` | JSON `string[]` (e.g. `["Sage"]`) | Allowlist of local MJ agent names Betty Local may invoke via `Execute Agent` or handoff. Blocks row-reading agents like `Query Builder` unless explicitly listed. |
