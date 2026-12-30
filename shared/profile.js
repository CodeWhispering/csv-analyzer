/**
 * Raio-x de um CSV: o perfil de cada coluna (tipo, preenchimento, valores mais comuns,
 * estatísticas, distribuição) e a lista de problemas de qualidade com a linha do arquivo
 * onde cada um aparece. Igual no navegador e no Node.
 */
import { inferColumns, parseCsv, parseDate, parseNumber } from './csv.js';

export const SEVERITY = { erro: 'Erro', aviso: 'Aviso', info: 'Observação' };
const MAX_EXAMPLES = 8;

// ------------------------------------------------------------------ documentos brasileiros e contatos
const digits = (s) => String(s).replace(/\D/g, '');

/** CPF com os dígitos verificadores certos (aceita com ou sem pontuação). */
export function validCpf(s) {
  const d = digits(s);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const check = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i += 1) sum += Number(d[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return (r === 10 ? 0 : r) === Number(d[len]);
  };
  return check(9) && check(10);
}

/** CNPJ com os dígitos verificadores certos. */
export function validCnpj(s) {
  const d = digits(s);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const check = (len) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(d[i]) * w, 0);
    const r = sum % 11;
    return (r < 2 ? 0 : 11 - r) === Number(d[len]);
  };
  return check(12) && check(13);
}

export const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(s).trim());
export const validCep = (s) => /^\d{5}-?\d{3}$/.test(String(s).trim());
/** Telefone brasileiro: DDD + 8 ou 9 dígitos (celular começa com 9), com ou sem +55. */
export function validPhone(s) {
  let d = digits(s);
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return false;
  if (Number(d.slice(0, 2)) < 11) return false;
  return d.length === 10 || d[2] === '9';
}

export const KINDS = {
  cpf: { label: 'CPF', valid: validCpf, name: /\bcpf\b/i, looks: (v) => digits(v).length === 11 && /^[\d.\s-]+$/.test(v) },
  cnpj: { label: 'CNPJ', valid: validCnpj, name: /\bcnpj\b/i, looks: (v) => digits(v).length === 14 && /^[\d./\s-]+$/.test(v) },
  email: { label: 'e-mail', valid: validEmail, name: /e-?mail/i, looks: (v) => v.includes('@') },
  cep: { label: 'CEP', valid: validCep, name: /\bcep\b/i, looks: (v) => /^\d{5}-?\d{3}$/.test(v) },
  telefone: { label: 'telefone', valid: validPhone, name: /telefone|celular|\bfone\b|whats/i, looks: (v) => /^[\d\s()+-]{10,}$/.test(v) && digits(v).length >= 10 },
};

/** Qual dado especial a coluna guarda: pelo nome, ou porque 80% dos valores têm a cara dele. */
function detectKind(name, values) {
  for (const [kind, k] of Object.entries(KINDS)) if (k.name.test(name)) return kind;
  if (!values.length) return null;
  for (const [kind, k] of Object.entries(KINDS)) {
    if (values.filter((v) => k.looks(v)).length / values.length >= 0.8) return kind;
  }
  return null;
}

const ID_NAME = /^(id|c[oó]d(igo)?|pedido|n[uú]mero|matr[ií]cula|sku|nota|nf|protocolo|chave)\b|\bid$/i;
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ estatística
function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Passo "redondo" (1, 2, 2,5, 5 × 10^n) para as faixas do histograma. */
function niceStep(span, bins) {
  const raw = span / bins;
  const pow = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 2.5, 5, 10]) if (raw <= m * pow) return m * pow;
  return 10 * pow;
}

export function histogram(values, bins = 10) {
  if (!values.length) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) return [{ from: min, to: max, count: values.length }];
  const step = niceStep(max - min, bins);
  const start = Math.floor(min / step) * step;
  const n = Math.max(1, Math.ceil((max - start) / step - 1e-9)); // o máximo exato fica na última faixa
  const out = Array.from({ length: n }, (_, i) => ({ from: start + i * step, to: start + (i + 1) * step, count: 0 }));
  for (const v of values) out[Math.min(n - 1, Math.floor((v - start) / step))].count += 1;
  return out;
}

