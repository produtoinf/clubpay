'use strict';
/**
 * Integração Apple Wallet (PassKit).
 *  - Gera o .pkpass (pass.json + imagens + manifest.json + signature PKCS#7 destacada).
 *  - Implementa o web service exigido pela Apple (registro de dispositivos e atualização de passes).
 *  - Envia push via APNs (HTTP/2, autenticação por certificado do Pass Type ID).
 * Requer credenciais reais da Apple: ver docs/WALLETS.md. Sem elas, isConfigured() retorna false.
 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const http2 = require('node:http2');
const express = require('express');
const forge = require('node-forge');
const config = require('../config');
const dbm = require('../db');
const sec = require('../security');
const { letterPng, rgbCss, zip } = require('./assets');
const { unitOf, stampBar } = require('../services/loyalty');

let signer = null; // { certPem, keyPem, forgeCert, forgeKey, wwdr }

function missingSettings() {
  const a = config.apple;
  const missing = [];
  if (!a.passTypeId) missing.push('APPLE_PASS_TYPE_ID');
  if (!a.teamId) missing.push('APPLE_TEAM_ID');
  if (!a.certP12Path || !fs.existsSync(a.certP12Path)) missing.push('APPLE_PASS_CERT_P12_PATH');
  if (!a.wwdrCertPath || !fs.existsSync(a.wwdrCertPath)) missing.push('APPLE_WWDR_CERT_PATH');
  if (!config.baseUrl.startsWith('https://')) missing.push('BASE_URL com HTTPS');
  return missing;
}
const isConfigured = () => missingSettings().length === 0;

function loadSigner() {
  if (signer) return signer;
  const a = config.apple;
  signer = loadSignerFrom(fs.readFileSync(a.certP12Path), a.certPassword, fs.readFileSync(a.wwdrCertPath));
  return signer;
}

/** Lê o .p12 do Pass Type ID e o certificado intermediário WWDR (PEM ou DER). */
function loadSignerFrom(p12Buffer, password, wwdrBuffer) {
  const p12Asn1 = forge.asn1.fromDer(forge.util.createBuffer(p12Buffer.toString('binary')));
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, password || '');
  const certBag = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag][0];
  const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag]
    || p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag];
  if (!certBag || !keyBags || !keyBags[0]) throw new Error('Certificado .p12 sem certificado ou chave privada.');
  const wwdrText = wwdrBuffer.toString('utf8');
  const wwdr = wwdrText.includes('BEGIN CERTIFICATE')
    ? forge.pki.certificateFromPem(wwdrText)
    : forge.pki.certificateFromAsn1(forge.asn1.fromDer(forge.util.createBuffer(wwdrBuffer.toString('binary'))));
  return {
    forgeCert: certBag.cert,
    forgeKey: keyBags[0].key,
    wwdr,
    certPem: forge.pki.certificateToPem(certBag.cert),
    keyPem: forge.pki.privateKeyToPem(keyBags[0].key),
  };
}

/** Assinatura PKCS#7 destacada do manifest.json (formato DER exigido pelo PassKit). */
function signManifest(manifestBuffer, s) {
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifestBuffer.toString('binary'));
  p7.addCertificate(s.forgeCert);
  p7.addCertificate(s.wwdr);
  p7.addSigner({
    key: s.forgeKey,
    certificate: s.forgeCert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() },
    ],
  });
  p7.sign({ detached: true });
  return Buffer.from(forge.asn1.toDer(p7.toAsn1()).getBytes(), 'binary');
}

