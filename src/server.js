'use strict';
const config = require('./config');
const dbm = require('./db');
const wallet = require('./wallet');
const { createApp } = require('./app');

dbm.get();
wallet.init();

// Limpeza periódica de sessões expiradas e códigos de resgate vencidos
setInterval(() => {
  const db = dbm.get();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare(`UPDATE redemptions SET status = 'expired' WHERE status = 'pending' AND expires_at < ?`).run(Date.now());
}, 10 * 60 * 1000).unref();

const st = wallet.status();
createApp().listen(config.port, () => {
  console.log(`ClubPay em ${config.baseUrl} (porta ${config.port})`);
  console.log(`  Apple Wallet: ${st.apple.configured ? 'configurada' : `NÃO configurada (faltam: ${st.apple.missing.join(', ')})`}`);
  console.log(`  Google Wallet: ${st.google.configured ? 'configurada' : `NÃO configurada (faltam: ${st.google.missing.join(', ')})`}`);
});
