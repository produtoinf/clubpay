/* ClubPay — melhorias progressivas (o site funciona sem JavaScript). */
(function () {
  'use strict';
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------- Elementos que surgem durante o scroll ----------
  var reveals = $$('.reveal');
  var showAll = function () { reveals.forEach(function (el) { el.classList.add('is-visible'); }); };
  try {
    if (reduceMotion || !('IntersectionObserver' in window)) {
      showAll();
    } else {
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.01 });
      reveals.forEach(function (el) { io.observe(el); });
    }
  } catch (err) {
    showAll();
  }
  window.__clubpayReady = true;

  // ---------- Barra de progresso de leitura ----------
  var bar = document.querySelector('.scroll-progress');
  if (bar && !reduceMotion) {
    var ticking = false;
    var update = function () {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.setProperty('--p', max > 0 ? Math.min(1, window.scrollY / max) : 0);
      ticking = false;
    };
    window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  // ---------- Vídeo: toca sozinho (mudo) quando aparece na tela e pausa ao sair ----------
  var demo = document.querySelector('video[data-autoplay]');
  var soundBtn = document.querySelector('[data-video-sound]');
  if (demo && soundBtn) {
    // o navegador só deixa tocar sozinho sem som: o botão recomeça o vídeo com narração
    soundBtn.hidden = false;
    soundBtn.addEventListener('click', function () {
      demo.muted = false; demo.currentTime = 0;
      var pr = demo.play(); if (pr && pr.catch) pr.catch(function () {});
    });
    demo.addEventListener('volumechange', function () { soundBtn.hidden = !demo.muted; });
  }
  if (demo) {
    if (reduceMotion) {
      demo.removeAttribute('loop');
    } else if ('IntersectionObserver' in window) {
      var userPaused = false;
      demo.addEventListener('pause', function () { if (!demo.__auto) userPaused = true; demo.__auto = false; });
      demo.addEventListener('play', function () { userPaused = false; });
      new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (e.isIntersecting && !userPaused) { var pr = demo.play(); if (pr && pr.catch) pr.catch(function () {}); }
          else if (!e.isIntersecting && !demo.paused) { demo.__auto = true; demo.pause(); }
        });
      }, { threshold: 0.45 }).observe(demo);
    }
  }

  // ---------- Hero: celular "deita" e endireita, texto sobe ao rolar ----------
  var hero = document.querySelector('.hero');
  if (hero && document.querySelector('.hero-stack') && !reduceMotion) {
    var heroTick = false;
    var heroUpdate = function () {
      var y = window.scrollY, vh = window.innerHeight || 800;
      hero.style.setProperty('--hs', Math.min(1, y / (vh * 0.55)).toFixed(3));
      hero.style.setProperty('--hp', Math.min(1, y / (vh * 0.9)).toFixed(3));
      heroTick = false;
    };
    window.addEventListener('scroll', function () { if (!heroTick) { heroTick = true; requestAnimationFrame(heroUpdate); } }, { passive: true });
    window.addEventListener('resize', heroUpdate);
    heroUpdate();
  }

  // ---------- Cabeçalho: estado "rolado" e link da seção atual ----------
  var header = document.querySelector('.site-header');
  if (header) {
    var darkHero = document.querySelector('.landing .hero');
    var setScrolled = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 16);
      // Sobre a parte preta do hero o cabeçalho fica escuro; depois, claro
      header.classList.toggle('on-dark', !!darkHero && window.scrollY < darkHero.offsetHeight * 0.42);
    };
    window.addEventListener('scroll', setScrolled, { passive: true });
    setScrolled();
    var navLinks = Array.prototype.slice.call(document.querySelectorAll('.nav-links a[href*="#"]'));
    if (navLinks.length && 'IntersectionObserver' in window) {
      var byId = {};
      navLinks.forEach(function (a) { byId[a.getAttribute('href').split('#')[1]] = a; });
      var no = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          navLinks.forEach(function (a) { a.classList.toggle('is-current', a === byId[e.target.id]); });
        });
      }, { rootMargin: '-45% 0px -50% 0px' });
      Object.keys(byId).forEach(function (id) { var el = document.getElementById(id); if (el) no.observe(el); });
    }
  }

  // ---------- Indicador da seção atual ----------
  var dots = $$('[data-dot]');
  if (dots.length && 'IntersectionObserver' in window) {
    var so = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        dots.forEach(function (d) {
          var on = d.getAttribute('href') === '#' + e.target.id;
          d.classList.toggle('is-active', on);
          if (on) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
        });
      });
    }, { rootMargin: '-45% 0px -50% 0px' });
    $$('[data-section]').forEach(function (s) { so.observe(s); });
  }

  // ---------- Menu lateral no celular ----------
  var toggle = document.querySelector('[data-menu-toggle]');
  var sidebar = document.getElementById('sidebar');
  if (toggle && sidebar) {
    toggle.addEventListener('click', function () {
      var open = sidebar.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
      if (open) { var first = sidebar.querySelector('a'); if (first) first.focus(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) { sidebar.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.focus(); }
    });
  }

  // ---------- Confirmações e prevenção de envio duplo ----------
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var btn = e.submitter || form.querySelector('[type="submit"]');
    var msg = btn && btn.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) { e.preventDefault(); return; }
    if (form.method.toLowerCase() === 'post') {
      if (form.dataset.sending) { e.preventDefault(); return; }
      form.dataset.sending = '1';
      if (btn) btn.setAttribute('aria-busy', 'true');
    }
  });

  // ---------- Tooltip do gráfico ----------
  $$('.chart-box').forEach(function (box) {
    var tip = box.querySelector('.chart-tip');
    $$('.bar-group', box).forEach(function (g) {
      g.setAttribute('tabindex', '0');
      var show = function (ev) {
        var r = box.getBoundingClientRect();
        var gr = g.getBoundingClientRect();
        tip.textContent = g.getAttribute('data-tip');
        tip.hidden = false;
        tip.style.left = (gr.left - r.left + gr.width / 2) + 'px';
        tip.style.top = (ev && ev.clientY ? ev.clientY - r.top : 20) + 'px';
        g.classList.add('is-hover');
      };
      var hide = function () { tip.hidden = true; g.classList.remove('is-hover'); };
      g.addEventListener('mousemove', show); g.addEventListener('focus', show);
      g.addEventListener('mouseleave', hide); g.addEventListener('blur', hide);
    });
  });

  // ---------- Prévia ao vivo do cartão ----------
  var pform = document.querySelector('[data-preview-form]');
  var pcard = document.querySelector('[data-preview-card] .pass');
  if (pform && pcard) {
    pform.addEventListener('input', function (e) {
      var k = e.target.getAttribute('data-preview');
      if (k === 'bg') pcard.style.setProperty('--pass-bg', e.target.value);
      if (k === 'fg') pcard.style.setProperty('--pass-fg', e.target.value);
      if (k === 'label') pcard.style.setProperty('--pass-label', e.target.value);
      if (k === 'name') { var n = pcard.querySelector('.pass-logo span:last-child'); if (n) n.textContent = e.target.value; }
    });
  }

  // ---------- Tipo de programa: mostra só o campo da unidade escolhida ----------
  var modePick = document.querySelector('[data-mode-pick]');
  if (modePick) {
    var syncMode = function () {
      var checked = modePick.querySelector('input:checked');
      var mode = checked ? checked.value : 'points';
      document.querySelectorAll('[data-mode-only]').forEach(function (el) {
        el.hidden = el.getAttribute('data-mode-only') !== mode;
      });
    };
    modePick.addEventListener('change', syncMode);
    syncMode();
  }

  // ---------- Upload do logotipo (PNG em base64) ----------
  var lform = document.querySelector('[data-logo-form]');
  if (lform) {
    var input = lform.querySelector('[data-logo-input]');
    var hidden = lform.querySelector('[data-logo-data]');
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      if (!f) return;
      if (f.type !== 'image/png' || f.size > 512 * 1024) { alert('Envie um PNG de até 512 KB.'); input.value = ''; return; }
      var reader = new FileReader();
      reader.onload = function () { hidden.value = reader.result; };
      reader.readAsDataURL(f);
    });
    input.removeAttribute('name');
  }

  // ---------- Permissões padrão ao trocar a função ----------
  var DEFAULTS = {
    staff: ['customers.view', 'customers.edit', 'transactions.earn', 'transactions.redeem'],
    admin: ['customers.view', 'customers.edit', 'cards.manage', 'transactions.earn', 'transactions.redeem', 'transactions.adjust', 'program.edit', 'reports.view', 'reports.export', 'notifications.send', 'audit.view'],
  };
  $$('[data-role-select]').forEach(function (sel) {
    sel.addEventListener('change', function () {
      var list = DEFAULTS[sel.value] || [];
      $$('input[name="permissions"]', sel.form).forEach(function (cb) { cb.checked = list.indexOf(cb.value) >= 0; });
    });
  });

  // ---------- Leitura de QR pela câmera (quando o navegador suporta BarcodeDetector) ----------
  var scanBtn = document.querySelector('[data-scan]');
  if (scanBtn && 'BarcodeDetector' in window && navigator.mediaDevices) {
    scanBtn.hidden = false;
    scanBtn.addEventListener('click', function () {
      var video = document.querySelector('[data-scan-video]');
      var target = document.querySelector('[data-scan-target]');
      var detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }).then(function (stream) {
        video.srcObject = stream; video.hidden = false; video.play();
        var stop = function () { stream.getTracks().forEach(function (t) { t.stop(); }); video.hidden = true; };
        var tick = function () {
          detector.detect(video).then(function (codes) {
            if (codes.length) { stop(); target.value = codes[0].rawValue; target.form.submit(); }
            else requestAnimationFrame(tick);
          }).catch(function () { requestAnimationFrame(tick); });
        };
        tick();
      }).catch(function () { alert('Não foi possível acessar a câmera.'); });
    });
  }
})();
