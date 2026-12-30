import '@fontsource/albert-sans/400.css';
import '@fontsource/albert-sans/600.css';
import '@fontsource/albert-sans/800.css';
import '@fontsource/red-hat-mono/400.css';
import '@fontsource/red-hat-mono/500.css';
import './style.css';

import { CsvError, decode } from '../shared/csv.js';
import { KINDS, SEVERITY, analyze, issuesCsv } from '../shared/profile.js';
import { $, $$, fill, h, toast } from './dom.js';

const MAX_BYTES = 80 * 1024 * 1024;
const DATA_ROWS = 200;
const state = { file: null, result: null, tab: 'problemas', severity: 'todos', onlyProblems: false };

const nf = (o) => new Intl.NumberFormat('pt-BR', o);
const fmt = {
  int: nf({ maximumFractionDigits: 0 }),
  num: nf({ maximumFractionDigits: 2 }),
  money: nf({ style: 'currency', currency: 'BRL' }),
  pct: nf({ style: 'percent', maximumFractionDigits: 1 }),
};
const num = (v, c) => (c?.format === 'moeda' ? fmt.money.format(v) : c?.format === 'percentual' ? fmt.pct.format(v) : fmt.num.format(v)).replace(/ /g, ' ');
const brDate = (iso) => iso.split('-').reverse().join('/');
const TYPE = { number: 'número', date: 'data', text: 'texto' };
const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------------ abrir
function showStart() {
  state.result = null;
  const input = h('input', { type: 'file', id: 'file', accept: '.csv,.txt,.tsv,text/csv', class: 'sr-only', onchange: (e) => e.target.files[0] && openFile(e.target.files[0]) });
  const zone = h('label', { class: 'drop', for: 'file', id: 'drop' }, h('span', { class: 'drop__lens', 'aria-hidden': 'true' }), h('b', {}, 'Arraste o CSV aqui'), h('span', {}, 'ou clique para escolher · nada sai do seu computador'));
  zone.addEventListener('dragover', (e) => (e.preventDefault(), zone.classList.add('is-over')));
  zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('is-over');
    if (e.dataTransfer?.files?.[0]) openFile(e.dataTransfer.files[0]);
  });
  fill(
    $('#main'),
    h(
      'section',
      { class: 'start' },
      h('h1', {}, 'O que tem de errado neste CSV?'),
      h('p', { class: 'lead' }, 'Antes de importar no sistema, mandar para o cliente ou montar o relatório: veja o tipo de cada coluna, o que está vazio, os valores mais comuns e cada problema com a linha do arquivo onde ele está.'),
      input,
      zone,
      h('p', { class: 'error', id: 'file-error', role: 'alert' }),
      h('p', { class: 'sample' }, h('button', { type: 'button', class: 'btn btn--ghost', id: 'sample', onclick: openSample }, 'Analisar o exemplo'), h('span', { class: 'muted small' }, 'Um cadastro fictício de 421 clientes com problemas plantados.')),
      h(
        'ul',
        { class: 'checks' },
        ['CPF e CNPJ com dígito verificador errado', 'E-mail, telefone e CEP fora do formato', 'Código, CPF ou e-mail repetido', '"SP", "sp" e "São Paulo " como valores diferentes', 'Datas que não existem ou no futuro', 'Número com vírgula no lugar errado', 'Linha com ";" a mais ou repetida', 'Colunas vazias ou sempre iguais'].map((t) => h('li', {}, t)),
      ),
    ),
  );
  document.body.dataset.state = 'ready';
}

async function openSample() {
  try {
    const res = await fetch('/exemplos/clientes.csv');
    if (!res.ok) throw new Error();
    await openBytes('clientes.csv', await res.arrayBuffer());
  } catch {
    $('#file-error').textContent = 'Não foi possível carregar o exemplo.';
  }
}

