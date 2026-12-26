'use strict';
const { html } = require('./html');

const icon = (d) => html`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const SITE = ['Como funciona na prática?', 'Quanto custa?', 'Serve para o meu negócio?'];
const PANEL = ['Por onde eu começo?', 'Que prêmio devo oferecer?', 'Como imprimo o QR Code?'];

/** Botão flutuante e janela da conversa. Vazio quando a IA está desligada ou sem chave. */
function widget({ inPanel = false } = {}) {
  const assistant = require('../services/assistant');
  if (!assistant.available()) return '';
  const { asset } = require('./layout');
  return html`<link rel="stylesheet" href="${asset('assistant.css')}"><script src="${asset('assistant.js')}" defer></script>
<div class="ia${inPanel ? ' in-panel' : ''}" data-ia hidden>
  <button class="ia-open" type="button" aria-expanded="false" aria-controls="ia-box" data-ia-open>${icon('M20 11.5a7.5 7.5 0 01-11 6.6L4.5 19.5l1.3-4A7.5 7.5 0 1120 11.5zM9 11.5h.01M12.5 11.5h.01M16 11.5h.01')}<span>Tirar dúvidas</span></button>
  <section class="ia-box" id="ia-box" role="dialog" aria-label="Assistente do ClubPay" hidden data-ia-box>
    <header><div><b>Assistente do ClubPay</b><small>Inteligência artificial. Pode errar.</small></div>
      <button type="button" aria-label="Começar outra conversa" title="Começar outra conversa" data-ia-reset>${icon('M4 5v5h5M4.6 10A8 8 0 1112 20')}</button>
      <button type="button" aria-label="Fechar" title="Fechar" data-ia-close>${icon('M6 6l12 12M18 6L6 18')}</button></header>
    <div class="ia-log" data-ia-log data-lenis-prevent role="log" aria-live="polite" tabindex="0" aria-label="Conversa">
      <p class="ia-msg">Oi! Pergunte o que quiser sobre o ClubPay ou sobre como fazer seu cliente voltar.</p>
      <div class="ia-tips" data-ia-tips>${(inPanel ? PANEL : SITE).map((t) => html`<button type="button">${t}</button>`)}</div>
    </div>
    <form data-ia-form><textarea rows="1" maxlength="${assistant.MAX_QUESTION}" placeholder="Escreva sua pergunta" aria-label="Sua pergunta" required></textarea>
      <button type="submit" aria-label="Enviar">${icon('M12 19V5M6 11l6-6 6 6')}</button></form>
    <p class="ia-note">Não envie senhas nem dados de clientes.</p>
    <span hidden data-ia-wait>Pensando…</span><span hidden data-ia-fail>Não consegui responder agora. Tente de novo em instantes.</span>
    <span hidden data-ia-busy>Muitas perguntas por agora. Tente de novo mais tarde.</span><span hidden data-ia-refused>Com esse assunto eu não consigo ajudar. Pode perguntar sobre o ClubPay.</span>
  </section>
</div>`;
}

module.exports = { widget, SITE, PANEL };