/** Monta o pass.json a partir do contexto do cartão (ver loyalty.getCardContext*). */
function buildPassJson({ card, program, next, available, rewards = [] }, { passTypeId, teamId, baseUrl }) {
  const unit = unitOf(program);
  const goal = next ? next.points_cost : (rewards[rewards.length - 1]?.points_cost || 0);
  const bar = stampBar(program, card.points_balance, goal);
  const statusText = card.status === 'active' ? null : card.status === 'suspended' ? 'Cartão suspenso' : 'Cartão cancelado';
  const pass = {
    formatVersion: 1,
    passTypeIdentifier: passTypeId,
    teamIdentifier: teamId,
    serialNumber: card.serial,
    authenticationToken: card.auth_token,
    webServiceURL: `${baseUrl}/wallet/apple`,
    organizationName: card.company_name,
    description: `Cartão de fidelidade ${program.name}`,
    logoText: program.name,
    foregroundColor: rgbCss(program.fg_color),
    backgroundColor: rgbCss(program.bg_color),
    labelColor: rgbCss(program.label_color),
    sharingProhibited: true,
    barcodes: [{
      format: 'PKBarcodeFormatQR',
      message: `CP:${card.serial}`,
      messageEncoding: 'iso-8859-1',
      altText: card.serial,
    }],
    storeCard: {
      headerFields: [{ key: 'points', label: unit.upper, value: card.points_balance, changeMessage: `Seu saldo agora é %@ ${unit.many}` }],
      primaryFields: [{ key: 'member', label: 'MEMBRO', value: card.customer_name }],
      secondaryFields: [
        next
          ? { key: 'next', label: 'PRÓXIMA RECOMPENSA', value: `${next.name} · faltam ${next.points_cost - card.points_balance}`, changeMessage: '%@' }
          : { key: 'next', label: 'RECOMPENSAS', value: available.length ? `${available.length} disponível(is)` : '—', changeMessage: 'Recompensas: %@' },
      ],
      auxiliaryFields: [
        ...(bar ? [{ key: 'stamps', label: 'CARTELA', value: bar }] : []),
        ...(statusText ? [{ key: 'status', label: 'STATUS', value: statusText, changeMessage: '%@' }] : []),
      ],
      backFields: [
        { key: 'news', label: 'Novidades', value: card.last_message || 'Sem novidades no momento.', changeMessage: '%@' },
        { key: 'available', label: 'Recompensas disponíveis', value: available.map((r) => `• ${r.name} (${r.points_cost} ${unit.short})`).join('\n') || `Continue acumulando ${unit.many}.` },
        { key: 'link', label: 'Seu cartão online', value: `${baseUrl}/cartao/${card.public_token}`, attributedValue: `<a href="${baseUrl}/cartao/${card.public_token}">Ver saldo e resgatar</a>` },
        { key: 'terms', label: 'Regras do programa', value: program.terms || '—' },
        { key: 'serial', label: 'Número do cartão', value: card.serial },
      ],
    },
  };
  // Aviso por proximidade: o iPhone mostra o cartão na tela bloqueada quando o cliente chega perto da loja.
  // O raio é decidido pelo iOS (maxDistance só pode diminuí-lo, por isso não é usado).
  if (program.store_lat != null && program.store_lng != null && card.status === 'active') {
    pass.locations = [{ latitude: program.store_lat, longitude: program.store_lng, relevantText: (program.store_msg || '').slice(0, 80) || undefined }];
  }
  if (card.status === 'canceled') pass.voided = true;
  return pass;
}

/** Gera o arquivo .pkpass assinado. `s` permite injetar um assinante (testes). */
function buildPkpass(ctx, s = loadSigner(), opts = {}) {
  const passJson = buildPassJson(ctx, {
    passTypeId: opts.passTypeId || config.apple.passTypeId,
    teamId: opts.teamId || config.apple.teamId,
    baseUrl: opts.baseUrl || config.baseUrl,
  });
  const icon = ctx.program.logo_png || letterPng(58, ctx.card.company_name, ctx.program.fg_color, ctx.program.bg_color);
  const files = [
    { name: 'pass.json', data: Buffer.from(JSON.stringify(passJson), 'utf8') },
    { name: 'icon.png', data: icon },
    { name: 'icon@2x.png', data: icon },
  ];
  if (ctx.program.logo_png) {
    files.push({ name: 'logo.png', data: ctx.program.logo_png }, { name: 'logo@2x.png', data: ctx.program.logo_png });
  }
  const manifest = {};
  for (const f of files) manifest[f.name] = crypto.createHash('sha1').update(f.data).digest('hex');
  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  files.push({ name: 'manifest.json', data: manifestBuf });
  files.push({ name: 'signature', data: signManifest(manifestBuf, s) });
  return zip(files);
}

// ---------------- APNs ----------------
/** Envia push vazio para todos os dispositivos que registraram o passe. Retorna nº de pushes aceitos. */
async function pushUpdate(serial) {
  if (!isConfigured()) return 0;
  const db = dbm.get();
  const regs = db.prepare('SELECT DISTINCT push_token FROM apple_registrations WHERE serial = ? AND pass_type_id = ?').all(serial, config.apple.passTypeId);
  return pushTokens(regs.map((r) => r.push_token));
}

async function pushTokens(tokens) {
  if (!tokens.length || !isConfigured()) return 0;
  const s = loadSigner();
  const client = http2.connect(config.apple.apnsHost, { key: s.keyPem, cert: s.certPem });
  client.on('error', (e) => console.error('[apple] APNs:', e.message));
  let ok = 0;
  try {
    await Promise.all(tokens.map((token) => new Promise((resolve) => {
      const req = client.request({
        ':method': 'POST',
        ':path': `/3/device/${encodeURIComponent(token)}`,
        'apns-topic': config.apple.passTypeId,
        'content-type': 'application/json',
      });
      let status = 0;
      req.on('response', (h) => { status = h[':status']; });
      req.on('data', () => {});
      req.on('end', () => {
        if (status === 200) ok++;
        else if (status === 410) dbm.get().prepare('DELETE FROM apple_registrations WHERE push_token = ?').run(token);
        else console.warn(`[apple] APNs status ${status}`);
        resolve();
      });
      req.on('error', (e) => { console.error('[apple] APNs request:', e.message); resolve(); });
      req.setTimeout(10000, () => { req.close(); resolve(); });
      req.end('{}');
    })));
  } finally {
    client.close();
  }
  return ok;
}

