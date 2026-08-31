import type pg from 'pg';
import type { Config } from '../config/env.js';
import { transaction } from '../db/pools.js';

const OWNER_OF = '6352211e';
const ZERO = '0x0000000000000000000000000000000000000000';
type RpcReply = { id: number; result?: string };

async function rpcBatch(url: string, contract: string, tokenIds: number[]) {
  const body = tokenIds.map((tokenId) => ({ jsonrpc: '2.0', id: tokenId, method: 'eth_call', params: [{ to: contract, data: `0x${OWNER_OF}${tokenId.toString(16).padStart(64, '0')}` }, 'latest'] }));
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`Ethereum RPC request failed (${response.status})`);
  const replies = await response.json() as RpcReply[];
  if (!Array.isArray(replies)) throw new Error('Ethereum RPC does not support batch requests');
  return replies.flatMap((reply) => {
    if (!reply.result || reply.result === '0x') return [];
    const address = `0x${reply.result.slice(-40)}`.toLowerCase();
    return /^0x[0-9a-f]{40}$/.test(address) && address !== ZERO ? [{ tokenId: reply.id, address }] : [];
  });
}

export async function syncHolderSnapshot(pool: pg.Pool, config: Config) {
  if (!config.rpcUrl) throw new Error('Ethereum RPC configuration is required');
  const found: { tokenId: number; address: string }[] = [];
  for (let start = 0; start <= config.COLLECTION_SUPPLY; start += 100) {
    const ids = Array.from({ length: Math.min(100, config.COLLECTION_SUPPLY + 1 - start) }, (_, i) => start + i);
    found.push(...await rpcBatch(config.rpcUrl, config.contract, ids));
  }
  const owners = new Set(found.map((row) => row.address));
  await transaction(pool, async (client) => {
    for (const address of owners) {
      const collector = await client.query<{ id: string }>(`INSERT INTO collectors(guild_id,discord_id,excluded) VALUES('wallet-holders',$1,$2) ON CONFLICT(guild_id,discord_id) DO UPDATE SET active=true,last_seen_at=now(),updated_at=now(),excluded=EXCLUDED.excluded RETURNING id`, [address, config.excludedWallets.has(address)]);
      await client.query(`INSERT INTO collector_wallets(collector_id,wallet_address,verified,active) VALUES($1,$2,true,true) ON CONFLICT(wallet_address) DO UPDATE SET collector_id=EXCLUDED.collector_id,verified=true,active=true,last_seen_at=now(),became_inactive_at=null`, [collector.rows[0]!.id, address]);
    }
    await client.query(`UPDATE collectors SET active=false WHERE guild_id='wallet-holders' AND NOT(discord_id=ANY($1::text[]))`, [[...owners]]);
    await client.query(`UPDATE collector_wallets SET active=false,became_inactive_at=coalesce(became_inactive_at,now()) WHERE NOT(wallet_address=ANY($1::text[]))`, [[...owners]]);
    await client.query('DELETE FROM token_current_ownership WHERE chain_id=$1 AND contract_address=$2', [config.ETHEREUM_CHAIN_ID, config.contract]);
    for (const row of found) await client.query(`INSERT INTO token_current_ownership(chain_id,contract_address,token_id,owner_address,last_verified_at,ownership_status) VALUES($1,$2,$3,$4,now(),'verified')`, [config.ETHEREUM_CHAIN_ID, config.contract, row.tokenId, row.address]);
    await client.query(`INSERT INTO sync_state(job_name,initial_backfill_complete,last_attempt_at,last_success_at,metadata) VALUES('ownership',true,now(),now(),$1) ON CONFLICT(job_name) DO UPDATE SET initial_backfill_complete=true,last_attempt_at=now(),last_success_at=now(),last_error=null,metadata=$1`, [JSON.stringify({ tokens: found.length, holders: owners.size })]);
  });
  return { tokens: found.length, holders: owners.size };
}
