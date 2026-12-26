/* ClubPay adm — follow-up: escolher a mensagem, ajustar o texto e abrir o WhatsApp (ou o e-mail) com ele. */
(function () {
  'use strict';
  var data = document.querySelector('[data-fu-mensagens]');
  if (!data) return;
  var all = JSON.parse(data.getAttribute('data-fu-mensagens'));
  // Igual ao servidor (services/followup-messages.js)
  var fill = function (text, nome, loja) {
    return text.replace(/,? ?\{nome\}|\{loja\}/g, function (k) { return k === '{loja}' ? loja : nome ? k.replace('{nome}', function () { return nome; }) : ''; });
  };
  document.querySelectorAll('[data-fu-msg]').forEach(function (box) {
    var pick = box.querySelector('select'), area = box.querySelector('textarea'), go = box.querySelector('a[data-fu-ir]');
    var sync = function () { go.href = go.getAttribute('data-fu-ir') + encodeURIComponent(area.value.trim()); };
    pick.addEventListener('change', function () {
      var m = all[pick.value];
      if (m) area.value = fill(m, box.getAttribute('data-nome'), box.getAttribute('data-loja'));
      sync();
    });
    area.addEventListener('input', sync);
    sync();
    go.addEventListener('click', function () { // depois de falar, já deixa o registro aberto
      var reg = box.closest('.fu-actions'); reg = reg && reg.querySelector('[data-fu-registro]');
      if (reg) reg.open = true;
    });
  });
})();
