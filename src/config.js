'use strict';
const fs = require('node:fs');
const path = require('node:path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const os = require('node:os');

const env = process.env;
const isProd = env.NODE_ENV === 'production';

/**
 * Em plataformas sem upload de arquivos (Render, Fly.io, Railway), as credenciais podem vir em
 * variáveis de ambiente (base64 ou texto). Elas são gravadas em um diretório temporário privado (0700/0600).
 */
let secretsDir = null;
function secretFile(name, content) {
  if (!secretsDir) secretsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clubpay-secrets-'));
  fs.chmodSync(secretsDir, 0o700);
  const file = path.join(secretsDir, name);
  fs.writeFileSync(file, content, { mode: 0o600 });
  return file;
}
const fromB64 = (v) => Buffer.from(String(v).replace(/\s+/g, ''), 'base64');
if (env.APPLE_PASS_CERT_P12_BASE64 && !env.APPLE_PASS_CERT_P12_PATH) {
  env.APPLE_PASS_CERT_P12_PATH = secretFile('pass.p12', fromB64(env.APPLE_PASS_CERT_P12_BASE64));
}
if (env.APPLE_WWDR_CERT_BASE64 && !env.APPLE_WWDR_CERT_PATH) {
  env.APPLE_WWDR_CERT_PATH = secretFile('wwdr.cer', fromB64(env.APPLE_WWDR_CERT_BASE64));
}
if (env.GOOGLE_SERVICE_ACCOUNT_JSON && !env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH) {
  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON.trim();
  env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH = secretFile('google-sa.json', raw.startsWith('{') ? raw : fromB64(raw));
}

/** Aceita só o token ou a linha inteira do exemplo da Cloudflare (-H "Authorization: Bearer …"), que é o que o botão de copiar dela entrega. */
function bearerToken(v) {
  const text = String(v || '').trim();
  const m = /Bearer\s+([\w.-]+)/i.exec(text);
  return m ? m[1] : text.replace(/^["']|["']$/g, '');
}

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  // RENDER_EXTERNAL_URL é definido automaticamente pelo Render; FLY_APP_NAME pelo Fly.io
  baseUrl: (env.BASE_URL || env.RENDER_EXTERNAL_URL || (env.FLY_APP_NAME ? `https://${env.FLY_APP_NAME}.fly.dev` : '') || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  databasePath: env.DATABASE_PATH || path.join(__dirname, '..', 'data', 'clubpay.db'),
  trustProxy: env.TRUST_PROXY === '1' || env.TRUST_PROXY === 'true',
  apple: {
    passTypeId: env.APPLE_PASS_TYPE_ID || '',
    teamId: env.APPLE_TEAM_ID || '',
    certP12Path: env.APPLE_PASS_CERT_P12_PATH || '',
    certPassword: env.APPLE_PASS_CERT_PASSWORD || '',
    wwdrCertPath: env.APPLE_WWDR_CERT_PATH || '',
    apnsHost: env.APPLE_APNS_HOST || 'https://api.push.apple.com',
  },
  mail: {
    // E-mail transacional pela API da Resend (resend.com). Sem estas duas, nada é enviado e as telas não dizem que foi.
    resendKey: env.RESEND_API_KEY || '',
    from: env.EMAIL_FROM || '',
  },
  // E-mails (separados por vírgula) das pessoas da equipe ClubPay que entram na área /adm.
  // Precisam ter login no ClubPay com o mesmo e-mail.
  adminEmails: String(env.ADMIN_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
  // Endereço secreto da área adm (ex.: equipe-7k2m9x). Com ele, /adm só abre para quem já entrou por lá. Não vai para o código.
  adminPath: String(env.ADMIN_PATH || '').trim().toLowerCase().replace(/^https?:\/\/[^/]+/, '').replace(/^\/+|\/+$/g, ''),
  // Emergência: e-mail da equipe que perdeu o celular e os códigos de reserva. Desliga as duas etapas dele uma vez só.
  admin2faReset: String(env.ADMIN_2FA_RESET || '').trim().toLowerCase(),
  // Assistente de IA (Workers AI da Cloudflare, cota grátis diária). Sem os dois, o botão de dúvidas não aparece.
  cloudflareAi: { accountId: (env.CLOUDFLARE_ACCOUNT_ID || '').trim(), token: bearerToken(env.CLOUDFLARE_AI_TOKEN) },
  infinitepay: {
    // InfiniteTag da conta que recebe as assinaturas, sem o "$" (não é segredo).
    handle: String(env.INFINITEPAY_HANDLE || '').trim().replace(/^\$/, ''),
  },
  google: {
    issuerId: env.GOOGLE_WALLET_ISSUER_ID || '',
    serviceAccountPath: env.GOOGLE_SERVICE_ACCOUNT_JSON_PATH || '',
    classReviewStatus: env.GOOGLE_WALLET_CLASS_REVIEW_STATUS || 'UNDER_REVIEW',
  },
};

if (isProd && !config.baseUrl.startsWith('https://')) {
  console.warn('[ClubPay] AVISO: BASE_URL deve usar HTTPS em produção (exigido pela Apple Wallet e Google Wallet).');
}

module.exports = config;
