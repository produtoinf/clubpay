/* ClubPay — "Crie seu cartão": monta o cartão em 6 passos com prévia ao vivo. Tudo fica no navegador. */
(function () {
  'use strict';
  var root = document.querySelector('[data-builder]');
  if (!root) return;
  var $ = function (s, r) { return (r || root).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); };

  var TYPES = JSON.parse(root.getAttribute('data-types'));
  var STEPS = Number(root.getAttribute('data-steps'));
  var KEY = 'clubpay:cartao';
  var MAX_LOGO = 2 * 1024 * 1024;
  var byId = {}; TYPES.forEach(function (t) { byId[t.id] = t; });
  var EMOJI = JSON.parse(root.getAttribute('data-emoji') || '{}');
  var EMOJI_BASE = root.getAttribute('data-emoji-base') || '';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Textos no idioma da página: o servidor manda as traduções em data-tx no <html>; em português não há nada a trocar.
  var TEXTS = JSON.parse(document.documentElement.getAttribute('data-tx') || '{}');
  var txt = function (s, v) { return (TEXTS[s] || s).replace(/\{(\w+)\}/g, function (all, k) { return v && k in v ? v[k] : all; }); };
  var LOCALE = { en: 'en-US', es: 'es-AR' }[document.documentElement.lang] || 'pt-BR';
  var fmt = function (n) { return n.toLocaleString(LOCALE); };

  var def = byId.outro;
  var state = { type: '', name: '', logo: '', color: def.color, icon: def.icon, bg: 'degrade', mode: def.mode, goal: def.goal, reward: def.reward };
  var touched = {}; // o que a pessoa escolheu à mão não é trocado pelas sugestões do tipo de negócio
  var cur = 1;

  try {
    var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved && typeof saved === 'object') {
      Object.keys(state).forEach(function (k) { if (typeof saved[k] === typeof state[k]) state[k] = saved[k]; });
      touched = saved.touched || {};
      if (!touched.reward) state.reward = (byId[state.type] || def).reward; // sugestão no idioma atual
    }
  } catch (e) { /* armazenamento indisponível */ }
  var save = function () {
    try { localStorage.setItem(KEY, JSON.stringify(Object.assign({ touched: touched }, state))); }
    catch (e) { try { localStorage.setItem(KEY, JSON.stringify(Object.assign({ touched: touched }, state, { logo: '' }))); } catch (e2) { /* sem espaço */ } }
  };

  // ---------- cores ----------
  var hexRgb = function (h) { var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  var rgbHex = function (c) { return '#' + c.map(function (v) { return ('0' + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(''); };
  var mix = function (h, to, k) { var a = hexRgb(h), b = hexRgb(to); return rgbHex(a.map(function (v, i) { return v + (b[i] - v) * k; })); };
  var luma = function (h) {
    var c = hexRgb(h).map(function (v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); });
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
  };
  var initials = function (s) {
    var w = (s || txt('Seu negócio')).trim().split(/\s+/).filter(function (x) { return /[\wÀ-ÿ]/.test(x); });
    return ((w[0] || 'S')[0] + (w[1] ? w[1][0] : (w[0] || 'N')[1] || '')).toUpperCase();
  };
  var hash = function (s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

  // ---------- QR ilustrativo (não é um código de verdade) ----------
  var qr = function (seed) {
    var x = seed || 1, rnd = function () { x = (x * 1103515245 + 12345) & 0x7fffffff; return x / 0x7fffffff; };
    var f = function (cx, cy) { return '<rect x="' + cx + '" y="' + cy + '" width="7" height="7"/><rect x="' + (cx + 1) + '" y="' + (cy + 1) + '" width="5" height="5" fill="#fff"/><rect x="' + (cx + 2) + '" y="' + (cy + 2) + '" width="3" height="3"/>'; };
    var c = '';
    for (var yy = 0; yy < 25; yy++) for (var xx = 0; xx < 25; xx++) {
      var inF = (xx < 8 && yy < 8) || (xx > 16 && yy < 8) || (xx < 8 && yy > 16);
      if (!inF && rnd() > .52) c += '<rect x="' + xx + '" y="' + yy + '" width="1" height="1"/>';
    }
    return '<g fill="#111">' + c + f(0, 0) + f(18, 0) + f(0, 18) + '</g>';
  };

  // ---------- prévia ----------
  var card = $('[data-card]'), strip = $('[data-strip]'), notif = $('[data-notif]');
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  /** Emoji 3D (imagem) quando existe; senão, o caractere. */
  var emo = function (ch, cls) {
    return EMOJI[ch] ? '<img class="e3d' + (cls ? ' ' + cls : '') + '" src="' + EMOJI_BASE + EMOJI[ch] + '.webp" alt="" draggable="false">' : esc(ch);
  };
  var lastNotif = '';
  // teste do cartão: quantos selos/pontos a prévia mostra (null = valor de exemplo)
  var demo = null, demoKey = '', justAdded = -1;
  var renderPreview = function () {
    var name = state.name.trim() || (state.type ? byId[state.type].name : txt('Seu negócio'));
    var c = state.color, light = luma(c) > .42, fg = light ? '#1b1410' : '#ffffff';
    var bg = state.bg === 'liso' ? c
      : 'linear-gradient(150deg,' + mix(c, '#ffffff', .22) + ' 0%,' + c + ' 48%,' + mix(c, '#000000', .38) + ' 100%)';
    card.style.background = bg; card.style.color = fg;
    root.style.setProperty('--c', c);
    card.classList.toggle('is-light', light);
    card.style.setProperty('--fg', fg);
    card.style.setProperty('--soft', light ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.14)');

    var logoHtml = state.logo ? '<img src="' + esc(state.logo) + '" alt="">' : esc(initials(name));
    $('[data-logo]').innerHTML = logoHtml;
    $('[data-logo-prev]').innerHTML = logoHtml;
    $('[data-name]').textContent = name;
    $('[data-notif-name]').textContent = name;
    $('[data-reward]').textContent = state.reward.trim() || txt('Seu prêmio');

    var pattern = state.bg === 'padrao'
      ? '<div class="bcard-pattern" aria-hidden="true">' + new Array(19).join('<i>' + emo(state.icon) + '</i>') + '</div>' : '';
    var key = state.mode + ':' + state.goal;
    if (key !== demoKey) { demoKey = key; demo = null; justAdded = -1; }
    var full = false;
    var msg;
    if (state.mode === 'stamps') {
      var goal = state.goal, have = demo === null ? Math.max(1, Math.round(goal * .4)) : demo, cells = '';
      full = have >= goal;
      for (var i = 0; i < goal; i++) {
        var last = i === goal - 1;
        cells += '<span class="st' + (i < have ? ' on' : '') + (last ? ' gift' : '') + (i === justAdded ? ' just' : '') + '" style="--i:' + i + '">'
          + (i < have ? emo(state.icon) : last ? emo('🎁', 'ghost') : '') + '</span>';
      }
      strip.innerHTML = pattern + '<div class="bcard-stamps n' + goal + '">' + cells + '</div>';
      $('[data-count-label]').textContent = txt('Selos');
      $('[data-count]').textContent = have + '/' + goal;
      $('[data-reward-label]').textContent = full ? txt('Prêmio liberado') : txt('Faltam {n} para', { n: goal - have });
      msg = full ? txt('Cartela completa! Seu prêmio está liberado.') : have === 0 ? txt('Prêmio resgatado! A cartela recomeçou.') : txt('Novo selo! Agora você tem {n} de {total}.', { n: have, total: goal });
      $('[data-demo-label]').textContent = txt(full ? 'Resgatar prêmio' : 'Dar um selo');
    } else {
      var g = state.goal, pts = demo === null ? Math.round(g * .64) : demo, pct = Math.min(100, Math.round(pts / g * 100));
      full = pts >= g;
      strip.innerHTML = pattern + '<div class="bcard-points"><span class="ic">' + emo(state.icon) + '</span><span class="bar"><i style="width:' + pct + '%"></i></span><span class="ic' + (full ? ' ready' : '') + '">' + emo('🎁') + '</span></div>';
      $('[data-count-label]').textContent = txt('Pontos');
      $('[data-count]').textContent = fmt(pts);
      $('[data-reward-label]').textContent = full ? txt('Prêmio liberado') : txt('Faltam {n} pontos para', { n: fmt(g - pts) });
      var step = Math.max(10, Math.round(g / 8 / 10) * 10);
      msg = full ? txt('Pontos suficientes! Seu prêmio está liberado.') : pts === 0 ? txt('Prêmio resgatado! Os pontos recomeçaram.') : txt('+{n} pontos! Agora você tem {total}.', { n: step, total: fmt(pts) });
      $('[data-demo-label]').textContent = full ? txt('Resgatar prêmio') : txt('Somar {n} pontos', { n: step });
    }
    $('[data-notif-msg]').textContent = msg;
    card.classList.toggle('is-full', full);
    var ico = $('[data-notif-ico]');
    ico.innerHTML = emo(full ? '🎁' : state.icon); ico.style.background = c;
    $('[data-qr]').innerHTML = qr(hash(name));
    if (msg + c + state.icon !== lastNotif) {
      lastNotif = msg + c + state.icon;
      notif.classList.remove('pop'); void notif.offsetWidth; notif.classList.add('pop');
    }
  };

  // ---------- controles ----------
  var press = function (sel, attr, val) { $$(sel).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute(attr) === String(val))); }); };
  var syncControls = function () {
    press('[data-type]', 'data-type', state.type);
    press('[data-color]', 'data-color', state.color);
    press('[data-icon]', 'data-icon', state.icon);
    press('[data-bg]', 'data-bg', state.bg);
    press('[data-mode]', 'data-mode', state.mode);
    $$('[data-only]').forEach(function (g) { g.hidden = g.getAttribute('data-only') !== state.mode; });
    $$('[data-only="' + state.mode + '"] [data-goal]').forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-goal')) === state.goal)); });
    var t = state.type ? byId[state.type] : null;
    $$('[data-rec]').forEach(function (r) { r.hidden = !t || r.getAttribute('data-rec') !== t.mode; });
    $('[data-field="name"]').placeholder = txt('Ex.: {nome}', { nome: (t || byId.cafe).name });
    $('[data-field="color"]').value = state.color;
    $('[data-logo-remove]').hidden = !state.logo;
    var nm = $('[data-field="name"]'); if (document.activeElement !== nm) nm.value = state.name;
    var rw = $('[data-field="reward"]'); if (document.activeElement !== rw) rw.value = state.reward;
  };
  var update = function () { syncControls(); renderPreview(); renderSummary(); save(); updateNav(); };

  var pickType = function (id) {
    var t = byId[id]; if (!t) return;
    state.type = id;
    ['color', 'icon', 'mode', 'goal', 'reward'].forEach(function (k) { if (!touched[k]) state[k] = t[k]; });
    if (touched.mode && !touched.goal) state.goal = state.mode === t.mode ? t.goal : (state.mode === 'stamps' ? 10 : 300);
  };

  root.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || !root.contains(b)) return;
    if (b.hasAttribute('data-type')) { pickType(b.getAttribute('data-type')); update(); setTimeout(function () { go(2); }, 260); }
    else if (b.hasAttribute('data-color')) { state.color = b.getAttribute('data-color'); touched.color = 1; update(); }
    else if (b.hasAttribute('data-icon')) { state.icon = b.getAttribute('data-icon'); touched.icon = 1; update(); }
    else if (b.hasAttribute('data-bg')) { state.bg = b.getAttribute('data-bg'); update(); }
    else if (b.hasAttribute('data-mode')) {
      var m = b.getAttribute('data-mode');
      if (m !== state.mode) { state.mode = m; state.goal = m === 'stamps' ? 10 : 300; touched.goal = 0; }
      touched.mode = 1; update();
    }
    else if (b.hasAttribute('data-goal')) { state.goal = Number(b.getAttribute('data-goal')); touched.goal = 1; update(); }
    else if (b.hasAttribute('data-logo-remove')) { state.logo = ''; $('[data-logo-input]').value = ''; update(); }
    else if (b.hasAttribute('data-demo-add')) demoAdd();
    else if (b.hasAttribute('data-demo-reset')) { demo = 0; justAdded = -1; renderPreview(); }
    else if (b.hasAttribute('data-next')) { if (canNext()) go(cur + 1); }
    else if (b.hasAttribute('data-back')) go(cur - 1);
    else if (b.hasAttribute('data-soon')) {
      var note = $('[data-soon-note]'); if (note) { note.hidden = false; b.setAttribute('aria-expanded', 'true'); note.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    }
    else if (b.hasAttribute('data-restart')) {
      state = { type: '', name: '', logo: '', color: def.color, icon: def.icon, bg: 'degrade', mode: def.mode, goal: def.goal, reward: def.reward };
      touched = {}; $('[data-logo-input]').value = ''; update(); go(1);
    }
  });
  $('[data-field="name"]').addEventListener('input', function (e) { state.name = e.target.value.slice(0, 28); renderPreview(); renderSummary(); save(); });
  $('[data-field="reward"]').addEventListener('input', function (e) { state.reward = e.target.value.slice(0, 40); touched.reward = 1; renderPreview(); renderSummary(); save(); });
  $('[data-field="color"]').addEventListener('input', function (e) { state.color = e.target.value; touched.color = 1; update(); });
  $('[data-form]').addEventListener('submit', function (e) { e.preventDefault(); });
  $('[data-form]').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.matches('input[type="text"]')) { e.preventDefault(); if (canNext()) go(cur + 1); }
  });

  // logo: lida no navegador, nunca enviada
  var logoErr = $('[data-logo-error]');
  $('[data-logo-input]').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    logoErr.hidden = true;
    if (!f) return;
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(f.type)) { logoErr.textContent = txt('Use uma imagem PNG, JPG, WebP ou SVG.'); logoErr.hidden = false; e.target.value = ''; return; }
    if (f.size > MAX_LOGO) { logoErr.textContent = txt('A imagem tem mais de 2 MB. Escolha uma menor.'); logoErr.hidden = false; e.target.value = ''; return; }
    var rd = new FileReader();
    rd.onload = function () { state.logo = String(rd.result); update(); };
    rd.onerror = function () { logoErr.textContent = txt('Não foi possível ler a imagem.'); logoErr.hidden = false; };
    rd.readAsDataURL(f);
  });

  // ---------- teste do cartão ----------
  var burst = $('[data-burst]');
  var celebrate = function () {
    if (reduce || !burst) return;
    var parts = ['🎉', '🎁', state.icon, '⭐'], out = '';
    for (var i = 0; i < 14; i++) {
      var a = (i / 14) * Math.PI * 2 + Math.random() * .4, d = 90 + Math.random() * 70;
      out += '<span style="--x:' + Math.round(Math.cos(a) * d) + 'px;--y:' + Math.round(Math.sin(a) * d - 30) + 'px;--r:' + Math.round(Math.random() * 360 - 180) + 'deg;--d:' + (i % 4) * 40 + 'ms">' + emo(parts[i % parts.length]) + '</span>';
    }
    burst.innerHTML = out; burst.classList.remove('go'); void burst.offsetWidth; burst.classList.add('go');
  };
  var demoAdd = function () {
    var stamps = state.mode === 'stamps', goal = state.goal;
    var curVal = demo === null ? (stamps ? Math.max(1, Math.round(goal * .4)) : Math.round(goal * .64)) : demo;
    if (curVal >= goal) { demo = 0; justAdded = -1; card.classList.add('redeem'); setTimeout(function () { card.classList.remove('redeem'); }, 500); renderPreview(); return; }
    if (stamps) { justAdded = curVal; demo = curVal + 1; }
    else { demo = Math.min(goal, curVal + Math.max(10, Math.round(goal / 8 / 10) * 10)); }
    renderPreview();
    justAdded = -1; // a animação do carimbo roda só uma vez
    if (demo >= goal) celebrate();
  };

  // cartão que inclina com o mouse, com reflexo de luz
  var tilt = $('[data-tilt]');
  if (tilt && !reduce && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    var raf = 0, tx = 0, ty = 0;
    tilt.addEventListener('pointermove', function (e) {
      var r = tilt.getBoundingClientRect();
      tx = (e.clientX - r.left) / r.width; ty = (e.clientY - r.top) / r.height;
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        tilt.style.setProperty('--ry', ((tx - .5) * 16).toFixed(2) + 'deg');
        tilt.style.setProperty('--rx', ((.5 - ty) * 12).toFixed(2) + 'deg');
        tilt.style.setProperty('--gx', (tx * 100).toFixed(1) + '%');
        tilt.style.setProperty('--gy', (ty * 100).toFixed(1) + '%');
        tilt.classList.add('is-tilting');
      });
    });
    tilt.addEventListener('pointerleave', function () {
      tilt.classList.remove('is-tilting');
      tilt.style.removeProperty('--rx'); tilt.style.removeProperty('--ry');
    });
  }

  // ---------- resumo ----------
  var renderSummary = function () {
    var t = state.type ? byId[state.type] : null;
    var rows = [
      ['Negócio', (state.name.trim() || (t ? t.name : txt('Seu negócio'))) + (t ? ' · ' + t.label : '')],
      ['Logo', txt(state.logo ? 'Enviada' : 'Iniciais do nome')],
      ['Visual', txt({ liso: 'Fundo liso', degrade: 'Fundo degradê', padrao: 'Fundo com padrão' }[state.bg]) + ' · ' + txt('ícone') + ' ' + state.icon],
      ['Programa', state.mode === 'stamps' ? txt('{n} selos (1 por visita ou compra)', { n: state.goal }) : txt('{n} pontos (1 por real gasto)', { n: fmt(state.goal) })],
      ['Prêmio', state.reward.trim() || '—'],
    ];
    $('[data-summary]').innerHTML = rows.map(function (r) {
      return '<div><dt>' + esc(txt(r[0])) + '</dt><dd>' + (r[0] === 'Visual' ? '<i class="dot" style="background:' + esc(state.color) + '"></i>' : '') + esc(r[1]) + '</dd></div>';
    }).join('');
  };

  // ---------- passos ----------
  var steps = $$('[data-step]'), next = $('[data-next]'), backBtn = $('[data-back]'), panel = $('.bld-panel');
  var canNext = function () { return cur !== 1 || !!state.type; };
  var updateNav = function () {
    next.disabled = !canNext();
    next.hidden = cur === STEPS;
    backBtn.hidden = cur === 1;
    $('[data-of]').textContent = txt('{n} de {total}', { n: cur, total: STEPS });
    $('[data-bar]').style.width = (cur / STEPS * 100) + '%';
    $('.bld-bar').setAttribute('aria-valuenow', String(cur));
  };
  var go = function (n) {
    n = Math.max(1, Math.min(STEPS, n));
    if (n === cur) return;
    var dir = n > cur ? 1 : -1;
    steps.forEach(function (s) { s.hidden = Number(s.getAttribute('data-step')) !== n; });
    var now = steps[n - 1];
    now.classList.remove('in-next', 'in-prev'); void now.offsetWidth; now.classList.add(dir > 0 ? 'in-next' : 'in-prev');
    cur = n; updateNav();
    var top = panel.getBoundingClientRect().top;
    if (top < 70 || top > window.innerHeight * .6) window.scrollTo({ top: window.scrollY + top - 84, behavior: 'smooth' });
    var focusEl = now.querySelector('input[type="text"]') || now.querySelector('legend');
    if (focusEl && focusEl.tagName === 'INPUT' && window.matchMedia('(min-width: 900px)').matches) focusEl.focus({ preventScroll: true });
  };

  update();
})();
