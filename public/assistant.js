/* Assistente de IA: janela de conversa do site e do painel. */
(function () {
  var root = document.querySelector('[data-ia]');
  if (!root || !window.fetch || !window.TextDecoder) return;
  var $ = function (s) { return root.querySelector(s); };
  var box = $('[data-ia-box]'), log = $('[data-ia-log]'), tips = $('[data-ia-tips]'), form = $('[data-ia-form]'), input = form.querySelector('textarea'), open = $('[data-ia-open]');
  var KEY = 'clubpay_ia' + (root.classList.contains('in-panel') ? '_painel' : ''), chat = [], running = null;
  var say = function (k) { return $('[data-ia-' + k + ']').textContent; };
  root.hidden = false;

  // Só texto: nada da resposta vira HTML. Endereços do ClubPay viram links.
  function fill(el, text) {
    el.textContent = '';
    var re = /(?:https:\/\/sejaclubpay\.com\.br)?(\/(?:app(?:\/[a-z]+)?|cadastro|entrar|crie-seu-cartao))(?![\w\/-])/g, at = 0, m;
    text = text.replace(/\*\*/g, '');
    while ((m = re.exec(text))) {
      if (m[0].charAt(0) === '/' && /[\w.]/.test(text.charAt(m.index - 1))) continue;
      el.appendChild(document.createTextNode(text.slice(at, m.index)));
      var a = document.createElement('a');
      a.href = m[1]; a.textContent = m[0]; el.appendChild(a);
      at = m.index + m[0].length;
    }
    el.appendChild(document.createTextNode(text.slice(at)));
  }
  function add(text, mine) {
    var p = document.createElement('p');
    p.className = 'ia-msg' + (mine ? ' is-me' : '');
    if (mine) p.textContent = text; else fill(p, text);
    log.appendChild(p);
    log.scrollTop = log.scrollHeight;
    return p;
  }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(chat)); } catch (e) { /* sem espaço: segue sem guardar */ } }
  function toggle(on) {
    box.hidden = !on; root.classList.toggle('is-open', on); open.setAttribute('aria-expanded', on);
    if (on) { log.scrollTop = log.scrollHeight; input.focus(); } else open.focus();
  }
  function grow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; }
  function reset() {
    if (running) running.abort();
    running = null; chat = []; save(); root.classList.remove('is-busy');
    Array.prototype.forEach.call(log.querySelectorAll('.ia-msg:not(:first-child)'), function (p) { log.removeChild(p); });
    tips.hidden = false; input.focus();
  }

  function send(q) {
    q = q.trim();
    if (!q || running) return;
    tips.hidden = true;
    chat.push({ role: 'user', content: q });
    add(q, true);
    input.value = ''; grow();
    var p = add(say('wait')), text = '', ctl = running = new AbortController();
    p.classList.add('is-wait'); root.classList.add('is-busy');
    var stop = function (msg) { // erro: mostra o aviso e tira a pergunta da conversa, para a próxima não ir quebrada
      chat.pop(); p.classList.remove('is-wait'); p.classList.add('is-error'); p.textContent = msg; if (!input.value) { input.value = q; grow(); }
    };
    fetch('/assistente', { method: 'POST', credentials: 'same-origin', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ painel: root.classList.contains('in-panel'), messages: chat.slice(-11) }) })
      .then(function (r) {
        if (r.status === 429) return stop(say('busy'));
        if (!r.ok || !r.body) return stop(say('fail'));
        var rd = r.body.getReader(), dec = new TextDecoder();
        return (function next() {
          return rd.read().then(function (c) {
            if (ctl.signal.aborted) return;
            text += dec.decode(c.value || new Uint8Array(), { stream: !c.done });
            var end = text.indexOf('\u0000'), flag = end < 0 ? '' : text.slice(end + 1), shown = end < 0 ? text : text.slice(0, end);
            if (shown.trim()) {
              var near = log.scrollHeight - log.scrollTop - log.clientHeight < 60;
              p.classList.remove('is-wait'); fill(p, shown);
              if (near) log.scrollTop = log.scrollHeight;
            }
            if (!c.done) return next();
            if (flag === 'ok' && shown.trim()) { chat.push({ role: 'assistant', content: shown }); save(); } else stop(say(flag === 'refused' ? 'refused' : 'fail'));
          });
        })();
      })
      .catch(function () { if (!ctl.signal.aborted) stop(say('fail')); })
      .then(function () { if (running === ctl) { running = null; root.classList.remove('is-busy'); } });
  }

  try { chat = JSON.parse(sessionStorage.getItem(KEY)) || []; } catch (e) { chat = []; }
  if (chat.length) { tips.hidden = true; chat.forEach(function (m) { add(m.content, m.role === 'user'); }); }
  open.addEventListener('click', function () { toggle(box.hidden); });
  $('[data-ia-close]').addEventListener('click', function () { toggle(false); });
  $('[data-ia-reset]').addEventListener('click', reset);
  tips.addEventListener('click', function (e) { if (e.target.tagName === 'BUTTON') send(e.target.textContent); });
  form.addEventListener('submit', function (e) { e.preventDefault(); send(input.value); });
  input.addEventListener('input', grow);
  input.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } });
  box.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
})();
