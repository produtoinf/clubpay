'use strict';
/**
 * Termos de uso e política de privacidade (públicos). O texto descreve o que o sistema faz de verdade:
 * mudou um dado guardado, um fornecedor ou uma regra de cobrança? Atualize aqui e troque VERSION.
 */
const { html } = require('./html');
const billing = require('../services/billing');
const settings = require('../services/settings');
const { publicPage } = require('./layout');

/** Data da versão. Fica registrada no cadastro de cada empresa, junto com o aceite. */
const VERSION = '2026-12-27';
const COMPANY = 'ClubPay, CNPJ 70.098.328/0001-78';
const when = VERSION.split('-').reverse().join('/');

const contact = () => {
  const email = settings.contact();
  return email ? html`pelo e-mail <a href="mailto:${email}">${email}</a> ou, se a sua empresa tem conta, em Suporte, no painel` : html`em <a href="/app/suporte">Suporte</a>, no painel da sua empresa`;
};

function doc(res, user, title, other, body) {
  const foreign = res.locals.lang && res.locals.lang !== 'pt';
  return publicPage(title, html`
<article class="container legal">
  <h1>${title}</h1>
  <p class="muted small" lang="pt-BR">Versão de ${when}</p>
  ${foreign ? html`<p class="notice small">Este documento está disponível em português.</p>` : ''}
  <div lang="pt-BR">${body}</div>
  <p class="legal-other"><a href="${other[0]}">${other[1]}</a></p>
</article>`, { user });
}

const terms = (res, user) => doc(res, user, 'Termos de uso', ['/privacidade', 'Política de privacidade'], html`
<p>Estes termos valem entre a sua empresa e o ${COMPANY}. Ao criar uma conta, você confirma que leu e concorda com eles, que tem 18 anos ou mais e que pode responder pela empresa cadastrada.</p>

<h2>1. O que é o ClubPay</h2>
<p>É um sistema pela internet para a sua empresa criar um programa de fidelidade, com cartão digital de pontos ou selos, recompensas, campanhas e relatórios. O ClubPay não vende os seus produtos nem participa da relação entre você e os seus clientes.</p>

<h2>2. Sua conta</h2>
<ul>
  <li>Informe dados verdadeiros e mantenha-os atualizados.</li>
  <li>Guarde a sua senha. O que for feito com o seu acesso, ou com o acesso que você der à sua equipe, é responsabilidade da sua empresa.</li>
  <li>Se desconfiar de uso indevido, troque a senha e avise o suporte.</li>
</ul>

<h2>3. Teste grátis, planos e pagamento</h2>
<ul>
  <li>Contas novas têm ${billing.TRIAL_DAYS} dias de teste grátis, sem precisar de cartão.</li>
  <li>Os planos, preços e limites são os que aparecem na tela Assinatura no momento da compra.</li>
  <li>O pagamento é feito na página da InfinitePay, por Pix ou cartão de crédito. O ClubPay não recebe nem guarda o número do seu cartão.</li>
  <li><strong>A renovação não é automática.</strong> Perto do vencimento, avisamos no painel ou por e-mail, e você escolhe se quer pagar um novo período.</li>
  <li>Se o plano vencer, o painel fica limitado a Assinatura, Suporte e Minha conta até a renovação. Os cartões que os seus clientes já têm continuam abrindo.</li>
  <li>Uma mudança de preço só vale para os próximos pagamentos, nunca para um período já pago.</li>
</ul>

<h2>4. Cancelamento e devolução</h2>
<p>Não há multa nem tempo mínimo: para cancelar, basta não renovar. Se quiser encerrar a conta antes, peça ao suporte. Quando a lei der direito de arrependimento, você pode desistir em até 7 dias depois da contratação e receber de volta o valor pago. Pedidos de devolução são feitos ao suporte.</p>

<h2>5. O que cabe à sua empresa</h2>
<ul>
  <li>Cumprir as recompensas e promoções que oferecer e explicar as regras aos seus clientes.</li>
  <li>Usar os dados dos clientes só para o programa de fidelidade, respeitar quem não quer receber mensagens e atender aos pedidos deles sobre os próprios dados.</li>
  <li>Ter o direito de usar as fotos, marcas e textos que colocar no sistema.</li>
</ul>

<h2>6. O que não é permitido</h2>
<p>Usar o ClubPay para enganar pessoas, enviar mensagens abusivas ou ilegais, vender produtos proibidos, tentar acessar dados de outras empresas, atrapalhar o funcionamento do sistema ou copiar o serviço. Nesses casos, podemos suspender a conta. Sempre que possível, avisamos antes e ouvimos a sua empresa.</p>

<h2>7. Serviços de outras empresas</h2>
<p>Algumas funções dependem de terceiros, como Apple Wallet, Google Wallet, InfinitePay e as notificações do celular. A disponibilidade de cada carteira digital aparece no painel, em Carteiras digitais. Avisos no celular e avisos perto da loja dependem do aparelho e das permissões do cliente, por isso não podemos garantir que todos cheguem.</p>

<h2>8. Funcionamento do serviço</h2>
<p>Trabalhamos para manter o sistema no ar e seguro, mas pode haver paradas para manutenção ou falhas de fornecedores. O ClubPay ajuda a organizar a fidelização e não promete aumento de vendas. O assistente de IA pode errar: confira informações importantes com o suporte. Nada nestes termos tira direitos que a lei garante a você.</p>

<h2>9. Seus dados e o nosso sistema</h2>
<p>Os dados que a sua empresa coloca no ClubPay continuam sendo dela. A marca, o visual e o código do ClubPay são nossos, e a conta dá apenas o direito de usar o serviço. A forma como cuidamos dos dados está na <a href="/privacidade">Política de privacidade</a>.</p>

<h2>10. Mudanças nestes termos</h2>
<p>Podemos atualizar estes termos. A data da versão fica no topo da página e, se a mudança for importante, avisamos no painel ou por e-mail antes de ela valer.</p>

<h2>11. Lei e contato</h2>
<p>Valem as leis do Brasil. Para tirar dúvidas ou resolver um problema, fale com a gente ${contact()}.</p>`);

