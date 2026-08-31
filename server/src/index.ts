import { loadConfig } from './config/env.js';
import { createPools } from './db/pools.js';
import { migrate } from './db/migrate.js';
import { createApp } from './app.js';
import { createJobs, startScheduler } from './jobs/scheduler.js';

const config = loadConfig();
const pools = config.DEMO_MODE && !config.DATABASE_URL ? undefined : createPools(config);
if (pools) await migrate(pools.app);
const jobs = pools ? createJobs(pools, config) : undefined;
const app = createApp(config, pools?.app, (name) => jobs!.run(name));
const server = app.listen(config.PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({ level: 'info', message: 'server listening', port: config.PORT, mode: config.DEMO_MODE ? 'demo' : 'production' }));
  if (jobs) setImmediate(() => void jobs.run('identity').then(() => jobs.run('listings')).then(() => jobs.run('scores')).catch(console.error));
});
const stopScheduler = jobs ? startScheduler(jobs, config) : () => {};
async function shutdown() {
  stopScheduler();
  server.close(async () => { await Promise.all([pools?.app.end(), pools?.source?.end()]); process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown); process.on('uncaughtException', (e) => { console.error(e); void shutdown(); }); process.on('unhandledRejection', (e) => { console.error(e); void shutdown(); });
