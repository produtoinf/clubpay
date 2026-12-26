'use strict';
/**
 * Assistente de IA do ClubPay: responde dúvidas no site e no painel do lojista.
 * Usa o Workers AI da Cloudflare, que dá 10.000 "neurons" grátis por dia (zera à meia-noite UTC).
 * No plano gratuito da Cloudflare, passar disso dá erro; no pago, cobraria. Por isso paramos sozinhos antes (FREE_STOP).
 * Não recebe dados de clientes, da loja nem do usuário: só a conversa.
 * A equipe liga, desliga e define o limite diário de perguntas em /adm/assistente.
 */
const config = require('../config');
const dbm = require('../db');
const billing = require('./billing');
const settings = require('./settings');
const wallet = require('../wallet');
const { DomainError } = require('./loyalty');

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const NEURONS = { input: 9091 / 1e6, output: 27273 / 1e6 }; // por token (tabela da Cloudflare, dez/2026)
const FREE_DAY = 10000;
const FREE_STOP = 9000;
const MAX_QUESTION = 600;
const MAX_TURNS = 12;

const db = () => dbm.get();
const today = () => new Date().toISOString().slice(0, 10); // UTC, como a cota da Cloudflare

const configured = () => Boolean(config.cloudflareAi.accountId && config.cloudflareAi.token);
const available = () => configured() && settings.assistant().on;

const money = (cents) => `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;

function knowledge() {
  const w = wallet.status(), notice = settings.appleNotice();
  const apple = w.apple.configured ? 'Apple Wallet: disponível.'
    : `Apple Wallet: ainda NÃO está disponível.${notice.on ? ` Prazo informado pela equipe: ${settings.appleNoticeText(notice.days)}.` : ' Não há data para informar.'} Enquanto isso, quem usa iPhone usa o cartão pelo link, no navegador.`;
  const google = w.google.configured ? 'Google Wallet: disponível para Android.' : 'Google Wallet: ainda NÃO está disponível; o cliente usa o cartão pelo link, no navegador.';
  const plans = Object.values(billing.PLANS).map((p) => `- ${p.name}: ${money(p.monthly)} por mês ou ${money(p.yearly)} por ano. ${billing.planFeatures(p).join('; ')}.`).join('\n');
  return `Você é o assistente do ClubPay, um sistema de cartão fidelidade digital para comércios. Você conversa com donos de negócio, quase sempre sem conhecimento técnico.

# Como responder
- Responda no idioma da pergunta. Em português, use linguagem simples do Brasil, trate por "você" e chame quem compra na loja de "seu cliente".
- Vá direto à resposta. Normalmente 1 a 4 frases; se for um passo a passo, use linhas numeradas curtas.
- Escreva texto puro, sem markdown, sem asteriscos e sem títulos. Para indicar uma tela, escreva o endereço, por exemplo /app/qrcode. Ele vira um link.
- Você também pode dar ideias de fidelização ligadas ao negócio da pessoa: qual prêmio oferecer, quantos selos pedir, o que escrever numa campanha.
- Use só os fatos abaixo para falar do ClubPay. Se a resposta não estiver aqui, diga que não sabe e indique o suporte: quem já tem conta abre um chamado em /app/suporte. Nunca invente recurso, preço, prazo, desconto ou resultado de vendas.
- Você não vê a conta de ninguém e não faz alterações: explique onde a pessoa faz. Problema de pagamento, cobrança ou acesso vai para o suporte.
- Não peça senha, documento, dados de pagamento nem dados de clientes. Se alguém enviar, diga para não compartilhar isso aqui.
- Se o assunto não tiver a ver com o ClubPay, fidelização ou com o negócio da pessoa, diga em uma frase que só ajuda com isso.

# O que é
Troca o cartão de papel por um cartão no celular do cliente, sem baixar aplicativo. Serve para qualquer comércio: cafeteria, barbearia, restaurante, pet shop, academia, loja e outros.

# Como funciona
1. O lojista cria a conta em /cadastro. Para só experimentar o visual do cartão, sem conta: /crie-seu-cartao.
2. Em Programa (/app/programa) escolhe selos ou pontos, cores, foto e regras. Em Recompensas (/app/recompensas) cadastra os prêmios e quanto custa cada um.
3. Em QR Code (/app/qrcode) imprime o cartaz para o caixa (folha A4, 4 por folha ou 9 por folha) ou baixa só o QR.
4. O cliente lê o QR com a câmera, faz um cadastro rápido e recebe o cartão. Nada para instalar.
5. A cada compra, o lojista abre o Caixa (/app/caixa), lê o QR do cartão do cliente com a câmera e registra a compra. Os selos ou pontos entram na hora.
6. Quando o cliente junta o necessário, resgata o prêmio com um código único, confirmado no Caixa.

