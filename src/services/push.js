'use strict';
/**
 * Notificações próprias do ClubPay (Web Push): chegam com a logo, o título e o texto que o comerciante escreveu.
 * A notificação da Google Wallet não permite isso: o texto dela é definido pelo Google.
 *  - Identificação do servidor: VAPID (RFC 8292). A chave é criada no primeiro uso e fica no banco.
 *  - Conteúdo cifrado para o aparelho do cliente: RFC 8291 (aes128gcm).
 */
const crypto = require('node:crypto');
const config = require('../config');
const dbm = require('../db');

const db = () => dbm.get();
const MAX_PER_CARD = 5;
const TTL_SECONDS = 24 * 60 * 60;
// O endereço vem do navegador do cliente: só aceitamos os serviços de push conhecidos, para o servidor nunca chamar outro lugar.
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

const b64 = (b) => Buffer.from(b).toString('base64url');
const unb64 = (s) => Buffer.from(String(s || ''), 'base64url');
const hmac = (key, ...parts) => crypto.createHmac('sha256', key).update(Buffer.concat(parts)).digest();
const ONE = Buffer.from([1]);

function validEndpoint(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === 'https:' && !u.port && !u.username && !u.password && u.href.length <= 1000 && HOSTS.some((h) => h.test(u.hostname));
  } catch { return false; }
}

// ---------- Chave do servidor ----------
function keys() {
  let row = db().prepare(`SELECT value FROM app_secrets WHERE name = 'vapid'`).get();
  if (!row) {
    const jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    db().prepare(`INSERT OR IGNORE INTO app_secrets (name, value) VALUES ('vapid', ?)`).run(JSON.stringify(jwk));
    row = db().prepare(`SELECT value FROM app_secrets WHERE name = 'vapid'`).get();
  }
  const jwk = JSON.parse(row.value);
  return { privateKey: crypto.createPrivateKey({ key: jwk, format: 'jwk' }), publicKey: b64(Buffer.concat([Buffer.from([4]), unb64(jwk.x), unb64(jwk.y)])) };
}
const publicKey = () => keys().publicKey;

