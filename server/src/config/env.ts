import { z } from 'zod';

const empty = (v: unknown) => (v === '' ? undefined : v);
const bool = z.preprocess((v) => v === true || v === 'true', z.boolean());
const num = (fallback: number) => z.preprocess(empty, z.coerce.number().int().nonnegative().default(fallback));
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'), PORT: num(3000),
  APP_URL: z.string().url().default('http://localhost:3000'), DATABASE_URL: z.preprocess(empty,z.string().optional()),
  UGLYBOT_HOLDERS_DATABASE_URL: z.preprocess(empty,z.string().optional()), DATABASE_URL_HOLDERS: z.preprocess(empty,z.string().optional()), GUILD_ID: z.preprocess(empty,z.string().optional()),
  ALCHEMY_API_KEY: z.preprocess(empty,z.string().optional()), OPENSEA_API_KEY: z.preprocess(empty,z.string().optional()), SESSION_SECRET: z.preprocess(empty,z.string().min(32).optional()),
  SQUIG_COLLECTION_CONTRACT: z.string().default('0x8c9a02c0585200c4c65608df6b8def543d33792a'), SQUIGS_CONTRACT_ADDRESS: z.preprocess(empty,z.string().optional()),
  SQUIG_COLLECTION_CHAIN: z.string().default('ethereum'), ETHEREUM_CHAIN_ID: num(1), OPENSEA_COLLECTION_SLUG: z.string().default('squigs-reloaded'),
  COLLECTION_NAME: z.string().default('Squigs Reloaded'), COLLECTION_SUPPLY: num(4444), COLLECTION_START_BLOCK: z.preprocess(empty,z.coerce.number().int().optional()),
  ETH_RPC_URL: z.preprocess(empty,z.string().url().optional()), ALCHEMY_RPC_URL: z.preprocess(empty,z.string().url().optional()), IPFS_GATEWAY: z.string().url().default('https://ipfs.io/ipfs/'),
  PGSSL: bool.default(true), SOURCE_DB_SSL: bool.default(true), DB_POOL_MAX: num(10), SOURCE_DB_POOL_MAX: num(3),
  DISCORD_CLIENT_ID: z.preprocess(empty,z.string().optional()), DISCORD_CLIENT_SECRET: z.preprocess(empty,z.string().optional()), DISCORD_REDIRECT_URI: z.preprocess(empty,z.string().url().optional()), DISCORD_BOT_TOKEN: z.preprocess(empty,z.string().optional()),
  ADMIN_DISCORD_IDS: z.string().default(''), PUBLIC_DISCORD_NAMES: bool.default(false), SCORE_VERSION: z.literal('v1').default('v1'), INCLUDE_PRIVATE_LISTINGS: bool.default(true),
  EXCLUDED_WALLETS: z.string().default(''), EXCLUDED_DISCORD_IDS: z.string().default(''), CHAIN_FINALITY_BLOCKS: num(12), CHAIN_REORG_REWIND_BLOCKS: num(25),
  IDENTITY_SYNC_MINUTES: num(5), TRANSFER_SYNC_MINUTES: num(2), OWNERSHIP_VALIDATION_MINUTES: num(10), LISTING_SYNC_MINUTES: num(5), EVENT_SYNC_MINUTES: num(10),
  DISCORD_PROFILE_SYNC_HOURS: num(24), STALE_AFTER_MINUTES: num(30), TIME_ZONE: z.string().default('America/Toronto'), DEMO_MODE: bool.default(false), ALLOW_PRODUCTION_DEMO: bool.default(false), LOG_LEVEL: z.string().default('info'),
});
export type Config = ReturnType<typeof loadConfig>;
export function loadConfig(source: NodeJS.ProcessEnv = process.env) {
  const value = schema.parse(source);
  const contract = (value.SQUIGS_CONTRACT_ADDRESS ?? value.SQUIG_COLLECTION_CONTRACT).toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(contract)) throw new Error('Invalid collection contract');
  if (value.NODE_ENV === 'production' && value.DEMO_MODE && !value.ALLOW_PRODUCTION_DEMO) throw new Error('DEMO_MODE is forbidden in production');
  if (value.NODE_ENV === 'production' && !value.DEMO_MODE) {
    for (const key of ['DATABASE_URL','GUILD_ID','OPENSEA_API_KEY'] as const) if (!value[key]) throw new Error(`${key} is required in production`);
    if (!(value.UGLYBOT_HOLDERS_DATABASE_URL ?? value.DATABASE_URL_HOLDERS)) throw new Error('UGLYBOT_HOLDERS_DATABASE_URL is required in production');
    if (!(value.ETH_RPC_URL ?? value.ALCHEMY_RPC_URL ?? value.ALCHEMY_API_KEY)) throw new Error('Ethereum RPC configuration is required');
  }
  return { ...value, contract, sourceDatabaseUrl: value.UGLYBOT_HOLDERS_DATABASE_URL ?? value.DATABASE_URL_HOLDERS,
    rpcUrl: value.ETH_RPC_URL ?? value.ALCHEMY_RPC_URL ?? (value.ALCHEMY_API_KEY ? `https://eth-mainnet.g.alchemy.com/v2/${value.ALCHEMY_API_KEY}` : undefined),
    adminIds: new Set(value.ADMIN_DISCORD_IDS.split(',').map(x=>x.trim()).filter(Boolean)), excludedWallets: new Set(value.EXCLUDED_WALLETS.toLowerCase().split(',').map(x=>x.trim()).filter(Boolean)), excludedDiscordIds: new Set(value.EXCLUDED_DISCORD_IDS.split(',').map(x=>x.trim()).filter(Boolean)) };
}
