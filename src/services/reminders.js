'use strict';
/**
 * Lembretes de vencimento por e-mail para o dono de cada estabelecimento.
 *
 * Plano pago:  'antes' (faltam até 3 dias) · 'hoje' (vence nas próximas 24 h) · 'vencido' (venceu há até 3 dias).
 * Teste grátis: 'trial_fim' (termina nas próximas 24 h) · 'trial_vencido' (terminou há até 3 dias).
 *
 * Cada lembrete sai uma única vez por período (tabela billing_reminders). Quem renova ganha um novo
 * período (nova data de vencimento), então os lembretes voltam a valer no próximo ciclo.
 * Empresas bloqueadas pela equipe ClubPay ou desativadas não recebem nada.
 */
const dbm = require('../db');
const config = require('../config');
const billing = require('./billing');
const mailer = require('./mailer');

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const db = () => dbm.get();

/** Qual lembrete cabe agora para esta situação (ou null). */
function kindFor(st, now) {
  const left = st.until - now;
  if (st.state === 'active') {
    if (left > DAY && left <= 3 * DAY) return 'antes';
    if (left > 0 && left <= DAY) return 'hoje';
  } else if (st.state === 'trial') {
    if (left > 0 && left <= DAY) return 'trial_fim';
  } else if (st.state === 'expired' && -left <= 3 * DAY) {
    return st.plan ? 'vencido' : 'trial_vencido';
  }
  return null;
}

const untilText = (d) => d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(', ', ' às ');

/**
 * Envia os lembretes devidos. Seguro para rodar várias vezes: nunca repete um lembrete.
 * @returns {Promise<{sent: number, failed: number}>}
 */
async function run(now = new Date()) {
  const out = { sent: 0, failed: 0 };
  if (!mailer.configured()) return out;
  const companies = db().prepare(`SELECT id, name FROM companies WHERE status = 'active' AND COALESCE(blocked, 0) = 0`).all();
  const owners = db().prepare(`SELECT name, email FROM users WHERE company_id = ? AND role = 'owner' AND active = 1`);
  const claim = db().prepare('INSERT OR IGNORE INTO billing_reminders (company_id, kind, period) VALUES (?, ?, ?)');
  const release = db().prepare('DELETE FROM billing_reminders WHERE company_id = ? AND kind = ? AND period = ?');
  for (const c of companies) {
    let st;
    try { st = billing.status(c.id, now); } catch { continue; }
    const kind = kindFor(st, now);
    if (!kind) continue;
    const period = st.until.toISOString();
    const to = owners.all(c.id);
    if (!to.length) continue;
    // Reserva antes de enviar: dois processos ao mesmo tempo nunca mandam o mesmo lembrete.
    if (claim.run(c.id, kind, period).changes === 0) continue;
    let ok = true;
    for (const o of to) {
      const mail = mailer.renewalEmail({
        ownerName: o.name, companyName: c.name, planName: st.plan ? st.plan.name : null, kind,
        daysLeft: st.daysLeft, untilText: untilText(st.until), renewUrl: `${config.baseUrl}/app/assinatura`,
      });
      if (!(await mailer.send({ to: o.email, ...mail }))) ok = false;
    }
    if (ok) out.sent += 1;
    else { out.failed += 1; release.run(c.id, kind, period); } // tenta de novo na próxima rodada
  }
  return out;
}

/** Roda a cada hora (e uma vez logo após o servidor subir). */
function schedule() {
  const tick = () => run().then((r) => { if (r.sent || r.failed) console.log(`[ClubPay] lembretes de vencimento: ${r.sent} enviados, ${r.failed} com falha`); })
    .catch((e) => console.error('[ClubPay] lembretes de vencimento:', e.message));
  setTimeout(tick, 60 * 1000).unref();
  setInterval(tick, HOUR).unref();
}

module.exports = { run, kindFor, schedule };
