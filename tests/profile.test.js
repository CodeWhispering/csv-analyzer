import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decode } from '../shared/csv.js';
import { analyze, histogram, issuesCsv, validCep, validCnpj, validCpf, validEmail, validPhone } from '../shared/profile.js';

const TODAY = { today: '2026-12-07' };
const codes = (r) => r.issues.map((x) => `${x.severity}:${x.code}:${x.column ?? '-'}`);

describe('documentos e contatos', () => {
  it('CPF e CNPJ conferem os dígitos verificadores (com ou sem pontuação)', () => {
    // números gerados para teste, não são de ninguém
    expect(validCpf('529.982.247-25')).toBe(true);
    expect(validCpf('52998224725')).toBe(true);
    expect(validCpf('529.982.247-26')).toBe(false);
    expect(validCpf('111.111.111-11')).toBe(false);
    expect(validCpf('1234')).toBe(false);
    expect(validCnpj('11.222.333/0001-81')).toBe(true);
    expect(validCnpj('11222333000181')).toBe(true);
    expect(validCnpj('11.222.333/0001-80')).toBe(false);
    expect(validCnpj('00.000.000/0000-00')).toBe(false);
  });

  it('e-mail, CEP e telefone brasileiro (fixo, celular com 9, com +55)', () => {
    expect(validEmail('ana@exemplo.com.br')).toBe(true);
    expect(validEmail('ana@exemplo')).toBe(false);
    expect(validEmail('ana exemplo.com')).toBe(false);
    expect(validCep('13400-000')).toBe(true);
    expect(validCep('13400000')).toBe(true);
    expect(validCep('1340-000')).toBe(false);
    expect(validPhone('(19) 3421-1234')).toBe(true);
    expect(validPhone('(19) 99876-5432')).toBe(true);
    expect(validPhone('+55 11 98765-4321')).toBe(true);
    expect(validPhone('(19) 89876-5432')).toBe(false); // 11 dígitos sem o 9 de celular
    expect(validPhone('(19) 3421')).toBe(false);
    expect(validPhone('(00) 3421-1234')).toBe(false);
  });
});

