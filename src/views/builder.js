'use strict';
const { html, fmtInt } = require('./html');
const { t } = require('../i18n');
const { publicPage, asset } = require('./layout');

/**
 * "Crie seu cartão": monta o cartão fidelidade em 6 passos, com prévia ao vivo.
 * Tudo roda no navegador (public/builder.js); nada é enviado ao servidor.
 */
const TYPES = [
  { id: 'cafe', label: 'Cafeteria', emoji: '☕', color: '#7c2d12', icon: '☕', reward: 'Um café grátis', mode: 'stamps', goal: 10, name: 'Café da Esquina' },
  { id: 'restaurante', label: 'Restaurante ou lanchonete', emoji: '🍔', color: '#b91c1c', icon: '🍔', reward: 'Uma sobremesa grátis', mode: 'stamps', goal: 8, name: 'Cantina do Bairro' },
  { id: 'padaria', label: 'Padaria ou confeitaria', emoji: '🥐', color: '#a16207', icon: '🥐', reward: 'Um bolo de pote grátis', mode: 'stamps', goal: 10, name: 'Padaria Pão Dourado' },
  { id: 'bar', label: 'Bar', emoji: '🍺', color: '#1f2937', icon: '🍺', reward: 'Um chope grátis', mode: 'stamps', goal: 8, name: 'Bar do Centro' },
  { id: 'sorveteria', label: 'Sorveteria ou açaí', emoji: '🍦', color: '#be185d', icon: '🍦', reward: 'Uma casquinha grátis', mode: 'stamps', goal: 8, name: 'Gelato & Cia' },
  { id: 'pizzaria', label: 'Pizzaria', emoji: '🍕', color: '#c2410c', icon: '🍕', reward: 'Uma pizza broto grátis', mode: 'stamps', goal: 10, name: 'Forno a Lenha' },
  { id: 'barbearia', label: 'Salão ou barbearia', emoji: '✂️', color: '#1f2937', icon: '✂️', reward: 'Um corte grátis', mode: 'stamps', goal: 10, name: 'Barbearia Navalha' },
  { id: 'estetica', label: 'Estética e unhas', emoji: '💅', color: '#be185d', icon: '💅', reward: 'Uma esmaltação grátis', mode: 'stamps', goal: 8, name: 'Studio Bella' },
  { id: 'academia', label: 'Academia ou estúdio', emoji: '💪', color: '#1d4ed8', icon: '💪', reward: 'Uma camiseta exclusiva', mode: 'points', goal: 500, name: 'Studio Movimento' },
  { id: 'pet', label: 'Pet shop', emoji: '🐾', color: '#0f766e', icon: '🐾', reward: 'Um banho grátis', mode: 'stamps', goal: 10, name: 'Pet Feliz' },
  { id: 'loja', label: 'Loja', emoji: '🛍️', color: '#c2410c', icon: '🛍️', reward: 'R$ 30 de desconto', mode: 'points', goal: 300, name: 'Loja Aurora' },
  { id: 'outro', label: 'Outro', emoji: '⭐', color: '#c2410c', icon: '⭐', reward: 'Um presente surpresa', mode: 'stamps', goal: 10, name: 'Seu negócio' },
];
const COLORS = [
  ['#c2410c', 'Laranja'], ['#7c2d12', 'Café'], ['#b91c1c', 'Vermelho'], ['#be185d', 'Rosa'], ['#7c3aed', 'Roxo'],
  ['#1d4ed8', 'Azul'], ['#0f766e', 'Petróleo'], ['#15803d', 'Verde'], ['#a16207', 'Mostarda'], ['#1f2937', 'Grafite'],
];
const ICONS = ['⭐', '☕', '🍔', '🥐', '🍺', '🍦', '🍕', '✂️', '💅', '💪', '🐾', '🛍️', '❤️', '🎁'];
const STEPS = 6;
/** Emojis 3D (Microsoft Fluent Emoji, licença MIT: public/emoji/LICENSE-FluentEmoji.txt). O caractere continua sendo o valor salvo. */
const EMOJI_3D = {
  '☕': 'cafe', '🍔': 'hamburguer', '🥐': 'croissant', '🍺': 'chope', '🍦': 'sorvete', '🍕': 'pizza', '✂️': 'tesoura',
  '💅': 'unhas', '💪': 'biceps', '🐾': 'patas', '🛍️': 'sacolas', '⭐': 'estrela', '❤️': 'coracao', '🎁': 'presente',
  '🎟️': 'ingresso', '💎': 'diamante', '👀': 'olhos', '🎉': 'confete',
};
const e3d = (ch, base, size = 32) => (EMOJI_3D[ch]
  ? html`<img class="e3d" src="${base}emoji/${EMOJI_3D[ch]}.webp" alt="" width="${size}" height="${size}" decoding="async" draggable="false">`
  : ch);

