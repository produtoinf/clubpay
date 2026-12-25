/* ClubPay — textos que os scripts escrevem na tela, em inglês e espanhol. Só é carregado quando a página não está em português.
 * Os textos das páginas ficam no servidor (src/i18n/strings.js). */
(function () {
  'use strict';
  var es = (document.documentElement.lang || '').slice(0, 2) === 'es' ? 1 : 0;
  var D = {
    'Mudar para o tema claro': ['Switch to light theme', 'Cambiar al tema claro'],
    'Mudar para o tema escuro': ['Switch to dark theme', 'Cambiar al tema oscuro'],
    'Tema claro': ['Light theme', 'Tema claro'],
    'Tema escuro': ['Dark theme', 'Tema oscuro'],
    'Seu negócio': ['Your business', 'Tu negocio'],
    'Seu prêmio': ['Your reward', 'Tu premio'],
    'Um presente surpresa': ['A surprise gift', 'Un regalo sorpresa'],
    'Selos': ['Stamps', 'Sellos'],
    'Pontos': ['Points', 'Puntos'],
    'Prêmio liberado': ['Reward unlocked', 'Premio desbloqueado'],
    'Faltam {n} para': ['{n} to go until', 'Faltan {n} para'],
    'Faltam {n} pontos para': ['{n} points to go until', 'Faltan {n} puntos para'],
    'Cartela completa! Seu prêmio está liberado.': ['Card complete! Your reward is unlocked.', '¡Tarjeta completa! Tu premio está desbloqueado.'],
    'Prêmio resgatado! A cartela recomeçou.': ['Reward redeemed! The card starts again.', '¡Premio canjeado! La tarjeta vuelve a empezar.'],
    'Novo selo! Agora você tem {a} de {b}.': ['New stamp! You now have {a} of {b}.', '¡Nuevo sello! Ahora tienes {a} de {b}.'],
    'Pontos suficientes! Seu prêmio está liberado.': ['Enough points! Your reward is unlocked.', '¡Puntos suficientes! Tu premio está desbloqueado.'],
    'Prêmio resgatado! Os pontos recomeçaram.': ['Reward redeemed! Points start again.', '¡Premio canjeado! Los puntos vuelven a empezar.'],
    '+{n} pontos! Agora você tem {total}.': ['+{n} points! You now have {total}.', '¡+{n} puntos! Ahora tienes {total}.'],
    'Resgatar prêmio': ['Redeem reward', 'Canjear premio'],
    'Dar um selo': ['Give a stamp', 'Dar un sello'],
    'Somar {n} pontos': ['Add {n} points', 'Sumar {n} puntos'],
    'Ex.:': ['E.g.', 'Ej.:'],
    'Use uma imagem PNG, JPG, WebP ou SVG.': ['Use a PNG, JPG, WebP or SVG image.', 'Usa una imagen PNG, JPG, WebP o SVG.'],
    'A imagem tem mais de 2 MB. Escolha uma menor.': ['The image is over 2 MB. Choose a smaller one.', 'La imagen supera los 2 MB. Elige una más pequeña.'],
    'Não foi possível ler a imagem.': ['We couldn’t read the image.', 'No se pudo leer la imagen.'],
    'Negócio': ['Business', 'Negocio'],
    'Enviada': ['Uploaded', 'Subido'],
    'Iniciais do nome': ['Name initials', 'Iniciales del nombre'],
    'Visual': ['Look', 'Diseño'],
    'Fundo liso': ['Solid background', 'Fondo liso'],
    'Fundo degradê': ['Gradient background', 'Fondo degradado'],
    'Fundo com padrão': ['Patterned background', 'Fondo con patrón'],
    'ícone': ['icon', 'ícono'],
    'Programa': ['Program', 'Programa'],
    '{n} selos (1 por visita ou compra)': ['{n} stamps (1 per visit or purchase)', '{n} sellos (1 por visita o compra)'],
    '{n} pontos (1 por real gasto)': ['{n} points (1 per real spent)', '{n} puntos (1 por real gastado)'],
    'Prêmio': ['Reward', 'Premio'],
    '{a} de {b}': ['{a} of {b}', '{a} de {b}'],
    'Cadastro · {nome} (prévia)': ['Sign up · {nome} (preview)', 'Registro · {nome} (vista previa)'],
    'Cada compra soma um selo. Com {n} selos, {premio} é seu.': ['Every purchase earns one stamp. With {n} stamps, you get {premio}.', 'Cada compra suma un sello. Con {n} sellos, te llevas {premio}.'],
    'Cada R$ 1 em compras vale 1 ponto. Com {n} pontos, você ganha {premio}.': ['Every R$ 1 spent earns 1 point. With {n} points, you get {premio}.', 'Cada R$ 1 en compras vale 1 punto. Con {n} puntos, te llevas {premio}.'],
    'Informe seu nome.': ['Enter your name.', 'Indica tu nombre.'],
    'Informe um e-mail válido.': ['Enter a valid email.', 'Indica un correo válido.'],
    'Para participar, aceite a política de privacidade.': ['To join, accept the privacy policy.', 'Para participar, acepta la política de privacidad.'],
    'Combinado! Você vai receber os avisos no cartão.': ['All set! You’ll get alerts on your card.', '¡Hecho! Vas a recibir los avisos en la tarjeta.'],
  };
  window.clubT = function (s, p) {
    var out = D.hasOwnProperty(s) ? D[s][es] : s;
    return p ? out.replace(/\{(\w+)\}/g, function (m, k) { return k in p ? p[k] : m; }) : out;
  };
})();
