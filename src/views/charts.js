'use strict';
/**
 * Gráficos do painel em HTML/CSS (sem biblioteca): colunas por dia e listas de barras.
 * Uma cor só por gráfico (a cor da marca); os valores ficam no tooltip (passar o mouse ou focar com o teclado),
 * nos rótulos e na tabela "Ver dados", para nunca depender só da cor nem do mouse.
 */
const { html, fmtInt } = require('./html');

/** Topo "redondo" do eixo: 1, 2, 5 × 10^n, com folga. */
function niceMax(v) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

/**
 * Colunas (uma por dia). rows: [{ label, short, value, tip: ['linha 1', ...] }]
 * O primeiro item de `tip` é o valor (em destaque); os demais, detalhes.
 */
function columns(rows, { title, unit = '', height = 180 } = {}) {
  const max = niceMax(Math.max(0, ...rows.map((r) => r.value)));
  const ticks = [max, max / 2, 0];
  const labelEvery = Math.max(1, Math.ceil(rows.length / 8));
  return html`<figure class="viz viz-cols" style="--viz-h:${height}px" aria-label="${title}">
  <div class="viz-plot">
    <div class="viz-grid" aria-hidden="true">${ticks.map((t) => html`<span><i>${fmtInt(t)}</i></span>`)}</div>
    <div class="viz-bars" role="list">${rows.map((r, i) => html`<div class="viz-col" role="listitem" tabindex="0"
      data-tip="${r.tip.join('\n')}" aria-label="${r.label}: ${r.tip.join(', ')}">
      <span class="viz-bar${r.value ? '' : ' is-zero'}" style="height:${(r.value / max) * 100}%"></span>
      ${(rows.length - 1 - i) % labelEvery === 0 ? html`<em class="viz-x">${r.short}</em>` : ''}
    </div>`)}</div>
  </div>
  <details class="viz-data"><summary>Ver dados</summary>
    <div class="table-wrap"><table class="table compact"><thead><tr><th scope="col">Dia</th><th scope="col">${unit || 'Valor'}</th></tr></thead>
    <tbody>${rows.map((r) => html`<tr><td>${r.label}</td><td>${r.tip.join(' · ')}</td></tr>`)}</tbody></table></div>
  </details>
</figure>`;
}

/** Lista de barras horizontais: rótulo, barra proporcional e valor (com % do total). rows: [{ name, value, note? }] */
function barList(rows, { total = null, empty = 'Sem dados no período.', valueFmt = fmtInt } = {}) {
  if (!rows.length) return html`<p class="muted small viz-empty">${empty}</p>`;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const sum = total != null ? total : rows.reduce((a, r) => a + r.value, 0);
  return html`<ul class="viz-list">${rows.map((r) => {
    const pct = sum ? Math.round((r.value / sum) * 100) : 0;
    return html`<li tabindex="0" data-tip="${valueFmt(r.value)}${sum ? ` (${pct}%)` : ''}\n${r.name}${r.note ? `\n${r.note}` : ''}">
      <span class="viz-list-name">${r.name}</span>
      <span class="viz-list-val"><strong>${valueFmt(r.value)}</strong>${sum ? html` <small>${pct}%</small>` : ''}</span>
      <span class="viz-list-track" aria-hidden="true"><span style="width:${Math.max(r.value ? 2 : 0, (r.value / max) * 100)}%"></span></span>
    </li>`;
  })}</ul>`;
}

/** Variação contra o período anterior: "▲ 12%" / "▼ 8%" / "novo" / "=". */
function delta(cur, prev, { suffix = '' } = {}) {
  if (!prev && !cur) return html`<span class="kpi-delta">sem movimento</span>`;
  if (!prev) return html`<span class="kpi-delta is-up">▲ novo${suffix}</span>`;
  const d = Math.round(((cur - prev) / prev) * 100);
  if (d === 0) return html`<span class="kpi-delta">= igual${suffix}</span>`;
  return html`<span class="kpi-delta ${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}%${suffix}</span>`;
}

module.exports = { columns, barList, delta, niceMax };
