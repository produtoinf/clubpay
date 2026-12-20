'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const forge = require('node-forge');

/** Gera um certificado autoassinado em .p12 + um "WWDR" de teste. Apenas para testes locais. */
function makeTestP12(password = 'teste') {
  const mk = (cn) => {
    const keys = forge.pki.rsa.generateKeyPair(2048);
    const cert = forge.pki.createCertificate();
    cert.publicKey = keys.publicKey;
    cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
    cert.validity.notBefore = new Date(Date.now() - 86400000);
    cert.validity.notAfter = new Date(Date.now() + 86400000 * 365);
    const attrs = [{ name: 'commonName', value: cn }];
    cert.setSubject(attrs); cert.setIssuer(attrs);
    cert.sign(keys.privateKey, forge.md.sha256.create());
    return { keys, cert };
  };
  const leaf = mk('Pass Type ID: pass.test.clubpay');
  const wwdr = mk('Test WWDR');
  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(leaf.keys.privateKey, [leaf.cert], password, { algorithm: '3des' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubpay-test-'));
  const p12Path = path.join(dir, 'pass.p12');
  const wwdrPath = path.join(dir, 'wwdr.pem');
  fs.writeFileSync(p12Path, Buffer.from(forge.asn1.toDer(p12Asn1).getBytes(), 'binary'));
  fs.writeFileSync(wwdrPath, forge.pki.certificateToPem(wwdr.cert));
  return { dir, p12Path, wwdrPath, password, leafCertPem: forge.pki.certificateToPem(leaf.cert) };
}

/** Lê um ZIP "stored" (como os .pkpass gerados) e devolve { nome: Buffer }. */
function readStoredZip(buf) {
  const files = {};
  let off = 0;
  while (buf.readUInt32LE(off) === 0x04034b50) {
    const method = buf.readUInt16LE(off + 8);
    if (method !== 0) throw new Error('método de compressão inesperado');
    const size = buf.readUInt32LE(off + 18);
    const nameLen = buf.readUInt16LE(off + 26);
    const extraLen = buf.readUInt16LE(off + 28);
    const name = buf.toString('utf8', off + 30, off + 30 + nameLen);
    const start = off + 30 + nameLen + extraLen;
    files[name] = buf.subarray(start, start + size);
    off = start + size;
  }
  return files;
}

// ---------- Clientes HTTP logados (painel do comércio e área adm) ----------
const csrfOf = (body) => body.match(/name="_csrf" value="([^"]+)"/)[1];
const cookiesOf = (res) => res.headers.getSetCookie().map((c) => c.split(';')[0]);

function client(baseUrl, session) {
  const get = (path) => fetch(baseUrl + path, { redirect: 'manual', headers: { cookie: session } });
  const post = async (path, data, from = path) => {
    const csrf = csrfOf(await (await get(from)).text());
    return fetch(baseUrl + path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie: session }, body: new URLSearchParams({ _csrf: csrf, ...data }) });
  };
  return { get, post, session };
}

async function loginOwner(baseUrl, email, password = 'SenhaForte123') {
  const page = await fetch(`${baseUrl}/entrar`);
  const cookie = cookiesOf(page).join('; ');
  const r = await fetch(`${baseUrl}/entrar`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams({ _csrf: csrfOf(await page.text()), email, password }) });
  return Object.assign(client(baseUrl, [cookie, ...cookiesOf(r)].join('; ')), { status: r.status });
}

/** Primeiro acesso da equipe ClubPay: pede o link (e-mail interceptado), cria a senha e devolve o cliente logado em /adm. */
async function loginStaff(baseUrl, email = 'equipe@clubpay.test', password = 'SenhaDaEquipe2026') {
  const mailer = require('../src/services/mailer');
  const sent = [];
  const original = mailer.send;
  mailer.send = async (m) => { sent.push(m); return true; };
  try {
    const page = await fetch(`${baseUrl}/adm/acesso`);
    const cookie = cookiesOf(page).join('; ');
    const form = (data) => ({ method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie }, body: new URLSearchParams(data) });
    await fetch(`${baseUrl}/adm/acesso`, form({ _csrf: csrfOf(await page.text()), email }));
    const mail = sent.find((m) => m.to === email);
    if (!mail) throw new Error(`nenhum link enviado para ${email}`);
    const token = mail.text.match(/\/adm\/senha\/([\w-]+)/)[1];
    const setPage = await fetch(`${baseUrl}/adm/senha/${token}`, { headers: { cookie } });
    const r = await fetch(`${baseUrl}/adm/senha/${token}`, form({ _csrf: csrfOf(await setPage.text()), name: 'Equipe', password, confirm: password }));
    if (r.headers.get('location') !== '/adm') throw new Error(`primeiro acesso falhou (${r.status})`);
    return Object.assign(client(baseUrl, [cookie, ...cookiesOf(r)].join('; ')), { token, sent });
  } finally { mailer.send = original; }
}

module.exports = { csrfOf, cookiesOf, client, loginOwner, loginStaff, makeTestP12, readStoredZip };
