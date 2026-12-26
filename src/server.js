'use strict';
const config = require('./config');
const dbm = require('./db');
const wallet = require('./wallet');
const { createApp } = require('./app');
const reminders = require('./services/reminders');
const keepawake = require('./services/keepawake');
const live = require('./services/live');

dbm.get();
wallet.init();

// Limpeza periódica de sessões expiradas e códigos de resgate vencidos
setInterval(() => {
  const db = dbm.get();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare(`UPDATE redemptions SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`).run(Date.now());
}, 10 * 60 * 1000).unref();

// Lembretes de vencimento do plano por e-mail (3 dias antes, no dia e logo depois de vencer)
reminders.schedule();

// Plano grátis do Render: evita que o site durma por falta de visitas
keepawake.schedule();

const st = wallet.status();
const server = createApp().listen(config.port, () => {
  console.log(`ClubPay em ${config.baseUrl} (porta ${config.port})`);
  console.log(`  Apple Wallet: ${st.apple.configured ? 'configurada' : `NÃO configurada (faltam: ${st.apple.missing.join(', ')})`}`);
  console.log(`  Google Wallet: ${st.google.configured ? 'configurada' : `NÃO configurada (faltam: ${st.google.missing.join(', ')})`}`);
});

// Encerramento limpo (deploys e reinícios da plataforma enviam SIGTERM)
function shutdown(signal) {
  console.log(`[ClubPay] ${signal} recebido, encerrando...`);
  live.closeAll();
  server.close(() => {
    try { dbm.get().close(); } catch { /* já fechado */ }
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
