'use strict';
/** Mensagens prontas do follow-up. As de fábrica cobrem cada motivo; a equipe edita o texto delas e cria as próprias. */
const crypto = require('node:crypto');
const settings = require('./settings');
const { DomainError } = require('./loyalty');

const OI = 'Oi, {nome}! Aqui é da equipe ClubPay.';
const DEFAULTS = [
  { id: 'boas_vindas', title: 'Boas-vindas', text: `${OI} Vi que você criou a conta da {loja}. Quer ajuda para montar o seu cartão fidelidade?` },
  { id: 'sem_clientes', title: 'Ainda sem clientes', text: `${OI} Vi que a {loja} ainda não tem clientes cadastrados. Quer ajuda para colocar o cartão para funcionar?` },
  { id: 'teste_fim', title: 'Teste grátis acabando', text: `${OI} O teste grátis da {loja} está acabando. O que achou até aqui? Posso ajudar você a escolher o plano?` },
  { id: 'teste_vencido', title: 'Teste acabou sem assinar', text: `${OI} O teste grátis da {loja} terminou. Ficou alguma dúvida? Posso ajudar você a continuar.` },
  { id: 'plano_fim', title: 'Plano vencendo', text: `${OI} O plano da {loja} está perto de vencer. Quer ajuda para renovar?` },
  { id: 'plano_vencido', title: 'Plano vencido', text: `${OI} Vi que o plano da {loja} venceu. Quer ajuda para renovar e voltar a usar o painel?` },
  { id: 'parado', title: 'Sem entrar há alguns dias', text: `${OI} Faz alguns dias que você não entra no painel da {loja}. Está tudo certo por aí? Posso ajudar em algo?` },
  { id: 'geral', title: 'Conversa geral', text: `${OI} Como estão as coisas na {loja}? Posso ajudar em algo?` },
];
const MAX_OWN = 30, TITLE_MAX = 60, TEXT_MAX = 1000;

const saved = () => { const v = settings.read('followup_messages'); return { edited: v.edited || {}, own: v.own || [] }; };
const isDefault = (id) => DEFAULTS.some((m) => m.id === id);

function list() {
  const s = saved();
  return [...DEFAULTS.map((m) => ({ ...m, text: s.edited[m.id] || m.text, edited: !!s.edited[m.id], own: false })), ...s.own.map((m) => ({ ...m, own: true }))];
}
function clean(title, text) {
  const t = String(title || '').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX), b = String(text || '').replace(/\r\n/g, '\n').trim().slice(0, TEXT_MAX);
  if (t.length < 2) throw new DomainError('Dê um nome para a mensagem.');
  if (b.length < 5) throw new DomainError('Escreva o texto da mensagem.');
  return { title: t, text: b };
}
/** id vazio cria; id de fábrica muda só o texto. */
function save(id, { title, text }) {
  const s = saved();
  if (isDefault(id)) s.edited[id] = clean('ok', text).text;
  else if (id) {
    const m = s.own.find((x) => x.id === id);
    if (!m) throw new DomainError('Mensagem não encontrada.', 404);
    Object.assign(m, clean(title, text));
  } else {
    if (s.own.length >= MAX_OWN) throw new DomainError(`O limite é de ${MAX_OWN} mensagens próprias. Apague uma para criar outra.`);
    s.own.push({ id: `m${crypto.randomBytes(6).toString('hex')}`, ...clean(title, text) });
  }
  settings.write('followup_messages', s);
}
/** Mensagem própria é apagada; de fábrica volta ao texto original. */
function remove(id) {
  const s = saved();
  delete s.edited[isDefault(id) ? id : ''];
  s.own = s.own.filter((m) => m.id !== id);
  settings.write('followup_messages', s);
}
/** Troca {nome} e {loja}. A troca é feita de uma vez, para o nome da loja nunca ser lido como modelo. */
const fill = (text, { nome, loja }) => text.replace(/,? ?\{nome\}|\{loja\}/g, (k) => (k === '{loja}' ? loja : nome ? k.replace('{nome}', () => nome) : ''));

module.exports = { list, save, remove, fill, TITLE_MAX, TEXT_MAX };
