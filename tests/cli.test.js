import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';
import { main, parseArgs } from '../bin/lupa.js';

let dir;
const run = (args) => {
  const out = [];
  const code = main(args, { log: (s = '') => out.push(String(s)) });
  return { code, text: out.join('\n') };
};
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'lupa-'));
  writeFileSync(join(dir, 'bom.csv'), 'Código;Produto;Preço\n1;Caneta;2,50\n2;Caderno;19,90\n');
  writeFileSync(join(dir, 'ruim.csv'), 'Código;Email;UF\n1;ana@exemplo.com.br;SP\n1;bia@exemplo;sp\n');
  // exportado por outro sistema: vírgula e Windows-1252
  writeFileSync(join(dir, 'ansi.csv'), Buffer.from('Data,Região\n2026-01-02,Sudeste\n2026-01-03,Nordeste \n', 'latin1'));
});

describe('linha de comando', () => {
  it('opções', () => {
    expect(parseArgs(['x.csv', '--json', '--falhar-em', 'aviso', '--hoje', '2026-12-07', '--problemas', 'p.csv'])).toMatchObject({ file: 'x.csv', json: true, failOn: 'aviso', today: '2026-12-07', issues: 'p.csv' });
    expect(() => parseArgs(['x', '--falhar-em', 'tudo'])).toThrow(/erro.*aviso/);
    expect(() => parseArgs(['x', '--hoje', '07/12/2026'])).toThrow(/AAAA-MM-DD/);
    expect(run([]).code).toBe(2);
    expect(run(['--ajuda']).text).toContain('Uso:');
  });

  it('arquivo sem problemas: resumo de cada coluna', () => {
    const r = run([join(dir, 'bom.csv')]);
    expect(r.code).toBe(0);
    expect(r.text).toContain('bom.csv: 2 linha(s), 3 coluna(s), separador ";", UTF-8');
    expect(r.text).toContain('Células sem problema: 100%');
    expect(r.text).toMatch(/Preço\s+número \(moeda\)\s+100% preenchida\s+mín 2,5 · mediana 11,2 · máx 19,9/);
    expect(r.text).toContain('Nenhum problema encontrado.');
  });

  it('problemas com a linha do arquivo; --falhar-em barra o arquivo antes de importar', () => {
    const r = run([join(dir, 'ruim.csv'), '--falhar-em', 'erro']);
    expect(r.code).toBe(1);
    expect(r.text).toContain('ERRO  1 valor(es) repetido(s) em "Código", que parece um identificador');
    expect(r.text).toContain('linha 2: "1" · linha 3: "1"');
    expect(r.text).toContain('ERRO  1 e-mail(s) inválido(s) em "Email"');
    expect(r.text).toContain('AVISO 1 valor(es) escrito(s) de jeitos diferentes em "UF"');
    expect(r.text).toContain('Reprovado: há erros (--falhar-em erro).');
    // só avisos: passa com --falhar-em erro, reprova com --falhar-em aviso
    expect(run([join(dir, 'ansi.csv'), '--falhar-em', 'erro']).code).toBe(0);
    expect(run([join(dir, 'ansi.csv'), '--falhar-em', 'aviso']).code).toBe(1);
  });

  it('JSON para outros programas e CSV de problemas', () => {
    const r = run([join(dir, 'ruim.csv'), '--json', '--problemas', join(dir, 'p.csv')]);
    const data = JSON.parse(r.text);
    expect(data).toMatchObject({ file: 'ruim.csv', encoding: 'UTF-8', meta: { rows: 2, errors: 2, warnings: 1 } });
    expect(data.columns.map((c) => c.kind)).toEqual([null, 'email', null]);
    expect(data.issues[0]).toMatchObject({ code: 'duplicate_id', total: 2 });
    expect(readFileSync(join(dir, 'p.csv'), 'utf8')).toContain('Erro;Email;"1 e-mail(s) inválido(s) em ""Email""";3;bia@exemplo');
  });

  it('Windows-1252 e erros de leitura', () => {
    const r = run([join(dir, 'ansi.csv')]);
    expect(r.text).toContain('separador ",", Windows-1252');
    expect(r.text).toContain('Região');
    expect(r.text).toContain('AVISO 1 valor(es) com espaço sobrando em "Região"');
    expect(run([join(dir, 'nada.csv')]).text).toContain('Não foi possível ler');
    writeFileSync(join(dir, 'aspas.csv'), 'a;b\n"aberta;1');
    expect(run([join(dir, 'aspas.csv')]).text).toMatch(/Aspas abertas/);
  });

  it('o comando de verdade (processo separado) com o exemplo do projeto', async () => {
    const sample = resolve(__dirname, '../public/exemplos/clientes.csv');
    const err = await promisify(execFile)(process.execPath, [resolve(__dirname, '../bin/lupa.js'), sample, '--hoje', '2026-12-07', '--falhar-em', 'erro'], { env: { ...process.env, NO_COLOR: '1' } }).catch((e) => e);
    expect(err.code).toBe(1);
    expect(err.stdout).toContain('clientes.csv: 421 linha(s), 11 coluna(s)');
    expect(err.stdout).toContain('ERRO  2 CPF(s) inválido(s) em "CPF"');
  });
});
