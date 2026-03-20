#!/usr/bin/env node
// Authored by: cc (Claude Code) | 2026-03-20
// macOS Keychain secret fetcher — exec SecretRef provider for OpenClaw gateway.
// macOS only. Requires no external dependencies (uses system /usr/bin/security).
//
// Gateway protocol (stdin → stdout):
//   in:  {"protocolVersion":1,"provider":"keychain","ids":["openai-api-key",...]}
//   out: {"protocolVersion":1,"values":{"openai-api-key":"sk-..."}}
//
// CLI mode (for testing):
//   node keychain-secret-fetch.cjs <secret-name>   → prints value to stdout
//
// Store a secret:
//   security add-generic-password -a openclaw -s openai-api-key -w "sk-..."
// Update a secret:
//   security add-generic-password -U -a openclaw -s openai-api-key -w "new-value"
// Delete a secret:
//   security delete-generic-password -a openclaw -s openai-api-key
//
// Secret IDs map to Keychain entries:
//   account (-a) = KEYCHAIN_ACCOUNT env var (default: "openclaw")
//   service (-s) = the secret id (e.g. "openai-api-key")
//   keychain     = KEYCHAIN_PATH env var (default: user's default keychain)

'use strict';

const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);

if (process.platform !== 'darwin') {
  process.stderr.write('keychain-secret-fetch: macOS only (requires /usr/bin/security)\n');
  process.exit(1);
}

const ACCOUNT = process.env.KEYCHAIN_ACCOUNT || 'openclaw';
const KEYCHAIN_PATH = process.env.KEYCHAIN_PATH || null;
const SECURITY_BIN = '/usr/bin/security';

async function fetchSecret(name) {
  const args = ['find-generic-password', '-a', ACCOUNT, '-s', name, '-w'];
  if (KEYCHAIN_PATH) args.push(KEYCHAIN_PATH);
  try {
    const { stdout } = await execFileAsync(SECURITY_BIN, args, { encoding: 'utf8' });
    const value = stdout.trim();
    if (!value) throw new Error(`Keychain entry "${name}" has no value`);
    return value;
  } catch (err) {
    // security exits non-zero with "could not be found" when missing
    const msg = err.stderr ? err.stderr.trim() : err.message;
    throw new Error(`Keychain entry "${name}" not found (account="${ACCOUNT}"): ${msg}`);
  }
}

async function main() {
  const cliSecretName = process.argv[2];
  if (cliSecretName) {
    const value = await fetchSecret(cliSecretName).catch(err => {
      process.stderr.write(`Keychain fetch failed for "${cliSecretName}": ${err.message}\n`);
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
      process.stderr.write(`Keychain fetch failed for "${id}": ${err.message}\n`);
      process.exit(1);
    }
  }
  process.stdout.write(JSON.stringify({ protocolVersion: 1, values }));
}

main().catch(err => {
  process.stderr.write(`keychain-secret-fetch fatal: ${err.message}\n`);
  process.exit(1);
});
