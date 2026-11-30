const { Pool } = require('pg');

const dbVariables = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
const useDbVariables = dbVariables.some((name) => process.env[name] !== undefined);
let connection = { connectionString: process.env.DATABASE_URL };

if (useDbVariables) {
  const missing = ['DB_HOST', 'DB_NAME', 'DB_USER'].filter((name) => !process.env[name]);
  if (process.env.DB_PASSWORD === undefined) missing.push('DB_PASSWORD');
  if (missing.length) {
    throw new Error(`Configuração do banco incompleta: informe ${missing.join(', ')}.`);
  }
  const port = process.env.DB_PORT === undefined ? 5432 : Number(process.env.DB_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT deve ser uma porta válida entre 1 e 65535.');
  }
  connection = {
    host: process.env.DB_HOST,
    port,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  };
}

const pool = new Pool({
  ...connection,
  ssl: process.env.PGSSL === 'false' ? false : { rejectUnauthorized: true },
  max: Number(process.env.PGPOOL_MAX || 5),
});

pool.on('error', (err) => {
  console.error('Erro em conexão ociosa do Postgres:', err.message);
});

function query(text, params) {
  return pool.query(text, params);
}

async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await work((text, params) => client.query(text, params));
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { query, withTransaction };
