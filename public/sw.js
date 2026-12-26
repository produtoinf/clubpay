/* ClubPay — recebe as mensagens da loja e mostra a notificação no celular do cliente. */
'use strict';
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data.json(); } catch (err) { /* sem conteúdo: usa o texto padrão */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Novidade no seu cartão', {
    body: d.body || '', icon: d.icon, tag: d.tag, renotify: !!(d.tag && d.renotify), lang: 'pt-BR', silent: false, vibrate: d.renotify ? [200, 100, 200] : undefined, data: { url: d.url || '/' },
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL(e.notification.data.url, self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(self.clients.openWindow(url.href));
});
