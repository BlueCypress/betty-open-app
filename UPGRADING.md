# Upgrading the Betty Local Open App (`betty-client`)

This guide covers upgrading an existing MemberJunction instance to a newer release of [`BlueCypress/betty-open-app`](https://github.com/BlueCypress/betty-open-app).

## Before You Start
1. **Check which database your local `.env` targets.** `mj app upgrade` applies forward-only migrations in the `betty_client` schema.
2. **Check MJ version compatibility.** Verify your MJ version satisfies `mjVersionRange` in [`mj-app.json`](./mj-app.json) (`>=6.3.0-edge.0 <7.0.0`).
3. **Check current and available versions:**
   ```bash
   mj app info betty-client
   mj app check-updates
   ```

## Option 1 — Upgrade via CLI

```bash
mj app upgrade betty-client --verbose
# Or pin a specific release tag:
mj app upgrade betty-client --version 0.1.0 --verbose
```

The upgrade:
- Applies any new `betty_client` migrations (SQL Server or PostgreSQL; entity metadata and CRUD objects ship inline — no deploy-time CodeGen required).
- Updates `@bluecypress/betty-*` packages in `apps/MJAPI/package.json` and `apps/MJExplorer/package.json`.
- Runs `@bluecypress/betty-core/upgrade` to reconcile the `Betty` Loop agent, actions, and prompts **without resetting** your `betty_client.Setting` policy choices or `"Betty API"` credential.

Then rebuild and restart MJAPI + MJExplorer:
```bash
npm run build
```

## Option 2 — MJ Central (`mj-app-manage.yml`)
For MJ Central-managed client repos, dispatch `mj-app-manage.yml` with `command=upgrade` and `app_name=betty-client` (ensure `BETTY_API_KEY` and `BETTY_API_BASE_URL` are forwarded per [CONFIGURATION.md](./CONFIGURATION.md#mj-central-ci-forwarding-mj-app-manageyml)).

## Uninstalling

```bash
mj app remove betty-client
```

Runs `@bluecypress/betty-core/teardown`, removing Betty Local Open App actions, prompts, templates, and the `"Betty API"` credential, and setting the legacy `Betty` agent (`6C350E8D-5005-43C5-968C-D535202192CC`) back to `Status = 'Disabled'` without deleting run history.
