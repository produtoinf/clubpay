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

module.exports = { makeTestP12, readStoredZip };