async function openFile(file) {
  if ($('#file-error')) $('#file-error').textContent = '';
  if (file.size > MAX_BYTES) {
    $('#file-error').textContent = `O arquivo tem ${Math.round(file.size / 1024 / 1024)} MB; o limite no navegador é ${MAX_BYTES / 1024 / 1024} MB. Use a linha de comando (npm run lupa).`;
    return;
  }
  await openBytes(file.name, await file.arrayBuffer());
}

async function openBytes(name, buffer) {
  document.body.dataset.state = 'loading';
  try {
    const { text, encoding } = decode(buffer);
    const result = analyze(text);
    if (!result.meta.rows) throw new CsvError('O arquivo só tem o cabeçalho, sem linhas de dados.');
    state.file = { name, encoding };
    state.result = result;
    state.tab = 'problemas';
    state.severity = 'todos';
    state.onlyProblems = false;
    showResult();
  } catch (error) {
    const msg = error instanceof CsvError ? error.message : 'Não foi possível ler este arquivo como CSV.';
    if ($('#file-error')) $('#file-error').textContent = msg;
    else toast(msg);
  }
  document.body.dataset.state = 'ready';
}

// ------------------------------------------------------------------ gráficos pequenos (SVG, uma cor, valor no título de cada barra)
function bars(items, { width = 280, height = 64, label = (x) => x.label, edge = (x) => label(x) } = {}) {
  if (!items.length) return '';
  const max = Math.max(...items.map((x) => x.count), 1);
  const gap = items.length > 30 ? 1 : 2;
  const w = (width - gap * (items.length - 1)) / items.length;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height + 14}`);
  svg.setAttribute('class', 'spark');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', items.map((x) => `${label(x)}: ${x.count}`).join('; ').slice(0, 400));
  items.forEach((x, i) => {
    const bh = x.count ? Math.max(2, (x.count / max) * height) : 0;
    const g = document.createElementNS(svg.namespaceURI, 'g');
    const title = document.createElementNS(svg.namespaceURI, 'title');
    title.textContent = `${label(x)}: ${fmt.int.format(x.count)}`;
    const hit = document.createElementNS(svg.namespaceURI, 'rect');
    Object.entries({ x: i * (w + gap), y: 0, width: w, height, class: 'spark__hit' }).forEach(([k, v]) => hit.setAttribute(k, v));
    const r = document.createElementNS(svg.namespaceURI, 'rect');
    Object.entries({ x: i * (w + gap), y: height - bh, width: w, height: bh, rx: Math.min(2, w / 2), class: x.count ? 'spark__bar' : 'spark__bar spark__bar--zero' }).forEach(([k, v]) => r.setAttribute(k, v));
    g.append(title, hit, r);
    svg.append(g);
  });
  const axis = document.createElementNS(svg.namespaceURI, 'line');
  Object.entries({ x1: 0, x2: width, y1: height + 0.5, y2: height + 0.5, class: 'spark__axis' }).forEach(([k, v]) => axis.setAttribute(k, v));
  svg.append(axis);
  for (const [i, anchor] of [
    [0, 'start'],
    [items.length - 1, 'end'],
  ]) {
    if (items.length === 1 && anchor === 'end') break;
    const t = document.createElementNS(svg.namespaceURI, 'text');
    Object.entries({ x: anchor === 'start' ? 0 : width, y: height + 12, 'text-anchor': anchor, class: 'spark__label' }).forEach(([k, v]) => t.setAttribute(k, v));
    t.textContent = edge(items[i], anchor === 'end');
    svg.append(t);
  }
  return svg;
}

function topList(c) {
  const max = c.top[0]?.count ?? 1;
  return h(
    'ol',
    { class: 'toplist' },
    c.top.slice(0, 6).map((t) => h('li', {}, h('span', { class: 'toplist__value', title: t.value }, t.value), h('span', { class: 'toplist__bar', 'aria-hidden': 'true' }, h('i', { style: `width:${(t.count / max) * 100}%` })), h('span', { class: 'toplist__count' }, fmt.int.format(t.count)))),
  );
}

// ------------------------------------------------------------------ resultado
function showResult() {
  const { meta } = state.result;
  const f = state.file;
  const sep = { ';': '";"', ',': '","', '\t': 'tabulação', '|': '"|"' }[meta.delimiter];
  const tone = meta.score >= 0.99 ? 'good' : meta.score >= 0.95 ? 'fair' : 'bad';
  const tab = (id, label, count) => h('button', { type: 'button', role: 'tab', id: `tab-${id}`, class: 'tab', 'aria-selected': String(state.tab === id), 'aria-controls': 'panel', onclick: () => ((state.tab = id), drawTabs()) }, label, count !== undefined ? h('span', { class: 'tab__count' }, fmt.int.format(count)) : '');
  fill(
    $('#main'),
    h(
      'section',
      { class: 'filebar' },
      h('div', { class: 'filebar__name' }, h('b', { id: 'file-name' }, f.name), h('span', { class: 'muted small', id: 'file-info' }, `${fmt.int.format(meta.rows)} linhas · ${meta.columns} colunas · separador ${sep} · ${f.encoding}`)),
      h('button', { type: 'button', class: 'btn btn--ghost', id: 'dl-issues', disabled: !state.result.issues.length, onclick: () => download(`problemas-${f.name.replace(/\.[^.]+$/, '')}.csv`, issuesCsv(state.result), 'text/csv') }, 'Baixar problemas (CSV)'),
      h('button', { type: 'button', class: 'btn btn--ghost', id: 'change-file', onclick: showStart }, 'Outro arquivo'),
    ),
    h(
      'section',
      { class: 'summary', 'aria-label': 'Resumo' },
      h('div', { class: `score score--${tone}`, id: 'score' }, h('b', {}, fmt.pct.format(Math.floor(meta.score * 1000) / 1000)), h('span', {}, 'das células sem problema'), h('small', {}, `${fmt.int.format(meta.problemCells)} de ${fmt.int.format(meta.cells)} com algum problema`)),
      h('div', { class: 'tile tile--erro' }, h('b', { id: 'n-errors' }, String(meta.errors)), h('span', {}, h('i', { 'aria-hidden': 'true' }, '✕'), ' erro(s)'), h('small', {}, 'dado errado ou impossível')),
      h('div', { class: 'tile tile--aviso' }, h('b', { id: 'n-warnings' }, String(meta.warnings)), h('span', {}, h('i', { 'aria-hidden': 'true' }, '!'), ' aviso(s)'), h('small', {}, 'vale conferir')),
      h('div', { class: 'tile tile--info' }, h('b', { id: 'n-notes' }, String(meta.notes)), h('span', {}, h('i', { 'aria-hidden': 'true' }, 'i'), ' observação(ões)'), h('small', {}, 'para saber')),
    ),
    h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções' }, tab('problemas', 'Problemas', state.result.issues.length), tab('colunas', 'Colunas', meta.columns), tab('dados', 'Dados')),
    h('section', { id: 'panel', class: 'panel', role: 'tabpanel' }),
  );
  drawTabs();
}

function drawTabs() {
  for (const t of $$('.tab')) t.setAttribute('aria-selected', String(t.id === `tab-${state.tab}`));
  $('#panel').setAttribute('aria-labelledby', `tab-${state.tab}`);
  ({ problemas: drawIssues, colunas: drawColumns, dados: drawData })[state.tab]();
}

function goToColumn(name) {
  state.tab = 'colunas';
  drawTabs();
  const card = $$('.col').find((el) => el.dataset.name === name);
  card?.scrollIntoView({ block: 'center' });
  card?.classList.add('is-flash');
  setTimeout(() => card?.classList.remove('is-flash'), 1200);
}

function drawIssues() {
  const all = state.result.issues;
  const list = state.severity === 'todos' ? all : all.filter((x) => x.severity === state.severity);
  const chip = (id, label) => h('button', { type: 'button', class: `chip chip--${id}`, 'aria-pressed': String(state.severity === id), onclick: () => ((state.severity = id), drawIssues()) }, label, h('small', {}, String(id === 'todos' ? all.length : all.filter((x) => x.severity === id).length)));
  fill(
    $('#panel'),
    all.length ? h('div', { class: 'chips', role: 'group', 'aria-label': 'Mostrar' }, chip('todos', 'Todos'), chip('erro', 'Erros'), chip('aviso', 'Avisos'), chip('info', 'Observações')) : '',
    all.length
      ? h(
          'ol',
          { class: 'issues', id: 'issues' },
          list.map((x) =>
            h(
              'li',
              { class: `issue issue--${x.severity}`, dataset: { code: x.code } },
              h('header', { class: 'issue__head' }, h('span', { class: `sev sev--${x.severity}` }, SEVERITY[x.severity]), h('h3', {}, x.title), x.column ? h('button', { type: 'button', class: 'link small', onclick: () => goToColumn(x.column) }, 'ver a coluna') : ''),
              h('p', { class: 'issue__detail' }, x.detail),
              x.examples.length
                ? h(
                    'details',
                    { class: 'occ', open: x.severity === 'erro' },
                    h('summary', {}, x.occurrences.length > x.examples.length ? `Primeiras ${x.examples.length} de ${fmt.int.format(x.occurrences.length)} ocorrências` : `${x.occurrences.length} ocorrência(s)`),
                    h('table', {}, h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Linha'), h('th', { scope: 'col' }, 'Valor'))), h('tbody', {}, x.examples.map((e) => h('tr', {}, h('td', { class: 'mono' }, String(e.line)), h('td', { class: 'mono' }, e.value === '' ? h('em', { class: 'muted' }, '(vazio)') : h('span', { class: 'val' }, e.value)))))),
                  )
                : '',
            ),
          ),
        )
      : h('div', { class: 'clean' }, h('b', {}, 'Nenhum problema encontrado.'), h('p', {}, 'Todas as colunas têm o tipo esperado, sem duplicados, espaços sobrando ou valores fora do padrão.')),
  );
}

function drawColumns() {
  const { columns, issues } = state.result;
  fill(
    $('#panel'),
    h(
      'ul',
      { class: 'cols', id: 'columns' },
      columns.map((c) => {
        const total = c.filled + c.empty;
        const share = total ? c.filled / total : 0;
        const own = issues.filter((x) => x.column === c.name);
        const worst = own.find((x) => x.severity === 'erro') ? 'erro' : own.find((x) => x.severity === 'aviso') ? 'aviso' : own.length ? 'info' : null;
        let chart = '';
        let facts = [];
        if (c.type === 'number' && c.stats) {
          chart = bars(c.stats.histogram, { label: (x) => `${num(x.from, c)} a ${num(x.to, c)}`, edge: (x, last) => num(last ? x.to : x.from, c) });
          facts = [['Mínimo', num(c.stats.min, c)], ['Mediana', num(c.stats.median, c)], ['Média', num(c.stats.mean, c)], ['Máximo', num(c.stats.max, c)], ['Soma', num(c.stats.sum, c)], ['Zeros / negativos', `${fmt.int.format(c.stats.zeros)} / ${fmt.int.format(c.stats.negatives)}`]];
        } else if (c.type === 'date' && c.stats) {
          chart = bars(c.stats.byMonth, { label: (x) => x.label });
          const busiest = c.stats.weekdays.indexOf(Math.max(...c.stats.weekdays));
          facts = [['Primeira', brDate(c.stats.min)], ['Última', brDate(c.stats.max)], ['Período', `${fmt.int.format(c.stats.days)} dias`], ['Dia mais comum', WEEKDAYS[busiest]]];
        } else if (c.stats) {
          chart = topList(c);
          facts = [['Tamanho', c.stats.minLen === c.stats.maxLen ? `${c.stats.minLen} caracteres` : `${c.stats.minLen} a ${c.stats.maxLen} caracteres`]];
        }
        return h(
          'li',
          { class: `col${worst ? ` col--${worst}` : ''}`, dataset: { name: c.name } },
          h('header', { class: 'col__head' }, h('h3', {}, c.name), h('span', { class: `type type--${c.type}` }, c.kind ? KINDS[c.kind].label : c.type === 'number' && c.format === 'moeda' ? 'R$' : TYPE[c.type])),
          h('div', { class: 'fillbar', title: `${fmt.pct.format(share)} preenchida` }, h('i', { style: `width:${share * 100}%` })),
          h('p', { class: 'col__meta small' }, `${fmt.pct.format(share)} preenchida`, c.empty ? ` · ${fmt.int.format(c.empty)} vazia(s)` : '', ` · ${fmt.int.format(c.unique)} valor(es) diferente(s)`),
          chart,
          facts.length ? h('dl', { class: 'facts' }, facts.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])) : '',
          own.length ? h('button', { type: 'button', class: `col__issues col__issues--${worst}`, onclick: () => ((state.tab = 'problemas'), (state.severity = 'todos'), drawTabs(), $$('.issue').find((el) => text(el).includes(`"${c.name}"`))?.scrollIntoView({ block: 'center' })) }, `${own.length} problema(s) nesta coluna`) : '',
        );
      }),
    ),
  );
}
const text = (el) => el.textContent;

function drawData() {
  const { header, rows, lines, problemCells, issues } = state.result;
  const byRow = new Map();
  for (const key of problemCells) {
    const [r, c] = key.split(':').map(Number);
    if (!byRow.has(r)) byRow.set(r, new Set());
    byRow.get(r).add(c);
  }
  // linhas repetidas por inteiro também ficam marcadas
  const dupLines = new Set((issues.find((x) => x.code === 'duplicate_rows')?.occurrences ?? []).map((e) => e.line));
  const idx = state.onlyProblems ? rows.map((_, i) => i).filter((i) => byRow.has(i) || dupLines.has(lines[i])) : rows.map((_, i) => i);
  const shown = idx.slice(0, DATA_ROWS);
  fill(
    $('#panel'),
    h(
      'div',
      { class: 'data__bar' },
      h('label', { class: 'switch' }, h('input', { type: 'checkbox', id: 'only-problems', checked: state.onlyProblems, onchange: (e) => ((state.onlyProblems = e.target.checked), drawData()) }), 'Só linhas com problema'),
      h('p', { class: 'muted small', id: 'data-count' }, `${idx.length > DATA_ROWS ? `Primeiras ${DATA_ROWS} de ` : ''}${fmt.int.format(idx.length)} linha(s)`),
    ),
    h(
      'div',
      { class: 'grid-wrap' },
      h(
        'table',
        { class: 'grid', id: 'grid' },
        h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'grid__line' }, 'Linha'), header.map((name) => h('th', { scope: 'col' }, name)))),
        h(
          'tbody',
          {},
          shown.map((i) => {
            const bad = byRow.get(i);
            return h(
              'tr',
              { class: dupLines.has(lines[i]) ? 'is-dup' : '' },
              h('td', { class: 'grid__line mono' }, String(lines[i])),
              header.map((_, c) => {
                const v = rows[i][c] ?? '';
                return h('td', { class: bad?.has(c) ? 'is-bad' : '', title: bad?.has(c) ? 'Problema nesta célula (veja a aba Problemas)' : undefined }, v.trim() === '' ? h('span', { class: 'empty-cell' }, '—') : v);
              }),
            );
          }),
        ),
      ),
    ),
  );
}

showStart();
export { state };
