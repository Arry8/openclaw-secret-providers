#!/usr/bin/env node
// Authored by: cc (Claude Code) | 2026-03-20
// 1Password secret fetcher — exec SecretRef provider for OpenClaw gateway.
// Requires: 1Password CLI (op) installed and authenticated.
//   Install: https://developer.1password.com/docs/cli/get-started/
//   Auth:    op signin  OR  set OP_SERVICE_ACCOUNT_TOKEN env var
//
// Gateway protocol (stdin → stdout):
//   in:  {"protocolVersion":1,"provider":"1password","ids":["op://Personal/OpenAI/password",...]}
//   out: {"protocolVersion":1,"values":{"op://Personal/OpenAI/password":"sk-..."}}
//
// CLI mode (for testing):
//   node op-secret-fetch.cjs "op://vault/item/field"   → prints value to stdout
//
// Secret IDs must be op:// references:
//   op://vault-name/item-name/field-name
//   e.g. op://Personal/OpenAI/password
//        op://openclaw/discord-bot-token/credential
//
// Store a secret:
//   op item create --category=Password --title="OpenAI" --vault=Personal password="sk-..."
// Read a secret:
//   op read "op://Personal/OpenAI/password"

'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

// Resolve `op` binary — prefer explicit path, fall back to PATH search
const OP_BIN = process.env.OP_BIN || 'op';
const CACHE_TTL_MS = parseInt(process.env.OP_CACHE_TTL_MS || '300000', 10); // 5m default

const cache = new Map();
function getCached(ref) {
  if (CACHE_TTL_MS <= 0) return null;
  const entry = cache.get(ref);
  if (!entry || Date.now() - entry.ts > CACHE_TTL_MS) { cache.delete(ref); return null; }
  return entry.value;
}

async function fetchSecret(ref) {
  const cached = getCached(ref);
  if (cached !== null) return cached;
  if (!ref.startsWith('op://')) throw new Error(`Secret id must be an op:// reference, got: "${ref}"`);
  try {
    const env = { ...process.env };
    const { stdout } = await execFileAsync(OP_BIN, ['read', ref], { encoding: 'utf8', env });
    const value = stdout.trim();
    if (!value) throw new Error(`op read returned empty value for "${ref}"`);
    if (CACHE_TTL_MS > 0) cache.set(ref, { value, ts: Date.now() });
    return value;
  } catch (err) {
    const msg = err.stderr ? err.stderr.trim() : err.message;
    throw new Error(`op read failed for "${ref}": ${msg}`);
  }
}

async function main() {
  const cliRef = process.argv[2];
  if (cliRef) {
    const value = await fetchSecret(cliRef).catch(err => {
      process.stderr.write(`1Password fetch failed for "${cliRef}": ${err.message}\n`);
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
      process.stderr.write(`1Password fetch failed for "${id}": ${err.message}\n`);
      process.exit(1);
    }
  }
  process.stdout.write(JSON.stringify({ protocolVersion: 1, values }));
}

main().catch(err => {
  process.stderr.write(`op-secret-fetch fatal: ${err.message}\n`);
  process.exit(1);
});