function numberStats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  let sum = 0;
  for (const v of sorted) sum += v;
  const mean = sum / n;
  let sq = 0;
  for (const v of sorted) sq += (v - mean) ** 2;
  const q1 = quantile(sorted, 0.25);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  // valores muito fora do comum: além de 3 intervalos interquartis (regra de Tukey, versão "extrema")
  const low = q1 - 3 * iqr;
  const high = q3 + 3 * iqr;
  return {
    min: sorted[0],
    max: sorted[n - 1],
    sum: Math.round(sum * 1e6) / 1e6,
    mean,
    median: quantile(sorted, 0.5),
    q1,
    q3,
    std: n > 1 ? Math.sqrt(sq / (n - 1)) : 0,
    zeros: sorted.filter((v) => v === 0).length,
    negatives: sorted.filter((v) => v < 0).length,
    fences: iqr > 0 ? { low, high } : null,
    histogram: histogram(sorted),
  };
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function dateStats(isoValues) {
  const sorted = [...isoValues].sort();
  const first = sorted[0];
  const last = sorted.at(-1);
  const days = Math.round((Date.parse(`${last}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000);
  const byMonth = new Map();
  for (const v of sorted) {
    const k = v.slice(0, 7);
    byMonth.set(k, (byMonth.get(k) ?? 0) + 1);
  }
  // meses sem nenhuma linha no meio do período também aparecem (buraco nos dados)
  const months = [];
  let [y, m] = first.slice(0, 7).split('-').map(Number);
  const [ly, lm] = last.slice(0, 7).split('-').map(Number);
  while ((y < ly || (y === ly && m <= lm)) && months.length < 240) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    months.push({ key, label: `${MONTHS[m - 1]}/${String(y).slice(2)}`, count: byMonth.get(key) ?? 0 });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  const weekdays = [0, 0, 0, 0, 0, 0, 0];
  for (const v of sorted) weekdays[new Date(`${v}T12:00:00Z`).getUTCDay()] += 1;
  return { min: first, max: last, days, byMonth: months, weekdays, gaps: months.filter((x) => x.count === 0).map((x) => x.label) };
}

// ------------------------------------------------------------------ perfil
/**
 * @param {string} text conteúdo do CSV (já decodificado)
 * @param {{ today?: string }} [o] data de hoje "AAAA-MM-DD" (para achar datas no futuro)
 */
export function analyze(text, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const { header, rows, delimiter, mismatches, lines } = parseCsv(text);
  const inferred = inferColumns(header, rows, delimiter);
  const issues = [];
  const problemCells = new Set();
  // cada problema guarda todas as ocorrências (para o CSV de problemas) e mostra só as primeiras
  const add = (issue, cells = []) => {
    issue.occurrences = issue.examples;
    issue.examples = issue.examples.slice(0, MAX_EXAMPLES);
    issues.push(issue);
    for (const c of cells) problemCells.add(c);
  };
  const ex = (list) => list;

  // linhas com o número de campos errado têm os valores deslocados: são apontadas uma vez só
  // (no fim) e ficam fora da análise das colunas, para não gerar um erro em cada coluna
  const broken = new Set(mismatches.map((m) => lines.indexOf(m.line)));
  const columns = inferred.map((col) => {
    const ci = col.index;
    const raw = rows.map((r) => r[ci] ?? '');
    const filledIdx = [];
    for (let i = 0; i < raw.length; i += 1) if (raw[i].trim() !== '' && !broken.has(i)) filledIdx.push(i);
    const filledValues = filledIdx.map((i) => raw[i].trim());
    const counts = new Map();
    for (const v of filledValues) counts.set(v, (counts.get(v) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')).slice(0, 8).map(([value, count]) => ({ value, count }));
    const considered = rows.length - broken.size;
    const out = { name: col.name, index: ci, type: col.type, format: col.format ?? null, numberStyle: col.numberStyle ?? null, kind: null, filled: filledIdx.length, empty: considered - filledIdx.length, unique: counts.size, top, stats: null, issues: 0 };
    const before = issues.length;
    const where = (i) => ({ line: lines[i], value: raw[i] });

    if (!filledIdx.length) {
      if (rows.length) add({ severity: 'info', code: 'empty_column', column: col.name, title: `"${col.name}" está totalmente vazia`, detail: 'Nenhuma linha tem valor nesta coluna. Talvez possa ser removida.', count: rows.length, examples: [] });
      return out;
    }

    // espaços sobrando no começo ou no fim (atrapalham buscas e PROCV)
    const spaced = filledIdx.filter((i) => raw[i] !== raw[i].trim());
    if (spaced.length) add({ severity: 'aviso', code: 'spaces', column: col.name, title: `${spaced.length} valor(es) com espaço sobrando em "${col.name}"`, detail: 'Espaço no começo ou no fim faz "SP" e "SP " parecerem valores diferentes.', count: spaced.length, examples: ex(spaced.map(where)) }, spaced.map((i) => `${i}:${ci}`));

    if (col.type === 'number') {
      const bad = [];
      const nums = [];
      const numIdx = [];
      for (const i of filledIdx) {
        const n = parseNumber(raw[i], col.numberStyle);
        if (n === null) bad.push(i);
        else {
          nums.push(col.format === 'percentual' ? n / 100 : n);
          numIdx.push(i);
        }
      }
      out.stats = numberStats(nums);
      if (bad.length) add({ severity: 'erro', code: 'not_number', column: col.name, title: `${bad.length} valor(es) que não são número em "${col.name}"`, detail: `A coluna é de números (${col.numberStyle === 'us' ? 'ponto decimal' : 'vírgula decimal'}), mas estes valores não são.`, count: bad.length, examples: ex(bad.map(where)) }, bad.map((i) => `${i}:${ci}`));
      const f = out.stats.fences;
      if (f && nums.length >= 20) {
        const outl = numIdx.filter((_, k) => nums[k] < f.low || nums[k] > f.high);
        if (outl.length) add({ severity: 'aviso', code: 'outliers', column: col.name, title: `${outl.length} valor(es) muito fora do comum em "${col.name}"`, detail: 'Bem longe da faixa onde está a maioria dos valores (mais de 3 intervalos interquartis). Pode ser digitação errada, como uma vírgula no lugar errado.', count: outl.length, examples: ex(outl.sort((a, b) => Math.abs(parseNumber(raw[b], col.numberStyle)) - Math.abs(parseNumber(raw[a], col.numberStyle))).map(where)) });
      }
    } else if (col.type === 'date') {
      const bad = filledIdx.filter((i) => !parseDate(raw[i]));
      const iso = filledIdx.map((i) => parseDate(raw[i])).filter(Boolean);
      const past = iso.filter((d) => d <= today);
      // datas no futuro (quase sempre digitação) não esticam o período nem criam "meses vazios"
      out.stats = dateStats(past.length >= iso.length * 0.5 ? past : iso);
      if (bad.length) add({ severity: 'erro', code: 'not_date', column: col.name, title: `${bad.length} data(s) inválida(s) em "${col.name}"`, detail: 'A coluna é de datas, mas estes valores não são datas que existem (por exemplo, 31/02).', count: bad.length, examples: ex(bad.map(where)) }, bad.map((i) => `${i}:${ci}`));
      const future = filledIdx.filter((i) => (parseDate(raw[i]) ?? '') > today);
      if (future.length && future.length < filledIdx.length * 0.5) add({ severity: 'aviso', code: 'future_date', column: col.name, title: `${future.length} data(s) no futuro em "${col.name}"`, detail: `Depois de hoje (${today.split('-').reverse().join('/')}). Se a coluna é de datas que já aconteceram, provavelmente é erro de digitação.`, count: future.length, examples: ex(future.map(where)) });
      if (out.stats.gaps.length && out.stats.byMonth.length >= 3) add({ severity: 'info', code: 'date_gaps', column: col.name, title: `${out.stats.gaps.length} mês(es) sem nenhuma linha em "${col.name}"`, detail: `Meses vazios no meio do período: ${out.stats.gaps.slice(0, 12).join(', ')}. Pode ser uma exportação incompleta.`, count: out.stats.gaps.length, examples: [] });
    } else {
      const lens = filledValues.map((v) => v.length);
      out.stats = { minLen: Math.min(...lens), maxLen: Math.max(...lens), avgLen: lens.reduce((a, b) => a + b, 0) / lens.length };
      out.kind = detectKind(col.name, filledValues);
      if (out.kind) {
        const k = KINDS[out.kind];
        const bad = filledIdx.filter((i) => !k.valid(raw[i]));
        if (bad.length) add({ severity: 'erro', code: `invalid_${out.kind}`, column: col.name, title: `${bad.length} ${k.label}(s) inválido(s) em "${col.name}"`, detail: out.kind === 'cpf' || out.kind === 'cnpj' ? `Os dígitos verificadores não conferem (${k.label} digitado errado ou inventado).` : `Não estão no formato de ${k.label}.`, count: bad.length, examples: ex(bad.map(where)) }, bad.map((i) => `${i}:${ci}`));
      }
      // o mesmo valor escrito de jeitos diferentes ("SP", "sp", "São Paulo " e "Sao Paulo")
      if (counts.size <= 500) {
        const variants = new Map();
        for (const [v, n] of counts) {
          const key = norm(v);
          if (!variants.has(key)) variants.set(key, []);
          variants.get(key).push({ value: v, count: n });
        }
        const mixed = [...variants.values()].filter((list) => list.length > 1).sort((a, b) => b.reduce((s, x) => s + x.count, 0) - a.reduce((s, x) => s + x.count, 0));
        if (mixed.length) {
          const minority = mixed.flatMap((list) => {
            const main = [...list].sort((a, b) => b.count - a.count)[0].value;
            return list.filter((x) => x.value !== main);
          });
          const minoritySet = new Set(minority.map((x) => x.value));
          const cells = filledIdx.filter((i) => minoritySet.has(raw[i].trim()));
          add({ severity: 'aviso', code: 'variants', column: col.name, title: `${mixed.length} valor(es) escrito(s) de jeitos diferentes em "${col.name}"`, detail: `Maiúsculas, acentos ou espaços diferentes separam o que é a mesma coisa: ${mixed.slice(0, 3).map((list) => list.map((x) => `"${x.value}" (${x.count})`).join(' / ')).join('; ')}.`, count: cells.length, groups: mixed.slice(0, 20), examples: ex(cells.map(where)) }, cells.map((i) => `${i}:${ci}`));
        }
      }
    }

    // repetidos numa coluna que parece identificador (código, pedido, CPF, e-mail…)
    const idLike = ID_NAME.test(col.name) || ['cpf', 'cnpj', 'email'].includes(out.kind);
    if (idLike && counts.size < filledIdx.length) {
      const dupValues = new Set([...counts].filter(([, n]) => n > 1).map(([v]) => v));
      const dupIdx = filledIdx.filter((i) => dupValues.has(raw[i].trim()));
      add({ severity: 'erro', code: 'duplicate_id', column: col.name, title: `${dupValues.size} valor(es) repetido(s) em "${col.name}", que parece um identificador`, detail: 'Numa coluna de código, pedido, CPF ou e-mail, cada valor deveria aparecer uma vez só.', count: dupIdx.length, examples: ex(dupIdx.sort((a, b) => raw[a].localeCompare(raw[b]) || a - b).map(where)) }, dupIdx.map((i) => `${i}:${ci}`));
    }
    if (counts.size === 1 && rows.length > 1 && !out.empty) add({ severity: 'info', code: 'constant', column: col.name, title: `"${col.name}" tem o mesmo valor em todas as linhas`, detail: `Sempre "${top[0].value}".`, count: rows.length, examples: [] });
    const emptyShare = out.empty / considered;
    if (out.empty && emptyShare <= 0.5) {
      const emptyIdx = raw.map((v, i) => (v.trim() === '' && !broken.has(i) ? i : -1)).filter((i) => i >= 0);
      add({ severity: 'aviso', code: 'missing', column: col.name, title: `${out.empty} linha(s) sem "${col.name}"`, detail: `A coluna está preenchida em ${((1 - emptyShare) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% das linhas; estas ficaram em branco.`, count: out.empty, examples: ex(emptyIdx.map(where)) }, emptyIdx.map((i) => `${i}:${ci}`));
    }
    out.issues = issues.length - before;
    return out;
  });

  // ------------------------------------------------------------------ problemas do arquivo inteiro
  if (mismatches.length) {
    add({ severity: 'erro', code: 'field_count', column: null, title: `${mismatches.length} linha(s) com o número de campos errado`, detail: `O cabeçalho tem ${header.length} colunas. Normalmente é um separador ("${delimiter === '\t' ? 'tab' : delimiter}") dentro de um valor sem aspas, e os valores dessa linha ficam nas colunas erradas.`, count: mismatches.length, examples: ex(mismatches.map((m) => ({ line: m.line, value: `${m.fields} campo(s)` }))) });
    for (const m of mismatches) for (let c = 0; c < header.length; c += 1) problemCells.add(`${lines.indexOf(m.line)}:${c}`);
  }
  const seen = new Map();
  const dupRows = [];
  rows.forEach((r, i) => {
    const key = r.map((v) => v.trim()).join('\u0001');
    if (seen.has(key)) dupRows.push({ i, first: seen.get(key) });
    else seen.set(key, i);
  });
  if (dupRows.length) add({ severity: 'aviso', code: 'duplicate_rows', column: null, title: `${dupRows.length} linha(s) repetida(s) por inteiro`, detail: 'Todas as colunas iguais a uma linha anterior: costuma ser a mesma informação exportada ou colada duas vezes.', count: dupRows.length, examples: ex(dupRows.map((d) => ({ line: lines[d.i], value: `igual à linha ${lines[d.first]}` }))) });

  const order = { erro: 0, aviso: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || b.count - a.count);
  issues.forEach((x, i) => (x.id = i + 1));
  const cells = rows.length * header.length;
  return {
    meta: {
      rows: rows.length,
      columns: header.length,
      delimiter,
      cells,
      problemCells: problemCells.size,
      score: cells ? Math.max(0, 1 - problemCells.size / cells) : 1,
      duplicateRows: dupRows.length,
      errors: issues.filter((x) => x.severity === 'erro').length,
      warnings: issues.filter((x) => x.severity === 'aviso').length,
      notes: issues.filter((x) => x.severity === 'info').length,
    },
    columns,
    issues,
    header,
    rows,
    lines,
    problemCells,
  };
}

/** Lista de problemas em CSV (uma linha por ocorrência, com a linha do arquivo) para mandar para quem corrige. */
export function issuesCsv(result) {
  const cell = (s) => {
    const t = String(s ?? '');
    return /[";\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const out = [['Gravidade', 'Coluna', 'Problema', 'Linha do arquivo', 'Valor'].join(';')];
  for (const x of result.issues) {
    if (!x.occurrences.length) out.push([SEVERITY[x.severity], x.column ?? '(arquivo)', x.title, '', ''].map(cell).join(';'));
    for (const e of x.occurrences) out.push([SEVERITY[x.severity], x.column ?? '(arquivo)', x.title, e.line, e.value].map(cell).join(';'));
  }
  return `﻿${out.join('\r\n')}\r\n`;
}
