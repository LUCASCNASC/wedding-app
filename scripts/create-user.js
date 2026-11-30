const { query } = require('../src/db');
const { hashPassword } = require('../src/auth');

// Uso: node --env-file=.env scripts/create-user.js <nome> <username> <email> <senha> [telefone]
async function main() {
  const [nome, username, email, password, phone] = process.argv.slice(2);
  if (!nome || !username || !email || !password) {
    console.error('Uso: node --env-file=.env scripts/create-user.js <nome> <username> <email> <senha> [telefone]');
    process.exit(1);
  }
  if (password.length < 10) {
    console.error('A senha precisa ter pelo menos 10 caracteres.');
    process.exit(1);
  }

  const { rows } = await query(
    `INSERT INTO users (nome, username, email, phone, password, is_active)
     VALUES ($1, $2, $3, $4, $5, true)
     RETURNING id, username`,
    [nome, username, email, phone ?? null, hashPassword(password)],
  );
  console.log(`Usuário criado: ${rows[0].username} (${rows[0].id})`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
