'use strict';
const { html, raw } = require('./html');
const { appPage } = require('./layout');
const { qrSvgSync } = require('./components');

const csrfField = (res) => html`<input type="hidden" name="_csrf" value="${res.locals.csrf}">`;
const codeInput = (autofocus = false) => html`<input name="code" class="tf-code" required inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" placeholder="000000"${autofocus ? ' autofocus' : ''}>`;

/** Segunda etapa da entrada, depois da senha. */
function challenge(res, { error = null } = {}) {
  const { authShell } = require('./public');
  return authShell('Digite o código', 'Abra o aplicativo autenticador no seu celular e digite os 6 números do ClubPay adm.', html`
<form method="post" action="/adm/codigo" class="form">${csrfField(res)}
  <label>Código de 6 números${codeInput(true)}</label>
  <button class="btn btn-primary btn-block btn-lg" type="submit">Entrar</button>
</form>
<details class="tf-more"><summary>Estou sem o celular</summary>
  <form method="post" action="/adm/codigo" class="form">${csrfField(res)}
    <label>Código de reserva<input name="code" required autocomplete="off" autocapitalize="characters" maxlength="20" placeholder="ABCDE-12345"></label>
    <button class="btn btn-ghost btn-block" type="submit">Entrar com código de reserva</button></form></details>
<p class="muted small center"><a href="/adm/entrar">Voltar</a></p>`, error && { type: 'error', message: error });
}

/** Situação do endereço secreto. O endereço em si não aparece na tela: ele fica só no Render. */
function address() {
  const st = require('../services/admindoor').status();
  return html`<section class="card tf-card"><span class="badge ${st === 'on' ? 'badge-ok' : 'badge-warn'}">${st === 'on' ? 'Escondido' : st === 'invalid' ? 'Valor inválido' : 'Aberto'}</span><h2>Endereço do adm</h2>
  ${st === 'on' ? html`<p>Quem digita <strong>/adm</strong> num aparelho novo vê "página não existe". Para entrar por outro aparelho, use o seu endereço secreto (no Render, em <strong>ADMIN_PATH</strong>).</p>`
    : html`<p>Hoje qualquer pessoa chega à tela de entrada digitando <strong>/adm</strong>. Para esconder, crie no Render a variável <strong>ADMIN_PATH</strong> com um endereço só seu.</p>
  <p class="small muted">${st === 'invalid' ? html`<strong>O valor de agora não serve.</strong> ` : ''}Use de 10 a 60 letras minúsculas, números e hífen, com pelo menos um número.</p>`}</section>`;
}

function page(req, res, { s, codes = null, error = null }) {
  const err = error ? html`<p class="card notice tf-error" role="alert">${error}</p>` : '';
  let body;
  if (codes) {
    body = html`<section class="card tf-card"><span class="badge badge-ok">Ligada</span><h2>Guarde estes códigos de reserva</h2>
  <p>Se você perder o celular, entra com um deles. Cada código funciona <strong>uma vez só</strong>, e eles <strong>não aparecem de novo</strong> depois que você sair desta página.</p>
  <ul class="tf-codes">${codes.map((c) => html`<li>${c}</li>`)}</ul>
  <p class="small muted">Anote no papel ou guarde num gerenciador de senhas. Não deixe só no celular do autenticador.</p>
  <p><a class="btn btn-primary" href="/adm/seguranca">Já guardei</a></p></section>`;
  } else if (s.on) {
    body = html`<section class="card tf-card"><span class="badge badge-ok">Ligada</span><h2>Seu acesso está protegido</h2>
  <p>Ao entrar no adm, além da senha, você digita o código do aplicativo autenticador.</p>
  <p>${s.backups === 0 ? html`<strong>Você não tem mais códigos de reserva.</strong> Gere novos.` : html`Códigos de reserva que ainda valem: <strong>${s.backups}</strong>.`}</p></section>
<section class="card tf-card"><h2>Gerar novos códigos de reserva</h2><p class="muted small">Os antigos deixam de valer.</p>
  <form method="post" action="/adm/seguranca/codigos" class="form">${csrfField(res)}<label>Código do aplicativo${codeInput()}</label><button class="btn btn-ghost" type="submit">Gerar novos</button></form></section>
<section class="card tf-card"><h2>Trocar de celular ou desligar</h2><p class="muted small">Para trocar de celular, desligue aqui e ligue de novo com o aparelho novo.</p>
  <form method="post" action="/adm/seguranca/desligar" class="form">${csrfField(res)}<label>Código do aplicativo ou de reserva<input name="code" required autocomplete="off" maxlength="20"></label>
    <button class="btn btn-ghost" type="submit" data-confirm="Desligar a verificação em duas etapas?">Desligar</button></form></section>`;
  } else if (s.pending) {
    body = html`<section class="card tf-card"><h2>1. Leia o QR Code no aplicativo</h2>
  <p>No celular, instale o <strong>Google Authenticator</strong> (é grátis), toque no <strong>+</strong> e em <strong>Ler código QR</strong>.</p>
  <div class="tf-qr">${raw(qrSvgSync(s.uri))}</div>
  <details class="tf-more"><summary>Estou no próprio celular ou não consigo ler</summary>
    <p><a class="btn btn-ghost btn-sm" href="${s.uri}">Abrir no autenticador</a></p>
    <p class="small muted">Ou escolha "Inserir chave de configuração", use o nome ClubPay adm e esta chave:</p><p class="tf-key">${s.pending.match(/.{1,4}/g).join(' ')}</p></details></section>
<section class="card tf-card"><h2>2. Digite o código que apareceu</h2>
  <form method="post" action="/adm/seguranca/confirmar" class="form">${csrfField(res)}<label>Código de 6 números${codeInput()}</label><button class="btn btn-primary" type="submit">Ligar proteção</button></form></section>`;
  } else {
    body = html`<section class="card tf-card"><span class="badge badge-warn">Desligada</span><h2>Proteja o seu acesso ao adm</h2>
  <p>Com a verificação em duas etapas, só a senha não basta: a pessoa também precisa do código que aparece no seu celular e muda a cada 30 segundos.</p>
  <form method="post" action="/adm/seguranca/iniciar" class="form">${csrfField(res)}
    <label>Confirme a sua senha do adm<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn btn-primary" type="submit">Começar</button></form></section>`;
  }
  return appPage(req, res, 'Segurança do acesso', html`${err}${body}${codes ? '' : address()}`, { active: '/adm/seguranca', adm: true });
}

module.exports = { challenge, page };