const arrow = html`<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 10h11m-4-4 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const back = html`<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M16 10H5m4-4-4 4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const step = (n, title, hint, body) => html`
<fieldset class="bld-step" data-step="${n}"${n === 1 ? '' : html` hidden`}>
  <legend><span class="bld-q">${t(title)}</span>${hint ? html`<span class="bld-hint">${t(hint)}</span>` : ''}</legend>
  ${body}
</fieldset>`;

function builder({ user = null, staticSite = false, appUrl = '', assetBase = null } = {}) {
  const base = assetBase || (staticSite ? './static/' : '/static/');
  const clientPage = staticSite ? './pagina-do-cliente.html' : '/pagina-do-cliente';
  const signup = user ? '/app' : staticSite ? (appUrl ? `${appUrl.replace(/\/$/, '')}/cadastro` : './#em-breve') : '/cadastro';
  // Página estática sem servidor publicado: não existe cadastro para onde ir. O botão não sai da página.
  const soon = staticSite && !appUrl && !user;

  return publicPage('Crie seu cartão', html`
<section class="bld" data-builder data-types="${JSON.stringify(TYPES.map((x) => ({ ...x, label: t(x.label), reward: t(x.reward), name: t(x.name) })))}" data-emoji="${JSON.stringify(EMOJI_3D)}" data-emoji-base="${base}emoji/" data-signup="${signup}" data-steps="${STEPS}" aria-labelledby="bld-title">
  <div class="container">
    <header class="bld-head reveal">
      <p class="globe-chip"><span aria-hidden="true"></span>6 passos · 1 minuto · grátis</p>
      <h1 id="bld-title">Crie seu <span class="grad">cartão.</span></h1>
      <p>Monte o cartão fidelidade do seu negócio e veja na hora como ele aparece no celular do cliente.</p>
    </header>

    <div class="bld-grid">
      <aside class="bld-preview" aria-label="Prévia do cartão">
        <div class="bld-stage">
          <div class="bld-notif" data-notif aria-live="polite">
            <span class="bld-notif-ico" data-notif-ico>${e3d('⭐', base, 22)}</span>
            <span class="bld-notif-txt"><b data-notif-name>Seu negócio</b><span data-notif-msg>Novo selo! Agora você tem 3 de 10.</span></span>
            <small>agora</small>
          </div>
          <div class="bcard-wrap" data-tilt>
          <div class="bcard" data-card>
            <span class="bcard-glare" aria-hidden="true"></span>
            <div class="bcard-top">
              <span class="bcard-logo" data-logo>SN</span>
              <b class="bcard-name" data-name>Seu negócio</b>
              <span class="bcard-count"><small data-count-label>Selos</small><strong data-count>3/10</strong></span>
            </div>
            <div class="bcard-strip" data-strip></div>
            <div class="bcard-info">
              <span><small data-reward-label>Próximo prêmio</small><b data-reward>Um presente surpresa</b></span>
              <span class="r"><small>Cliente</small><b>Ana Souza</b></span>
            </div>
            <div class="bcard-qr"><svg data-qr viewBox="0 0 25 25" shape-rendering="crispEdges" aria-hidden="true"></svg><small>Mostre no caixa</small></div>
          </div>
          <div class="bcard-burst" data-burst aria-hidden="true"></div>
          </div>
          <div class="bld-try" role="group" aria-label="Teste o cartão">
            <button type="button" class="bld-try-add" data-demo-add><span class="plus" aria-hidden="true">+</span><span data-demo-label>Dar um selo</span></button>
            <button type="button" class="bld-try-reset" data-demo-reset aria-label="Zerar o teste" title="Zerar o teste"><svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M4 10a6 6 0 1 0 1.8-4.3M4 4v3.5h3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
          </div>
          <p class="bld-caption">Teste o cartão · prévia ilustrativa</p>
        </div>
      </aside>

      <div class="bld-panel">
        <div class="bld-top">
          <button type="button" class="bld-back" data-back hidden>${back}Voltar</button>
          <span class="bld-of" data-of aria-live="polite">1 de ${STEPS}</span>
        </div>
        <div class="bld-bar" role="progressbar" aria-label="Progresso" aria-valuemin="1" aria-valuemax="${STEPS}" aria-valuenow="1"><span data-bar></span></div>

        <form class="bld-form" data-form novalidate>
          ${step(1, 'Qual é o seu tipo de negócio?', 'Usamos isso para sugerir cores, ícone e prêmio. Você pode mudar tudo depois.', html`
            <div class="bld-types">
              ${TYPES.map((x) => html`<button type="button" class="bld-type" data-type="${x.id}" aria-pressed="false"><span class="e" aria-hidden="true">${e3d(x.emoji, base, 40)}</span><span>${t(x.label)}</span></button>`)}
            </div>`)}

          ${step(2, 'Como se chama o seu negócio?', 'É o nome que aparece no topo do cartão.', html`
            <label class="bld-field"><span class="sr-only">Nome do negócio</span>
              <input type="text" data-field="name" maxlength="28" autocomplete="organization" placeholder="Ex.: Café da Esquina"></label>
            <div class="bld-logo">
              <span class="bld-logo-prev" data-logo-prev aria-hidden="true">SN</span>
              <div>
                <b>Logo <span class="muted">(opcional)</span></b>
                <p class="muted small">PNG, JPG, WebP ou SVG de até 2 MB. A imagem fica só no seu navegador.</p>
                <div class="bld-logo-actions">
                  <label class="btn btn-ghost btn-sm bld-upload">Enviar logo<input type="file" data-logo-input accept="image/png,image/jpeg,image/webp,image/svg+xml"></label>
                  <button type="button" class="btn btn-ghost btn-sm" data-logo-remove hidden>Remover</button>
                </div>
                <p class="bld-error" data-logo-error role="alert" hidden></p>
              </div>
            </div>`)}

          ${step(3, 'Escolha o visual do cartão', 'Cor, ícone dos selos e fundo.', html`
            <div class="bld-group"><span class="bld-label">Cor</span>
              <div class="bld-swatches">
                ${COLORS.map(([c, n]) => html`<button type="button" class="bld-swatch" data-color="${c}" style="--c:${c}" aria-label="${t(n)}" aria-pressed="false"></button>`)}
                <label class="bld-swatch bld-custom" title="Outra cor"><span class="sr-only">Outra cor</span><input type="color" data-field="color" value="#c2410c"></label>
              </div></div>
            <div class="bld-group"><span class="bld-label">Ícone dos selos</span>
              <div class="bld-icons">
                ${ICONS.map((i) => html`<button type="button" class="bld-icon" data-icon="${i}" aria-pressed="false" aria-label="Ícone ${t(EMOJI_3D[i]) || i}">${e3d(i, base, 30)}</button>`)}
              </div></div>
            <div class="bld-group"><span class="bld-label">Fundo</span>
              <div class="bld-bgs">
                ${[['liso', 'Liso'], ['degrade', 'Degradê'], ['padrao', 'Padrão']].map(([v, l]) => html`<button type="button" class="bld-bg bld-bg-${v}" data-bg="${v}" aria-pressed="false"><span>${t(l)}</span></button>`)}
              </div></div>`)}

          ${step(4, 'Que tipo de programa você quer?', 'Dá para trocar depois, enquanto nenhum cliente tiver saldo.', html`
            <div class="bld-options">
              <button type="button" class="bld-opt" data-mode="stamps" aria-pressed="false"><span class="e" aria-hidden="true">${e3d('🎟️', base, 40)}</span>
                <span><b>Selos <em class="bld-rec" data-rec="stamps" hidden>Recomendado</em></b><small>Cada visita ou compra vale um selo. Completou a cartela, ganhou o prêmio.</small></span></button>
              <button type="button" class="bld-opt" data-mode="points" aria-pressed="false"><span class="e" aria-hidden="true">${e3d('💎', base, 40)}</span>
                <span><b>Pontos <em class="bld-rec" data-rec="points" hidden>Recomendado</em></b><small>Cada real gasto vira pontos, trocados por recompensas.</small></span></button>
            </div>`)}

          ${step(5, 'Qual é a regra e o prêmio?', '', html`
            <div class="bld-group" data-only="stamps"><span class="bld-label">Selos para ganhar o prêmio</span>
              <div class="bld-chips">${[6, 8, 10, 12].map((n) => html`<button type="button" class="bld-chip" data-goal="${n}" aria-pressed="false">${n}</button>`)}</div></div>
            <div class="bld-group" data-only="points" hidden><span class="bld-label">Pontos para ganhar o prêmio <span class="muted">(1 ponto por real)</span></span>
              <div class="bld-chips">${[100, 300, 500, 1000].map((n) => html`<button type="button" class="bld-chip" data-goal="${n}" aria-pressed="false">${fmtInt(n)}</button>`)}</div></div>
            <label class="bld-field"><span class="bld-label">Prêmio</span>
              <input type="text" data-field="reward" maxlength="40" placeholder="Ex.: Um café grátis"></label>`)}

          ${step(6, 'Seu cartão está pronto!', 'Confira o resumo. Ao criar sua conta, você ajusta tudo isso no painel.', html`
            <dl class="bld-summary" data-summary></dl>
            <a class="bld-client-link" href="${clientPage}">
              <span class="bld-client-ico" aria-hidden="true">${e3d('👀', base, 28)}</span>
              <span><b>Veja a página dos seus clientes</b><small>Onde eles se cadastram e recebem o cartão no celular e por e-mail.</small></span>
              <span class="bld-client-go" aria-hidden="true">→</span></a>
            <div class="bld-final">
              ${soon
    ? html`<button type="button" class="btn btn-primary btn-lg" data-soon aria-expanded="false" aria-controls="bld-soon">Criar minha conta ${arrow}</button>`
    : html`<a class="btn btn-primary btn-lg" href="${signup}" data-finish>Criar minha conta ${arrow}</a>`}
              <button type="button" class="btn btn-ghost btn-lg" data-restart>Recomeçar</button>
            </div>
            ${soon ? html`<div class="bld-soon" id="bld-soon" data-soon-note role="status" hidden>
              <b>O cadastro ainda não abriu.</b>
              <span>Seu cartão ficou salvo neste navegador. Quando o cadastro abrir, volte a esta página e clique em <em>Criar minha conta</em>: tudo o que você montou continua aqui.</span>
            </div>` : ''}
            <p class="muted small">Seu modelo fica salvo neste navegador para você continuar depois.</p>`)}
        </form>

        <div class="bld-nav">
          <button type="button" class="btn btn-primary btn-lg" data-next>Avançar ${arrow}</button>
        </div>
        <noscript><p class="bld-error">Ative o JavaScript para montar o cartão.</p></noscript>
      </div>
    </div>
  </div>
</section>
<script src="${asset('builder.js', base)}" defer></script>`, { user, staticSite, assetBase: base, current: 'builder', bodyClass: 'site builder-page',
    ctaHref: staticSite ? (appUrl ? `${appUrl.replace(/\/$/, '')}/cadastro` : './#em-breve') : '/cadastro' });
}

module.exports = { builder, TYPES, EMOJI_3D };
