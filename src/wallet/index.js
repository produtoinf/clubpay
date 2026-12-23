'use strict';
/** Orquestra a sincronização dos cartões com Apple Wallet e Google Wallet. */
const dbm = require('../db');
const loyalty = require('../services/loyalty');
const apple = require('./apple');
const google = require('./google');
const push = require('../services/push');
const config = require('../config');

const pending = new Map();

function status() {
  return {
    apple: { configured: apple.isConfigured(), missing: apple.missingSettings() },
    google: { configured: google.isConfigured(), missing: google.missingSettings() },
  };
}

async function syncCard(cardId) {
  const ctx = loyalty.getCardContextById(cardId);
  if (!ctx) return;
  const jobs = [];
  if (apple.isConfigured()) jobs.push(apple.pushUpdate(ctx.card.serial));
  if (google.isConfigured()) jobs.push(google.updateObject(ctx));
  const results = await Promise.allSettled(jobs);
  for (const r of results) if (r.status === 'rejected') console.error('[wallet] falha ao sincronizar cartão', cardId, r.reason.message);
}

/** Agrupa alterações rápidas do mesmo cartão (ex.: compra + resgate) em uma única sincronização. */
function scheduleSync(cardId, delay = 1500) {
  if (pending.has(cardId)) return;
  pending.set(cardId, setTimeout(() => {
    pending.delete(cardId);
    syncCard(cardId).catch((e) => console.error('[wallet]', e.message));
  }, delay).unref());
}

async function syncCompany(companyId) {
  const cards = dbm.get().prepare(`SELECT id FROM cards WHERE company_id = ? AND status != 'canceled'`).all(companyId);
  if (google.isConfigured() && cards.length) {
    const ctx = loyalty.getCardContextById(cards[0].id);
    await google.updateClass(ctx).catch((e) => console.error('[wallet] classe Google:', e.message));
  }
  for (const c of cards) scheduleSync(c.id, 2000);
}

/**
 * Envia campanha: grava a mensagem no cartão (campo "Novidades" com changeMessage na Apple Wallet
 * gera notificação na tela bloqueada) e usa addMessage na Google Wallet.
 * Quem ativou as mensagens da loja recebe a notificação do ClubPay com o texto exato; nesse caso a Google Wallet
 * só guarda a mensagem no cartão, sem notificar, para o cliente não receber duas.
 */
async function sendCampaign(companyId, { title, message, audience, userId }) {
  const db = dbm.get();
  let sql = `SELECT k.id FROM cards k JOIN customers c ON c.id = k.customer_id
    WHERE k.company_id = ? AND k.status = 'active' AND c.marketing_consent = 1`;
  if (audience === 'reward_ready') {
    sql += ` AND k.points_balance >= (SELECT MIN(points_cost) FROM rewards WHERE company_id = k.company_id AND active = 1)`;
  }
  const cards = db.prepare(sql).all(companyId);
  const text = `${title}: ${message}`.slice(0, 300);
  const now = Math.floor(Date.now() / 1000);
  const upd = db.prepare('UPDATE cards SET last_message = ?, updated_at = ? WHERE id = ?');
  dbm.tx(db, () => { for (const c of cards) upd.run(text, now, c.id); });

  let applePushes = 0, googleMessages = 0, pushSent = 0;
  for (const c of cards) {
    const ctx = loyalty.getCardContextById(c.id);
    const pushed = await push.sendToCard(c.id, {
      title: `${title} · ${ctx.card.company_name}`, body: message, tag: `campanha-${ctx.card.company_id}-${now}`,
      icon: `/marca/${ctx.card.company_slug}/logo.png?v=${encodeURIComponent(ctx.program.updated_at)}`,
      url: `${config.baseUrl}/cartao/${ctx.card.public_token}#novidades`,
    }).catch((e) => { console.error('[push] campanha:', e.message); return 0; });
    if (pushed) pushSent++;
    if (apple.isConfigured()) applePushes += await apple.pushUpdate(ctx.card.serial).catch(() => 0);
    if (google.isConfigured()) {
      try {
        await google.updateObject(ctx);
        if (await google.addMessage(ctx, title, message, { notify: !pushed })) googleMessages++;
      } catch (e) { console.error('[wallet] campanha Google:', e.message); }
    }
  }
  const id = Number(db.prepare(`INSERT INTO campaigns (company_id, title, message, audience, cards_targeted, apple_pushes, google_messages, push_sent, created_by)
    VALUES (?,?,?,?,?,?,?,?,?)`).run(companyId, title, message, audience, cards.length, applePushes, googleMessages, pushSent, userId).lastInsertRowid);
  return { id, targeted: cards.length, applePushes, googleMessages, pushSent };
}

function init() {
  loyalty.events.on('card:changed', ({ cardId }) => scheduleSync(cardId));
  loyalty.events.on('program:changed', ({ companyId }) => { syncCompany(companyId).catch(() => {}); });
}

module.exports = { init, status, sendCampaign, syncCard, apple, google };
