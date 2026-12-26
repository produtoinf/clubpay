/* ClubPay — melhorias progressivas (o site funciona sem JavaScript). */
(function () {
  'use strict';
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---------- Campanhas: prévia da notificação ----------
  var camp = document.querySelector('[data-campaign]');
  if (camp) {
    [['title', '[data-notif-title]'], ['message', '[data-notif-body]']].forEach(function (p) {
      var field = camp.elements[p[0]], out = camp.querySelector(p[1]);
      var paint = function () { out.textContent = field.value.trim() || out.getAttribute('data-empty'); };
      field.addEventListener('input', paint); paint();
    });
  }

  // ---------- Cartão do cliente: mensagens da loja neste celular ----------
  $$('[data-push]').forEach(function (box) {
    var show = function (name) {
      box.hidden = false;
      $$('[data-push-state]', box).forEach(function (el) { el.hidden = el.getAttribute('data-push-state') !== name; });
    };
    var url = box.getAttribute('data-push'), flag = 'cp-push:' + (box.getAttribute('data-push-flag') || url.split('/')[2].slice(0, 12));
    var remember = function (on) { try { if (on) localStorage.setItem(flag, '1'); else localStorage.removeItem(flag); } catch (e) { /* sem armazenamento */ } };
    var saved = false; try { saved = localStorage.getItem(flag) === '1'; } catch (e) { /* sem armazenamento */ }
    var iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { show(iphone ? 'ios' : 'other'); return; }
    if (Notification.permission === 'denied') { show('blocked'); return; }

    var keyText = box.getAttribute('data-push-key');
    var keyBytes = function () {
      var s = atob(keyText.replace(/-/g, '+').replace(/_/g, '/')), a = new Uint8Array(s.length);
      for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i);
      return a;
    };
    var sameKey = function (sub) {
      if (!sub.options || !sub.options.applicationServerKey) return true;
      var a = new Uint8Array(sub.options.applicationServerKey), b = keyBytes();
      return a.length === b.length && a.every(function (v, i) { return v === b[i]; });
    };
    var connect = function () {
      return navigator.serviceWorker.register('/sw.js').then(function () { return navigator.serviceWorker.ready; }).then(function (reg) {
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub && sameKey(sub)) return sub;
          return (sub ? sub.unsubscribe() : Promise.resolve()).then(function () {
            return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes() });
          });
        });
      }).then(function (sub) {
        var k = sub.toJSON(), form = new URLSearchParams();
        form.set('_csrf', box.querySelector('[name="_csrf"]').value);
        form.set('endpoint', k.endpoint); form.set('p256dh', k.keys.p256dh); form.set('auth', k.keys.auth);
        return fetch(url, { method: 'POST', body: form, credentials: 'same-origin' });
      }).then(function (r) { if (!r.ok) throw new Error('push ' + r.status); });
    };

    if (saved && box.getAttribute('data-push-consent') === '1' && Notification.permission === 'granted') {
      show('on');
      connect().catch(function () { /* continua valendo o registro anterior */ }); // renova o endereço do aparelho, que o navegador pode trocar
      return;
    }
    remember(false); show('ask');
    var btn = box.querySelector('[data-push-on]'), err = box.querySelector('[data-push-err]');
    btn.addEventListener('click', function () {
      btn.disabled = true; err.hidden = true;
      Promise.resolve(Notification.requestPermission()).then(function (p) {
        if (p === 'denied') { show('blocked'); return; }
        if (p !== 'granted') return;
        return connect().then(function () {
          remember(true); show('on');
          var kept = false; try { kept = localStorage.getItem(flag) === '1'; } catch (e) { /* sem armazenamento */ }
          if (kept && box.getAttribute('data-push-consent') !== '1') location.reload(); // a página passa a mostrar os avisos como ligados
        });
      }).catch(function () { err.hidden = false; }).then(function () { btn.disabled = false; });
    });
  });

  // ---------- Letreiro do rodapé: a luz só corre quando ele está na tela ----------
  var footWord = document.querySelector('[data-footer-word]');
  if (footWord && !reduceMotion) {
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) { footWord.classList.toggle('is-on', es[es.length - 1].isIntersecting); }).observe(footWord);
    } else footWord.classList.add('is-on');
  }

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
      }, { rootMargin: '0px 0px 12% 0px', threshold: 0 });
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
  var toggles = $$('[data-menu-toggle]');
  var sidebar = document.getElementById('sidebar');
  if (toggles.length && sidebar) {
    var opener = null;
    var setMenu = function (open) {
      sidebar.classList.toggle('is-open', open);
      document.body.classList.toggle('menu-open', open);
      toggles.forEach(function (t) { t.setAttribute('aria-expanded', String(open)); });
      if (open) { var x = sidebar.querySelector('[data-menu-close]'); if (x) x.focus({ preventScroll: true }); }
      else if (opener) { opener.focus({ preventScroll: true }); opener = null; }
    };
    toggles.forEach(function (t) {
      t.addEventListener('click', function () { opener = t; setMenu(!sidebar.classList.contains('is-open')); });
    });
    $$('[data-menu-close]').forEach(function (x) { x.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && sidebar.classList.contains('is-open')) setMenu(false);
    });
  }

  // Caixa no computador: cursor já no campo, pronto para o leitor USB. No celular não, porque o teclado cobriria a tela.
  var scanField = document.querySelector('[data-scan-target]');
  if (scanField && !window.matchMedia('(pointer: coarse)').matches) scanField.focus();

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

  // ---------- Programa: prévia ao vivo, combinações de cores, exemplo de ganho e aviso de alterações ----------
  var pform = document.querySelector('[data-preview-form]');
  var pbox = document.querySelector('[data-preview-card]');
  var pcard = pbox && pbox.querySelector('.pcard');
  if (pform && pcard) {
    var f = pform.elements;
    var num = function (el) { return Number(String(el.value).replace(/\./g, function (m, i, t) { return t.indexOf(',') >= 0 ? '' : m; }).replace(',', '.')) || 0; };
    var br = function (n, d) { return n.toLocaleString('pt-BR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }); };
    var lum = function (hex) {
      return [1, 3, 5].reduce(function (sum, i, k) {
        var c = parseInt(hex.substr(i, 2), 16) / 255;
        return sum + (c <= .03928 ? c / 12.92 : Math.pow((c + .055) / 1.055, 2.4)) * [.2126, .7152, .0722][k];
      }, 0);
    };
    var contrast = function (a, b) { var x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    var savedMode = f.loyalty_mode.value;
    var snapshot = function () { return Array.from(new FormData(pform)).map(function (kv) { return kv.join('='); }).join('&'); };

    var paintColors = function () {
      var bg = f.bg_color.value, fg = f.fg_color.value, lb = f.label_color.value;
      pcard.style.setProperty('--pass-bg', bg); pcard.style.setProperty('--pass-fg', fg); pcard.style.setProperty('--pass-label', lb);
      [f.bg_color, f.fg_color, f.label_color].forEach(function (i) { i.parentNode.querySelector('[data-hex]').textContent = i.value.toUpperCase(); });
      $$('[data-palette]', pform).forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-palette') === [bg, fg, lb].join(','))); });
      pform.querySelector('[data-contrast]').hidden = contrast(bg, fg) >= 3 && contrast(bg, lb) >= 3;
    };
    var paintMode = function () {
      var mode = f.loyalty_mode.value, st = mode === 'stamps', many = st ? 'selos' : 'pontos';
      $$('[data-mode-only]', pform).forEach(function (el) { el.hidden = el.getAttribute('data-mode-only') !== mode; });
      $$('[data-unit]', pform).forEach(function (el) { el.textContent = many; });
      pform.querySelector('[data-mode-note]').hidden = mode === savedMode;
      $$('[data-card-mode]', pcard).forEach(function (el) { el.hidden = el.getAttribute('data-card-mode') !== mode; });
    };
    var paintExample = function () {
      var st = f.loyalty_mode.value === 'stamps', out = pform.querySelector('[data-example]');
      var buy = Math.max(50, num(f.min_purchase)), max = num(f.max_points_per_purchase);
      // mesma conta do servidor (loyalty.earnPoints)
      var got = st ? num(f.stamps_per_purchase) : Math.floor(buy * (Math.round(num(f.points_per_real) * 100) / 100) + 1e-9);
      var one = st ? 'selo' : 'ponto';
      out.hidden = false; out.textContent = '';
      var b = document.createElement('b'); b.textContent = got === 1 ? '1 ' + one : br(got) + ' ' + one + 's';
      out.append('Exemplo: em uma compra de R$ ' + br(buy, 2) + ', o cliente ganha ', b, '.');
      if (got < 1) out.textContent = 'Com estes valores, uma compra de R$ ' + br(buy, 2) + ' não gera ' + one + 's.';
      else if (max && got > max) out.textContent = 'Atenção: uma compra de R$ ' + br(buy, 2) + ' daria ' + br(got) + ' ' + one + 's e passaria do máximo por compra (' + br(max) + ').';
    };
    var countIn = pform.querySelector('[data-count]'), countOut = pform.querySelector('[data-count-out]');
    var bar = pform.querySelector('[data-save-bar]'), barText = bar.querySelector('[data-save-text]'), barReset = bar.querySelector('[data-save-reset]'), barIdle = barText.textContent;
    var initial = '', dirty = false;
    var paint = function () {
      paintColors(); paintMode(); paintExample();
      var title = pcard.querySelector('[data-card-name]'); if (title) title.textContent = f.name.value || 'Nome do programa';
      countOut.textContent = br(countIn.value.length) + ' de 2.000 caracteres';
      dirty = initial !== '' && snapshot() !== initial;
      bar.classList.toggle('is-dirty', dirty); barReset.hidden = !dirty;
      barText.textContent = dirty ? 'Você tem alterações não salvas.' : barIdle;
    };
    // "name" também é propriedade do formulário, mas em elements vale o campo
    pform.addEventListener('input', paint); pform.addEventListener('change', paint);
    pform.addEventListener('reset', function () { setTimeout(paint, 0); });
    pform.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('[data-palette]');
      if (!b) return;
      var c = b.getAttribute('data-palette').split(',');
      f.bg_color.value = c[0]; f.fg_color.value = c[1]; f.label_color.value = c[2]; paint();
    });
    paint(); initial = snapshot();
    var leaving = false;
    pform.addEventListener('submit', function () { leaving = true; });
    window.addEventListener('beforeunload', function (e) { if (dirty && !leaving) { e.preventDefault(); e.returnValue = ''; } });
    window.addEventListener('pageshow', function () { leaving = false; });
  }

  // ---------- Upload do logotipo (PNG em base64) ----------
  // Aviso perto da loja: preenche as coordenadas com a localização atual do navegador
  var gps = document.querySelector('[data-near-gps]');
  if (gps && navigator.geolocation) {
    gps.addEventListener('click', function () {
      var tip = document.querySelector('[data-near-tip]'), input = document.querySelector('[data-near-input]');
      var label = gps.textContent; gps.disabled = true; gps.textContent = 'Localizando…';
      navigator.geolocation.getCurrentPosition(function (pos) {
        input.value = pos.coords.latitude.toFixed(6) + ', ' + pos.coords.longitude.toFixed(6);
        gps.disabled = false; gps.textContent = label;
        if (tip) tip.textContent = 'Localização encontrada (precisão de ' + Math.round(pos.coords.accuracy) + ' m). Clique em Salvar localização.';
      }, function (err) {
        gps.disabled = false; gps.textContent = label;
        if (tip) tip.textContent = err.code === 1 ? 'Permita o acesso à localização no navegador e tente de novo.' : 'Não foi possível pegar a localização. Cole um link do Google Maps.';
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
  } else if (gps) { gps.hidden = true; }

  // ---------- Foto do comércio: qualquer foto vira um PNG quadrado (recorte central) ----------
  var lform = document.querySelector('[data-logo-form]');
  if (lform) {
    var input = lform.querySelector('[data-logo-input]');
    var hidden = lform.querySelector('[data-logo-data]');
    var prev = lform.querySelector('[data-logo-prev]');
    var save = lform.querySelector('[data-logo-save]');
    var tip = lform.querySelector('[data-logo-tip]');
    var MAX = 500 * 1024; // o servidor aceita até 512 KB
    var setTip = function (t, bad) { tip.textContent = t; tip.classList.toggle('is-bad', !!bad); };
    var toPng = function (img, size) {
      var c = document.createElement('canvas'); c.width = size; c.height = size;
      var g = c.getContext('2d'), w = img.naturalWidth, h = img.naturalHeight, s = Math.min(w, h);
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
      return c.toDataURL('image/png');
    };
    input.addEventListener('change', function () {
      var f = input.files && input.files[0];
      hidden.value = ''; save.disabled = true;
      if (!f) return;
      if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) { setTip('Escolha uma imagem (JPG, PNG ou WebP).', true); input.value = ''; return; }
      if (f.size > 20 * 1024 * 1024) { setTip('A foto tem mais de 20 MB. Escolha uma menor.', true); input.value = ''; return; }
      setTip('Preparando a foto…');
      var img = new Image(), reader = new FileReader();
      img.onload = function () {
        if (img.naturalWidth < 29 || img.naturalHeight < 29) { setTip('A foto é pequena demais. Use uma com pelo menos 160 pixels.', true); return; }
        var data = '', sizes = [512, 400, 320, 256];
        for (var i = 0; i < sizes.length; i++) {
          data = toPng(img, Math.min(sizes[i], Math.min(img.naturalWidth, img.naturalHeight)));
          if ((data.length - 22) * 0.75 <= MAX) break;
        }
        if ((data.length - 22) * 0.75 > MAX) { setTip('Não foi possível reduzir a foto. Tente outra.', true); return; }
        hidden.value = data;
        prev.innerHTML = '<img src="' + data + '" alt="Nova foto do comércio">';
        prev.classList.add('is-new');
        save.disabled = false;
        setTip('Pronto! Confira o recorte e clique em Salvar foto.');
      };
      img.onerror = function () {
        setTip('Este formato não abriu neste navegador (fotos HEIC do iPhone só abrem no Safari). Tente JPG ou PNG.', true);
      };
      // a política de segurança aceita imagens data: (não blob:)
      reader.onload = function () { img.src = String(reader.result); };
      reader.onerror = function () { setTip('Não foi possível ler a foto. Tente outra.', true); };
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

  // ---------- Rolagem macia da página inicial (Lenis): só com mouse ou trackpad ----------
  // No celular a rolagem do próprio aparelho já é macia; com "reduzir movimento" ligado, nada muda.
  if (window.Lenis && document.body.classList.contains('landing') && !reduceMotion && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
    var lenis = new window.Lenis({ lerp: .085, wheelMultiplier: 1, smoothWheel: true, syncTouch: false, autoRaf: true });
    // Tecla de rolagem no meio do deslize: encerra o deslize para o navegador obedecer à tecla
    window.addEventListener('keydown', function (ev) {
      if (lenis.isScrolling && /^(End|Home|PageUp|PageDown|ArrowUp|ArrowDown| )$/.test(ev.key)) lenis.scrollTo(window.scrollY, { immediate: true, force: true });
    }, true);
    document.addEventListener('click', function (ev) {
      if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      var a = ev.target.closest && ev.target.closest('a[href^="#"]:not(.skip-link)');
      var target = a && a.hash.length > 1 && document.getElementById(a.hash.slice(1));
      if (!target) return;
      ev.preventDefault();
      history.pushState(null, '', a.hash);
      // posição real da seção (sem o deslocamento da animação de entrada)
      var top = 0, el = target;
      while (el) { top += el.offsetTop; el = el.offsetParent; }
      lenis.scrollTo(top, { duration: 1.2 });
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
  }

  // ---------- Profundidade ao rolar: fundo contínuo com chiado e seções que chegam de longe ----------
  // Desempenho: as posições são medidas só ao carregar/redimensionar (nada de ler o layout durante a rolagem),
  // e cada quadro escreve apenas transform/opacity, que a placa de vídeo anima sem recalcular a página.
  var depth = document.querySelector('.depth');
  if (depth) {
    var root = document.documentElement;
    var frame = document.querySelector('.hx-frame');
    var stage = document.querySelector('.hw .hw-stage');
    var secs = reduceMotion ? [] : $$('main > section:not(.hw), .site-footer');
    var small = window.matchMedia('(max-width: 760px)');
    var clamp = function (v) { return v < 0 ? 0 : v > 1 ? 1 : v; };
    var smooth = function (t) { return t * t * (3 - 2 * t); };
    var pageTop = function (el) { var t = 0; while (el) { t += el.offsetTop; el = el.offsetParent; } return t; };
    var dTick = false, vh = 0, max = 1, frameH = 1, stageTop = 0, boxes = [];

    var measure = function () {
      vh = window.innerHeight;
      max = Math.max(1, root.scrollHeight - vh);
      frameH = frame ? frame.offsetHeight : 1;
      stageTop = stage ? pageTop(stage) : 0;
      boxes = secs.map(function (el) { return { el: el, top: pageTop(el), h: el.offsetHeight }; });
    };
    var updDepth = function () {
      dTick = false;
      var y = window.scrollY;
      depth.style.setProperty('--sy', (y / max).toFixed(3));
      if (reduceMotion) return;
      if (frame) {
        var hp = smooth(clamp(y / (frameH * .9)));
        if (frame.__hp !== hp) {
          frame.__hp = hp; frame.style.setProperty('--hp', hp.toFixed(3));
          frame.classList.toggle('is-off', hp >= .999);   // fora da tela: pausa as luzes e o chiado do topo
        }
      }
      var lite = small.matches;
      // No celular as seções e o palco do iPhone ficam paradas: mexer nelas a cada quadro da rolagem travava a tela.
      if (lite) {
        if (!updDepth.cleared) { updDepth.cleared = true; boxes.forEach(function (bx) { bx.key = ''; bx.el.style.transform = ''; bx.el.style.opacity = ''; }); if (stage) stage.style.removeProperty('--sp'); }
        return;
      }
      updDepth.cleared = false;
      if (stage) stage.style.setProperty('--sp', smooth(clamp((vh * 1.05 - (stageTop - y)) / (vh * .6))).toFixed(3));
      for (var i = 0; i < boxes.length; i++) {
        var b = boxes[i], top = b.top - y, bottom = top + b.h;
        // chega por completo quando o topo alcança 70% da tela (ou o mais alto que consegue, no fim da página)
        var endTop = Math.max(vh * .7, b.top - max);
        var enter = smooth(clamp((vh - top) / Math.max(1, vh - endTop)));
        var leave = smooth(clamp((vh * .3 - bottom) / (vh * .5)));
        var s = lite ? 1 : (.95 + enter * .05) + leave * .04;
        var o = (.35 + enter * .65) * (1 - leave * .6);
        var dy = (1 - enter) * (lite ? 28 : 48) - leave * 24;
        var key = (s * 1000 | 0) + ':' + (o * 1000 | 0) + ':' + (dy | 0);
        if (b.key === key) continue;
        b.key = key;
        var done = enter >= 1 && leave <= 0;
        b.el.style.transform = done ? '' : 'translate3d(0,' + dy.toFixed(1) + 'px,0) scale(' + s.toFixed(4) + ')';
        b.el.style.opacity = done ? '' : o.toFixed(3);
      }
    };
    var onDepth = function () { if (!dTick) { dTick = true; requestAnimationFrame(updDepth); } };
    var remeasure = function () { measure(); onDepth(); };
    measure(); updDepth();
    window.addEventListener('scroll', onDepth, { passive: true });
    window.addEventListener('resize', remeasure);
    window.addEventListener('load', remeasure);
    if ('ResizeObserver' in window) new ResizeObserver(function () { remeasure(); }).observe(document.querySelector('main') || document.body);
  }

  // ---------- Idiomas: textos traduzidos pelo servidor (data-tx no <html>) e menu de escolha ----------
  var texts = JSON.parse(document.documentElement.getAttribute('data-tx') || '{}');
  var tx = function (s) { return texts[s] || s; };
  var langBox = document.querySelector('[data-lang]');
  if (langBox) {
    document.addEventListener('click', function (e) { if (!langBox.contains(e.target)) langBox.open = false; });
    langBox.addEventListener('keydown', function (e) { if (e.key === 'Escape' && langBox.open) { langBox.open = false; langBox.querySelector('summary').focus(); } });
  }

  // ---------- Botão sol/lua: alterna tema claro e escuro com uma transição circular ----------
  var tApi = window.__clubpayTheme;
  $$('[data-theme-toggle]').forEach(function (btn) {
    var sync = function () {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      btn.setAttribute('aria-label', tx(dark ? 'Mudar para o tema claro' : 'Mudar para o tema escuro'));
      btn.title = tx(dark ? 'Tema claro' : 'Tema escuro');
    };
    sync();
    btn.addEventListener('click', function () {
      if (!tApi) return;
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'claro' : 'escuro';
      var r = btn.getBoundingClientRect();
      var root = document.documentElement;
      root.style.setProperty('--tt-x', Math.round(r.left + r.width / 2) + 'px');
      root.style.setProperty('--tt-y', Math.round(r.top + r.height / 2) + 'px');
      var swap = function () { tApi.set(next); sync(); };
      if (document.startViewTransition && !reduceMotion) document.startViewTransition(swap);
      else swap();
    });
  });

  // ---------- Legendas do celular: as linhas se desenham quando o aparelho aparece ----------
  var notesStage = document.querySelector('.hw-stage');
  if (notesStage && document.querySelector('.hw-note')) {
    if (reduceMotion || !('IntersectionObserver' in window)) notesStage.classList.add('notes-in');
    else {
      var nio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { notesStage.classList.add('notes-in'); nio.disconnect(); } });
      }, { threshold: .35 });
      nio.observe(notesStage);
    }
  }
})();

/* QR Code da loja: opções do cartaz e impressão. */
(function () {
  var box = document.querySelector('[data-qp]');
  if (!box) return;
  var sheet = box.querySelector('[data-qp-sheet]');
  var each = function (sel, fn) { Array.prototype.forEach.call(box.querySelectorAll(sel), fn); };
  // Cada folha repete o mesmo cartaz: 1, 4 ou 9 vezes.
  each('[data-qp-n]', function (r) {
    r.addEventListener('change', function () {
      var n = Number(r.value), first = sheet.firstElementChild;
      while (sheet.children.length > 1) sheet.removeChild(sheet.lastElementChild);
      for (var i = 1; i < n; i++) { var c = first.cloneNode(true); c.setAttribute('aria-hidden', 'true'); sheet.appendChild(c); }
      sheet.setAttribute('data-n', n);
    });
    if (r.checked && r.value !== '1') r.dispatchEvent(new Event('change')); // o navegador lembra a opção ao voltar
  });
  each('[data-qp-look]', function (r) {
    var set = function () { if (r.checked) sheet.setAttribute('data-look', r.value); };
    r.addEventListener('change', set); set();
  });
  each('[data-qp-in]', function (i) {
    var set = function () { each('[data-qp-out="' + i.getAttribute('data-qp-in') + '"]', function (o) {
      o.textContent = i.value.trim();
      if (o.tagName === 'H2') { // letra do prêmio conforme o tamanho do texto, para caber na folha
        var t = o.textContent, word = Math.max.apply(null, t.split(/\s+/).map(function (w) { return w.length; }));
        o.style.setProperty('--fs', Math.min(t.length <= 16 ? 14 : t.length <= 28 ? 11.5 : t.length <= 48 ? 8.6 : 6.8, 132 / Math.max(1, word)));
      } else o.classList.toggle('is-long', o.textContent.length > 26);
    }); };
    i.addEventListener('input', set); set();
  });
  box.querySelector('[data-qp-print]').addEventListener('click', function () { window.print(); });
})();

/* Tooltip dos gráficos do painel: passar o mouse ou focar com o teclado em [data-tip] dentro de .viz/.viz-list. */
(function () {
  var hosts = document.querySelectorAll('.viz [data-tip], .viz-list [data-tip]');
  if (!hosts.length) return;
  var tip = document.createElement('div');
  tip.className = 'viz-tip'; tip.setAttribute('role', 'tooltip'); tip.hidden = true;
  document.body.appendChild(tip);
  function show(el, x, y) {
    var lines = String(el.getAttribute('data-tip') || '').split('\n');
    while (tip.firstChild) tip.removeChild(tip.firstChild);
    lines.forEach(function (text, i) {
      if (!text) return;
      var node = document.createElement(i === 0 ? 'strong' : 'span');
      node.textContent = text; // texto puro: nomes vêm do banco
      tip.appendChild(node);
    });
    tip.hidden = false;
    var w = tip.offsetWidth / 2 + 8;
    tip.style.left = Math.min(window.innerWidth - w, Math.max(w, x)) + 'px';
    tip.style.top = Math.max(tip.offsetHeight + 16, y) + 'px';
  }
  function hide() { tip.hidden = true; }
  Array.prototype.forEach.call(hosts, function (el) {
    el.addEventListener('pointermove', function (e) {
      var bar = el.querySelector('.viz-bar');
      var r = (bar && bar.offsetHeight > 2 ? bar : el).getBoundingClientRect();
      show(el, r.left + r.width / 2, el.classList.contains('viz-col') ? r.top : e.clientY);
    });
    el.addEventListener('pointerleave', hide);
    el.addEventListener('focus', function () {
      var bar = el.querySelector('.viz-bar');
      var r = (bar && bar.offsetHeight > 2 ? bar : el).getBoundingClientRect();
      show(el, r.left + r.width / 2, r.top);
    });
    el.addEventListener('blur', hide);
  });
  window.addEventListener('scroll', hide, { passive: true });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
})();

/* iPhone 3D do topo: inclina com o mouse, as camadas se afastam, toque num cartão para abri-lo (vai para a frente). */
(function () {
  var root = document.querySelector('[data-h3]');
  if (!root) return;
  var phone = root.querySelector('[data-h3-phone]');
  var list = root.querySelector('[data-h3-cards]');
  var cards = Array.prototype.slice.call(list.querySelectorAll('.h3-card'));
  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var BASE = { rx: 0, ry: 0, rz: 0 };  // aparelho reto, de frente

  // ordem atual (o último é o aberto, na frente)
  var order = cards.slice();
  function layout() {
    order.forEach(function (c, i) {
      c.style.setProperty('--i', i);
      var open = i === order.length - 1;
      c.classList.toggle('is-open', open);
      c.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  list.addEventListener('click', function (e) {
    var card = e.target.closest('.h3-card');
    if (!card) return;
    root.classList.add('touched');
    if (order[order.length - 1] === card) return;
    order.splice(order.indexOf(card), 1);
    order.push(card);
    layout();
  });
  layout();

  function set(rx, ry, rz, lift) {
    phone.style.setProperty('--rx', rx.toFixed(2) + 'deg');
    phone.style.setProperty('--ry', ry.toFixed(2) + 'deg');
    phone.style.setProperty('--rz', rz.toFixed(2) + 'deg');
    phone.style.setProperty('--lift', lift.toFixed(3));
  }
  // Celular e tablet: pose fixa. A animação contínua redesenhava o aparelho 3D a cada quadro e travava a rolagem.
  var fine = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (reduce || !fine) return;

  var hovering = false, raf = 0, t0 = performance.now(), visible = true;
  function idle(now) {
    raf = 0;
    if (hovering || !visible) return;
    var t = (now - t0) / 1000;
    set(BASE.rx + Math.sin(t * .7) * 1.2, BASE.ry + Math.sin(t * .5) * 2, BASE.rz, 1 + (Math.sin(t * .9) + 1) * .08);
    raf = requestAnimationFrame(idle);
  }
  function startIdle() { if (!raf) raf = requestAnimationFrame(idle); }
  root.addEventListener('pointermove', function (e) {
    if (e.pointerType === 'touch') return;
    var r = root.getBoundingClientRect();
    var x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    hovering = true; root.classList.add('is-live');
    set(BASE.rx - y * 10, BASE.ry + x * 16, BASE.rz, 1.4);
  });
  root.addEventListener('pointerleave', function () {
    hovering = false; root.classList.remove('is-live');
    set(BASE.rx, BASE.ry, BASE.rz, 1); t0 = performance.now(); setTimeout(startIdle, 500);
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (es) { visible = es[0].isIntersecting; if (visible) startIdle(); }).observe(root);
  }
  startIdle();
})();

// Conversa do chamado (estilo WhatsApp): rola até a última mensagem, caixa de texto cresce e Enter envia.
(function () {
  var chat = document.querySelector('[data-chat]');
  if (!chat) return;
  var list = chat.querySelector('[data-chat-scroll]');
  var form = chat.querySelector('[data-chat-form]');
  var input = chat.querySelector('[data-chat-input]');
  if (list) list.scrollTop = list.scrollHeight;
  if (!form || !input) return;
  function grow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight + 2, 150) + 'px'; }
  input.addEventListener('input', grow);
  // No computador, Enter envia e Shift+Enter quebra a linha. No celular, Enter continua quebrando a linha.
  var desktop = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  input.addEventListener('keydown', function (e) {
    if (!desktop || e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    if (input.value.trim()) { if (form.requestSubmit) form.requestSubmit(); else form.submit(); }
  });
  var sent = false;
  form.addEventListener('submit', function (e) {
    if (!input.value.trim()) { e.preventDefault(); return; }
    if (sent) { e.preventDefault(); return; }
    sent = true;
  });
})();
