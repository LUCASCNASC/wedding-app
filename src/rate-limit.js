const { query } = require('./db');

// Contadores ficam no banco (e não em memória) porque a aplicação roda em serverless.
async function isBlocked(key, max, windowMinutes) {
  const { rows } = await query(
    `SELECT hits >= $2 AND window_start > now() - make_interval(mins => $3) AS blocked
     FROM rate_limits WHERE key = $1`,
    [key, max, windowMinutes],
  );
  return rows[0]?.blocked === true;
}

async function registerHit(key, windowMinutes) {
  await query(
    `INSERT INTO rate_limits (key, hits, window_start) VALUES ($1, 1, now())
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE WHEN rate_limits.window_start <= now() - make_interval(mins => $2)
                   THEN 1 ELSE rate_limits.hits + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= now() - make_interval(mins => $2)
                           THEN now() ELSE rate_limits.window_start END`,
    [key, windowMinutes],
  );
}

async function clearHits(key) {
  await query(`DELETE FROM rate_limits WHERE key = $1`, [key]);
}

module.exports = { isBlocked, registerHit, clearHits };
