# Ugly Collector Score

Ugly Collector Score is an independent, read-only analytics application for Squigs Reloaded collectors. It aggregates verified wallets by Discord identity, indexes Ethereum transfers for exact continuous possession, confirms sales and listings through OpenSea, validates ownership with Alchemy, and publishes a transparent score from 0–1,000. It cannot connect wallets, sign transactions, change UglyBot, or award DRIP/$CHARM.

```mermaid
flowchart LR
  U[(UglyBot holders DB\nSELECT only)] --> I[Identity sync]
  E[Ethereum RPC] --> T[Transfer index]
  A[Alchemy NFT API] --> V[Ownership + metadata validation]
  O[OpenSea API] --> S[Sales + atomic listing snapshots]
  I & T & V & S --> D[(Collector Score PostgreSQL)]
  D --> J[Locked scheduler + scorer]
  D --> X[Express API + Discord OAuth]
  X --> R[React/Vite web app]
```

## Database boundary

`DATABASE_URL` is a new PostgreSQL service owned by this application. Every migration and all score data go there. `UGLYBOT_HOLDERS_DATABASE_URL` is a separate source connection; it has no fallback to `DATABASE_URL`, runs only a parameterized `SELECT`, and every connection executes `SET default_transaction_read_only = on` and a 10-second statement timeout. `DATABASE_URL_HOLDERS` is accepted only as a compatibility alias. The source contract is:

