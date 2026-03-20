#!/usr/bin/env node
// Authored by: cc (Claude Code) | 2026-03-20
// CLI helper: resolves absolute paths to exec provider scripts.
// Usage: openclaw-secrets path <provider>   → prints absolute path
//        openclaw-secrets list              → lists available providers
//        openclaw-secrets config <provider> → prints openclaw.json snippet

'use strict';

const path = require('node:path');
const root = path.join(__dirname, '..');

const PROVIDERS = {
  akv: {
    script: path.join(root, 'akv', 'akv-secret-fetch.cjs'),
    label: 'Azure Key Vault',
    envVars: ['AKV_VAULT_URL', 'AKV_TENANT_ID', 'AKV_CLIENT_ID', 'AKV_CLIENT_SECRET'],
    configExample: (scriptPath) => JSON.stringify({
      source: 'exec',
      command: scriptPath,
      timeoutMs: 10000,
      env: {
        AKV_VAULT_URL: 'https://<vault-name>.vault.azure.net',
        AKV_TENANT_ID: '<tenant-id>',
        AKV_CLIENT_ID: '<client-id>',
        AKV_CLIENT_SECRET: '<client-secret>'
      }
    }, null, 2),
  },
  keychain: {
    script: path.join(root, 'keychain', 'keychain-secret-fetch.cjs'),
    label: 'macOS Keychain',
    envVars: [],
    configExample: (scriptPath) => JSON.stringify({
      source: 'exec',
      command: scriptPath,
      timeoutMs: 5000
    }, null, 2),
  },
  '1password': {
    script: path.join(root, '1password', 'op-secret-fetch.cjs'),
    label: '1Password',
    envVars: ['OP_SERVICE_ACCOUNT_TOKEN'],
    configExample: (scriptPath) => JSON.stringify({
      source: 'exec',
      command: scriptPath,
      timeoutMs: 10000
    }, null, 2),
  },
};

const [,, cmd, providerArg] = process.argv;

if (cmd === 'list') {
  for (const [id, p] of Object.entries(PROVIDERS)) {
    process.stdout.write(`  ${id.padEnd(12)} ${p.label}\n`);
  }
  process.exit(0);
}

if (cmd === 'path') {
  const p = PROVIDERS[providerArg];
  if (!p) {
    process.stderr.write(`Unknown provider "${providerArg}". Run: openclaw-secrets list\n`);
    process.exit(1);
  }
  process.stdout.write(p.script + '\n');
  process.exit(0);
}

if (cmd === 'config') {
  const p = PROVIDERS[providerArg];
  if (!p) {
    process.stderr.write(`Unknown provider "${providerArg}". Run: openclaw-secrets list\n`);
    process.exit(1);
  }
  process.stdout.write(`// Add to openclaw.json under secrets.providers.${providerArg}:\n`);
  process.stdout.write(p.configExample(p.script) + '\n');
  process.exit(0);
}

process.stdout.write(`openclaw-secrets — exec provider path helper

Commands:
  openclaw-secrets list
  openclaw-secrets path <provider>
  openclaw-secrets config <provider>

Providers:
`);
for (const [id, p] of Object.entries(PROVIDERS)) {
  process.stdout.write(`  ${id.padEnd(12)} ${p.label}\n`);
}
process.exit(0);
