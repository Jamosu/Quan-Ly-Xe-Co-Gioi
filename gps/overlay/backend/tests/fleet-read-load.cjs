// Run from the backend root against the existing local fleet_test, using a matching compiled build.
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const load = require('node:module').createRequire(resolve('package.json'));
const url = new URL(load('dotenv').parse(readFileSync(process.argv[2] || '.env')).DATABASE_URL);
assert(url.protocol === 'mysql:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname));
url.pathname = '/fleet_test';
url.search = '?connection_limit=5&pool_timeout=30';
process.env.DATABASE_URL = url.href;
process.env.BACKEND_APPLICATION = 'FLEET';
process.env.GPS_HISTORY_PURGE_AFTER_TWO_MONTHS = 'true';
const { PrismaClient } = load('@prisma/client');
const { FleetReportService } = load('./dist/dashboard/fleet-report.service');
const { GpsService } = load('./dist/gps/gps.service');
const { GpsTrackHistoryService } = load('./dist/gps/gps-track-history.service');
const db = new PrismaClient({ datasources: { db: { url: url.href } }, log: [{ emit: 'event', level: 'query' }] });
let queries = 0;
db.$on('query', () => { queries++; });
const reports = new FleetReportService(db);
const tracks = new GpsTrackHistoryService(db, {});
const { GpsGeofenceSpeedService } = load('./dist/gps/gps-geofence-speed.service');
const gps = new GpsService(db, { isConfigured: () => false }, new GpsGeofenceSpeedService(db), tracks);
const concurrency = (process.argv[3] || '1,10,25').split(',').map(Number);
assert(concurrency.every(n => Number.isInteger(n) && n >= 1 && n <= 50));
async function run() {
  assert.equal((await db.$queryRawUnsafe('SELECT DATABASE() AS db'))[0].db, 'fleet_test');
  const point = await db.gpsTrackPoint.findFirst({ orderBy: { time: 'desc' } });
  const anchorDate = process.argv[4] || new Date().toISOString().slice(0, 10);
  const tasks = {
    report: actor => reports.getReport({ period: 'year', anchorDate }, actor),
    gps: actor => gps.live(actor),
  };
  if (point) {
    const key = { vehicleId: point.vehicleId, imei: point.imei };
    // Only exercise the read-only history path. Never contact the provider or start background jobs.
    const end = point.time, start = new Date(+end - 86400000);
    if (+start >= +load('./dist/gps/gps-track-history.service').twoMonthCutoff()) {
      tasks.history = () => Promise.all([tracks.read(key, start, end), tracks.calendar(key)]);
    }
  }
  for (const [name, task] of Object.entries(tasks)) {
    const actor = id => ({ id, application: 'FLEET', role: 'SUPER_ADMIN', unit: 'TOAN_KLH' });
    const data = await task(actor(1));
    const normalized = JSON.stringify(data, (key, value) => key === 'generatedAt' ? undefined : value);
    console.log(name, 'records', data.vehicles?.length ?? data[0].points.length, 'sha256', createHash('sha256').update(normalized).digest('hex'));
    for (const users of concurrency) {
      const times = [], waves = [], counts = [];
      for (let wave = 0; wave < 3; wave++) {
        queries = 0;
        const start = performance.now();
        await Promise.all(Array.from({ length: users }, async (_, index) => {
          const result = await task(actor(index + 1));
          JSON.stringify(result);
          times.push(performance.now() - start);
          assert.equal(result.vehicles?.length ?? result[0].points.length, data.vehicles?.length ?? data[0].points.length);
        }));
        counts.push(queries);
        waves.push(Math.round(performance.now() - start));
      }
      times.sort((a,b) => a-b);
      const pct = p => Math.round(times[Math.ceil(times.length*p)-1]);
      console.log(JSON.stringify({ name, users, completed: times.length, p50: pct(.50), p95: pct(.95), waves, counts }));
    }
  }
  const filters = await db.vehicle.groupBy({
    by: ['complexCode', 'regionCode'],
    where: { regionCode: { not: null } },
    orderBy: [{ complexCode: 'asc' }, { regionCode: 'asc' }], take: 25,
  });
  if (filters.length > 1) {
    const readFiltered = async index => {
      const { complexCode, regionCode } = filters[index % filters.length];
      const actor = { id: index + 1, role: 'SUPER_ADMIN', application: 'FLEET', unit: 'TOAN_KLH' };
      const result = index % 2 === 0
        ? await reports.getReport({ period: 'year', anchorDate, complexCode, regionCode }, actor)
        : await gps.live(actor, complexCode, regionCode);
      assert(result.vehicles.every(vehicle => vehicle.complexCode === complexCode));
      const normalized = JSON.stringify(result, (key, value) => key === 'generatedAt' ? undefined : value);
      return createHash('sha256').update(normalized).digest('hex');
    };
    const users = Math.max(...concurrency);
    const reference = [];
    for (let i = 0; i < users; i++) reference.push(await readFiltered(i));
    const start = performance.now();
    const together = await Promise.all(Array.from({ length: users }, (_, i) => readFiltered(i)));
    assert.deepEqual(together, reference);
    console.log(JSON.stringify({ name: 'mixed', users, filters: Math.min(users, filters.length), ms: Math.round(performance.now()-start), matched: together.length }));
  }
}
run().catch(error => { console.error('Load check failed', error.code || error.name); process.exitCode = 1; }).finally(() => db.$disconnect());
