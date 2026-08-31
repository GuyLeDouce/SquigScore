CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS collectors (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), guild_id text NOT NULL, discord_id text NOT NULL,
 public_slug text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(12),'hex'), primary_drip_member_id text,
 drip_member_ids jsonb NOT NULL DEFAULT '[]', discord_username text, global_display_name text, nickname text, avatar text,
 public_identity_preference boolean, active boolean NOT NULL DEFAULT true, identity_conflict boolean NOT NULL DEFAULT false,
 excluded boolean NOT NULL DEFAULT false, first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(guild_id,discord_id)
);
CREATE TABLE IF NOT EXISTS collector_wallets (
 collector_id uuid NOT NULL REFERENCES collectors(id) ON DELETE CASCADE, wallet_address text NOT NULL PRIMARY KEY,
 verified boolean NOT NULL, active boolean NOT NULL, source_created_at timestamptz, source_updated_at timestamptz,
 first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), became_inactive_at timestamptz,
 CHECK(wallet_address ~ '^0x[0-9a-f]{40}$')
);
CREATE INDEX IF NOT EXISTS collector_wallets_collector_active_idx ON collector_wallets(collector_id,active);
CREATE TABLE IF NOT EXISTS collection_tokens (
 chain_id integer NOT NULL, contract_address text NOT NULL, token_id numeric(78) NOT NULL, name text, image_url text, animation_url text,
 metadata jsonb NOT NULL DEFAULT '{}', metadata_updated_at timestamptz, PRIMARY KEY(chain_id,contract_address,token_id)
);
CREATE TABLE IF NOT EXISTS transfer_events (
 chain_id integer NOT NULL, contract_address text NOT NULL, token_id numeric(78) NOT NULL, transaction_hash text NOT NULL,
 log_index integer NOT NULL, block_number bigint NOT NULL, block_hash text NOT NULL, block_timestamp timestamptz NOT NULL,
 from_address text NOT NULL, to_address text NOT NULL, raw jsonb NOT NULL DEFAULT '{}', PRIMARY KEY(chain_id,transaction_hash,log_index)
);
CREATE INDEX IF NOT EXISTS transfer_token_order_idx ON transfer_events(chain_id,contract_address,token_id,block_number DESC,log_index DESC);
CREATE TABLE IF NOT EXISTS token_current_ownership (
 chain_id integer NOT NULL, contract_address text NOT NULL, token_id numeric(78) NOT NULL, owner_address text NOT NULL,
 acquisition_transaction_hash text, acquisition_block bigint, acquisition_timestamp timestamptz, last_verified_at timestamptz,
 ownership_status text NOT NULL DEFAULT 'indexed', PRIMARY KEY(chain_id,contract_address,token_id)
);
CREATE INDEX IF NOT EXISTS ownership_owner_idx ON token_current_ownership(owner_address);
CREATE TABLE IF NOT EXISTS sale_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source_event_id text NOT NULL UNIQUE, transaction_hash text, order_hash text,
 chain text NOT NULL, contract_address text NOT NULL, token_id numeric(78) NOT NULL, seller_address text NOT NULL, buyer_address text,
 event_timestamp timestamptz NOT NULL, quantity integer NOT NULL DEFAULT 1, payment_token text, payment_decimals integer,
 raw_payment_amount numeric(78), normalized_price numeric, marketplace text NOT NULL, raw jsonb NOT NULL,
 UNIQUE(marketplace,transaction_hash,order_hash,token_id,seller_address)
);
CREATE INDEX IF NOT EXISTS sales_seller_time_idx ON sale_events(seller_address,event_timestamp DESC);
CREATE TABLE IF NOT EXISTS listing_events (
 source_event_id text PRIMARY KEY, order_hash text, token_id numeric(78) NOT NULL, maker_address text NOT NULL, taker_address text,
 listing_start timestamptz, listing_end timestamptz, price numeric, payment_token text, event_timestamp timestamptz NOT NULL, raw jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS active_listings (
 order_hash text NOT NULL, protocol_address text, protocol_name text, token_id numeric(78) NOT NULL, maker_address text NOT NULL,
 private boolean NOT NULL DEFAULT false, listing_start timestamptz, listing_end timestamptz, price numeric, payment_token text,
 first_seen_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL, active boolean NOT NULL, raw jsonb NOT NULL,
 PRIMARY KEY(order_hash,token_id)
);
CREATE INDEX IF NOT EXISTS active_listing_token_idx ON active_listings(token_id,active);
CREATE TABLE IF NOT EXISTS wallet_listing_status (
 wallet_address text PRIMARY KEY, current_active_listed_count integer NOT NULL DEFAULT 0, last_nonzero_listing_at timestamptz,
 unlisted_since timestamptz, unlisted_since_source text NOT NULL DEFAULT 'unknown', last_snapshot_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS collector_metrics (
 collector_id uuid PRIMARY KEY REFERENCES collectors(id) ON DELETE CASCADE, current_held_count integer NOT NULL DEFAULT 0,
 currently_listed_count integer NOT NULL DEFAULT 0, sold_count_lifetime integer NOT NULL DEFAULT 0, average_hold_days numeric NOT NULL DEFAULT 0,
 median_hold_days numeric NOT NULL DEFAULT 0, oldest_hold_days numeric NOT NULL DEFAULT 0, newest_hold_days numeric NOT NULL DEFAULT 0,
 total_token_hold_days numeric NOT NULL DEFAULT 0, no_listing_days numeric NOT NULL DEFAULT 0, no_listing_since timestamptz,
 no_listing_streak_source text NOT NULL DEFAULT 'unknown', holdings_points integer NOT NULL DEFAULT 0, loyalty_points integer NOT NULL DEFAULT 0,
 sales_points integer NOT NULL DEFAULT 0, unlisted_points integer NOT NULL DEFAULT 0, streak_points integer NOT NULL DEFAULT 0,
 total_score integer NOT NULL DEFAULT 0, score_version text NOT NULL DEFAULT 'v1', holder_title text, score_status text NOT NULL DEFAULT 'provisional',
 rank integer, rank_movement integer, calculated_at timestamptz NOT NULL DEFAULT now(), transfers_fresh_at timestamptz,
 sales_fresh_at timestamptz, listings_fresh_at timestamptz, ownership_fresh_at timestamptz
);
CREATE INDEX IF NOT EXISTS leaderboard_idx ON collector_metrics(score_status,total_score DESC,current_held_count DESC,average_hold_days DESC,sold_count_lifetime);
CREATE TABLE IF NOT EXISTS collector_score_snapshots (
 collector_id uuid NOT NULL REFERENCES collectors(id) ON DELETE CASCADE, snapshot_date date NOT NULL, snapshot_at timestamptz NOT NULL,
 total_score integer NOT NULL, holdings_points integer NOT NULL, loyalty_points integer NOT NULL, sales_points integer NOT NULL,
 unlisted_points integer NOT NULL, streak_points integer NOT NULL, rank integer, current_held_count integer NOT NULL,
 sold_count_lifetime integer NOT NULL, average_hold_days numeric NOT NULL, no_listing_days numeric NOT NULL,
 PRIMARY KEY(collector_id,snapshot_date)
);
CREATE TABLE IF NOT EXISTS sync_state (
 job_name text PRIMARY KEY, cursor text, block_number bigint, event_timestamp timestamptz, initial_backfill_complete boolean NOT NULL DEFAULT false,
 last_attempt_at timestamptz, last_success_at timestamptz, last_error text, metadata jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS job_runs (
 id bigserial PRIMARY KEY, job_name text NOT NULL, status text NOT NULL, started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
 counters jsonb NOT NULL DEFAULT '{}', redacted_error text, metadata jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS job_runs_recent_idx ON job_runs(job_name,started_at DESC);
CREATE TABLE IF NOT EXISTS data_issues (
 id bigserial PRIMARY KEY, type text NOT NULL, severity text NOT NULL, wallet_address text, token_id numeric(78), collector_id uuid REFERENCES collectors(id),
 first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, details jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS data_issues_open_idx ON data_issues(type,severity) WHERE resolved_at IS NULL;
CREATE TABLE IF NOT EXISTS sessions (sid varchar PRIMARY KEY, sess json NOT NULL, expire timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expire_idx ON sessions(expire);
CREATE TABLE IF NOT EXISTS audit_log (id bigserial PRIMARY KEY, actor_discord_id text NOT NULL, action text NOT NULL, request_id text, details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