```sql
CREATE TABLE wallet_links (
  guild_id TEXT NOT NULL, discord_id TEXT NOT NULL, wallet_address TEXT NOT NULL,
  drip_member_id TEXT, verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Only verified, valid addresses count. Multiple wallets for one Discord ID aggregate. Missing rows become inactive and remain in history; conflicts are excluded rather than guessed. The newest nonblank DRIP ID is primary and all unique IDs remain private.

## Score v1

Collectors with no current Squig score zero and are unranked.

| Component | Maximum | Formula |
|---|---:|---|
| Current holdings | 400 | 60 for the first; 20 each for 2–4; 14 for 5–9; 8 for 10–19; 3 for 20–49; 1 thereafter; cap 400 |
| Continuous loyalty | 300 | `round(300 × average(min(proven days,365)) ÷ 365)`; unknown dates are zero in a denominator containing all holdings |
| Sales retention | 150 | `round(150 × held ÷ (held + confirmed sales))` |
| Currently unlisted | 75 | `round(75 × (1 − uniquely listed ÷ held))` |
| No-listing streak | 75 | zero while listed; otherwise `round(75 × min(days,180) ÷ 180)` |

Examples: 5 held/0 sold earns 150 sales points; 5/5 earns 75; 10/2 earns 125. Ten held with two listed earns 60 unlisted points. A 90-day clean streak earns 38; 180 days earns 75. Components are stored separately and the total is clamped to 1,000.

Ranking orders score, holdings, average hold, fewer sales, then the private Discord ID. Titles are separate: Reloaded Holder (1–4), Reloaded Hoarder (5–9), Certified Squig Addict (10–19), Terminally Reloaded (20–49), Floor-Devouring Freak (50–99), and Squig Infestation (100+).

## Definitions and confidence

- **Currently held:** finality-safe ERC-721 ownership, checked against an Alchemy collection snapshot. Burns and dead/zero addresses are excluded.
- **Continuous holding:** time since the most recent outside-to-collector transfer. Moves among any active or historical wallets of one collector do not reset it. Leaving all of those wallets and returning does.
- **Confirmed Sale:** a non-mint, non-zero OpenSea sale event, one row per collection token. Internal same-collector sales are excluded. Price parse failure does not invalidate a clear sale.
- **Current listing:** an unexpired OpenSea order whose maker is an active conflict-free linked wallet and still owns the offered token. Duplicate orders count once.
- **No-listing streak:** all active linked wallets currently holding Squigs must be unlisted. The start is the latest wallet start. Complete snapshot transitions are `observed`; first-run dates derived conservatively from listing history or acquisition are labeled estimated/mixed.

Transfer logs, not wallet-link timestamps, establish acquisition. Unknown acquisition dates earn no loyalty days. A material ownership mismatch keeps the last good score and marks it degraded/stale. Initial scores remain provisional until transfer and sale backfills and a full listing snapshot complete. On an initial import, old sales can only be attributed to wallets known at the service’s first identity sync; earlier wallet identity history cannot be reconstructed.

## Privacy and security

Public names default off. Public APIs return an opaque slug, masked wallets where applicable, and never Discord or DRIP IDs. Exact wallet search can find an anonymous collector but does not reveal their identity. Logged-in owners can see their full wallets and stored DRIP IDs and choose display visibility. `PUBLIC_DISCORD_NAMES=true` changes the default but owners can opt out.

The app has no private keys, wallet-connect/SIWE code, signing path, UglyBot mutation, DRIP transfer, metadata HTML renderer, or arbitrary proxy. Provider secrets remain server-side. It uses parameterized SQL, restrictive Helmet CSP, bounded inputs, OAuth state, session regeneration, secure HTTP-only SameSite cookies, CSRF tokens, request IDs, rate limits, redacted logs, request timeouts, retries with jitter/Retry-After, advisory locks, and atomic database transactions.

## Local development

Requires Node 20+ and PostgreSQL 16+.

```bash
docker compose up -d
cp .env.example .env
# set DATABASE_URL=postgres://uglyscore:uglyscore@localhost:5432/uglyscore
npm install
npm run db:migrate
npm run dev
```

For deterministic UI development set `DEMO_MODE=true`; providers and databases are optional locally. Demo mode seeds an in-memory deterministic set of 24 clearly labeled anonymous profiles, token grids, listings, and history. It never activates automatically, and production refuses it unless `ALLOW_PRODUCTION_DEMO=true` is explicit.

Commands: `dev`, `build`, `start`, `lint`, `lint:fix`, `format`, `typecheck`, `test`, `test:watch`, `db:migrate`, `db:status`, `db:seed-demo`, `sync:identities`, `sync:transfers`, `sync:sales`, `sync:listings`, `sync:metadata`, `sync:all`, `scores:recalculate`, `backfill`, and `check:config`, all via `npm run …`.

## Environment reference

`.env.example` is authoritative. Application: `NODE_ENV`, `PORT`, `APP_URL`, `DATABASE_URL`, `UGLYBOT_HOLDERS_DATABASE_URL` (or source-only alias `DATABASE_URL_HOLDERS`), `GUILD_ID`, `SESSION_SECRET`, `LOG_LEVEL`. Collection/provider: `SQUIG_COLLECTION_CONTRACT` (alias `SQUIGS_CONTRACT_ADDRESS`), `SQUIG_COLLECTION_CHAIN`, `ETHEREUM_CHAIN_ID`, `OPENSEA_COLLECTION_SLUG`, `COLLECTION_NAME`, `COLLECTION_SUPPLY`, optional `COLLECTION_START_BLOCK`, `ETH_RPC_URL`, `ALCHEMY_RPC_URL`, `ALCHEMY_API_KEY`, `OPENSEA_API_KEY`, `IPFS_GATEWAY`. Database: `PGSSL`, `SOURCE_DB_SSL`, `DB_POOL_MAX`, `SOURCE_DB_POOL_MAX`. Discord: `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI`, optional profile-only `DISCORD_BOT_TOKEN`, `ADMIN_DISCORD_IDS`, `PUBLIC_DISCORD_NAMES`. Data: `SCORE_VERSION`, `INCLUDE_PRIVATE_LISTINGS`, `EXCLUDED_WALLETS`, `EXCLUDED_DISCORD_IDS`, finality/rewind and every documented schedule/freshness/time-zone variable. Development: `DEMO_MODE`, `ALLOW_PRODUCTION_DEMO`.

Production requires both DB connections, guild, OpenSea, and an Ethereum RPC source. OAuth/profile hydration are optional and disable cleanly. `ETH_RPC_URL`, then `ALCHEMY_RPC_URL`, then an Alchemy-key-derived mainnet RPC are used. CSV values are comma-separated. Exclude treasury, deployer, Maw, Vault, burn, team, and other system wallets/Discord IDs after verifying them from authoritative operational records.

## Railway deployment

1. Create a new Railway project from this repository and a **separate PostgreSQL service** named, for example, `CollectorScoreDB`.
2. Add variables to the web service (replace `UGLYBOT_SERVICE_NAME` with its real Railway service name):

   ```text
   DATABASE_URL=${{CollectorScoreDB.DATABASE_URL}}
   UGLYBOT_HOLDERS_DATABASE_URL=${{UGLYBOT_SERVICE_NAME.DATABASE_URL_HOLDERS}}
   ALCHEMY_API_KEY=${{UGLYBOT_SERVICE_NAME.ALCHEMY_API_KEY}}
   OPENSEA_API_KEY=${{UGLYBOT_SERVICE_NAME.OPENSEA_API_KEY}}
   ETH_RPC_URL=${{UGLYBOT_SERVICE_NAME.ETH_RPC_URL}}
   GUILD_ID=${{UGLYBOT_SERVICE_NAME.GUILD_ID}}
   DISCORD_BOT_TOKEN=${{UGLYBOT_SERVICE_NAME.DISCORD_BOT_TOKEN}}
   DISCORD_CLIENT_ID=${{UGLYBOT_SERVICE_NAME.DISCORD_CLIENT_ID}}
   ```

   When UglyBot does not define `DATABASE_URL_HOLDERS`, reference the actual existing holders PostgreSQL service’s `DATABASE_URL` directly. Grant that database user read-only rights as defense in depth.
3. Set new secrets `SESSION_SECRET` (at least 32 random characters) and `DISCORD_CLIENT_SECRET`; set remaining `.env.example` values.
4. Generate a public Railway domain. Set `APP_URL=https://that-domain` and `DISCORD_REDIRECT_URI=https://that-domain/api/auth/discord/callback`; add that exact callback in the Discord developer portal.
5. Deploy. Railpack runs the build and `npm start`; startup migrations affect only `DATABASE_URL`. The HTTP health endpoint comes up before asynchronous indexing. The UI shows Indexing until transfer/sale backfills and a complete listing snapshot make rankings eligible.

