'use strict';
/**
 * Conexão aberta com o navegador (Server-Sent Events) para o sino tocar na hora.
 * Só avisa "mudou": quem recebe busca os dados pela rota normal, com o login conferido de novo.
 */
const MAX_PER_PERSON = 12;
const MAX_AGE_MS = 60 * 60 * 1000; // o navegador reconecta sozinho, e o login é conferido outra vez
const open = new Set();

/** @param {string} channel quem ouve: 'adm' ou 'app:<empresa>'  @param {string} person para limitar conexões */
function connect(req, res, channel, person) {
  if ([...open].filter((c) => c.person === person).length >= MAX_PER_PERSON) return res.status(204).end(); // 204: o navegador não insiste
  res.set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 4000\n\n');
  const c = { channel, person, res };
  c.beat = setInterval(() => res.write(': oi\n\n'), 25_000); c.beat.unref();
  c.end = setTimeout(() => res.end(), MAX_AGE_MS); c.end.unref();
  open.add(c);
  res.on('close', () => { clearInterval(c.beat); clearTimeout(c.end); open.delete(c); });
}
const notify = (channel) => { for (const c of open) if (c.channel === channel) c.res.write('data: mudou\n\n'); };
const closeAll = () => { for (const c of open) c.res.end(); };

module.exports = { connect, notify, closeAll, MAX_PER_PERSON };