// ---------------- Web service PassKit ----------------
function router(loyalty) {
  const r = express.Router();
  // Limites por endereço: um iPhone faz poucas chamadas; isso barra varreduras de números de série e o envio em massa de logs.
  r.use(sec.rateLimit({ windowMs: 60 * 1000, max: 120, message: 'Muitas requisições.' }));
  r.use('/v1/log', sec.rateLimit({ windowMs: 60 * 60 * 1000, max: 30, message: 'Muitas requisições.' }));
  r.use(express.json({ limit: '64kb' }));

  function authorize(req, res) {
    if (!isConfigured()) { res.sendStatus(404); return null; }
    if (req.params.passTypeId !== config.apple.passTypeId) { res.sendStatus(404); return null; }
    const ctx = loyalty.getCardContextBySerial(req.params.serial);
    const header = req.get('authorization') || '';
    const token = header.startsWith('ApplePass ') ? header.slice(10) : '';
    if (!ctx || !token || !sec.safeEqual(token, ctx.card.auth_token)) { res.sendStatus(401); return null; }
    return ctx;
  }

  // Registro de dispositivo
  r.post('/v1/devices/:deviceId/registrations/:passTypeId/:serial', (req, res) => {
    const ctx = authorize(req, res); if (!ctx) return;
    const pushToken = req.body && typeof req.body.pushToken === 'string' ? req.body.pushToken.slice(0, 200) : '';
    if (!pushToken) return res.sendStatus(400);
    const db = dbm.get();
    const exists = db.prepare('SELECT 1 FROM apple_registrations WHERE device_library_id=? AND pass_type_id=? AND serial=?')
      .get(req.params.deviceId, req.params.passTypeId, req.params.serial);
    db.prepare(`INSERT INTO apple_registrations (device_library_id, pass_type_id, serial, push_token) VALUES (?,?,?,?)
      ON CONFLICT(device_library_id, pass_type_id, serial) DO UPDATE SET push_token = excluded.push_token`)
      .run(req.params.deviceId.slice(0, 200), req.params.passTypeId, req.params.serial, pushToken);
    res.sendStatus(exists ? 200 : 201);
  });

  // Lista de passes atualizados para um dispositivo
  r.get('/v1/devices/:deviceId/registrations/:passTypeId', (req, res) => {
    if (!isConfigured() || req.params.passTypeId !== config.apple.passTypeId) return res.sendStatus(404);
    const since = Number(req.query.passesUpdatedSince) || 0;
    const rows = dbm.get().prepare(`SELECT c.serial, c.updated_at FROM apple_registrations a JOIN cards c ON c.serial = a.serial
      WHERE a.device_library_id = ? AND a.pass_type_id = ? AND c.updated_at > ?`).all(req.params.deviceId, req.params.passTypeId, since);
    if (!rows.length) return res.sendStatus(204);
    res.json({ serialNumbers: rows.map((x) => x.serial), lastUpdated: String(Math.max(...rows.map((x) => x.updated_at))) });
  });

  // Remoção de registro
  r.delete('/v1/devices/:deviceId/registrations/:passTypeId/:serial', (req, res) => {
    const ctx = authorize(req, res); if (!ctx) return;
    dbm.get().prepare('DELETE FROM apple_registrations WHERE device_library_id=? AND pass_type_id=? AND serial=?')
      .run(req.params.deviceId, req.params.passTypeId, req.params.serial);
    res.sendStatus(200);
  });

  // Download do passe atualizado
  r.get('/v1/passes/:passTypeId/:serial', (req, res) => {
    const ctx = authorize(req, res); if (!ctx) return;
    const lastModified = new Date(ctx.card.updated_at * 1000);
    const ims = req.get('if-modified-since');
    if (ims && Math.floor(new Date(ims).getTime() / 1000) >= ctx.card.updated_at) return res.sendStatus(304);
    res.set({ 'Content-Type': 'application/vnd.apple.pkpass', 'Last-Modified': lastModified.toUTCString() });
    res.send(buildPkpass(ctx));
  });

  // Logs de erro enviados pelo iPhone
  r.post('/v1/log', (req, res) => {
    const logs = (req.body && Array.isArray(req.body.logs)) ? req.body.logs.slice(0, 20) : [];
    for (const l of logs) console.warn('[apple] log do dispositivo:', String(l).slice(0, 500));
    res.sendStatus(200);
  });

  return r;
}

module.exports = { isConfigured, missingSettings, buildPassJson, buildPkpass, loadSignerFrom, signManifest, pushUpdate, pushTokens, router };
