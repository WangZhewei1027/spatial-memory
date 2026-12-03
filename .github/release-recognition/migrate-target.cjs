'use strict';

const target = process.argv[2];
if (process.argv.length !== 3 || !/^(?:spatial_memory|sm_adr0003_[0-9]+)$/.test(target ?? '')) {
  throw new Error('Unexpected migration target');
}
const url = new URL(process.env.DATABASE_URL);
if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hostname !== 'db' ||
    (url.port && url.port !== '5432') || url.pathname !== '/spatial_memory' || url.username !== 'spatial_memory') {
  throw new Error('Unexpected Compose database configuration');
}
url.pathname = '/' + target;
process.env.DATABASE_URL = url.toString();
process.argv.length = 2;
void import('./migrate.cjs');
