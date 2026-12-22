'use strict';
/**
 * Mantém o site acordado no plano grátis do Render, que "dorme" após 15 minutos sem receber visitas
 * (a primeira visita depois disso espera cerca de um minuto).
 *
 * A cada 10 minutos o servidor visita o próprio endereço público: a visita precisa entrar pela internet
 * para contar. Só liga no Render (RENDER_EXTERNAL_URL). Desligue com KEEP_AWAKE=0, por exemplo no plano pago.
 */
const EVERY = 10 * 60 * 1000;

function target(env = process.env) {
  if (env.KEEP_AWAKE === '0' || env.KEEP_AWAKE === 'false') return null;
  const base = String(env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '');
  return base.startsWith('https://') ? `${base}/healthz` : null;
}

async function ping(url, fetchFn = fetch) {
  try {
    const r = await fetchFn(url, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    await r.arrayBuffer();
    return true;
  } catch (e) {
    console.warn('[ClubPay] visita para manter o site acordado falhou:', e.message);
    return false;
  }
}

function schedule(env = process.env) {
  const url = target(env);
  if (!url) return null;
  return setInterval(() => ping(url), EVERY).unref();
}

module.exports = { target, ping, schedule, EVERY };
