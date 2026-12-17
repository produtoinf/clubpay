'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

/** Carrega o config num processo separado com as variáveis informadas e devolve o resultado. */
function loadConfig(env) {
  const script = `const c=require(${JSON.stringify(path.join(__dirname, '..', 'src', 'config'))});const fs=require('fs');
    const read=(p)=>p&&fs.existsSync(p)?{content:fs.readFileSync(p,'utf8'),mode:(fs.statSync(p).mode&0o777).toString(8)}:null;
    console.log(JSON.stringify({baseUrl:c.baseUrl,p12:read(c.apple.certP12Path),wwdr:read(c.apple.wwdrCertPath),sa:read(c.google.serviceAccountPath)}))`;
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(APPLE_|GOOGLE_|BASE_URL|RENDER_|FLY_)/.test(k)));
  return JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...clean, ...env } }).toString());
}

test('credenciais em variáveis de ambiente viram arquivos privados', () => {
  const r = loadConfig({
    APPLE_PASS_CERT_P12_BASE64: Buffer.from('p12-bytes').toString('base64'),
    APPLE_WWDR_CERT_BASE64: Buffer.from('wwdr-bytes').toString('base64'),
    GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}',
  });
  assert.deepEqual(r.p12, { content: 'p12-bytes', mode: '600' });
  assert.equal(r.wwdr.content, 'wwdr-bytes');
  assert.equal(r.sa.content, '{"client_email":"x"}');
});

test('JSON da conta de serviço também aceito em base64', () => {
  const r = loadConfig({ GOOGLE_SERVICE_ACCOUNT_JSON: Buffer.from('{"a":1}').toString('base64') });
  assert.equal(r.sa.content, '{"a":1}');
});

test('BASE_URL deduzida das plataformas', () => {
  assert.equal(loadConfig({ RENDER_EXTERNAL_URL: 'https://clubpay-x.onrender.com/' }).baseUrl, 'https://clubpay-x.onrender.com');
  assert.equal(loadConfig({ FLY_APP_NAME: 'clubpay-x' }).baseUrl, 'https://clubpay-x.fly.dev');
  assert.equal(loadConfig({ BASE_URL: 'https://meu.dominio', FLY_APP_NAME: 'x' }).baseUrl, 'https://meu.dominio');
});
