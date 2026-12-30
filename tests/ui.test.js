// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const SAMPLE = readFileSync(path.resolve(__dirname, '../public/exemplos/clientes.csv'));
const downloads = [];

async function waitFor(check, { timeout = 3000, message = 'condição' } = {}) {
  const start = Date.now();
  for (;;) {
    try {
      const v = check();
      if (v) return v;
    } catch {
      // ainda não
    }
    if (Date.now() - start > timeout) throw new Error(`tempo esgotado esperando ${message}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const text = (el, root) => (typeof el === 'string' ? $(el, root) : el)?.textContent.replace(/\s+/g, ' ').trim();
function pickFile(name, bytes) {
  const input = $('#file');
  Object.defineProperty(input, 'files', { value: [new File([bytes], name, { type: 'text/csv' })], configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
const issueTitles = () => $$('#issues .issue h3').map((x) => x.textContent);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-07T12:00:00Z') });
  globalThis.fetch = vi.fn(async (url) => (String(url).endsWith('/exemplos/clientes.csv') ? new Response(SAMPLE) : new Response('', { status: 404 })));
  URL.createObjectURL = vi.fn((blob) => (downloads.push(blob), 'blob:lupa'));
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = function click() {
    downloads.at(-1).fileName = this.download;
  };
  Element.prototype.scrollIntoView = vi.fn();
  document.documentElement.innerHTML = readFileSync(path.resolve(__dirname, '../index.html'), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
  await import('../src/main.js');
  await waitFor(() => document.body.dataset.state === 'ready');
});

describe('painel', () => {
  it('arquivo inválido é explicado; o exemplo mostra o resumo e os problemas (erros primeiro)', async () => {
    pickFile('so-cabecalho.csv', 'a;b\n');
    await waitFor(() => text('#file-error'), { message: 'erro' });
    expect(text('#file-error')).toBe('O arquivo só tem o cabeçalho, sem linhas de dados.');

    $('#sample').click();
    await waitFor(() => $('#issues'), { message: 'análise' });
    expect(text('#file-info')).toBe('421 linhas · 11 colunas · separador ";" · UTF-8');
    expect(text('#score')).toBe('99,2%das células sem problema36 de 4.631 com algum problema');
    expect([text('#n-errors'), text('#n-warnings'), text('#n-notes')]).toEqual(['9', '9', '0']);
    const sev = $$('#issues .issue').map((x) => x.className.match(/issue--(\w+)/)[1]);
    expect(sev.indexOf('aviso')).toBeGreaterThan(sev.lastIndexOf('erro'));
    expect(issueTitles()).toContain('2 CPF(s) inválido(s) em "CPF"');
    const cpf = $$('#issues .issue').find((x) => x.dataset.code === 'invalid_cpf');
    expect($$('tbody tr', cpf).map((tr) => text(tr))).toEqual(['14663.580.095-68', '59111.111.111-11']);
  });

  it('filtra por gravidade e vai do problema para a coluna', async () => {
    $$('.chip').find((c) => c.textContent.startsWith('Avisos')).click();
    expect($$('#issues .issue').every((x) => x.classList.contains('issue--aviso'))).toBe(true);
    expect(issueTitles()).toContain('1 valor(es) escrito(s) de jeitos diferentes em "UF"');
    const uf = $$('#issues .issue').find((x) => text(x).includes('"UF"'));
    expect(text('.issue__detail', uf)).toBe('Maiúsculas, acentos ou espaços diferentes separam o que é a mesma coisa: "SP" (319) / "sp" (1) / "Sp" (1).');
    $$('button', uf).find((b) => b.textContent === 'ver a coluna').click();
    expect($('#tab-colunas').getAttribute('aria-selected')).toBe('true');
    expect($$('.col').find((c) => c.dataset.name === 'UF').classList.contains('is-flash')).toBe(true);
  });

  it('colunas: tipo, dado especial (CPF, e-mail…), preenchimento, gráfico e estatísticas', () => {
    const card = (n) => $$('.col').find((c) => c.dataset.name === n);
    expect(text('.type', card('CPF'))).toBe('CPF');
    expect(text('.type', card('Limite de crédito'))).toBe('R$');
    expect(text('.col__meta', card('E-mail'))).toBe('99,5% preenchida · 2 vazia(s) · 417 valor(es) diferente(s)');
    expect($('svg.spark', card('Limite de crédito'))).not.toBeNull();
    expect(text('dl', card('Limite de crédito'))).toContain('MínimoR$ 500,00');
    expect(text('dl', card('Data de cadastro'))).toContain('Primeira03/01/2024Última01/12/2025');
    expect($$('.toplist li', card('Status')).map((li) => text(li))).toEqual(['Ativo361', 'Inativo59']);
    expect(card('Status').classList.contains('col--erro')).toBe(false);
    expect(text('.col__issues', card('CPF'))).toBe('2 problema(s) nesta coluna');
  });

  it('dados: linhas com a linha do arquivo e as células com problema marcadas', () => {
    $('#tab-dados').click();
    expect(text('#data-count')).toBe('Primeiras 200 de 421 linha(s)');
    $('#only-problems').click();
    const rows = $$('#grid tbody tr');
    expect(text('#data-count')).toMatch(/^\d+ linha\(s\)$/);
    expect(rows.length).toBeLessThan(40);
    const row14 = rows.find((tr) => text(tr.cells[0]) === '14');
    expect(row14.cells[3].classList.contains('is-bad')).toBe(true); // CPF
    expect(row14.cells[2].classList.contains('is-bad')).toBe(false);
    expect(rows.find((tr) => text(tr.cells[0]) === '252').classList.contains('is-dup')).toBe(true);
  });

  it('baixa a lista de problemas em CSV', async () => {
    $('#dl-issues').click();
    expect(downloads[0].fileName).toBe('problemas-clientes.csv');
    const lines = (await downloads[0].text()).split('\r\n');
    expect(lines[0]).toBe('Gravidade;Coluna;Problema;Linha do arquivo;Valor');
    expect(lines).toContain('Erro;CPF;"2 CPF(s) inválido(s) em ""CPF""";59;111.111.111-11');
  });

  it('outro arquivo (vírgula, Windows-1252) sem problemas', async () => {
    $('#change-file').click();
    pickFile('produtos.csv', Buffer.from('Código,Descrição,Preço\n1,Lápis,"1,50"\n2,Borracha,"2,00"\n', 'latin1'));
    await waitFor(() => $('#score'), { message: 'nova análise' });
    expect(text('#file-info')).toBe('2 linhas · 3 colunas · separador "," · Windows-1252');
    expect(text('.clean')).toContain('Nenhum problema encontrado.');
    expect($('#dl-issues').disabled).toBe(true);
  });
});