function vapidHeader(endpoint) {
  const k = keys();
  const sub = config.baseUrl.startsWith('https://') ? config.baseUrl : 'https://sejaclubpay.com.br';
  const body = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub }].map((o) => b64(JSON.stringify(o))).join('.');
  const sig = crypto.sign('sha256', Buffer.from(body), { key: k.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${body}.${b64(sig)}, k=${k.publicKey}`;
}

// ---------- Cifra (RFC 8291). `fixed` só é usado no teste com o exemplo oficial. ----------
function encrypt(plaintext, p256dh, auth, fixed = {}) {
  const ua = unb64(p256dh), secret = unb64(auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.privateKey) ecdh.setPrivateKey(fixed.privateKey); else ecdh.generateKeys();
  const as = ecdh.getPublicKey(), salt = fixed.salt || crypto.randomBytes(16);
  const ikm = hmac(hmac(secret, ecdh.computeSecret(ua)), Buffer.from('WebPush: info\0'), ua, as, ONE);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0'), ONE).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0'), ONE).subarray(0, 12);
  const gcm = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const data = Buffer.concat([gcm.update(Buffer.concat([Buffer.from(plaintext), Buffer.from([2])])), gcm.final(), gcm.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([as.length]), as, data]);
}

// ---------- Aparelhos ----------
/** Confere os dados que o navegador mandou. Retorna null se não servem. */
function cleanDevice({ endpoint, p256dh, auth }) {
  if (!validEndpoint(endpoint) || unb64(auth).length !== 16) return null;
  const pub = unb64(p256dh);
  // A conta com uma chave fora da curva falharia no envio: confere já na entrada.
  try { crypto.ECDH.convertKey(pub, 'prime256v1', undefined, undefined, 'uncompressed'); } catch { return null; }
  if (pub.length !== 65) return null;
  return { endpoint: new URL(endpoint).href, p256dh: b64(pub), auth: b64(unb64(auth)) };
}

/** Guarda o aparelho do cliente para o cartão dele. Retorna false se os dados não servem. */
function subscribe(cardId, body) {
  const d = cleanDevice(body);
  if (!d) return false;
  db().prepare(`INSERT INTO push_subscriptions (card_id, endpoint, p256dh, auth) VALUES (?,?,?,?)
    ON CONFLICT (card_id, endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`).run(cardId, d.endpoint, d.p256dh, d.auth);
  db().prepare(`DELETE FROM push_subscriptions WHERE card_id = ? AND id NOT IN (SELECT id FROM push_subscriptions WHERE card_id = ? ORDER BY id DESC LIMIT ?)`).run(cardId, cardId, MAX_PER_CARD);
  return true;
}
const unsubscribeCard = (cardId) => db().prepare('DELETE FROM push_subscriptions WHERE card_id = ?').run(cardId);

/** Clientes da loja que ativaram as mensagens em algum aparelho e continuam autorizando. */
const countCards = (companyId) => db().prepare(`SELECT COUNT(DISTINCT s.card_id) AS n FROM push_subscriptions s JOIN cards k ON k.id = s.card_id
  JOIN customers c ON c.id = k.customer_id WHERE k.company_id = ? AND k.status = 'active' AND c.marketing_consent = 1`).get(companyId).n;

async function sendOne(sub, payload, table) {
  const urgent = table === 'support_devices'; // chamado: entrega na hora, mesmo com o celular em repouso
  const res = await fetch(sub.endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { authorization: vapidHeader(sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(TTL_SECONDS), urgency: urgent ? 'high' : 'normal' },
    body: encrypt(payload, sub.p256dh, sub.auth),
  });
  if (res.status === 404 || res.status === 410) { // o cliente desinstalou ou bloqueou: esquece o aparelho
    db().prepare(`DELETE FROM ${table} WHERE id = ?`).run(sub.id);
    return false;
  }
  if (!res.ok) throw new Error(`push ${new URL(sub.endpoint).hostname}: ${res.status}`);
  return true;
}

async function sendAll(subs, message, table) {
  if (!subs.length) return 0;
  const payload = JSON.stringify(message);
  const results = await Promise.allSettled(subs.map((s) => sendOne(s, payload, table)));
  for (const r of results) if (r.status === 'rejected') console.error('[push]', r.reason.message);
  return results.filter((r) => r.status === 'fulfilled' && r.value).length;
}

/** Envia para todos os aparelhos do cartão. Retorna quantos aceitaram. */
const sendToCard = (cardId, message) => sendAll(db().prepare('SELECT * FROM push_subscriptions WHERE card_id = ?').all(cardId), message, 'push_subscriptions');

// ---------- Avisos de chamados: aparelhos da equipe ('adm') e das pessoas do comércio ('app') ----------
/** Guarda o aparelho. Se outra pessoa da mesma área usava este navegador, o aparelho passa a ser da pessoa de agora. */
function addDevice(area, personId, body) {
  const d = cleanDevice(body);
  if (!d) return false;
  db().prepare(`INSERT INTO support_devices (area, person_id, endpoint, p256dh, auth) VALUES (?,?,?,?,?)
    ON CONFLICT (area, endpoint) DO UPDATE SET person_id = excluded.person_id, p256dh = excluded.p256dh, auth = excluded.auth`).run(area, personId, d.endpoint, d.p256dh, d.auth);
  db().prepare(`DELETE FROM support_devices WHERE area = ? AND person_id = ? AND id NOT IN (SELECT id FROM support_devices WHERE area = ? AND person_id = ? ORDER BY id DESC LIMIT ?)`)
    .run(area, personId, area, personId, MAX_PER_CARD);
  return true;
}
const removeDevice = (area, personId, endpoint) => db().prepare('DELETE FROM support_devices WHERE area = ? AND person_id = ? AND endpoint = ?').run(area, personId, String(endpoint || ''));

/** Só quem ainda está em ADMIN_EMAILS recebe. */
const sendToStaff = (message) => sendAll(db().prepare(`SELECT d.*, u.email FROM support_devices d JOIN staff_users u ON u.id = d.person_id WHERE d.area = 'adm'`).all()
  .filter((d) => config.adminEmails.includes(d.email)), message, 'support_devices');
const sendToUser = (userId, message) => sendAll(db().prepare(`SELECT d.* FROM support_devices d JOIN users u ON u.id = d.person_id JOIN companies c ON c.id = u.company_id
  WHERE d.area = 'app' AND u.id = ? AND u.active = 1 AND c.status = 'active' AND c.blocked = 0`).all(userId), message, 'support_devices');

module.exports = { publicKey, encrypt, vapidHeader, validEndpoint, subscribe, unsubscribeCard, countCards, sendToCard, addDevice, removeDevice, sendToStaff, sendToUser };
