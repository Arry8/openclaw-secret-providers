#!/usr/bin/env node
// Authored by: cc (Claude Code) | 2026-03-20
// Azure Key Vault secret fetcher — exec SecretRef provider for OpenClaw gateway.
//
// Gateway protocol (stdin → stdout):
//   in:  {"protocolVersion":1,"provider":"akv","ids":["openai-api-key",...]}
//   out: {"protocolVersion":1,"values":{"openai-api-key":"sk-..."}}
//
// CLI mode (for testing):
//   node akv-secret-fetch.cjs <secret-name>   → prints value to stdout
//
// Auth (first match wins):
//   1. AKV_CLIENT_SECRET + AKV_TENANT_ID + AKV_CLIENT_ID  → ClientSecretCredential
//   2. AKV_CLIENT_CERT_PATH + AKV_TENANT_ID + AKV_CLIENT_ID → ClientCertificateCredential
//   3. DefaultAzureCredential (managed identity, az CLI, env, workload identity)
//
// AKV secret naming: use kebab-case matching your openclaw.json id
//   e.g. OPENAI_API_KEY → openai-api-key

'use strict';

const { ClientSecretCredential, ClientCertificateCredential, DefaultAzureCredential } = require('@azure/identity');
const { SecretClient } = require('@azure/keyvault-secrets');

const VAULT_URL = process.env.AKV_VAULT_URL;
const TENANT_ID = process.env.AKV_TENANT_ID;
const CLIENT_ID = process.env.AKV_CLIENT_ID;
const CLIENT_SECRET = process.env.AKV_CLIENT_SECRET;
const CERT_PATH = process.env.AKV_CLIENT_CERT_PATH;
const CACHE_TTL_MS = parseInt(process.env.AKV_CACHE_TTL_MS || '3600000', 10);

function buildCredential() {
  if (CLIENT_SECRET && TENANT_ID && CLIENT_ID) return new ClientSecretCredential(TENANT_ID, CLIENT_ID, CLIENT_SECRET);
  if (CERT_PATH && TENANT_ID && CLIENT_ID) return new ClientCertificateCredential(TENANT_ID, CLIENT_ID, CERT_PATH);
  return new DefaultAzureCredential();
}

const cache = new Map();
function getCached(name) {
  if (CACHE_TTL_MS <= 0) return null;
  const entry = cache.get(name);
  if (!entry || Date.now() - entry.ts > CACHE_TTL_MS) { cache.delete(name); return null; }
  return entry.value;
}

async function fetchSecret(name) {
  const cached = getCached(name);
  if (cached !== null) return cached;
  if (!VAULT_URL) throw new Error(`AKV_VAULT_URL is not set`);
  const client = new SecretClient(VAULT_URL, buildCredential());
  const secret = await client.getSecret(name);
  if (!secret.value) throw new Error(`Secret "${name}" has no value in AKV`);
  if (CACHE_TTL_MS > 0) cache.set(name, { value: secret.value, ts: Date.now() });
  return secret.value;
}

async function main() {
  const cliSecretName = process.argv[2];
  if (cliSecretName) {
    const value = await fetchSecret(cliSecretName).catch(err => {
      process.stderr.write(`AKV fetch failed for "${cliSecretName}": ${err.message}\n`);
      process.exit(1);
    });
    process.stdout.write(value);
    return;
  }

  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;

  const req = JSON.parse(input);
  const ids = req.ids || [];
  const values = {};
  for (const id of ids) {
    try {
      values[id] = await fetchSecret(id);
    } catch (err) {
      process.stderr.write(`AKV fetch failed for "${id}": ${err.message}\n`);
      process.exit(1);
    }
  }
  process.stdout.write(JSON.stringify({ protocolVersion: 1, values }));
}

main().catch(err => {
  process.stderr.write(`akv-secret-fetch fatal: ${err.message}\n`);
  process.exit(1);
});
