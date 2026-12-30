#!/usr/bin/env node
/**
 * Lupa na linha de comando: o raio-x de um CSV no terminal, em JSON ou como "porteiro" antes
 * de importar um arquivo (sai com código 1 se houver problemas da gravidade escolhida).
 *
 *   lupa <arquivo.csv> [--json] [--problemas <saida.csv>] [--falhar-em erro|aviso] [--hoje AAAA-MM-DD]
 */
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CsvError, decode } from '../shared/csv.js';
import { SEVERITY, analyze, issuesCsv } from '../shared/profile.js';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (color ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const bold = paint(1);
const dim = paint(2);
const green = paint(32);
const yellow = paint(33);
const red = paint(31);
const cyan = paint(36);

export const USAGE = `Uso:
  lupa <arquivo.csv> [opções]

Opções:
  --json                    resultado completo em JSON (para outros programas)
  --problemas <saida.csv>   lista de problemas com a linha do arquivo, para mandar para quem corrige
  --falhar-em erro|aviso    termina com código 1 se houver problema dessa gravidade (ou pior):
                            use antes de importar um arquivo num sistema
  --hoje AAAA-MM-DD         data de referência para "datas no futuro" (padrão: hoje)`;

export function parseArgs(argv) {
  const out = { file: null, json: false, issues: null, failOn: null, today: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} precisa de um valor.`);
      return v;
    };
    if (a === '--json') out.json = true;
    else if (a === '--problemas') out.issues = value();
    else if (a === '--falhar-em') {
      out.failOn = value();
      if (!['erro', 'aviso'].includes(out.failOn)) throw new Error('--falhar-em aceita "erro" ou "aviso".');
    } else if (a === '--hoje') {
      out.today = value();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(out.today)) throw new Error('--hoje no formato AAAA-MM-DD.');
    } else if (a === '-h' || a === '--ajuda') out.help = true;
    else if (a.startsWith('-')) throw new Error(`Opção desconhecida: ${a}`);
    else if (!out.file) out.file = a;
    else throw new Error(`Argumento a mais: ${a}`);
  }
  return out;
}

const pct = (x) => `${(x * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const num = (x) => (typeof x === 'number' ? x.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : String(x));
const brDate = (iso) => iso.split('-').reverse().join('/');

function describe(c) {
  const kind = c.kind ? ` (${c.kind.toUpperCase()})` : '';
  const type = c.type === 'number' ? `número${c.format === 'moeda' ? ' (moeda)' : ''}` : c.type === 'date' ? 'data' : `texto${kind}`;
  let stats = '';
  if (c.type === 'number' && c.stats) stats = `mín ${num(c.stats.min)} · mediana ${num(c.stats.median)} · máx ${num(c.stats.max)}`;
  else if (c.type === 'date' && c.stats) stats = `${brDate(c.stats.min)} a ${brDate(c.stats.max)}`;
  else if (c.top.length) stats = `${c.unique} valor(es) diferente(s)${c.unique <= 8 ? `: ${c.top.map((t) => t.value).join(', ')}` : ''}`;
  const filled = c.filled + c.empty ? pct(c.filled / (c.filled + c.empty)) : '—';
  return `  ${c.name.padEnd(22)} ${type.padEnd(16)} ${filled.padStart(6)} preenchida  ${dim(stats)}`;
}

export function main(argv = process.argv.slice(2), { log = console.log } = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    log(red(error.message));
    return 2;
  }
  if (args.help || !args.file) {
    log(USAGE);
    return args.help ? 0 : 2;
  }
  let result;
  let encoding;
  try {
    const decoded = decode(readFileSync(args.file));
    encoding = decoded.encoding;
    result = analyze(decoded.text, args.today ? { today: args.today } : {});
  } catch (error) {
    log(red(error instanceof CsvError ? error.message : `Não foi possível ler "${args.file}".`));
    return 2;
  }
  const { meta, columns, issues } = result;
  if (args.json) {
    log(JSON.stringify({ file: basename(args.file), encoding, meta, columns, issues: issues.map(({ occurrences, ...x }) => ({ ...x, total: occurrences.length })) }, null, 2));
  } else {
    const sep = { ';': '";"', ',': '","', '\t': 'tabulação', '|': '"|"' }[meta.delimiter];
    const scoreColor = meta.score >= 0.99 ? green : meta.score >= 0.95 ? yellow : red;
    log(`${bold(basename(args.file))}: ${meta.rows.toLocaleString('pt-BR')} linha(s), ${meta.columns} coluna(s), separador ${sep}, ${encoding}`);
    log(`Células sem problema: ${scoreColor(pct(meta.score))}  ·  ${red(`${meta.errors} erro(s)`)}  ${yellow(`${meta.warnings} aviso(s)`)}  ${cyan(`${meta.notes} observação(ões)`)}\n`);
    for (const c of columns) log(describe(c));
    if (issues.length) log('');
    for (const x of issues) {
      const tag = { erro: red('ERRO '), aviso: yellow('AVISO'), info: cyan('OBS. ') }[x.severity];
      log(`${tag} ${x.title}`);
      if (x.examples.length) log(dim(`      ${x.examples.slice(0, 4).map((e) => `linha ${e.line}: ${JSON.stringify(e.value)}`).join(' · ')}${x.occurrences.length > 4 ? ` · …mais ${x.occurrences.length - 4}` : ''}`));
    }
    if (!issues.length) log(green('Nenhum problema encontrado.'));
  }
  if (args.issues) {
    writeFileSync(args.issues, issuesCsv(result));
    if (!args.json) log(dim(`\nProblemas salvos em ${args.issues}`));
  }
  if (args.failOn) {
    const fail = args.failOn === 'erro' ? meta.errors > 0 : meta.errors + meta.warnings > 0;
    if (fail && !args.json) log(red(`\nReprovado: há ${args.failOn === 'erro' ? 'erros' : 'erros ou avisos'} (--falhar-em ${args.failOn}).`));
    return fail ? 1 : 0;
  }
  return 0;
}

export { SEVERITY };

// executado direto (node bin/lupa.js, npm run lupa ou o comando "lupa" instalado)
const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (isMain) process.exitCode = main();
