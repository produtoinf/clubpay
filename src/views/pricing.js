'use strict';
const { html, fmtMoney } = require('./html');
const billing = require('../services/billing');

const money = (cents) => fmtMoney(cents).replace(/\s/g, ' ');

/** Quanto o anual economiza frente a 12 mensalidades. */
const save = (p) => p.monthly * 12 - p.yearly;

/** Valor por mês em destaque, com centavos pequenos; embaixo, o total cobrado por ano e a economia. */
function priceBlock(cycle, label, cents, total, saving) {
  const [, whole, dec] = money(cents).match(/([\d.]+),(\d\d)$/);
  return html`<div class="plan-value only-${cycle}">
        <p class="pv-label">${label}</p>
        <p class="plan-price"><span class="sr-only">${money(cents)} por mês</span><span class="pv-num" aria-hidden="true"><i>R$</i><strong>${whole}</strong><sup>,${dec}</sup><i>/mês</i></span></p>
        <p class="pv-total">${total}</p>
        <p class="pv-save">${saving}</p>
      </div>`;
}

/**
 * Tabela de planos com alternância mensal/anual.
 * Os dois preços vão no HTML; o CSS mostra o do ciclo escolhido (data-cycle) e o app.js troca sem recarregar.
 * @param {object} o
 * @param {'mensal'|'anual'} [o.cycle]
 * @param {(plan: object) => any} o.cta  Botão/forma de cada plano.
 * @param {string} [o.current]  id do plano atual (painel).
 * @param {(cycle: string) => string} [o.cycleHref]  Link de cada ciclo, para quem está sem JavaScript.
 */
function pricingTable({ cycle = 'mensal', cta, current = '', cycleHref = (c) => `?ciclo=${c}` }) {
  const plans = billing.PLAN_IDS.map((id) => billing.PLANS[id]);
  // Plano destacado de início: o atual (se houver) ou o recomendado. Dá para escolher outro clicando no cartão.
  const selected = current || (plans.find((p) => p.featured) || plans[0]).id;
  // Maior economia do anual frente a 12 mensalidades, arredondada para baixo (nunca promete mais do que dá).
  const maxSave = Math.max(...plans.map((p) => Math.floor((1 - p.yearly / (p.monthly * 12)) * 100)));
  const seg = (c, label, extra = '') => html`<a class="cycle-opt" href="${cycleHref(c)}" data-set-cycle="${c}" aria-pressed="${cycle === c ? 'true' : 'false'}">${label}${extra}</a>`;
  return html`<div class="pricing" data-pricing data-cycle="${cycle}">
  <div class="cycle-switch" role="group" aria-label="Forma de cobrança">
    ${seg('mensal', 'Mensal')}${seg('anual', 'Anual', html` <span class="cycle-save">até ${maxSave}% off</span>`)}
  </div>
  <div class="plans">
    ${plans.map((p) => html`<article class="plan${p.featured ? ' is-featured' : ''}${current === p.id ? ' is-current' : ''}${selected === p.id ? ' is-selected' : ''}" data-plan="${p.id}">
      ${p.featured ? html`<span class="plan-flag">Recomendado</span>` : ''}
      <header><h3>${p.name}</h3><p>${p.tagline}</p></header>
      ${priceBlock('mensal', 'no plano mensal', p.monthly, `ou ${money(p.yearly)} cobrados por ano`, `Economize ${money(save(p))} no anual`)}
      ${priceBlock('anual', 'equivale a', Math.round(p.yearly / 12), `${money(p.yearly)} cobrados por ano`, `Economize ${money(save(p))}`)}
      <ul class="plan-feats">${billing.planFeatures(p).map((f) => html`<li>${f}</li>`)}</ul>
      <div class="plan-cta">${cta(p)}</div>
    </article>`)}
  </div>
  <div class="plans-foot">
    <p><strong>Todos os planos incluem:</strong> ${billing.ALL_FEATURES.join(' · ')}.</p>
    <p class="pay-methods"><span class="pm">Pix</span><span class="pm">Cartão de crédito em até 12x</span> Pagamento seguro pela InfinitePay. Sem fidelidade: renove quando quiser.</p>
  </div>
</div>`;
}

module.exports = { pricingTable, money };
