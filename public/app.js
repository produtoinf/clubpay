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

  // ---------- Engrenagem de aparência (claro / escuro / automático) ----------
  var themeApi = window.__clubpayTheme;
  $$('[data-theme-pick]').forEach(function (pick) {
    if (!themeApi) return;
    var btn = pick.querySelector('[data-theme-btn]');
    var menu = pick.querySelector('[role="menu"]');
    var items = $$('[data-theme-set]', pick);
    pick.hidden = false;
    var mark = function () {
      var cur = themeApi.get();
      items.forEach(function (it) { it.setAttribute('aria-checked', it.getAttribute('data-theme-set') === cur ? 'true' : 'false'); });
    };
    var close = function (focusBtn) {
      if (menu.hidden) return;
      menu.hidden = true; btn.setAttribute('aria-expanded', 'false');
      if (focusBtn) btn.focus();
    };
    var open = function () {
      mark(); menu.hidden = false; btn.setAttribute('aria-expanded', 'true');
      var sel = items.filter(function (i) { return i.getAttribute('aria-checked') === 'true'; })[0] || items[0];
      sel.focus();
    };
    btn.addEventListener('click', function (e) { e.stopPropagation(); if (menu.hidden) open(); else close(false); });
    items.forEach(function (it, i) {
      it.addEventListener('click', function () {
        var root = document.documentElement;
        if (!reduceMotion) { root.classList.add('theme-anim'); setTimeout(function () { root.classList.toggle('theme-anim', false); }, 350); }
        themeApi.set(it.getAttribute('data-theme-set'));
        try { document.dispatchEvent(new CustomEvent('clubpay:theme')); } catch (err) { /* navegador antigo */ }
        mark(); close(true);
      });
      it.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length].focus();
        }
      });
    });
    document.addEventListener('click', function (e) { if (!pick.contains(e.target)) close(false); });
    pick.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(true); });
    pick.addEventListener('focusout', function (e) { if (e.relatedTarget && !pick.contains(e.relatedTarget)) close(false); });
  });

  // ---------- Planos: alternância mensal/anual sem recarregar ----------
  $$('[data-pricing]').forEach(function (box) {
    // Clicar (ou chegar pelo teclado) num cartão de plano o seleciona: a luz passa a girar em volta dele.
    var planCards = $$('.plan[data-plan]', box);
    var pickPlan = function (card) { planCards.forEach(function (c) { c.classList.toggle('is-selected', c === card); }); };
    planCards.forEach(function (card) {
      card.addEventListener('click', function () { pickPlan(card); });
      card.addEventListener('focusin', function () { pickPlan(card); });
    });
    $$('[data-set-cycle]', box).forEach(function (opt) {
      opt.addEventListener('click', function (ev) {
        ev.preventDefault();
        var c = opt.getAttribute('data-set-cycle');
        box.setAttribute('data-cycle', c);
        $$('[data-set-cycle]', box).forEach(function (o) { o.setAttribute('aria-pressed', o === opt ? 'true' : 'false'); });
        $$('[data-cycle-input]', box).forEach(function (i) { i.value = c; });
        $$('[data-cycle-link]', box).forEach(function (a) { a.setAttribute('href', a.getAttribute('data-cycle-link') + '&ciclo=' + c); });
      });
    });
  });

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

  // ---------- Leitura de QR pela câmera ----------
  // Usa o leitor nativo (BarcodeDetector, Chrome no Android) quando existe. No Safari do iPhone e no Firefox,
  // que não têm, carrega o jsQR (public/vendor) só na hora de ler.
  var scanBtn = document.querySelector('[data-scan]');
  if (scanBtn && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    scanBtn.hidden = false;
    var scanLabel = scanBtn.textContent, scanStop = null;
    var loadJsQR = function () {
      return new Promise(function (ok, fail) {
        if (window.jsQR) return ok(window.jsQR);
        var s = document.createElement('script');
        s.src = scanBtn.getAttribute('data-jsqr'); s.onload = function () { ok(window.jsQR); }; s.onerror = fail;
        document.head.appendChild(s);
      });
    };
    var nativeDetector = function () {
      try { return 'BarcodeDetector' in window ? new window.BarcodeDetector({ formats: ['qr_code'] }) : null; } catch (e) { return null; }
    };
    scanBtn.addEventListener('click', function () {
      if (scanStop) { scanStop(); return; }
      var video = document.querySelector('[data-scan-video]');
      var target = document.querySelector('[data-scan-target]');
      var detector = nativeDetector();
      var ready = detector ? Promise.resolve(null) : loadJsQR();
      ready.then(function (jsQR) {
        return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }).then(function (stream) {
          var done = false;
          video.srcObject = stream; video.hidden = false; video.play();
          scanBtn.textContent = 'Parar câmera';
          scanStop = function () { done = true; stream.getTracks().forEach(function (t) { t.stop(); }); video.hidden = true; scanBtn.textContent = scanLabel; scanStop = null; };
          var found = function (value) { if (done) return; scanStop(); target.value = value; target.form.submit(); };
          var canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
          var tick = function () {
            if (done) return;
            if (detector) {
              detector.detect(video).then(function (codes) { if (codes.length) found(codes[0].rawValue); else requestAnimationFrame(tick); })
                .catch(function () { requestAnimationFrame(tick); });
              return;
            }
            if (video.readyState >= 2 && video.videoWidth) {
              var k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
              var w = canvas.width = Math.round(video.videoWidth * k), h = canvas.height = Math.round(video.videoHeight * k);
              ctx.drawImage(video, 0, 0, w, h);
              var code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
              if (code && code.data) return found(code.data);
            }
            requestAnimationFrame(tick);
          };
          tick();
        });
      }).catch(function () { alert('Não foi possível acessar a câmera. Confira se o navegador tem permissão para usar a câmera.'); });
    });
  }
  // ---------- Topo: carteira de demonstração (clique traz o cartão para a frente) ----------
  var wallet = document.querySelector('[data-wallet-cards]');
  if (wallet) {
    var wCards = $$('.hw-card', wallet), wStage = wallet.closest('.hw-stage');
    wCards.forEach(function (c, i) {
      c.style.setProperty('--n', i);
      // depois da entrada, solta a animação para não travar o transform das trocas
      c.addEventListener('animationend', function () { c.style.animation = 'none'; }, { once: true });
    });
    var openCard = function (card) {
      if (card.classList.contains('is-open')) return;
      var before = wCards.map(function (c) { return c.getBoundingClientRect().top; });
      var cur = wallet.querySelector('.hw-card.is-open');
      if (cur) { cur.classList.remove('is-open'); cur.setAttribute('aria-expanded', 'false'); }
      card.classList.add('is-open'); card.setAttribute('aria-expanded', 'true');
      wallet.appendChild(card); // o cartão escolhido vai para a frente; os outros mantêm a ordem
      if (reduceMotion) return;
      wCards.forEach(function (c, i) {
        var dy = before[i] - c.getBoundingClientRect().top;
        if (!dy) return;
        c.style.transition = 'none'; c.style.transform = 'translateY(' + dy + 'px)';
        c.getBoundingClientRect();
        c.style.transition = 'transform .6s cubic-bezier(.2,.8,.2,1)'; c.style.transform = '';
        setTimeout(function () { c.style.transition = ''; }, 650);
      });
    };
    wallet.addEventListener('click', function (e) {
      var card = e.target.closest('.hw-card'); if (!card) return;
      if (wStage) wStage.classList.add('touched');
      openCard(card);
    });
  }

  // ---------- Cartões que aparecem aos poucos conforme a rolagem ----------
  var cards = $$('.scroll-card');
  if (cards.length) {
    var cardTick = false;
    var easeOut = function (x) { return 1 - Math.pow(1 - x, 3); };
    var updCards = function () {
      cardTick = false;
      var vh = window.innerHeight;
      cards.forEach(function (el) {
        // posição de layout (sem a animação do próprio cartão, que o desloca)
        var box = el.parentNode, top = box.getBoundingClientRect().top + el.offsetTop - box.offsetTop;
        // cartões mais à direita entram um pouco depois (efeito cascata)
        var lag = box.offsetWidth ? (el.offsetLeft - box.offsetLeft) / box.offsetWidth : 0;
        var start = vh * 1.02 - lag * vh * .16, span = vh * .42;
        var p = reduceMotion ? 1 : Math.max(0, Math.min(1, (start - top) / span));
        var v = easeOut(p).toFixed(3);
        if (el.__p !== v) { el.__p = v; el.style.setProperty('--p', v); el.classList.toggle('is-done', p >= 1); }
      });
    };
    var onCards = function () { if (!cardTick) { cardTick = true; requestAnimationFrame(updCards); } };
    window.addEventListener('scroll', onCards, { passive: true });
    window.addEventListener('resize', onCards);
    updCards();
  }

  // ---------- Profundidade ao rolar: fundo contínuo, poeira em 3D e seções que chegam de longe ----------
  var depth = document.querySelector('.depth');
  if (depth) {
    var root = document.documentElement;
    var frame = document.querySelector('.hx-frame');
    var stage = document.querySelector('.hw .hw-stage');
    var secs = $$('main > section:not(.hw), .site-footer');
    if (!reduceMotion) secs.forEach(function (el) { el.classList.add('depth-sec'); });
    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    var smooth = function (t) { return t * t * (3 - 2 * t); };
    var lastY = window.scrollY, speed = 0, dTick = false;

    var updDepth = function () {
      dTick = false;
      var y = window.scrollY, vh = window.innerHeight;
      var max = Math.max(1, root.scrollHeight - vh);
      root.style.setProperty('--sy', (y / max).toFixed(4));
      if (reduceMotion) return;
      if (frame) root.style.setProperty('--hp', smooth(clamp(y / (frame.offsetHeight * .9))).toFixed(4));
      if (stage) {
        var st = stage.getBoundingClientRect().top;
        stage.style.setProperty('--sp', smooth(clamp((vh * 1.05 - st) / (vh * .7))).toFixed(4));
      }
      secs.forEach(function (el) {
        // posição sem o efeito aplicado: usa o topo do layout
        var top = el.offsetTop - y, h = el.offsetHeight, bottom = top + h;
        var enter = smooth(clamp((vh - top) / (vh * .75)));          // 0 longe → 1 chegou
        var leave = smooth(clamp((vh * .35 - bottom) / (vh * .5)));  // 0 na tela → 1 passou
        var s = (.9 + enter * .1) + leave * .06;
        var o = (.15 + enter * .85) * (1 - leave * .75);
        var dy = (1 - enter) * 60 - leave * 30;
        var key = s.toFixed(3) + o.toFixed(3) + dy.toFixed(1);
        if (el.__dk === key) return;
        el.__dk = key;
        el.style.setProperty('--ds', s.toFixed(4));
        el.style.setProperty('--do', o.toFixed(3));
        el.style.setProperty('--dy', dy.toFixed(1) + 'px');
      });
    };
    var onDepth = function () {
      var y = window.scrollY;
      speed += Math.abs(y - lastY);
      lastY = y;
      if (!dTick) { dTick = true; requestAnimationFrame(updDepth); }
    };
    window.addEventListener('scroll', onDepth, { passive: true });
    window.addEventListener('resize', onDepth);
    updDepth();

    // Poeira luminosa: partículas em 3D que vêm na direção da tela; a rolagem acelera a viagem.
    var cv = depth.querySelector('.depth-dust');
    var ctx = cv && cv.getContext && cv.getContext('2d');
    if (ctx) {
      var W = 0, H = 0, dpr = 1, parts = [];
      var N = window.innerWidth < 700 ? 55 : 110;
      var spawn = function (p, far) {
        p.x = (Math.random() * 2 - 1) * 1.4;
        p.y = (Math.random() * 2 - 1) * 1.1;
        p.z = far ? .9 + Math.random() * .1 : .05 + Math.random() * .95;
        p.warm = Math.random() < .55;
        p.r = .5 + Math.random() * 1.1;
        return p;
      };
      for (var k = 0; k < N; k++) parts.push(spawn({}, false));
      var size = function () {
        dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        W = cv.clientWidth; H = cv.clientHeight;
        cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      };
      var draw = function (dz) {
        ctx.clearRect(0, 0, W, H);
        var cx = W / 2, cy = H * .45, f = Math.min(W, H) * .55;
        for (var i = 0; i < parts.length; i++) {
          var p = parts[i];
          p.z -= dz;
          if (p.z < .04) spawn(p, true);
          var sx = cx + p.x / p.z * f, sy2 = cy + p.y / p.z * f;
          if (sx < -20 || sx > W + 20 || sy2 < -20 || sy2 > H + 20) { spawn(p, true); continue; }
          var a = Math.min(1, (1 - p.z) * 1.4) * .55;
          var r = p.r / p.z * .6;
          ctx.fillStyle = p.warm ? 'rgba(255,150,70,' + a.toFixed(3) + ')' : 'rgba(255,240,225,' + (a * .8).toFixed(3) + ')';
          ctx.beginPath(); ctx.arc(sx, sy2, Math.min(r, 3.2), 0, 6.283); ctx.fill();
        }
      };
      size();
      window.addEventListener('resize', size);
      if (reduceMotion) { draw(0); }
      else {
        var vel = 0, running = true;
        var loop = function () {
          if (!running) return;
          // rolagem acumulada vira velocidade, que decai suavemente
          vel += speed * .000012; speed = 0;
          vel *= .92;
          draw(.0009 + Math.min(vel, .03));
          requestAnimationFrame(loop);
        };
        document.addEventListener('visibilitychange', function () {
          var was = running; running = !document.hidden;
          if (running && !was) requestAnimationFrame(loop);
        });
        requestAnimationFrame(loop);
      }
    }
  }
})();