# Telas do painel
- Visão geral /app: resumo e primeiros passos.
- Clientes /app/clientes: lista, busca, cadastro manual e histórico de cada um.
- Campanhas /app/campanhas: mensagem com texto do lojista. Chega na tela de quem tocou em "Ativar mensagens" no cartão; quem não ativou lê a mensagem ao abrir o cartão. No iPhone, o cliente precisa antes adicionar o cartão à Tela de Início pelo Safari.
- Aviso perto da loja /app/programa: usa o endereço da loja para o cartão da carteira digital avisar quem passa por perto. Depende da carteira digital, da localização e das notificações do celular do cliente; não é garantido.
- Relatórios /app/relatorios, Equipe /app/equipe (cada funcionário com seu acesso e permissões), Auditoria /app/auditoria, Minha conta /app/conta (nome da empresa e senha), Assinatura /app/assinatura, Carteiras digitais /app/integracoes, Suporte /app/suporte (a resposta da equipe aparece no sino no topo do painel e por e-mail; nessa página dá para ativar a notificação no aparelho).
- Não existe lista automática de clientes sumidos nem envio por WhatsApp ou SMS.

# Carteiras digitais
${apple}
${google}

# Preços
Teste grátis de ${billing.TRIAL_DAYS} dias para contas novas.
${plans}
Todos os planos têm: programa de pontos ou selos, caixa com leitura de QR Code, recompensas com código único, relatórios e registro de auditoria.
O pagamento é feito em /app/assinatura, pela InfinitePay, com Pix ou cartão de crédito. A renovação não é automática: o ClubPay avisa por e-mail perto do vencimento e o lojista paga de novo. Com o plano vencido, o painel fica limitado a Assinatura, Suporte e Minha conta até renovar.`;
}

/** Valida o que veio do navegador: conversa alternada, começando e terminando na pessoa. */
function cleanMessages(input) {
  if (!Array.isArray(input) || !input.length) throw new DomainError('Escreva a sua pergunta.');
  const list = input.slice(-MAX_TURNS).map((m) => {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string' || !m.content.trim()) throw new DomainError('Conversa inválida. Recarregue a página.');
    return { role: m.role, content: m.content.trim().slice(0, m.role === 'user' ? MAX_QUESTION : 4000) };
  });
  while (list.length && list[0].role !== 'user') list.shift();
  if (!list.length || list[list.length - 1].role !== 'user') throw new DomainError('Escreva a sua pergunta.');
  return list;
}

/** Conta a pergunta antes de chamar a IA. Falso quando o limite do dia ou a cota grátis acabou. */
function takeQuestion() {
  const day = today();
  db().prepare('INSERT OR IGNORE INTO assistant_usage (day) VALUES (?)').run(day);
  return db().prepare('UPDATE assistant_usage SET questions = questions + 1 WHERE day = ? AND questions < ? AND neurons < ?').run(day, settings.assistant().daily, FREE_STOP).changes === 1;
}

/** Perguntas de hoje e dos últimos 30 dias, e quanto da cota grátis de hoje já foi (0 a 100). */
function usage() {
  const t = db().prepare('SELECT questions, neurons FROM assistant_usage WHERE day = ?').get(today()) || { questions: 0, neurons: 0 };
  const month = db().prepare('SELECT COALESCE(SUM(questions), 0) n FROM assistant_usage WHERE day >= ?').get(new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10)).n;
  return { today: t.questions, month, percent: Math.min(100, Math.round((t.neurons / FREE_DAY) * 100)) };
}

/** Eventos JSON de uma resposta em streaming (SSE). */
async function* events(body) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const chunk of body) {
    buf += dec.decode(chunk, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const line of lines) {
      const data = line.startsWith('data:') ? line.slice(5).trim() : '';
      if (data && data !== '[DONE]') yield JSON.parse(data);
    }
  }
}

/**
 * Pergunta à IA e entrega o texto aos poucos em `onText`.
 * @returns {Promise<'ok'|'ocupado'|'erro'>}
 */
async function ask(messages, { inPanel = false, signal, onText }) {
  const system = `${knowledge()}\n\n# Agora\n${inPanel ? 'A pessoa está no painel, com a conta aberta.' : 'A pessoa está no site público e pode ainda não ter conta.'}\nIMPORTANT: write the whole answer in the language of the person's last message (English question, English answer; pregunta en español, respuesta en español; pergunta em português, resposta em português).`;
  const all = [{ role: 'system', content: system }, ...messages];
  const { accountId, token } = config.cloudflareAi;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/v1/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages: all, stream: true, stream_options: { include_usage: true }, max_completion_tokens: 800, temperature: 0.3, chat_template_kwargs: { enable_thinking: false } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (!res.ok) {
    console.error('[ClubPay] assistente: Cloudflare respondeu', res.status, (await res.text()).slice(0, 300));
    return res.status === 429 ? 'ocupado' : 'erro';
  }
  let text = '', used = null;
  try {
    for await (const e of events(res.body)) {
      if (e.usage) used = e.usage;
      const t = e.choices && e.choices[0] && e.choices[0].delta && e.choices[0].delta.content;
      if (t) { text += t; onText(t); }
    }
  } finally {
    // Sem o total (janela fechada no meio, por exemplo), estima com folga: 1 token a cada 3 letras.
    const input = (used && used.prompt_tokens) || JSON.stringify(all).length / 3;
    const output = (used && used.completion_tokens) || text.length / 3;
    db().prepare('UPDATE assistant_usage SET neurons = neurons + ? WHERE day = ?').run(input * NEURONS.input + output * NEURONS.output, today());
  }
  return text.trim() ? 'ok' : 'erro';
}

module.exports = { MAX_QUESTION, configured, available, knowledge, cleanMessages, takeQuestion, usage, ask };
