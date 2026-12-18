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
  // ---------- Globo 3D interativo com bandeiras ----------
  var globe = document.querySelector('[data-globe]');
  if (globe && window.fetch && globe.querySelector('canvas').getContext) {
    var cv = globe.querySelector('canvas'), ctx = cv.getContext('2d');
    var pins = $$('.globe-pin', globe).map(function (el) {
      return { el: el, lat: Number(el.getAttribute('data-lat')) * Math.PI / 180, lon: Number(el.getAttribute('data-lon')) * Math.PI / 180 };
    });
    var D2R = Math.PI / 180, landDots = null, W = 0, R = 0, dpr = 1;
    // vista inicial: Atlântico, mostrando Américas e Europa
    var rotLon = 40 * D2R, tilt = 18 * D2R, vLon = 0, vTilt = 0, dragging = false, last = null, idleAt = 0, target = null;
    var visible = false, raf = 0, active = null;

    // O tamanho visível do canvas vem do CSS (100% do contêiner); aqui só se ajusta a resolução interna.
    // Mede de novo sempre que o contêiner muda (fontes, barra do navegador, rotação), não só no resize da janela.
    var size = function () {
      var w = Math.round(globe.clientWidth);
      if (!w) return false;
      var d = Math.min(window.devicePixelRatio || 1, 2);
      if (w === W && d === dpr) return false;
      dpr = d; W = w; R = W * 0.4;
      cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return true;
    };
    var project = function (lat, lon) {
      var cl = Math.cos(lat), x = cl * Math.sin(lon + rotLon), y = Math.sin(lat), z = cl * Math.cos(lon + rotLon);
      var ct = Math.cos(tilt), st = Math.sin(tilt);
      return { x: W / 2 + x * R, y: W / 2 - (y * ct - z * st) * R, z: y * st + z * ct };
    };

    var draw = function () {
      var c = W / 2;
      ctx.clearRect(0, 0, W, W);
      // halo / atmosfera
      var halo = ctx.createRadialGradient(c, c, R * 0.92, c, c, R * 1.22);
      halo.addColorStop(0, 'rgba(237,102,13,.34)'); halo.addColorStop(1, 'rgba(237,102,13,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(c, c, R * 1.22, 0, 7); ctx.fill();
      // esfera com luz vinda de cima à esquerda
      var darkGlobe = document.documentElement.getAttribute('data-theme') === 'dark';
      var body = ctx.createRadialGradient(c - R * .38, c - R * .42, R * .08, c, c, R);
      if (darkGlobe) { body.addColorStop(0, '#4a2c18'); body.addColorStop(.55, '#2a1a10'); body.addColorStop(1, '#150d08'); }
      else { body.addColorStop(0, '#ffffff'); body.addColorStop(.55, '#feefe6'); body.addColorStop(1, '#fad4ba'); }
      ctx.fillStyle = body; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
      // pontos dos continentes
      if (landDots) {
        for (var i = 0; i < landDots.length; i += 2) {
          var p = project(landDots[i], landDots[i + 1]);
          if (p.z <= 0) continue;
          var a = .25 + .75 * p.z, s = R * .0105 * (.55 + .45 * p.z);
          ctx.fillStyle = darkGlobe
            ? 'rgba(' + Math.round(238 + 14 * (1 - p.z)) + ',' + Math.round(120 + 50 * (1 - p.z)) + ',' + Math.round(40 + 40 * (1 - p.z)) + ',' + a.toFixed(3) + ')'
            : 'rgba(' + Math.round(196 + 40 * (1 - p.z)) + ',' + Math.round(84 + 30 * (1 - p.z)) + ',18,' + a.toFixed(3) + ')';
          ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
        }
      }
      // borda e brilho
      var rim = ctx.createRadialGradient(c, c, R * .78, c, c, R);
      rim.addColorStop(0, 'rgba(127,66,25,0)'); rim.addColorStop(1, darkGlobe ? 'rgba(0,0,0,.45)' : 'rgba(127,66,25,.22)');
      ctx.fillStyle = rim; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
      var shine = ctx.createRadialGradient(c - R * .45, c - R * .5, 0, c - R * .45, c - R * .5, R * .55);
      shine.addColorStop(0, darkGlobe ? 'rgba(255,190,140,.16)' : 'rgba(255,255,255,.55)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = shine; ctx.beginPath(); ctx.arc(c, c, R, 0, 7); ctx.fill();
      // bandeiras acompanham o giro; somem atrás do globo
      pins.forEach(function (pin) {
        var p = project(pin.lat, pin.lon), on = p.z > .12, sc = .62 + .38 * Math.max(0, p.z);
        pin.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px) translate(-50%,-100%) scale(' + sc.toFixed(3) + ')';
        pin.el.style.opacity = on ? Math.min(1, (p.z - .12) * 5).toFixed(2) : 0;
        pin.el.style.zIndex = Math.round(p.z * 100);
        pin.el.tabIndex = on ? 0 : -1;
        pin.el.classList.toggle('is-hidden', !on);
      });
    };

    var wrap = function (a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    var clampTilt = function (t) { return Math.max(-.9, Math.min(.9, t)); };
    var frame = function () {
      raf = 0;
      if (target) { // gira até centralizar o país escolhido
        var dl = wrap(target.lon - rotLon), dt = target.tilt - tilt;
        rotLon += dl * .12; tilt += dt * .12;
        if (Math.abs(dl) < .002 && Math.abs(dt) < .002) target = null;
      } else if (!dragging) {
        rotLon += vLon; tilt = clampTilt(tilt + vTilt); vLon *= .94; vTilt *= .9;
        if (!reduceMotion && Date.now() > idleAt && !active) rotLon += .0016; // giro lento quando parado
      }
      draw();
      if (visible && (!reduceMotion || dragging || target || Math.abs(vLon) > 1e-4)) raf = requestAnimationFrame(frame);
    };
    var kick = function () { if (!raf && visible) raf = requestAnimationFrame(frame); };
    // Troca de tema: redesenha o globo com as cores novas mesmo parado.
    document.addEventListener('clubpay:theme', function () { if (landDots && W) draw(); });

    var select = function (pin) {
      if (active) active.el.classList.remove('is-active');
      active = pin;
      if (pin) { pin.el.classList.add('is-active'); target = { lon: -pin.lon, tilt: clampTilt(pin.lat) }; idleAt = Date.now() + 6000; }
      kick();
    };
    pins.forEach(function (pin) {
      pin.el.addEventListener('click', function (e) { e.stopPropagation(); select(active === pin ? null : pin); });
    });

    globe.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.globe-pin')) return;
      dragging = true; target = null; last = { x: e.clientX, y: e.clientY, t: Date.now() };
      globe.setPointerCapture(e.pointerId); globe.classList.add('is-dragging'); kick();
    });
    globe.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var k = 1 / R, dx = (e.clientX - last.x) * k, dy = (e.clientY - last.y) * k;
      rotLon += dx; tilt = clampTilt(tilt + dy); vLon = dx; vTilt = dy;
      last = { x: e.clientX, y: e.clientY }; draw();
    });
    var end = function () {
      if (!dragging) return;
      dragging = false; idleAt = Date.now() + 3000; globe.classList.remove('is-dragging'); kick();
    };
    globe.addEventListener('pointerup', end); globe.addEventListener('pointercancel', end);
    globe.addEventListener('click', function (e) { if (!e.target.closest('.globe-pin')) select(null); });
    globe.addEventListener('keydown', function (e) {
      var step = { ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
      if (!step || e.target !== globe) return;
      e.preventDefault(); target = null; rotLon += step[0]; tilt = clampTilt(tilt + step[1]); idleAt = Date.now() + 4000; draw();
    });

    size(); draw();
    var refit = function () { if (size()) { draw(); kick(); } };
    window.addEventListener('resize', refit);
    window.addEventListener('orientationchange', refit);
    window.addEventListener('load', refit);
    if ('ResizeObserver' in window) new ResizeObserver(refit).observe(globe);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) kick(); }).observe(globe);
    } else { visible = true; kick(); }
    fetch(globe.getAttribute('data-dots')).then(function (r) { return r.json(); }).then(function (a) {
      landDots = new Float32Array(a.length);
      for (var i = 0; i < a.length; i++) landDots[i] = a[i] / 10 * D2R;
      draw(); kick();
    }).catch(function () {});
  }

  // ---------- Topo: carteira de demonstração (clique traz o cartão para a frente) ----------
  var wallet = document.querySelector('[data-wallet-cards]');
  if (wallet) {
    var wCards = $$('.hw-card', wallet), wStage = wallet.closest('.hw-stage'), wTimer = 0, wVisible = false, wUser = false;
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
    var stopAuto = function () { clearInterval(wTimer); wTimer = 0; };
    var startAuto = function () {
      if (reduceMotion || wUser || wHover || wTimer || !wVisible) return;
      wTimer = setInterval(function () { openCard(wallet.firstElementChild); }, 3200);
    };
    // não troca sozinho enquanto a pessoa está com o mouse ou o dedo sobre a carteira
    var wHover = false;
    wallet.addEventListener('pointerenter', function () { wHover = true; stopAuto(); });
    wallet.addEventListener('pointerleave', function () { wHover = false; startAuto(); });
    wallet.addEventListener('focusin', stopAuto);
    wallet.addEventListener('click', function (e) {
      var card = e.target.closest('.hw-card'); if (!card) return;
      wUser = true; stopAuto(); if (wStage) wStage.classList.add('touched');
      openCard(card);
    });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { wVisible = en[0].isIntersecting; if (wVisible) startAuto(); else stopAuto(); }).observe(wallet);
    }
    document.addEventListener('visibilitychange', function () { if (document.hidden) stopAuto(); else startAuto(); });
    // 3D: o aparelho acompanha o mouse; ao sair, volta a balançar sozinho
    var tilt = document.querySelector('[data-wallet-tilt]');
    if (tilt && wStage && !reduceMotion && window.matchMedia('(hover: hover)').matches) {
      var settle = 0;
      wStage.addEventListener('pointermove', function (e) {
        var r = wStage.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        clearTimeout(settle); tilt.classList.remove('is-settling'); tilt.classList.add('is-tracking');
        tilt.style.setProperty('--ry', (x * 26).toFixed(2) + 'deg');
        tilt.style.setProperty('--rx', (6 - y * 14).toFixed(2) + 'deg');
      });
      wStage.addEventListener('pointerleave', function () {
        tilt.classList.add('is-settling');
        tilt.style.setProperty('--ry', '-26deg'); tilt.style.setProperty('--rx', '14deg');
        settle = setTimeout(function () { tilt.classList.remove('is-tracking', 'is-settling'); tilt.style.removeProperty('--ry'); tilt.style.removeProperty('--rx'); }, 820);
      });
    }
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
})();
