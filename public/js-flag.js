/* Roda no <head>, antes de pintar a página:
 * 1) aplica o tema salvo (claro, escuro ou automático) sem piscar;
 * 2) ativa as animações de entrada. Se o app.js não assumir em 2 s (falha de carga ou erro), mostra tudo. */
(function () {
  var root = document.documentElement;
  var KEY = 'clubpay:tema';
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var read = function () { try { return localStorage.getItem(KEY) || 'escuro'; } catch (e) { return 'escuro'; } };
  var apply = function (pref) {
    var dark = pref === 'escuro' || (pref === 'auto' && mq && mq.matches);
    root.setAttribute('data-theme', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', dark ? '#0a0a0b' : '#5c2d0e');
  };
  // As páginas públicas têm um único visual (preto e laranja); a escolha de tema vale só no painel.
  var isPanel = /^\/app(\/|$)/.test(location.pathname);
  var current = function () { return isPanel ? read() : 'escuro'; };
  apply(current());
  if (mq) {
    var onChange = function () { if (current() === 'auto') apply('auto'); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  window.__clubpayTheme = {
    get: read,
    set: function (pref) { try { localStorage.setItem(KEY, pref); } catch (e) { /* modo privado */ } apply(pref); },
  };

  root.classList.add('js');
  setTimeout(function () { if (!window.__clubpayReady) root.classList.toggle('js', false); }, 2000);
})();
