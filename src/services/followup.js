'use strict';
/**
 * Follow-up da equipe ClubPay: quem precisa de contato hoje, por quê, e o histórico do que foi conversado.
 * O motivo sai sozinho da situação da conta (teste acabando, plano vencendo, loja parada...). Depois que a equipe
 * registra o contato, aquele motivo não volta; um motivo novo ou o retorno marcado colocam a loja na fila outra vez.
 */
const dbm = require('../db');
const staff = require('./staff');
const billing = require('./billing');
const { DomainError } = require('./loyalty');

const db = () => dbm.get();
const STAGES = { novo: 'Novo', conversa: 'Em conversa', interessado: 'Interessado', perdido: 'Sem interesse' };
const CHANNELS = { whatsapp: 'WhatsApp', ligacao: 'Ligação', email: 'E-mail', nota: 'Anotação' };
const TABS = ['hoje', 'agendados', 'todos', 'perdidos'];
const NOTE_MAX = 1000;
const DAY = 86400000;
/** Dia no horário de Brasília (AAAA-MM-DD). */
const dayOf = (d = new Date()) => new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);

/** Por que falar com esta loja agora. null = nada a fazer. Menor `order` = mais urgente. */
function reasonOf(c, now = new Date()) {
  const b = c.billing, until = b.until && dayOf(b.until);
  const age = now - billing.sqlDate(c.created_at);
  const seen = c.last_login_at ? now - billing.sqlDate(c.last_login_at) : age;
  if (b.state === 'expired' && b.plan) return { key: `plano_vencido:${until}`, order: 1, label: 'Plano vencido', text: 'vi que o seu plano venceu. Quer ajuda para renovar e voltar a usar o painel?' };
  if (b.state === 'trial' && b.daysLeft <= 1) return { key: `teste_fim:${until}`, order: 2, label: 'Teste grátis acabando', text: 'o seu teste grátis está acabando. O que achou até aqui? Posso ajudar você a escolher o plano?' };
  if (b.state === 'active' && b.daysLeft <= 5) return { key: `plano_fim:${until}`, order: 3, label: 'Plano vencendo', text: 'o seu plano está perto de vencer. Quer ajuda para renovar?' };
  if (b.state === 'expired') return { key: `teste_vencido:${until}`, order: 4, label: 'Teste acabou sem assinar', text: 'o seu teste grátis terminou. Ficou alguma dúvida? Posso ajudar você a continuar.' };
  if (c.customers === 0 && age > DAY) return { key: 'sem_clientes', order: 5, label: 'Ainda sem clientes', text: 'vi que a sua loja ainda não tem clientes cadastrados. Quer ajuda para colocar o cartão para funcionar?' };
  if (b.state === 'active' && seen > 7 * DAY) return { key: `parado:${String(c.last_login_at).slice(0, 10)}`, order: 6, label: 'Sem entrar há mais de 7 dias', text: 'faz alguns dias que você não entra no painel. Está tudo certo por aí? Posso ajudar em algo?' };
  if (!c.contacted_at) return { key: 'boas_vindas', order: 7, label: 'Cadastro novo', text: 'vi que você criou a sua conta. Quer ajuda para montar o seu cartão fidelidade?' };
  return null;
}
const message = (c, text) => `Oi${c.owner_name ? `, ${c.owner_name.split(' ')[0]}` : ''}! Aqui é da equipe ClubPay. Sobre a ${c.name}: ${text || 'como estão as coisas por aí? Posso ajudar em algo?'}`;

function withFollowup(rows) {
  const saved = new Map(db().prepare('SELECT * FROM followups').all().map((f) => [f.company_id, f]));
  const last = new Map(db().prepare('SELECT * FROM followup_notes WHERE id IN (SELECT MAX(id) FROM followup_notes GROUP BY company_id)').all().map((n) => [n.company_id, n]));
  const today = dayOf();
  return rows.map((c) => {
    const f = saved.get(c.id) || {};
    c.contacted_at = f.contacted_at || null;
    const reason = reasonOf(c);
    const lost = f.stage === 'perdido', due = !!f.next_on && f.next_on <= today;
    const fresh = reason && reason.key !== f.handled && !(reason.key === 'boas_vindas' && c.contacted_at) ? reason : null;
    return Object.assign(c, {
      stage: f.stage || 'novo', next_on: f.next_on || null, due, lost, reason, lastNote: last.get(c.id) || null,
      // Com retorno marcado para depois, só um motivo de prazo (plano ou teste) fura a data.
      inQueue: !lost && !c.blocked && (due || (!!fresh && (!f.next_on || fresh.order <= 3))),
      text: message(c, reason && reason.key !== f.handled ? reason.text : ''),
    });
  });
}

