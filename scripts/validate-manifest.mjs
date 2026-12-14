import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = join(root, 'mj-app.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

const errors = [];

if (manifest.manifestVersion !== 1) {
    errors.push(`manifestVersion must be 1, got ${manifest.manifestVersion}`);
}
if (!manifest.name || !/^[a-z0-9-]{3,64}$/.test(manifest.name)) {
    errors.push(`Invalid manifest name: ${manifest.name}`);
}
if (!manifest.version || !/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(manifest.version)) {
    errors.push(`Invalid manifest version: ${manifest.version}`);
}
if (!manifest.schema?.name || !manifest.migrations?.directory) {
    errors.push('Both schema.name and migrations.directory must be declared so the Open App engine runs migrations.');
}
if (!manifest.hooks?.postInstallModule || !manifest.hooks?.postUpgradeModule || !manifest.hooks?.preRemoveModule) {
    errors.push('hooks must declare postInstallModule, postUpgradeModule, and preRemoveModule.');
}

// Verify workspace package versions stay in lockstep with mj-app.json
const workspaceDirs = ['packages/client', 'packages/core', 'packages/server', 'packages/ng-client'];
for (const dir of workspaceDirs) {
    const pkg = JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8'));
    if (pkg.version !== manifest.version) {
        errors.push(`Version mismatch: ${pkg.name} is ${pkg.version}, but mj-app.json is ${manifest.version}`);
    }
}

// Verify SQL Server <-> PostgreSQL migration parity (1:1 twin for every V*.sql file)
const sqlDir = join(root, 'migrations');
const pgDir = join(root, 'migrations-pg');
const sqlFiles = readdirSync(sqlDir).filter((f) => /^V\d+__.*\.sql$/i.test(f)).sort();
const pgFiles = new Set(readdirSync(pgDir).filter((f) => /^V\d+__.*\.pg\.sql$/i.test(f)));

if (sqlFiles.length === 0) {
    errors.push('No V*.sql migrations found in migrations/');
}
for (const file of sqlFiles) {
    const expectedPg = file.replace(/\.sql$/i, '.pg.sql');
    if (!pgFiles.has(expectedPg)) {
        errors.push(`Missing PostgreSQL twin for ${file}: expected migrations-pg/${expectedPg}`);
    }
    const sqlText = readFileSync(join(sqlDir, file), 'utf8');
    if (!sqlText.includes('${flyway:defaultSchema}')) {
        errors.push(`migrations/${file} does not reference \${flyway:defaultSchema}`);
    }
    if (pgFiles.has(expectedPg)) {
        const pgText = readFileSync(join(pgDir, expectedPg), 'utf8');
        if (!pgText.includes('${flyway:defaultSchema}') && !pgText.includes('${mjSchema}')) {
            errors.push(`migrations-pg/${expectedPg} does not reference \${flyway:defaultSchema} or \${mjSchema}`);
        }
        if (/CREATE\s+EXTENSION\b.*pgcrypto/i.test(pgText)) {
            errors.push(`migrations-pg/${expectedPg} must not run CREATE EXTENSION pgcrypto (PG 13+ provides built-in gen_random_uuid()).`);
        }
        if (/NOW\(\)\s+AT\s+TIME\s+ZONE\s+'UTC'/i.test(pgText)) {
            errors.push(`migrations-pg/${expectedPg} must use NOW() (not NOW() AT TIME ZONE 'UTC') for TIMESTAMPTZ values.`);
        }
        if (/CREATE\s+OR\s+REPLACE\s+FUNCTION/i.test(pgText) && !/GRANT\s+EXECUTE\s+ON\s+FUNCTION/i.test(pgText)) {
            errors.push(`migrations-pg/${expectedPg} defines CRUD functions without PostgreSQL role GRANT EXECUTE statements.`);
        }
    }
}

const serverIndexText = readFileSync(join(root, 'packages/server/src/index.ts'), 'utf8');
if (!/export\s+const\s+RESOLVER_PATHS\b/.test(serverIndexText)) {
    errors.push('packages/server/src/index.ts must export RESOLVER_PATHS so MJAPI ServerBootstrap mounts betty_client GraphQL CRUD mutations.');
}

if (!existsSync(join(root, '.github/workflows/publish.yml'))) {
    errors.push('Missing .github/workflows/publish.yml release workflow');
}

if (errors.length > 0) {
    console.error('❌ Manifest / migration parity validation failed:');
    for (const err of errors) {
        console.error('  -', err);
    }
    process.exit(1);
}

console.log(
    `✅ mj-app.json valid (v${manifest.version}), ${workspaceDirs.length} packages in lockstep, ${sqlFiles.length} SQL Server / PostgreSQL migration pair(s) verified.`,
);
