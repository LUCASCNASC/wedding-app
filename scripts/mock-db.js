const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const { PGLiteSocketServer } = require('@electric-sql/pglite-socket');

const ROOT = path.join(__dirname, '..');
// Usa o mesmo schema e seed de produção, para o mock nunca divergir do banco real.
const SCRIPTS = [path.join(ROOT, 'db', 'schema.sql'), path.join(ROOT, 'db', 'seed', 'relationship.sql')];
const PORT = Number(process.env.MOCK_DB_PORT || 5433);
const serve = process.argv.includes('--serve');

async function main() {
  const db = await PGlite.create();

  for (const file of SCRIPTS) {
    await db.exec(fs.readFileSync(file, 'utf8'));
  }

  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM relationship)::int AS relationships,
            (SELECT count(*) FROM users)::int AS users,
            (SELECT count(*) FROM guests)::int AS guests`,
  );
  console.log('Mock PGlite pronto:', rows[0]);

  if (!serve) {
    await db.close();
    return;
  }

  const server = new PGLiteSocketServer({ db, port: PORT, host: '127.0.0.1' });
  await server.start();
  console.log(`Servidor Postgres mock em postgresql://postgres@127.0.0.1:${PORT}/postgres`);
  console.log('Use DB_HOST=127.0.0.1, DB_PORT=' + PORT + ', DB_NAME=postgres, DB_USER=postgres, DB_PASSWORD=, PGSSL=false e PGPOOL_MAX=1.');

  const shutdown = async () => {
    await server.stop();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