Do not copy credentials from any public UglyBot repository or commit any `.env`. Verify with `git check-ignore .env` and `git diff --cached -- .env`. Runtime values must come from Railway references/secrets only.

## Operations

`GET /api/health` is secret-free liveness. `GET /api/ready` checks the app DB, identity source configuration, and required backfill state and returns 503 while indexing. `/api/public/data-status` exposes safe freshness. Admin OAuth shows source connectivity, conflicts, cursors, mismatches, provider state/errors, exclusions and job history, offers CSRF-protected job triggers, and exports aggregate CSV.

Provider calls paginate, time out, retry 429/transient 5xx with exponential backoff and jitter, honor `Retry-After`, and identify as `UglyCollectorScore/1.0`. Jobs use PostgreSQL advisory locks, so multiple Railway instances cannot overlap. Failed pagination never replaces a complete listing snapshot; provider failure serves last-good persisted scores with stale/degraded status. Metadata is cached and `ipfs://` is normalized only through `IPFS_GATEWAY`.

Troubleshooting:

- **503 ready:** inspect data status/admin job history; new backfills are intentionally nonblocking.
- **Source failure:** ensure the holders URL is distinct, reachable, and the user can `SELECT wallet_links`; SSL toggles match Railway.
- **RPC gaps/mismatch:** check finality, provider limits, cursor, and data issues; the index rewinds for short reorgs.
- **OAuth disabled:** all client ID/secret/redirect/session values are required as one set; the public site still works.
- **No rank:** zero holdings, exclusion/conflict, incomplete backfill, or material mismatch makes the collector ineligible.
- **429s:** reduce schedule frequency or increase provider capacity; retries do not erase data.

Before each release run `npm run format && npm run typecheck && npm run lint && npm test && npm run build`, then `npm audit` and review advisories rather than applying breaking upgrades blindly. Confirm no secrets with `git grep -nE '(api[_-]?key|client_secret|postgres(ql)?://)' -- ':!package-lock.json'`; expected matches should be names/examples only.
