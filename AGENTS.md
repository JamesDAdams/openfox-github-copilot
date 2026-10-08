# AGENTS.md — openfox-github-copilot

Paths relative to `openfox-plugins/openfox-github-copilot/`.

## Purpose

OpenFox LLM provider leveraging a GitHub Copilot subscription via OAuth device code, with live quota tracking. No OpenAI API key required.

## Stack

- TypeScript, ESM, tsup, vitest 3.x
- peerDep: `openfox >=2.0.0`

## Commands

```bash
npm run build      # tsup
npm test           # vitest run --passWithNoTests
npm run typecheck  # tsc --noEmit
```

## Project Map

```
src/
├── index.ts                     # Entry point (register, preset)
├── types.ts                     # TypeScript types
├── settings.ts                  # Plugin configuration
├── sync-manager.ts              # Synchronization
├── auth/
│   ├── github-account.ts        # GitHub auth
│   └── github-browser-auth.ts   # OAuth device code auth
├── credentials/
│   └── file-credential-store.ts # File credential store
├── quota/
│   ├── copilot.ts               # Copilot quota retrieval
│   └── contract.ts              # Quota contract (shared)
└── transport/
    ├── copilot.ts               # Transport to Copilot endpoints
    └── pricing-fetcher.ts       # Pricing retrieval
```

## Where to Look What

- **Modify HTTP transport** → `src/transport/copilot.ts`
- **Modify authentication** → `src/auth/github-browser-auth.ts`
- **Modify quota handling** → `src/quota/copilot.ts`
- **Add a setting** → `src/settings.ts`
- **Modify sync** → `src/sync-manager.ts`

## Conventions

- `apiVersion: 2`, capabilities: `hooks`, `rpc`, `presets`
- ESM build only via tsup
- `openfox` is externalized (provided by host)
- `.test.ts` files are co-located in `src/`

## Cross-Project Dependencies

**Consumes**: `openfox/provider` (ProviderPluginRegistry, ProviderPreset), `openfox-quota` contract via `src/quota/contract.ts`.

**Consumed by**: OpenFox (loaded as provider plugin).

**Touchpoints**:

- `src/index.ts` (register, preset)
- `src/quota/contract.ts` (quota contract)
- `src/transport/copilot.ts` (HTTP transport)
- `src/auth/github-browser-auth.ts` (OAuth auth)

## Known Gotchas

- `dist/index.js` is the entry point loaded by OpenFox, not `src/`.
- Uses private/undocumented GitHub Copilot endpoints (subject to change).
- `credentials.json` and `credentials.key` must never be committed.
- The quota contract (`src/quota/contract.ts`) is shared across provider plugins.

## Do Not Read / Do Not Touch

- `node_modules/`, `dist/`, `.git/`
- `credentials.json`, `credentials.key`

## Further Reading

- [README.md](README.md) — overview

---

> After any change affecting structure, a command, a convention, an inter-project contract, or a primary flow, update this file in the same commit. If any information here is inaccurate, fix it.
