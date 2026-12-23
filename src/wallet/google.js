'use strict';
/**
 * Integração Google Wallet (Loyalty).
 *  - LoyaltyClass por empresa, LoyaltyObject por cartão.
 *  - Link "Adicionar à Google Wallet": https://pay.google.com/gp/v/save/<JWT RS256>.
 *  - Atualização de saldo (PATCH) e mensagens (addMessage) via Google Wallet REST API.
 * Requer emissor aprovado no Google Pay & Wallet Console e conta de serviço: ver docs/WALLETS.md.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const config = require('../config');
const { unitOf, stampBar } = require('../services/loyalty');

const API = 'https://walletobjects.googleapis.com/walletobjects/v1';
const SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
let serviceAccount = null;
let tokenCache = { token: null, exp: 0 };

function missingSettings() {
  const g = config.google;
  const missing = [];
  if (!g.issuerId) missing.push('GOOGLE_WALLET_ISSUER_ID');
  if (!g.serviceAccountPath || !fs.existsSync(g.serviceAccountPath)) missing.push('GOOGLE_SERVICE_ACCOUNT_JSON_PATH');
  if (!config.baseUrl.startsWith('https://')) missing.push('BASE_URL com HTTPS');
  return missing;
}
const isConfigured = () => missingSettings().length === 0;

function sa() {
  if (!serviceAccount) {
    serviceAccount = JSON.parse(fs.readFileSync(config.google.serviceAccountPath, 'utf8'));
    if (!serviceAccount.client_email || !serviceAccount.private_key) throw new Error('JSON da conta de serviço inválido.');
  }
  return serviceAccount;
}

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function signJwt(payload, privateKey) {
  const head = b64url({ alg: 'RS256', typ: 'JWT' });
  const body = b64url(payload);
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${head}.${body}`), privateKey).toString('base64url');
  return `${head}.${body}.${sig}`;
}

const classId = (companyId, issuerId = config.google.issuerId) => `${issuerId}.clubpay_company_${companyId}`;
const objectId = (serial, issuerId = config.google.issuerId) => `${issuerId}.clubpay_card_${serial}`;
// `v` muda quando o programa é salvo: o Google guarda a imagem pela URL e só busca a logo nova se a URL mudar.
const logoUrl = (slug, baseUrl = config.baseUrl, version = '') => `${baseUrl}/marca/${encodeURIComponent(slug)}/logo.png${version ? `?v=${encodeURIComponent(String(version).replace(/\D/g, ''))}` : ''}`;

function buildClass(ctx, opts = {}) {
  const issuerId = opts.issuerId || config.google.issuerId;
  const baseUrl = opts.baseUrl || config.baseUrl;
  return {
    id: classId(ctx.card.company_id, issuerId),
    issuerName: ctx.card.company_name.slice(0, 40),
    programName: ctx.program.name,
    programLogo: { sourceUri: { uri: logoUrl(ctx.card.company_slug, baseUrl, ctx.program.updated_at) }, contentDescription: { defaultValue: { language: 'pt-BR', value: `Logotipo ${ctx.card.company_name}` } } },
    hexBackgroundColor: ctx.program.bg_color,
    reviewStatus: opts.reviewStatus || config.google.classReviewStatus,
    countryCode: 'BR',
    multipleDevicesAndHoldersAllowedStatus: 'ONE_USER_ALL_DEVICES',
    // Aviso por proximidade: o Google avisa quando o cliente entra no raio (definido pelo Google) e fica ali.
    // https://developers.google.com/wallet/reference/rest/v1/MerchantLocation
    ...(ctx.program.store_lat != null && ctx.program.store_lng != null
      ? { merchantLocations: [{ latitude: ctx.program.store_lat, longitude: ctx.program.store_lng }] } : {}),
  };
}

function buildObject(ctx, opts = {}) {
  const issuerId = opts.issuerId || config.google.issuerId;
  const baseUrl = opts.baseUrl || config.baseUrl;
  const { card, next, available, rewards = [] } = ctx;
  const unit = unitOf(ctx.program);
  const goal = next ? next.points_cost : (rewards[rewards.length - 1]?.points_cost || 0);
  const bar = stampBar(ctx.program, card.points_balance, goal);
  const text = [];
  if (bar) text.push({ id: 'stamps', header: 'Cartela', body: bar });
  if (card.status === 'suspended') text.push({ id: 'status', header: 'Status', body: 'Cartão suspenso' });
  text.push(next
    ? { id: 'next', header: 'Próxima recompensa', body: `${next.name} — faltam ${next.points_cost - card.points_balance} ${unit.many}` }
    : { id: 'next', header: 'Recompensas', body: available.length ? `${available.length} disponível(is) para resgate` : `Continue acumulando ${unit.many}` });
  if (card.last_message) text.push({ id: 'news', header: 'Novidades', body: card.last_message.slice(0, 500) });
  return {
    id: objectId(card.serial, issuerId),
    classId: classId(card.company_id, issuerId),
    state: card.status === 'canceled' ? 'INACTIVE' : 'ACTIVE',
    accountId: card.serial,
    accountName: card.customer_name,
    hexBackgroundColor: ctx.program.bg_color,
    loyaltyPoints: { label: unit.title, balance: { int: card.points_balance } },
    barcode: { type: 'QR_CODE', value: `CP:${card.serial}`, alternateText: card.serial },
    textModulesData: text,
    linksModuleData: { uris: [{ id: 'card', uri: `${baseUrl}/cartao/${card.public_token}`, description: 'Ver saldo e resgatar recompensas' }] },
  };
}

/** URL "Adicionar à Google Wallet" (JWT assinado com a chave da conta de serviço). */
function saveUrl(ctx, opts = {}) {
  const account = opts.serviceAccount || sa();
  const baseUrl = opts.baseUrl || config.baseUrl;
  const jwt = signJwt({
    iss: account.client_email,
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    origins: [new URL(baseUrl).origin],
    payload: { loyaltyClasses: [buildClass(ctx, opts)], loyaltyObjects: [buildObject(ctx, opts)] },
  }, account.private_key);
  return `https://pay.google.com/gp/v/save/${jwt}`;
}

