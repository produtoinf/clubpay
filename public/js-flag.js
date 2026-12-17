/* Ativa as animações de entrada. Se o app.js não assumir em 2 s (falha de carga ou erro), mostra tudo. */
(function () {
  var root = document.documentElement;
  root.classList.add('js');
  setTimeout(function () { if (!window.__clubpayReady) root.classList.toggle('js', false); }, 2000);
})();
