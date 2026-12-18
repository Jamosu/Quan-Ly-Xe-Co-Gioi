// One-time provisioning for a new, isolated Compose installation.
const { PrismaClient } = require('@prisma/client');
const { readFileSync } = require('node:fs');
const bcrypt = require('bcrypt');
const db = new PrismaClient();

async function install() {
  const url = new URL(process.env.DATABASE_URL);
  if (url.host !== 'db:3306' || url.pathname !== '/fleet' || url.username !== 'fleet' ||
      url.search || process.env.BACKEND_APPLICATION !== 'FLEET') throw Error('Unexpected database');
  const password = readFileSync(0, 'utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(password)) throw Error('Missing generated password');
  const tables = await db.$queryRawUnsafe('SHOW TABLES');
  if (tables.length !== 106 || await db.user.count()) throw Error('Expected a newly provisioned Fleet schema');
  const passwordHash = await bcrypt.hash(password, 12);
  await db.user.create({ data: {
    code: 'FLEET-ADMIN', username: 'admin', fullName: 'Quản trị hệ thống',
    passwordHash, role: 'SUPER_ADMIN', application: 'FLEET', unit: 'TOAN_KLH', isActive: true,
  } });
}
install().catch(error => {
  console.error(error.code || 'Installation stopped', error.message.replace(/mysql:\/\/\S+/g, '[database]'));
  process.exitCode = 1;
}).finally(() => db.$disconnect());