const privacy = (res, user) => doc(res, user, 'Política de privacidade', ['/termos', 'Termos de uso'], html`
<p>Esta política explica quais dados o ClubPay usa, para quê e quais são os seus direitos, de acordo com a Lei Geral de Proteção de Dados (LGPD). O responsável pela plataforma é o ${COMPANY}.</p>

<h2>1. Quem cuida de quais dados</h2>
<ul>
  <li><strong>Dados da empresa e da equipe dela:</strong> o ClubPay decide como são usados (é o controlador).</li>
  <li><strong>Dados dos clientes de uma loja:</strong> quem decide é a loja (controladora). O ClubPay guarda e processa esses dados em nome dela (operador).</li>
</ul>

<h2>2. Quais dados usamos</h2>
<ul>
  <li><strong>Empresa e equipe:</strong> nome da empresa, nome da pessoa, e-mail, WhatsApp (se informar), senha guardada de forma embaralhada, que nem nós conseguimos ler, endereço e localização da loja (se cadastrar), pedidos de pagamento e conversas com o suporte.</li>
  <li><strong>Clientes das lojas:</strong> nome, e-mail, dia e mês do aniversário (se informar), telefone (se a loja cadastrar), pontos ou selos, compras registradas, resgates e a escolha de receber ou não avisos.</li>
  <li><strong>Segurança:</strong> endereço de internet (IP), navegador e registro do que é feito no painel.</li>
  <li><strong>Visitas ao site:</strong> contagem de visitas por página, origem e tipo de aparelho, sem identificar a pessoa.</li>
  <li><strong>Tirar dúvidas (IA):</strong> as perguntas são enviadas ao serviço de IA para gerar a resposta. O ClubPay não guarda a conversa. Não escreva senhas nem dados pessoais ali.</li>
</ul>
<p>Não pedimos CPF dos clientes das lojas e não recebemos o número do cartão de crédito de ninguém. O cartão de fidelidade não registra a localização do cliente.</p>

<h2>3. Para que usamos</h2>
<ul>
  <li>Prestar o serviço: criar contas e cartões, registrar pontos, entregar recompensas e receber pagamentos (cumprimento do contrato).</li>
  <li>Falar com a empresa sobre a conta, o plano e o suporte, por e-mail, painel ou WhatsApp (contrato e interesse legítimo).</li>
  <li>Proteger o sistema contra fraude e acesso indevido (interesse legítimo).</li>
  <li>Enviar avisos e novidades aos clientes das lojas, só para quem aceitou (consentimento).</li>
  <li>Cumprir obrigações da lei.</li>
</ul>
<p><strong>Não vendemos dados pessoais.</strong></p>

<h2>4. Com quem os dados são compartilhados</h2>
<p>Só com os serviços necessários para o ClubPay funcionar:</p>
<ul>
  <li><strong>Render</strong> (servidor do site) e <strong>Supabase</strong> (cópia de segurança);</li>
  <li><strong>Cloudflare</strong> (proteção do site e assistente de IA);</li>
  <li><strong>Resend</strong> (envio de e-mails);</li>
  <li><strong>InfinitePay</strong> (pagamento dos planos: recebe o nome e o e-mail de quem paga);</li>
  <li><strong>Apple e Google</strong>, quando o cliente guarda o cartão na carteira digital, e o serviço de notificações do navegador, quando a pessoa ativa os avisos.</li>
</ul>
<p>Alguns desses serviços guardam dados fora do Brasil, inclusive nos Estados Unidos. Também podemos entregar dados quando a lei ou a Justiça exigir. A equipe do ClubPay pode abrir o painel de uma loja para dar suporte, e esse acesso fica registrado.</p>

<h2>5. Por quanto tempo guardamos</h2>
<p>Enquanto a conta da empresa ou o cartão do cliente existir. Depois de um pedido de exclusão, apagamos os dados ou tiramos deles o que identifica a pessoa, menos o que a lei manda guardar, como registros de pagamento. Cópias de segurança podem levar mais um tempo para serem substituídas. Os números de visitas ao site ficam por cerca de 13 meses.</p>

<h2>6. Cookies</h2>
<p>Usamos só cookies necessários: manter você conectado, proteger os formulários, mostrar mensagens na tela e lembrar o idioma. Não usamos cookies de propaganda.</p>

<h2>7. Como protegemos</h2>
<p>A conexão é sempre criptografada, as senhas são guardadas de forma embaralhada, cada pessoa da equipe tem o próprio acesso, há limite de tentativas de entrada e registro das ações importantes. Nenhum sistema é totalmente livre de risco. Se acontecer um incidente que possa causar dano relevante, avisamos as pessoas afetadas e a Autoridade Nacional de Proteção de Dados (ANPD).</p>

<h2>8. Seus direitos</h2>
<p>Você pode pedir para confirmar se usamos os seus dados, ver, corrigir, levar para outro serviço ou apagar esses dados, saber com quem foram compartilhados e retirar um consentimento.</p>
<ul>
  <li><strong>É cliente de uma loja?</strong> Peça direto à loja do seu cartão. Os avisos podem ser desligados na página do cartão. Se a loja não responder, fale com o ClubPay.</li>
  <li><strong>Tem conta de empresa?</strong> Fale com o ClubPay.</li>
</ul>
<p>Respondemos em até 15 dias. Podemos pedir uma confirmação de que é você mesmo. Se não ficar satisfeito, você também pode procurar a ANPD.</p>

<h2>9. Contato sobre privacidade</h2>
<p>Fale com o ClubPay ${contact()}.</p>

<h2>10. Mudanças nesta política</h2>
<p>A data da versão fica no topo da página. Se a mudança for importante, avisamos no painel ou por e-mail.</p>`);

module.exports = { terms, privacy, VERSION };
