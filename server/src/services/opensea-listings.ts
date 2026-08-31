import type pg from 'pg';
import type { Config } from '../config/env.js';
import { OpenSeaClient } from '../providers/opensea.js';
import { transaction } from '../db/pools.js';

const address = (value: unknown) => String(value ?? '').toLowerCase();
const date = (value: unknown) => value ? new Date(/^\d+$/.test(String(value)) ? Number(value) * 1000 : String(value)) : null;

export async function syncOpenSeaListings(pool: pg.Pool, config: Config) {
  if (!config.OPENSEA_API_KEY) throw new Error('OPENSEA_API_KEY is required');
  const openSea = new OpenSeaClient(config.OPENSEA_API_KEY, config.OPENSEA_COLLECTION_SLUG);
  const [raw, history] = await Promise.all([openSea.listings(config.INCLUDE_PRIVATE_LISTINGS), openSea.events('listing')]);
  const lastListingEnd = new Map<string, Date>();
  for (const event of history as any[]) {
    const maker = address(event.maker ?? event.seller ?? event.from_address);
    const ended = date(event.expiration_date ?? event.expiration_time ?? event.end_time ?? event.event_timestamp);
    if (/^0x[0-9a-f]{40}$/.test(maker) && ended && (!lastListingEnd.get(maker) || ended > lastListingEnd.get(maker)!)) lastListingEnd.set(maker, ended);
  }
  const parsed = raw.flatMap((listing: any) => {
    const parameters = listing.protocol_data?.parameters ?? listing.protocol_data ?? listing;
    const maker = address(parameters.offerer ?? listing.maker?.address ?? listing.maker);
    const offers = Array.isArray(parameters.offer) ? parameters.offer : [];
    return offers.filter((offer: any) => address(offer.token ?? offer.asset_contract_address ?? offer.contract) === config.contract).map((offer: any) => ({
      orderHash: String(listing.order_hash ?? listing.orderHash ?? listing.id ?? ''),
      tokenId: String(offer.identifierOrCriteria ?? offer.identifier ?? offer.token_id ?? ''), maker,
      start: date(parameters.startTime ?? listing.listing_date), end: date(parameters.endTime ?? listing.expiration_time), raw: listing,
    })).filter((x: any) => x.orderHash && /^\d+$/.test(x.tokenId) && /^0x[0-9a-f]{40}$/.test(x.maker));
  });
  await transaction(pool, async (client) => {
    await client.query('UPDATE active_listings SET active=false');
    for (const row of parsed) await client.query(`INSERT INTO active_listings(order_hash,token_id,maker_address,listing_start,listing_end,first_seen_at,last_seen_at,active,raw) VALUES($1,$2,$3,$4,$5,now(),now(),true,$6) ON CONFLICT(order_hash,token_id) DO UPDATE SET maker_address=EXCLUDED.maker_address,listing_start=EXCLUDED.listing_start,listing_end=EXCLUDED.listing_end,last_seen_at=now(),active=true,raw=EXCLUDED.raw`, [row.orderHash, row.tokenId, row.maker, row.start, row.end, row.raw]);
    await client.query(`INSERT INTO wallet_listing_status(wallet_address,current_active_listed_count,last_nonzero_listing_at,unlisted_since,unlisted_since_source,last_snapshot_at) SELECT w.wallet_address,count(DISTINCT a.token_id)::int,CASE WHEN count(a.token_id)>0 THEN now() END,CASE WHEN count(a.token_id)=0 THEN now() END,'observed',now() FROM collector_wallets w LEFT JOIN active_listings a ON a.maker_address=w.wallet_address AND a.active LEFT JOIN token_current_ownership o ON o.token_id=a.token_id AND o.owner_address=w.wallet_address WHERE w.active GROUP BY w.wallet_address ON CONFLICT(wallet_address) DO UPDATE SET current_active_listed_count=EXCLUDED.current_active_listed_count,last_nonzero_listing_at=CASE WHEN EXCLUDED.current_active_listed_count>0 THEN now() ELSE wallet_listing_status.last_nonzero_listing_at END,unlisted_since=CASE WHEN EXCLUDED.current_active_listed_count>0 THEN null ELSE coalesce(wallet_listing_status.unlisted_since,now()) END,unlisted_since_source='observed',last_snapshot_at=now()`);
    for (const [maker, ended] of lastListingEnd) await client.query(`UPDATE wallet_listing_status SET last_nonzero_listing_at=$2,unlisted_since=CASE WHEN current_active_listed_count=0 THEN least(coalesce(unlisted_since,$2),$2) ELSE null END WHERE wallet_address=$1`, [maker, ended]);
    await client.query(`INSERT INTO sync_state(job_name,initial_backfill_complete,last_attempt_at,last_success_at,metadata) VALUES('listings',true,now(),now(),$1) ON CONFLICT(job_name) DO UPDATE SET initial_backfill_complete=true,last_attempt_at=now(),last_success_at=now(),last_error=null,metadata=$1`, [JSON.stringify({ active: parsed.length })]);
  });
  return { active: parsed.length, historicalWallets: lastListingEnd.size };
}