function list({ tab = 'hoje', q = '' } = {}) {
  const all = withFollowup(staff.companies({ q }));
  const sets = {
    hoje: all.filter((c) => c.inQueue).sort((a, b) => (b.due - a.due) || ((a.reason ? a.reason.order : 9) - (b.reason ? b.reason.order : 9)) || (b.id - a.id)),
    agendados: all.filter((c) => c.next_on && !c.due && !c.lost).sort((a, b) => (a.next_on < b.next_on ? -1 : 1)),
    todos: all, perdidos: all.filter((c) => c.lost),
  };
  return { rows: sets[tab], counts: Object.fromEntries(TABS.map((t) => [t, sets[t].length])) };
}

/** Situação e histórico de uma empresa, para a página dela. */
function forCompany(id) {
  const c = withFollowup(staff.companies({ id })).find((x) => x.id === Number(id));
  return { ...c, notes: db().prepare('SELECT * FROM followup_notes WHERE company_id = ? ORDER BY id DESC LIMIT 50').all(Number(id)) };
}

/** Registra o contato: anotação, fase e quando voltar a falar ('' = sem retorno marcado). */
function save(person, companyId, { channel, stage, body, next, date }) {
  const c = forCompany(staff.company(companyId).id);
  if (!STAGES[stage]) throw new DomainError('Escolha a fase do contato.');
  if (!CHANNELS[channel]) throw new DomainError('Escolha como foi o contato.');
  const text = String(body || '').replace(/\r\n/g, '\n').trim().slice(0, NOTE_MAX);
  if (channel === 'nota' && !text) throw new DomainError('Escreva a anotação.');
  let nextOn = null;
  if (stage !== 'perdido') {
    if (date) { // data preenchida vale mais que o prazo pronto
      const d = String(date);
      const t = new Date(`${d}T12:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== d) throw new DomainError('Escolha a data do retorno.');
      if (d < dayOf()) throw new DomainError('A data do retorno não pode ser no passado.');
      if (t - Date.now() > 366 * DAY) throw new DomainError('Escolha uma data dentro de 1 ano.');
      nextOn = d;
    } else if (['1', '3', '7', '15', '30'].includes(String(next))) nextOn = dayOf(new Date(Date.now() + Number(next) * DAY));
    else if (next) throw new DomainError('Escolha quando voltar a falar.');
  }
  // Anotação não é conversa com o cliente: o motivo continua valendo.
  const talked = channel !== 'nota' || stage === 'perdido';
  dbm.tx(db(), () => {
    db().prepare('INSERT INTO followup_notes (company_id, staff_id, staff_name, channel, stage, body, next_on) VALUES (?,?,?,?,?,?,?)').run(c.id, person.id, person.name, channel, stage, text, nextOn);
    db().prepare(`INSERT INTO followups (company_id, stage, next_on, handled, contacted_at) VALUES (@id, @stage, @next, @handled, CASE WHEN @talked = 1 THEN datetime('now') END)
      ON CONFLICT (company_id) DO UPDATE SET stage = excluded.stage, next_on = excluded.next_on,
        handled = COALESCE(excluded.handled, handled), contacted_at = COALESCE(excluded.contacted_at, contacted_at)`)
      .run({ id: c.id, stage, next: nextOn, handled: talked && c.reason ? c.reason.key : null, talked: talked ? 1 : 0 });
  });
  return { ...c, stage, next_on: nextOn };
}

module.exports = { STAGES, CHANNELS, TABS, NOTE_MAX, reasonOf, list, forCompany, save, dayOf };