async function accessToken() {
  if (tokenCache.token && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const account = sa();
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt({ iss: account.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }, account.private_key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`OAuth Google falhou: ${res.status} ${await res.text()}`);
  const json = await res.json();
  tokenCache = { token: json.access_token, exp: Date.now() + json.expires_in * 1000 };
  return tokenCache.token;
}

async function api(method, path, body) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404) return null; // o cliente ainda não salvou o cartão: nada a atualizar
  if (!res.ok) throw new Error(`Google Wallet ${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

/** Atualiza saldo/estado do objeto. Retorna false se o cliente ainda não salvou o cartão. */
async function updateObject(ctx) {
  if (!isConfigured()) return false;
  const obj = buildObject(ctx);
  const { id, classId: _c, ...patch } = obj;
  return Boolean(await api('PATCH', `/loyaltyObject/${encodeURIComponent(id)}`, patch));
}

async function updateClass(ctx) {
  if (!isConfigured()) return false;
  const cls = buildClass(ctx);
  // O Google exige UNDER_REVIEW em toda alteração, mesmo com a classe já aprovada; sem isso a mudança pode ser recusada.
  // https://developers.google.com/wallet/reference/rest/v1/loyaltyclass (reviewStatus)
  const { id, ...patch } = { ...cls, reviewStatus: 'UNDER_REVIEW' };
  if (!patch.merchantLocations) patch.merchantLocations = []; // remove um local salvo antes
  return Boolean(await api('PATCH', `/loyaltyClass/${encodeURIComponent(id)}`, patch));
}

/** Mensagem com notificação (o Google limita a quantidade de notificações por objeto). */
async function addMessage(ctx, header, body, { notify = true } = {}) {
  if (!isConfigured()) return false;
  const id = objectId(ctx.card.serial);
  const result = await api('POST', `/loyaltyObject/${encodeURIComponent(id)}/addMessage`, {
    message: {
      id: `msg_${Date.now()}`,
      header: header.slice(0, 100),
      body: body.slice(0, 500),
      messageType: notify ? 'TEXT_AND_NOTIFY' : 'TEXT',
    },
  });
  return Boolean(result);
}

module.exports = { isConfigured, missingSettings, buildClass, buildObject, saveUrl, signJwt, updateObject, updateClass, addMessage, classId, objectId };
