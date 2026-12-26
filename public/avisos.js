/* ClubPay — sino dos chamados: número, aviso na tela, som e título da aba, sem recarregar a página. */
(function () {
  'use strict';
  var bell = document.querySelector('[data-aviso]');
  if (!bell) return;
  var url = bell.getAttribute('data-aviso'), key = 'cp-aviso:' + bell.getAttribute('data-aviso-de');
  var item = JSON.parse(bell.getAttribute('data-aviso-item'));
  var title = document.title, here = location.pathname, timer = null, toast = null, last = item.last;
  var stored = function () { try { return Number(localStorage.getItem(key)) || 0; } catch (e) { return 0; } };
  var store = function (v) { try { localStorage.setItem(key, String(v)); } catch (e) { /* sem armazenamento */ } };

  var paint = function (n) {
    document.querySelectorAll('[data-aviso-n]').forEach(function (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; });
    document.title = (n ? '(' + n + ') ' : '') + title;
  };
  var beep = function () { // o navegador só deixa tocar depois do primeiro clique na página
    try {
      var A = window.AudioContext || window.webkitAudioContext, ac = new A();
      if (ac.state !== 'running') { ac.close(); return; }
      [[880, 0], [1175, .14]].forEach(function (t) {
        var o = ac.createOscillator(), g = ac.createGain(), at = ac.currentTime + t[1];
        o.frequency.value = t[0]; o.connect(g); g.connect(ac.destination);
        g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.16, at + .02); g.gain.exponentialRampToValueAtTime(.0001, at + .32);
        o.start(at); o.stop(at + .34);
      });
      setTimeout(function () { ac.close(); }, 900);
    } catch (e) { /* sem som */ }
  };
  var region = document.createElement('div');
  region.className = 'aviso-area'; region.setAttribute('role', 'status');
  document.body.appendChild(region);
  var show = function (d) {
    if (toast) toast.remove();
    toast = document.createElement('div'); toast.className = 'aviso-toast';
    var a = document.createElement('a'), b = document.createElement('strong'), s = document.createElement('span'), go = document.createElement('em'), x = document.createElement('button');
    a.href = d.url; b.textContent = d.title; s.textContent = d.body; go.textContent = 'Abrir conversa';
    a.appendChild(b); a.appendChild(s); a.appendChild(go);
    x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Fechar aviso');
    x.addEventListener('click', function () { toast.remove(); });
    toast.appendChild(a); toast.appendChild(x); region.appendChild(toast);
  };

  // Chegou algo desde a última visita? Nas telas de suporte a pessoa já está vendo.
  paint(item.n);
  if (item.last > stored()) {
    if (here !== bell.getAttribute('href') && here !== item.url) show(item);
    store(item.last);
  }

  var check = function () {
    fetch(url, { credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } }).then(function (r) {
      if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403) { clearInterval(timer); return null; } // saiu da conta
      return r.ok ? r.json() : null;
    }).then(function (d) {
      if (!d) return;
      paint(d.n);
      if (d.last <= last) return;
      last = d.last;
      if (d.last > stored()) { store(d.last); beep(); } // com várias abas abertas, só uma toca
      var input = document.querySelector('[data-chat-input]');
      // Na própria conversa (sem texto digitado) ou na fila da equipe, a página se atualiza sozinha.
      if ((here === d.url && !(input && input.value)) || here === '/adm/chamados') { location.reload(); return; }
      show(d);
    }).catch(function () { /* sem internet: tenta na próxima */ });
  };
  timer = setInterval(check, 30000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });

  // Desativar as notificações neste aparelho
  var off = document.querySelector('[data-aviso-off]');
  if (off) off.addEventListener('click', function () {
    var box = off.closest('[data-push]');
    off.disabled = true;
    navigator.serviceWorker.getRegistration('/').then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).then(function (sub) {
      if (!sub) return null;
      return fetch(box.getAttribute('data-push'), { method: 'POST', credentials: 'same-origin', body: new URLSearchParams({ _csrf: box.querySelector('[name="_csrf"]').value, off: '1', endpoint: sub.endpoint }) })
        .then(function (r) { if (!r.ok) throw new Error('aviso ' + r.status); });
    }).then(function () {
      try { localStorage.removeItem('cp-push:' + box.getAttribute('data-push-flag')); } catch (e) { /* sem armazenamento */ }
      location.reload();
    }).catch(function () { off.disabled = false; });
  });
})();
