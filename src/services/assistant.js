'use strict';
/**
 * Assistente de IA do ClubPay: responde dúvidas no site e no painel do lojista.
 * Usa a API da Anthropic (ANTHROPIC_API_KEY). Não recebe dados de clientes, da loja nem do usuário: só a conversa.
 * A equipe liga, desliga e define o limite diário de perguntas em /adm/assistente.
 */
const Anthropic = require('@anthropic-ai/sdk');
const config = require('../config');
const dbm = require('../db');
const billing = require('./billing');
const settings = require('./settings');
const wallet = require('../wallet');
const { DomainError } = require('./loyalty');

const MODEL = 'claude-opus-5-6';
// US$ por milhão de tokens (tabela da Anthropic, dez/2026). Usado só na estimativa mostrada no adm.
const USD = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
const MAX_QUESTION = 600;
const MAX_TURNS = 12;

const db = () => dbm.get();
const today = () => new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10); // horário de Brasília

let client = null;
const getClient = () => client || (client = new Anthropic({ apiKey: config.anthropicKey, timeout: 45000, maxRetries: 1 }));
/** Só para testes. */
const setClient = (c) => { client = c; };

const configured = () => Boolean(config.anthropicKey);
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
- Relatórios /app/relatorios, Equipe /app/equipe (cada funcionário com seu acesso e permissões), Auditoria /app/auditoria, Minha conta /app/conta (nome da empresa e senha), Assinatura /app/assinatura, Carteiras digitais /app/integracoes, Suporte /app/suporte.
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

/** Conta a pergunta antes de chamar a IA. Falso quando o limite do dia acabou. */
function takeQuestion() {
  const day = today();
  db().prepare('INSERT OR IGNORE INTO assistant_usage (day) VALUES (?)').run(day);
  return db().prepare('UPDATE assistant_usage SET questions = questions + 1 WHERE day = ? AND questions < ?').run(day, settings.assistant().daily).changes === 1;
}

function addUsage(u) {
  if (!u) return;
  db().prepare('UPDATE assistant_usage SET input_tokens = input_tokens + ?, output_tokens = output_tokens + ?, cache_read = cache_read + ?, cache_write = cache_write + ? WHERE day = ?')
    .run(u.input_tokens || 0, u.output_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0, today());
}

/** Perguntas e custo estimado (US$) de hoje e dos últimos 30 dias. */
function usage() {
  const sum = (since) => {
    const r = db().prepare(`SELECT COALESCE(SUM(questions),0) questions, COALESCE(SUM(input_tokens),0) i, COALESCE(SUM(output_tokens),0) o,
      COALESCE(SUM(cache_read),0) cr, COALESCE(SUM(cache_write),0) cw FROM assistant_usage WHERE day >= ?`).get(since);
    return { questions: r.questions, usd: (r.i * USD.input + r.o * USD.output + r.cr * USD.cacheRead + r.cw * USD.cacheWrite) / 1e6 };
  };
  return { today: sum(today()), month: sum(new Date(Date.now() - 3 * 3600000 - 29 * 86400000).toISOString().slice(0, 10)) };
}

/**
 * Pergunta à IA e entrega o texto aos poucos em `onText`.
 * @returns {Promise<'ok'|'refused'>}
 */
async function ask(messages, { inPanel = false, signal, onText }) {
  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 4000, // teto de custo; as respostas são curtas
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: [
      { type: 'text', text: knowledge(), cache_control: { type: 'ephemeral' } },
      { type: 'text', text: inPanel ? 'A pessoa está no painel, com a conta aberta.' : 'A pessoa está no site público e pode ainda não ter conta.' },
    ],
    messages,
  }, { signal });
  for await (const e of stream) {
    if (e.type === 'content_block_delta' && e.delta.type === 'text_delta') onText(e.delta.text);
  }
  const final = await stream.finalMessage();
  addUsage(final.usage);
  return final.stop_reason === 'refusal' ? 'refused' : 'ok';
}

module.exports = { MODEL, MAX_QUESTION, configured, available, knowledge, cleanMessages, takeQuestion, usage, ask, setClient };
