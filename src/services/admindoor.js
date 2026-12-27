'use strict';
/**
 * Porta da área adm. Com ADMIN_PATH definido no servidor, /adm responde "não existe" para todo mundo,
 * menos para o navegador que já entrou uma vez pelo endereço secreto (ele ganha um cookie de um ano).
 * É uma camada a mais: quem passa daqui ainda precisa de senha e código. Trocar o endereço invalida os cookies antigos.
 */
const config = require('../config');
const sec = require('../security');
const staff = require('./staff');

const COOKIE = config.isProd ? '__Host-clubpay_porta' : 'clubpay_porta';
const YEAR = 365 * 24 * 60 * 60;
const VALID = /^(?=.*\d)(?=.*[a-z])[a-z0-9-]{10,60}$/; // exige número: assim nunca bate com uma página do site

/** 'off' (sem ADMIN_PATH), 'invalid' (valor fraco ou errado: /adm continua aberto) ou 'on'. */
const status = () => (!config.adminPath ? 'off' : VALID.test(config.adminPath) ? 'on' : 'invalid');
const pass = () => sec.sha256(`porta-adm:${config.adminPath}`);

/** Link para mandar à equipe (e-mail, atalho): passa pela porta, para abrir também num aparelho novo. */
const link = (path = '/adm') => (status() === 'on' ? `/${config.adminPath}?ir=${path}` : path);

function giveCookie(res) {
  res.append('Set-Cookie', `${COOKIE}=${pass()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${YEAR}${config.isProd ? '; Secure' : ''}`);
}

/** O endereço secreto em si. */
function entrance(req, res, next) {
  if (status() !== 'on' || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
  const path = req.path.toLowerCase().replace(/\/$/, '');
  if (!sec.safeEqual(path, `/${config.adminPath}`)) return next();
  giveCookie(res);
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer' });
  const to = String(req.query.ir || '');
  return res.redirect(/^\/adm(\/[\w-]+)*$/.test(to) ? to : '/adm');
}

/** Deixa passar para /adm quem tem o cookie ou já está com a sessão da equipe aberta. */
function guard(router) {
  return (req, res, next) => {
    if (status() !== 'on') return router(req, res, next);
    if (sec.safeEqual(sec.parseCookies(req.headers.cookie)[COOKIE] || '', pass())) return router(req, res, next);
    if (!staff.loadStaff(req)) return next();
    giveCookie(res);
    return router(req, res, next);
  };
}

module.exports = { status, link, entrance, guard };
