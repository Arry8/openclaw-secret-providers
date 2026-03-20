# openclaw-secret-providers

Exec secret provider scripts for [OpenClaw](https://openclaw.ai) — integrates external secret stores via OpenClaw's built-in `exec` provider protocol.

## Providers

| Provider | Script | Deps |
|---|---|---|
| Azure Key Vault | `akv/akv-secret-fetch.cjs` | `@azure/identity`, `@azure/keyvault-secrets` |
| macOS Keychain | `keychain/keychain-secret-fetch.cjs` | none (system `/usr/bin/security`) |
| 1Password | `1password/op-secret-fetch.cjs` | none (`op` CLI) |

## Install

```bash
npm install -g openclaw-secret-providers
```

## How it works

OpenClaw resolves secrets at gateway startup and on each agent turn that needs credentials. When a `SecretRef` uses `source: "exec"`, OpenClaw:

1. Spawns the configured script as a subprocess (no shell, direct `execFile`)
2. Sends a JSON request on stdin: `{"protocolVersion":1,"provider":"<name>","ids":["secret-id",...]}`
3. Expects a JSON response on stdout: `{"protocolVersion":1,"values":{"secret-id":"value"}}`

Scripts are batched — all secrets for a provider are fetched in one subprocess call.

## Quick start

```bash
# See available providers
openclaw-secrets list

# Get the absolute path for your openclaw.json
openclaw-secrets path akv
openclaw-secrets path keychain
openclaw-secrets path 1password

# Print a ready-to-paste config snippet
openclaw-secrets config akv
```

## Azure Key Vault

### Prerequisites

```bash
brew install azure-cli
az login
```

### Create vault and service principal

```bash
az group create --name openclaw-rg --location eastus
az keyvault create --name my-secrets --resource-group openclaw-rg --location eastus
az ad sp create-for-rbac --name openclaw-akv-sp --skip-assignment
# note: appId, password, tenant from output
az keyvault set-policy --name my-secrets --spn <appId> --secret-permissions get list
```

### Store secrets

```bash
az keyvault secret set --vault-name my-secrets --name openai-api-key --value "$OPENAI_API_KEY"
az keyvault secret set --vault-name my-secrets --name discord-token --value "$DISCORD_TOKEN"
# AKV naming: kebab-case version of the secret name
```

### Test

```bash
node $(openclaw-secrets path akv) openai-api-key
```

### openclaw.json config

```json
{
  "secrets": {
    "providers": {
      "akv": {
        "source": "exec",
        "command": "<output of: openclaw-secrets path akv>",
        "timeoutMs": 10000,
        "allowSymlinkCommand": true,
        "env": {
          "AKV_VAULT_URL": "https://my-secrets.vault.azure.net",
          "AKV_TENANT_ID": "<tenant-id>",
          "AKV_CLIENT_ID": "<app-id>",
          "AKV_CLIENT_SECRET": "<password>"
        }
      }
    },
    "defaults": { "exec": "akv" }
  }
}
```

Reference a secret:

```json
{ "source": "exec", "provider": "akv", "id": "openai-api-key" }
```

### Auth options

| Env vars set | Credential used |
|---|---|
| `AKV_CLIENT_SECRET` + `AKV_TENANT_ID` + `AKV_CLIENT_ID` | Service Principal (client secret) |
| `AKV_CLIENT_CERT_PATH` + `AKV_TENANT_ID` + `AKV_CLIENT_ID` | Service Principal (certificate) |
| none | `DefaultAzureCredential` (managed identity, `az` CLI, env) |

### Cache

Default TTL: 1 hour. Override with `AKV_CACHE_TTL_MS` env var (set to `0` to disable).

---

## macOS Keychain

No external deps. Uses the system `/usr/bin/security` binary.

### Store secrets

```bash
# Add
security add-generic-password -a openclaw -s openai-api-key -w "sk-..."
# Update
security add-generic-password -U -a openclaw -s openai-api-key -w "new-value"
# Verify
node $(openclaw-secrets path keychain) openai-api-key
```

### openclaw.json config

```json
{
  "secrets": {
    "providers": {
      "keychain": {
        "source": "exec",
        "command": "<output of: openclaw-secrets path keychain>",
        "timeoutMs": 5000,
        "allowSymlinkCommand": true
      }
    }
  }
}
```

Reference a secret:

```json
{ "source": "exec", "provider": "keychain", "id": "openai-api-key" }
```

### Env vars

| Var | Default | Description |
|---|---|---|
| `KEYCHAIN_ACCOUNT` | `openclaw` | Keychain account name (`-a` arg) |
| `KEYCHAIN_PATH` | system default | Path to a specific `.keychain-db` file |

---

## 1Password

Requires the [1Password CLI](https://developer.1password.com/docs/cli/get-started/) (`op`) installed and authenticated.

### Auth

```bash
# Interactive (dev)
op signin

# Non-interactive (server/daemon)
export OP_SERVICE_ACCOUNT_TOKEN="ops_..."
```

### Secret IDs

Secret IDs must be `op://` references:

```
op://vault-name/item-name/field-name
```

Examples:
- `op://Personal/OpenAI/password`
- `op://openclaw/discord-bot-token/credential`

### Store secrets

```bash
op item create --category=Password --title="OpenAI" --vault=Personal password="sk-..."
# Verify
node $(openclaw-secrets path 1password) "op://Personal/OpenAI/password"
```

### openclaw.json config

```json
{
  "secrets": {
    "providers": {
      "1password": {
        "source": "exec",
        "command": "<output of: openclaw-secrets path 1password>",
        "timeoutMs": 10000,
        "allowSymlinkCommand": true,
        "passEnv": ["OP_SERVICE_ACCOUNT_TOKEN"]
      }
    }
  }
}
```

Reference a secret:

```json
{ "source": "exec", "provider": "1password", "id": "op://Personal/OpenAI/password" }
```

### Env vars

| Var | Default | Description |
|---|---|---|
| `OP_SERVICE_ACCOUNT_TOKEN` | — | Service account token for non-interactive auth |
| `OP_BIN` | `op` | Path to `op` binary |
| `OP_CACHE_TTL_MS` | `300000` (5m) | Cache TTL in ms; set to `0` to disable |

---

## Security notes

- Scripts run as a subprocess with no shell. No injection risk from secret IDs.
- OC enforces: script must be owned by current user, not world-writable, not a symlink (set `allowSymlinkCommand: true` when Node is installed via Homebrew).
- AKV bootstrap credentials (`AKV_*`) are the only secrets that cannot be in AKV itself — store them in `openclaw.json` `env` block or (better) in macOS Keychain via a separate `keychain` provider.
- 1Password service account tokens follow the same bootstrap pattern — set via `passEnv` so the gateway forwards them to the subprocess.

## Contributing

PRs welcome. Use the same stdin/stdout protocol:

```json
// stdin
{"protocolVersion":1,"provider":"<name>","ids":["secret-id"]}
// stdout
{"protocolVersion":1,"values":{"secret-id":"the-value"}}
```

Exit code must be `0` on success, non-zero on failure. Write errors to stderr only.

## License

MIT
