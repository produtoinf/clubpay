/* ClubPay — prévia da página de inscrição do cliente.
 * Usa o cartão montado em "Crie seu cartão" (salvo neste navegador). Nada é enviado: o formulário só mostra como fica. */
(function () {
  'use strict';
  var T = window.clubT || function (s, p) { return p ? s.replace(/\{(\w+)\}/g, function (m, k) { return k in p ? p[k] : m; }) : s; };
  var LOC = document.documentElement.lang || 'pt-BR';
  var root = document.querySelector('[data-j-root]');
  if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var $$ = function (s) { return Array.prototype.slice.call(root.querySelectorAll(s)); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };

  var st = null;
  try { st = JSON.parse(localStorage.getItem('clubpay:cartao') || 'null'); } catch (e) { st = null; }
  st = st && typeof st === 'object' ? st : {};

  var hexRgb = function (h) { var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  var rgbHex = function (c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); };
  var mix = function (h, to, k) { var a = hexRgb(h), b = hexRgb(to); return rgbHex(a.map(function (v, i) { return v + (b[i] - v) * k; })); };
  var luma = function (h) {
    var c = hexRgb(h).map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  };
  var initials = function (s) {
    var w = String(s || '').trim().split(/\s+/).filter(Boolean);
    return ((w[0] || 'S')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
  };

  var name = (st.name || '').trim() || T('Seu negócio');
  var color = /^#[0-9a-f]{6}$/i.test(st.color || '') ? st.color : '#c2410c';
  var stamps = st.mode !== 'points';
  var goal = Number(st.goal) || (stamps ? 10 : 300);
  if (stamps) goal = Math.max(2, Math.min(12, goal));
  var reward = (st.reward || '').trim() || T('Um presente surpresa');
  var icon = st.icon || '⭐';
  var light = luma(color) > .55;

  // cores (as mesmas regras do servidor)
  root.style.setProperty('--jn-bg', color);
  root.style.setProperty('--jn-fg', light ? '#17110d' : '#ffffff');
  root.style.setProperty('--jn-label', light ? mix(color, '#000000', .55) : mix(color, '#ffffff', .7));
  root.style.setProperty('--jn-accent', luma(color) < .32 ? color : '#3b2416');

  // nome e logo
  ['[data-j-name]', '[data-j-name-top]', '[data-j-name-pv]', '[data-j-name-help]', '[data-j-name-opt]', '[data-j-name-safe]'].forEach(function (s) {
    $$(s).forEach(function (el) { el.textContent = name; });
  });
  document.title = T('Cadastro · {nome} (prévia)', { nome: name });
  $$('[data-j-logo], [data-j-logo-top]').forEach(function (el) {
    if (st.logo && /^data:image\/(png|jpeg|webp|svg\+xml);base64,/.test(st.logo)) {
      el.innerHTML = '';
      var img = new Image(); img.alt = ''; img.width = 34; img.height = 34; img.src = st.logo;
      el.appendChild(img);
    } else el.textContent = initials(name);
  });

  // oferta
  var lower = reward.charAt(0).toLowerCase() + reward.slice(1);
  $('[data-j-reward]').textContent = lower;
  $('[data-j-reward-card]').textContent = reward;
  $('[data-j-unit]').textContent = T(stamps ? 'Selos' : 'Pontos');
  $('[data-j-rule]').textContent = stamps
    ? T('Cada compra soma um selo. Com {n} selos, {premio} é seu.', { n: goal, premio: lower })
    : T('Cada R$ 1 em compras vale 1 ponto. Com {n} pontos, você ganha {premio}.', { n: goal.toLocaleString(LOC), premio: lower });
  var strip = $('[data-j-strip]');
  var count = $('[data-j-count]');
  if (stamps) {
    var filled = Math.min(3, goal - 1), h = '';
    for (var i = 0; i < goal; i++) {
      h += i === goal - 1 ? '<i class="st gift" style="font-size:22px">🎁</i>'
        : '<i class="st' + (i < filled ? ' on' : '') + '" style="font-size:22px">' + (i < filled ? esc(icon) : '') + '</i>';
    }
    strip.innerHTML = h;
    strip.classList.toggle('is-two', goal > 6);
    count.textContent = filled + '/' + goal;
  } else {
    var bal = Math.round(goal * .4);
    strip.classList.remove('is-two');
    strip.innerHTML = '<span class="jn-pts"><i class="st on" style="font-size:22px">' + esc(icon) + '</i><span class="bar"><span style="width:40%"></span></span><i class="st gift" style="font-size:22px">🎁</i></span>';
    count.textContent = bal.toLocaleString(LOC);
  }

  // formulário de demonstração: valida e mostra a tela de sucesso, sem enviar nada
  var form = $('[data-j-form]'), err = $('[data-j-err]'), tpl = $('template[data-j-done]'), panel = $('[data-j-panel]');
  if (!form || !tpl) return;
  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var fn = form.elements.name.value.trim(), em = form.elements.email.value.trim();
    var msg = fn.length < 2 ? T('Informe seu nome.') : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) ? T('Informe um e-mail válido.')
      : !form.elements.privacy.checked ? T('Para participar, aceite a política de privacidade.') : '';
    if (msg) { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    var optin = form.elements.marketing_consent.checked;
    panel.innerHTML = '';
    panel.appendChild(tpl.content.cloneNode(true));
    var first = fn.split(/\s+/)[0];
    var client = $('[data-j-client]'); if (client) client.textContent = first;
    if (stamps) count.textContent = '0/' + goal; else count.textContent = '0';
    $$('[data-j-strip] .st.on').forEach(function (el) { el.classList.remove('on'); el.textContent = ''; });
    var bar = $('[data-j-strip] .bar span'); if (bar) bar.style.width = '0%';
    var o = $('[data-j-optin]');
    if (o) {
      if (optin) o.outerHTML = '<p class="jn-good"><span>' + T('Combinado! Você vai receber os avisos no cartão.') + '</span></p>';
      else o.addEventListener('submit', function (e2) { e2.preventDefault(); o.outerHTML = '<p class="jn-good"><span>' + T('Combinado! Você vai receber os avisos no cartão.') + '</span></p>'; });
    }
    if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
})();
