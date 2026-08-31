import type pg from 'pg';
import type { Config } from '../config/env.js';
import type { Pools } from '../db/pools.js';
import { runLockedJob } from './runner.js';
import { recalculateScores } from '../services/scores.js';
import { syncHolderSnapshot } from '../services/holder-snapshot.js';
import { syncIdentities } from '../services/identity.js';
import { syncOpenSeaListings } from '../services/opensea-listings.js';

export function createJobs(p: Pools, c: Config) {
  const registry: Record<string, () => Promise<unknown>> = {
    identity: async () => { if (p.source && c.GUILD_ID) await syncIdentities(p.app, p.source, c.GUILD_ID, c.excludedWallets, c.excludedDiscordIds); return syncHolderSnapshot(p.app, c); },
    scores: () => refreshScores(p.app),
    cleanup: async () => { await p.app.query(`DELETE FROM sessions WHERE expire<now();DELETE FROM job_runs WHERE started_at<now()-interval '90 days'`); },
    snapshot: async () => { await p.app.query(`INSERT INTO collector_score_snapshots(collector_id,snapshot_date,snapshot_at,total_score,holdings_points,loyalty_points,sales_points,unlisted_points,streak_points,rank,current_held_count,sold_count_lifetime,average_hold_days,no_listing_days) SELECT collector_id,(now() AT TIME ZONE $1)::date,now(),total_score,holdings_points,loyalty_points,sales_points,unlisted_points,streak_points,rank,current_held_count,sold_count_lifetime,average_hold_days,no_listing_days FROM collector_metrics WHERE score_status='complete' ON CONFLICT(collector_id,snapshot_date) DO UPDATE SET snapshot_at=EXCLUDED.snapshot_at,total_score=EXCLUDED.total_score,rank=EXCLUDED.rank`, [c.TIME_ZONE]); },
    transfers: () => markPending(p.app, 'transfers'),
    ownership: () => syncHolderSnapshot(p.app, c),
    listings: () => syncOpenSeaListings(p.app, c),
    events: () => markPending(p.app, 'events'),
    metadata: () => markPending(p.app, 'metadata'),
    discord: () => markPending(p.app, 'discord'),
  };
  const run = (name: string) => { const fn = registry[name]; if (!fn) throw new Error('Unknown job'); return runLockedJob(p.app, name, fn); };
  return { run, registry };
}

async function markPending(pool: pg.Pool, name: string) {
  await pool.query(`INSERT INTO sync_state(job_name,last_attempt_at,metadata) VALUES($1,now(),'{"state":"configured"}') ON CONFLICT(job_name) DO UPDATE SET last_attempt_at=now()`, [name]);
  return { configured: true };
}

async function refreshScores(pool: pg.Pool) {
  const changed = await recalculateScores(pool);
  await pool.query(`UPDATE collector_metrics m SET wallet_address=w.wallet_address FROM (SELECT collector_id,min(wallet_address) wallet_address FROM collector_wallets WHERE active GROUP BY collector_id) w WHERE w.collector_id=m.collector_id`);
  await pool.query(`WITH ranked AS (SELECT m.collector_id,RANK() OVER(ORDER BY m.total_score DESC,m.current_held_count DESC,m.average_hold_days DESC,m.sold_count_lifetime ASC,c.discord_id ASC)::int rank FROM collector_metrics m JOIN collectors c ON c.id=m.collector_id WHERE m.score_status IN ('complete','provisional') AND m.current_held_count>0 AND NOT c.excluded) UPDATE collector_metrics m SET rank=r.rank FROM ranked r WHERE m.collector_id=r.collector_id`);
  return changed;
}

export function startScheduler(jobs: ReturnType<typeof createJobs>, c: Config) {
  const timers: NodeJS.Timeout[] = [];
  const add = (name: string, minutes: number) => { const t = setInterval(() => void jobs.run(name).then(() => { if (name === 'identity' || name === 'ownership' || name === 'listings') void jobs.run('scores').catch(() => {}); }).catch(() => {}), minutes * 60000); t.unref(); timers.push(t); };
  add('identity', c.IDENTITY_SYNC_MINUTES); add('transfers', c.TRANSFER_SYNC_MINUTES); add('ownership', c.OWNERSHIP_VALIDATION_MINUTES); add('listings', c.LISTING_SYNC_MINUTES); add('events', c.EVENT_SYNC_MINUTES); add('metadata', 60); add('discord', c.DISCORD_PROFILE_SYNC_HOURS * 60); add('scores', 1); add('snapshot', 60); add('cleanup', 24 * 60);
  return () => timers.forEach(clearInterval);
}
