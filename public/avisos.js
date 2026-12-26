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
  // ---------- Som ----------
  // O navegador só libera o áudio depois de um clique ou tecla na página: preparamos no primeiro que acontecer.
  var ac = null;
  var audio = function () {
    var A = window.AudioContext || window.webkitAudioContext;
    if (!ac && A) ac = new A();
    return ac && ac.state !== 'running' ? ac.resume() : Promise.resolve();
  };
  var unlock = function () { audio().catch(function () { /* tenta no próximo clique */ }); };
  ['pointerup', 'keydown', 'touchend'].forEach(function (ev) { document.addEventListener(ev, unlock, { passive: true }); });
  var ring = function () {
    var out = ac.createGain(); out.gain.value = .9; out.connect(ac.destination);
    [[784, 0], [988, .15], [1319, .3], [784, .95], [988, 1.1], [1319, 1.25]].forEach(function (t) { // duas vezes, três notas
      [[1, .34], [2, .1]].forEach(function (h) {
        var o = ac.createOscillator(), g = ac.createGain(), at = ac.currentTime + .02 + t[1];
        o.type = 'triangle'; o.frequency.value = t[0] * h[0]; o.connect(g); g.connect(out);
        g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(h[1], at + .015); g.gain.exponentialRampToValueAtTime(.0001, at + .5);
        o.start(at); o.stop(at + .52);
      });
    });
    bell.setAttribute('data-tocou', String(Number(bell.getAttribute('data-tocou') || 0) + 1));
  };
  var beep = function () {
    var asked = Date.now();
    try { audio().then(function () { if (ac && ac.state === 'running' && Date.now() - asked < 3000) ring(); }).catch(function () { /* áudio bloqueado */ }); } catch (e) { /* sem áudio */ }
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

  // ---------- Conversa e listas abertas se atualizam sem recarregar (o texto que a pessoa digita fica) ----------
  var isLive = !!document.querySelector('[data-live]'), stale = false, loading = false;
  var refresh = function () {
    if (!isLive) return;
    stale = true;
    if (document.hidden || loading) return; // aba escondida: atualiza quando a pessoa voltar, para não marcar como lida sem ver
    loading = true; stale = false;
    fetch(location.href, { credentials: 'same-origin', redirect: 'manual' }).then(function (r) { return r.ok ? r.text() : null; }).then(function (t) {
      if (!t) return;
      var fresh = new DOMParser().parseFromString(t, 'text/html').querySelectorAll('[data-live]');
      document.querySelectorAll('[data-live]').forEach(function (el, i) {
        if (!fresh[i] || el.innerHTML === fresh[i].innerHTML) return;
        el.innerHTML = fresh[i].innerHTML;
        if (el.hasAttribute('data-chat-scroll')) el.scrollTop = el.scrollHeight;
      });
    }).catch(function () { stale = true; }).then(function () { loading = false; if (stale && !document.hidden) setTimeout(refresh, 1500); });
  };

  var stream = null;
  var stop = function () { clearInterval(timer); if (stream) stream.close(); };
  var check = function () {
    return fetch(url, { credentials: 'same-origin', redirect: 'manual', headers: { accept: 'application/json' } }).then(function (r) {
      if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403) { stop(); return null; } // saiu da conta
      return r.ok ? r.json() : null;
    }).then(function (d) {
      if (!d) return;
      paint(d.n);
      if (d.last <= last) return;
      last = d.last;
      if (d.last > stored()) { store(d.last); beep(); } // com várias abas abertas, só uma toca
      if (here !== d.url && here !== bell.getAttribute('href')) show(d);
      refresh();
    }).catch(function () { /* sem internet: tenta na próxima */ });
  };
  // Na hora, pela conexão aberta; a consulta a cada 10 s cobre queda de conexão.
  if ('EventSource' in window) {
    stream = new EventSource(url + '/vivo');
    stream.onmessage = function () { check().then(refresh); };
  }
  timer = setInterval(check, 10000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { check(); if (stale) refresh(); } });
  window.addEventListener('pagehide', function () { if (stream) stream.close(); });
  window.addEventListener('pageshow', function (e) { if (e.persisted) location.reload(); });

  var test = document.querySelector('[data-aviso-som]');
  if (test) test.addEventListener('click', beep);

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
