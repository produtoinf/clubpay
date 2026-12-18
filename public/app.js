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
    var darkZones = $$('[data-ng-section]');
    var setScrolled = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 16);
      // Sobre a parte preta do hero e sobre seções sempre escuras (globo) o cabeçalho fica escuro; fora delas, claro
      var hb = header.offsetHeight / 2, overDark = darkZones.some(function (z) { var r = z.getBoundingClientRect(); return r.top <= hb && r.bottom > hb; });
      header.classList.toggle('on-dark', overDark || (!!darkHero && window.scrollY < darkHero.offsetHeight * 0.42));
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
  // ---------- Globo noturno com lojas de exemplo: arrastar, filtros e efeitos ao rolar ----------
  var ngStage = document.querySelector('[data-ng]');
  var ngWorld = ngStage && ngStage.querySelector('.ng-world');
  var ngCv = ngWorld && ngWorld.querySelector('canvas');
  var nctx = ngCv && ngCv.getContext && ngCv.getContext('2d');
  if (nctx && window.fetch) (function () {
    var sec = ngStage.closest('[data-ng-section]') || ngStage;
    var card = ngWorld.querySelector('[data-ng-card]');
    var D2R = Math.PI / 180;
    var land = null, lights = null, W = 0, R = 0, dpr = 1;
    var rotLon = 52 * D2R, tilt = -40 * D2R, scrollLon = 0, vLon = 0, vTilt = 0;
    var dragging = false, last = null, target = null, active = null, visible = false, raf = 0, frameNo = 0, idleAt = 0;
    var line = document.createElement('i'); line.className = 'ng-line'; line.setAttribute('aria-hidden', 'true');
    ngWorld.appendChild(line);

    var pins = $$('.ng-pin', ngWorld).map(function (el) {
      return { el: el, lat: Number(el.getAttribute('data-lat')) * D2R, lon: Number(el.getAttribute('data-lon')) * D2R, cat: el.getAttribute('data-cat'), out: false };
    });
    // rota das linhas pontilhadas (de sul a norte)
    var route = ['8', '0', '1', '2', '3', '4', '5', '6', '7'].map(function (i) { return pins[Number(i)]; }).filter(Boolean);

    // brilho das luzes (sprite pré-desenhado: muito mais leve que desenhar círculos a cada quadro)
    var glow = document.createElement('canvas'); glow.width = glow.height = 32;
    var gx = glow.getContext('2d'), gg = gx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gg.addColorStop(0, 'rgba(255,232,190,1)'); gg.addColorStop(.18, 'rgba(255,200,120,.85)');
    gg.addColorStop(.45, 'rgba(255,150,60,.22)'); gg.addColorStop(1, 'rgba(255,140,40,0)');
    gx.fillStyle = gg; gx.fillRect(0, 0, 32, 32);

    var size = function () {
      var w = Math.round(ngWorld.clientWidth);
      if (!w) return false;
      var d = Math.min(window.devicePixelRatio || 1, 2);
      if (w === W && d === dpr) return false;
      W = w; dpr = d; R = W * 0.44;
      ngCv.width = Math.round(W * dpr); ngCv.height = Math.round(W * dpr);
      nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return true;
    };
    // posição na tela de um ponto da esfera (vetor unitário x,y,z) elevado h vezes o raio
    var pv = function (x, y, z, h) {
      var r = rotLon + scrollLon, cr = Math.cos(r), sr = Math.sin(r);
      var x2 = x * cr + z * sr, z2 = z * cr - x * sr, ct = Math.cos(tilt), st = Math.sin(tilt);
      return { x: W / 2 + x2 * R * h, y: W / 2 - (y * ct - z2 * st) * R * h, z: y * st + z2 * ct };
    };
    var vec = function (lat, lon) { var c = Math.cos(lat); return [c * Math.sin(lon), Math.sin(lat), c * Math.cos(lon)]; };
    var pll = function (lat, lon) { var v = vec(lat, lon); return pv(v[0], v[1], v[2], 1); };

    var arc = function (a, b, t0, t1, h0) {
      var A = vec(a.lat, a.lon), B = vec(b.lat, b.lon);
      var dot = Math.max(-1, Math.min(1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2])), om = Math.acos(dot), so = Math.sin(om) || 1;
      var pts = [], n = 28;
      for (var k = 0; k <= n; k++) {
        var t = t0 + (t1 - t0) * k / n, wa = Math.sin((1 - t) * om) / so, wb = Math.sin(t * om) / so;
        pts.push(pv(A[0] * wa + B[0] * wb, A[1] * wa + B[1] * wb, A[2] * wa + B[2] * wb, 1 + h0 * Math.sin(Math.PI * t)));
      }
      return pts;
    };
    var stroke = function (pts) {
      nctx.beginPath();
      var on = false;
      for (var k = 0; k < pts.length; k++) {
        if (pts[k].z < -0.05) { on = false; continue; }
        if (on) nctx.lineTo(pts[k].x, pts[k].y); else { nctx.moveTo(pts[k].x, pts[k].y); on = true; }
      }
      nctx.stroke();
    };

    var draw = function (now) {
      var c = W / 2, k = R / 560;
      nctx.clearRect(0, 0, W, W);
      var g = nctx.createRadialGradient(c, c, R * .9, c, c, R * 1.12);
      g.addColorStop(0, 'rgba(84,132,255,.38)'); g.addColorStop(1, 'rgba(84,132,255,0)');
      nctx.fillStyle = g; nctx.beginPath(); nctx.arc(c, c, R * 1.12, 0, 7); nctx.fill();
      g = nctx.createRadialGradient(c - R * .3, c - R * .45, R * .05, c, c, R);
      g.addColorStop(0, '#16295a'); g.addColorStop(.65, '#0b1532'); g.addColorStop(1, '#060b1d');
      nctx.fillStyle = g; nctx.beginPath(); nctx.arc(c, c, R, 0, 7); nctx.fill();
      var i, p, s;
      if (land) {
        s = Math.max(1, R * .0062);
        for (i = 0; i < land.length; i += 2) {
          p = pll(land[i], land[i + 1]);
          if (p.z <= 0) continue;
          nctx.fillStyle = 'rgba(118,150,214,' + (.08 + .2 * p.z).toFixed(3) + ')';
          nctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
        }
      }
      if (lights) {
        nctx.globalCompositeOperation = 'lighter';
        for (i = 0; i < lights.length; i += 3) {
          p = pll(lights[i], lights[i + 1]);
          if (p.z <= .02) continue;
          var b = lights[i + 2], sz = (2.4 + b * .8) * k * (.45 + .55 * p.z);
          nctx.globalAlpha = Math.min(1, (.22 + b * .07) * (.35 + .65 * p.z));
          nctx.drawImage(glow, p.x - sz / 2, p.y - sz / 2, sz, sz);
        }
        nctx.globalAlpha = 1; nctx.globalCompositeOperation = 'source-over';
      }
      g = nctx.createRadialGradient(c, c, R * .8, c, c, R);
      g.addColorStop(0, 'rgba(90,140,255,0)'); g.addColorStop(1, 'rgba(120,170,255,.32)');
      nctx.fillStyle = g; nctx.beginPath(); nctx.arc(c, c, R, 0, 7); nctx.fill();
      // linhas pontilhadas entre as cidades, com um traço laranja viajando
      nctx.lineWidth = 1.2; nctx.setLineDash([2, 5]); nctx.strokeStyle = 'rgba(255,224,190,.5)';
      for (i = 0; i + 1 < route.length; i++) stroke(arc(route[i], route[i + 1], 0, 1, .07));
      nctx.setLineDash([]); nctx.lineWidth = 3; nctx.lineCap = 'round'; nctx.strokeStyle = '#f0751d';
      for (i = 0; i + 1 < route.length; i += 2) {
        var t = reduceMotion ? .5 : ((now || 0) / 4200 + i * .23) % 1;
        stroke(arc(route[i], route[i + 1], Math.max(0, t - .06), t, .07));
      }
      place();
    };

    var place = function () {
      pins.forEach(function (pin) {
        var p = pll(pin.lat, pin.lon), on = p.z > .08 && !pin.out;
        pin.el.style.transform = 'translate(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px)';
        pin.el.style.opacity = on ? Math.min(1, (p.z - .08) * 6).toFixed(2) : 0;
        pin.el.tabIndex = on ? 0 : -1;
        pin.el.classList.toggle('is-hidden', !on);
        pin.p = p;
      });
      if (!active || card.hidden) { line.style.opacity = 0; return; }
      var ap = active.p, wr = ngWorld.getBoundingClientRect(), vw = document.documentElement.clientWidth;
      var cw = card.offsetWidth, ch = card.offsetHeight, narrow = vw < 700, left, top;
      if (narrow) {
        left = -wr.left + (vw - cw) / 2;
        top = Math.min(ngStage.clientHeight - ch - 14, ap.y + 34);
        line.style.opacity = 0;
      } else {
        var gap = 90, toLeft = wr.left + ap.x - gap - cw > 16;
        left = toLeft ? ap.x - gap - cw : ap.x + gap;
        top = ap.y - ch * .25;
        var x1 = toLeft ? left + cw : left, y1 = top + ch * .25, x2 = ap.x + (toLeft ? -9 : 9), y2 = ap.y;
        var L = Math.hypot(x2 - x1, y2 - y1);
        line.style.width = L.toFixed(1) + 'px';
        line.style.transform = 'translate(' + x1.toFixed(1) + 'px,' + y1.toFixed(1) + 'px) rotate(' + Math.atan2(y2 - y1, x2 - x1).toFixed(4) + 'rad)';
        line.style.opacity = active.el.classList.contains('is-hidden') ? 0 : 1;
      }
      card.style.transform = 'translate(' + left.toFixed(1) + 'px,' + top.toFixed(1) + 'px)';
      card.classList.toggle('is-away', active.el.classList.contains('is-hidden'));
    };

    var wrap = function (a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
    var clampTilt = function (t) { return Math.max(-1.05, Math.min(.5, t)); };
    var frame = function (now) {
      raf = 0; frameNo++;
      if (target) {
        var dl = wrap(target.lon - rotLon), dt = target.tilt - tilt;
        rotLon += dl * .09; tilt += dt * .09;
        if (Math.abs(dl) < .002 && Math.abs(dt) < .002) target = null;
      } else if (!dragging) {
        rotLon += vLon; tilt = clampTilt(tilt + vTilt); vLon *= .94; vTilt *= .9;
        if (!reduceMotion && !active && Date.now() > idleAt) rotLon += .0012;
      }
      draw(now);
      if (visible && !reduceMotion) raf = requestAnimationFrame(frame);
      else if (visible && (dragging || target || Math.abs(vLon) > 1e-4)) raf = requestAnimationFrame(frame);
    };
    var kick = function () { if (!raf && visible) raf = requestAnimationFrame(frame); };

    var fill = function (pin) {
      var el = pin.el, set = function (k, v) { card.querySelector('[data-k="' + k + '"]').textContent = v; };
      set('store', el.getAttribute('data-store'));
      set('where', el.getAttribute('data-kind') + ' · ' + el.getAttribute('data-city'));
      set('stamps', el.getAttribute('data-stamps'));
      set('prize', el.getAttribute('data-prize'));
    };
    var select = function (pin, spin) {
      if (active) active.el.classList.remove('is-active');
      active = pin;
      if (pin) {
        pin.el.classList.add('is-active'); fill(pin);
        card.hidden = false; card.classList.remove('is-in'); void card.offsetWidth; card.classList.add('is-in');
        if (spin) target = { lon: -pin.lon, tilt: clampTilt(pin.lat - 24 * D2R) };
      } else { card.hidden = true; idleAt = Date.now() + 2500; }
      if (W) draw(performance.now());
      kick();
    };
    pins.forEach(function (pin) {
      pin.el.addEventListener('click', function (e) { e.stopPropagation(); select(active === pin ? null : pin, true); });
    });
    $$('[data-ng-filter]').forEach(function (b) {
      b.addEventListener('click', function () {
        var f = b.getAttribute('data-ng-filter');
        $$('[data-ng-filter]').forEach(function (o) { var on = o === b; o.classList.toggle('is-on', on); o.setAttribute('aria-pressed', on ? 'true' : 'false'); });
        pins.forEach(function (pin) { pin.out = f !== 'all' && pin.cat !== f; });
        var first = pins.filter(function (pin) { return !pin.out; })[0];
        select(active && !active.out ? active : first, true);
      });
    });

    ngWorld.addEventListener('pointerdown', function (e) {
      if (e.target.closest('.ng-pin, .ng-card')) return;
      dragging = true; target = null; last = { x: e.clientX, y: e.clientY };
      ngWorld.setPointerCapture(e.pointerId); ngWorld.classList.add('is-dragging'); kick();
    });
    ngWorld.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = (e.clientX - last.x) / R, dy = (e.clientY - last.y) / R;
      rotLon += dx; tilt = clampTilt(tilt + dy); vLon = dx; vTilt = dy;
      last = { x: e.clientX, y: e.clientY };
      if (reduceMotion) draw(0);
    });
    var end = function () { if (!dragging) return; dragging = false; idleAt = Date.now() + 3000; ngWorld.classList.remove('is-dragging'); kick(); };
    ngWorld.addEventListener('pointerup', end); ngWorld.addEventListener('pointercancel', end);
    ngWorld.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && active) { select(null); return; }
      var step = { ArrowLeft: [.12, 0], ArrowRight: [-.12, 0], ArrowUp: [0, -.1], ArrowDown: [0, .1] }[e.key];
      if (!step || e.target !== ngWorld) return;
      e.preventDefault(); target = null; rotLon += step[0]; tilt = clampTilt(tilt + step[1]); draw(performance.now());
    });

    // Efeito ao rolar: o globo sobe, cresce, fica nítido e gira até o Brasil enquanto a seção entra na tela.
    var scrollFx = function () {
      if (reduceMotion) return;
      var r = sec.getBoundingClientRect(), vh = window.innerHeight || 800;
      var p = Math.max(0, Math.min(1, (vh - r.top) / (vh * .95))), e = 1 - Math.pow(1 - p, 3);
      ngWorld.style.transform = 'translate3d(0,' + ((1 - e) * 180).toFixed(1) + 'px,0) scale(' + (.78 + .22 * e).toFixed(4) + ')';
      ngWorld.style.opacity = (.15 + .85 * e).toFixed(3);
      var blur = (1 - e) * 14;
      ngWorld.style.filter = blur > .3 ? 'blur(' + blur.toFixed(1) + 'px)' : 'none';
      scrollLon = -(1 - e) * 80 * D2R;
      if (W && !raf) draw(performance.now());
    };
    var sfx = 0;
    window.addEventListener('scroll', function () { if (!sfx) sfx = requestAnimationFrame(function () { sfx = 0; scrollFx(); }); }, { passive: true });

    var refit = function () { if (size()) { draw(performance.now()); kick(); } scrollFx(); };
    window.addEventListener('resize', refit);
    if ('ResizeObserver' in window) new ResizeObserver(refit).observe(ngWorld);
    size(); scrollFx();
    var load = function () {
      load = function () {};
      Promise.all([ngStage.getAttribute('data-dots'), ngStage.getAttribute('data-lights')].map(function (u) {
        return fetch(u).then(function (r) { return r.json(); });
      })).then(function (res) {
        var a = res[0], b = res[1], j;
        land = new Float32Array(a.length);
        for (j = 0; j < a.length; j++) land[j] = a[j] / 10 * D2R;
        lights = new Float32Array(b.length);
        for (j = 0; j < b.length; j += 3) { lights[j] = b[j] / 10 * D2R; lights[j + 1] = b[j + 1] / 10 * D2R; lights[j + 2] = b[j + 2]; }
        draw(performance.now()); kick();
      }).catch(function () {});
    };
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (en) { if (en[0].isIntersecting) load(); }, { rootMargin: '700px 0px' }).observe(ngStage);
      new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) kick(); }).observe(ngStage);
    } else { load(); visible = true; kick(); }
    select(pins[0], false);
  })();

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
})();
