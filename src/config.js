'use strict';
const fs = require('node:fs');
const path = require('node:path');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  baseUrl: (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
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