describe('perfil das colunas', () => {
  const csv = `Pedido;Data;Cliente;UF;Valor;Obs
1;05/01/2026;Ana;SP;100,00;
2;06/01/2026;Bia;sp;200,50;
3;31/02/2026;Caio;SP;abc;
4;07/03/2026;Davi ;MG;50,00;
5;08/03/2026;Eva;MG;75,25;`;
  const r = analyze(csv, TODAY);
  const col = (n) => r.columns.find((c) => c.name === n);

  it('tipo, preenchimento, valores distintos e mais comuns', () => {
    expect(r.columns.map((c) => [c.name, c.type, c.filled, c.empty, c.unique])).toEqual([
      ['Pedido', 'number', 5, 0, 5],
      ['Data', 'date', 5, 0, 5],
      ['Cliente', 'text', 5, 0, 5],
      ['UF', 'text', 5, 0, 3],
      ['Valor', 'text', 5, 0, 5], // 1 de 5 não é número: menos de 95%, fica texto
      ['Obs', 'text', 0, 5, 0],
    ]);
    expect(col('UF').top).toEqual([
      { value: 'MG', count: 2 },
      { value: 'SP', count: 2 },
      { value: 'sp', count: 1 },
    ]);
  });

  it('números: estatísticas e histograma com faixas redondas', () => {
    const n = analyze('Qtd\n1\n2\n3\n4\n10\n0\n-2', TODAY).columns[0].stats;
    expect(n).toMatchObject({ min: -2, max: 10, sum: 18, median: 2, zeros: 1, negatives: 1 });
    expect(n.mean).toBeCloseTo(18 / 7);
    expect(histogram([0, 1, 9.5, 10], 5).map((b) => [b.from, b.to, b.count])).toEqual([
      [0, 2, 2],
      [2, 4, 0],
      [4, 6, 0],
      [6, 8, 0],
      [8, 10, 2],
    ]);
  });

  it('datas: período, meses (com os vazios) e dia da semana', () => {
    const d = col('Data').stats;
    expect(d).toMatchObject({ min: '2026-01-05', max: '2026-03-08', days: 62, gaps: ['fev/26'] });
    expect(d.byMonth.map((m) => [m.label, m.count])).toEqual([
      ['jan/26', 2],
      ['fev/26', 0],
      ['mar/26', 2],
    ]);
  });

  it('acha cada problema com a linha do arquivo', () => {
    expect(codes(r)).toEqual(['erro:not_date:Data', 'aviso:spaces:Cliente', 'aviso:variants:UF', 'info:empty_column:Obs', 'info:date_gaps:Data']);
    expect(r.issues[0].examples).toEqual([{ line: 4, value: '31/02/2026' }]);
    expect(r.issues[1].examples).toEqual([{ line: 5, value: 'Davi ' }]);
    expect(r.issues[2].examples).toEqual([{ line: 3, value: 'sp' }]);
    expect(r.issues[2].detail).toContain('"SP" (2) / "sp" (1)');
    expect(r.issues[4].detail).toContain('fev/26');
    expect(r.meta).toMatchObject({ rows: 5, columns: 6, errors: 1, warnings: 2, notes: 2, problemCells: 3 });
  });

  it('identificador repetido, linha repetida, campos a mais, valor fora do comum, data no futuro', () => {
    const lines = ['Código;CPF;Valor;Data'];
    for (let i = 1; i <= 25; i += 1) lines.push(`${i};;${100 + i},00;0${(i % 9) + 1}/01/2026`);
    lines.push('7;;10.000,00;01/01/2027'); // código 7 repetido, valor e data fora
    lines.push('26;;126,00;09/01/2026');
    lines.push('26;;126,00;09/01/2026'); // linha repetida
    lines.push('27;;1;2;3'); // campo a mais
    const x = analyze(lines.join('\n'), TODAY);
    expect(codes(x)).toEqual(['erro:duplicate_id:Código', 'erro:field_count:-', 'aviso:outliers:Valor', 'aviso:future_date:Data', 'aviso:duplicate_rows:-', 'info:empty_column:CPF']);
    expect(x.issues[0].occurrences.map((e) => e.line)).toEqual([28, 29, 8, 27]);
    expect(x.issues[1].examples).toEqual([{ line: 30, value: '5 campo(s)' }]);
    expect(x.issues[2].examples).toEqual([{ line: 27, value: '10.000,00' }]);
    expect(x.issues[4].examples).toEqual([{ line: 29, value: 'igual à linha 28' }]);
    // a linha com campos a mais não gera um erro em cada coluna
    expect(x.columns.find((c) => c.name === 'Data').filled).toBe(28);
  });

  it('o exemplo do projeto: acha todos os problemas plantados', () => {
    const sample = analyze(decode(readFileSync(path.resolve(__dirname, '../public/exemplos/clientes.csv'))).text, TODAY);
    const found = sample.issues.map((x) => `${x.code}:${x.column ?? '-'}:${x.occurrences.map((e) => e.line).join(',')}`);
    expect(found).toEqual(
      expect.arrayContaining([
        'invalid_cpf:CPF:14,59',
        'invalid_email:E-mail:90,142',
        'invalid_telefone:Telefone:33',
        'not_date:Data de cadastro:152',
        'future_date:Data de cadastro:153',
        'not_number:Limite de crédito:163',
        'outliers:Limite de crédito:162',
        'variants:UF:202,203',
        'variants:Cidade:79',
        'spaces:Cidade:97',
        'spaces:Nome:98',
        'missing:E-mail:172,173',
        'missing:Telefone:174',
        'duplicate_rows:-:252',
        'field_count:-:332',
      ]),
    );
    expect(found.find((f) => f.startsWith('duplicate_id:CPF'))).toBeDefined();
    expect(sample.columns.find((c) => c.name === 'Limite de crédito').format).toBe('moeda');
    expect(sample.columns.filter((c) => c.kind).map((c) => `${c.name}:${c.kind}`)).toEqual(['CPF:cpf', 'E-mail:email', 'Telefone:telefone', 'CEP:cep']);
  });

  it('CSV de problemas: uma linha por ocorrência, para quem vai corrigir', () => {
    const out = issuesCsv(r);
    expect(out.startsWith('\ufeff')).toBe(true);
    expect(out.slice(1).split('\r\n')).toEqual([
      'Gravidade;Coluna;Problema;Linha do arquivo;Valor',
      // aspas dentro do texto são dobradas, como manda o CSV
      'Erro;Data;"1 data(s) inválida(s) em ""Data""";4;31/02/2026',
      'Aviso;Cliente;"1 valor(es) com espaço sobrando em ""Cliente""";5;Davi ',
      'Aviso;UF;"1 valor(es) escrito(s) de jeitos diferentes em ""UF""";3;sp',
      'Observação;Obs;"""Obs"" está totalmente vazia";;',
      'Observação;Data;"1 mês(es) sem nenhuma linha em ""Data""";;',
      '',
    ]);
  });
});
