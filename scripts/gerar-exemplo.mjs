/**
 * Gera public/exemplos/clientes.csv: um cadastro FICTÍCIO de clientes, exportado como o Excel
 * em português faz, com problemas de verdade plantados de propósito (CPF com dígito errado,
 * e-mail sem domínio, "SP" e "sp", espaços sobrando, cliente cadastrado duas vezes, data que
 * não existe, limite com vírgula no lugar errado, linha com ";" a mais).
 * Nomes, CPFs, e-mails (@exemplo.com.br) e telefones são gerados aleatoriamente: não são de
 * ninguém. Determinístico: rodar de novo gera o mesmo arquivo.
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

let seed = 4242;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (l) => l[Math.floor(rand() * l.length)];
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));

function cpf() {
  const d = Array.from({ length: 9 }, () => int(0, 9));
  for (const len of [9, 10]) {
    let s = 0;
    for (let i = 0; i < len; i += 1) s += d[i] * (len + 1 - i);
    const r = (s * 10) % 11;
    d.push(r === 10 ? 0 : r);
  }
  const t = d.join('');
  return `${t.slice(0, 3)}.${t.slice(3, 6)}.${t.slice(6, 9)}-${t.slice(9)}`;
}
const first = ['Ana', 'Bruno', 'Carla', 'Diego', 'Eduarda', 'Felipe', 'Gabriela', 'Henrique', 'Isabela', 'João', 'Larissa', 'Marcos', 'Natália', 'Otávio', 'Paula', 'Rafael', 'Sofia', 'Thiago', 'Vitória', 'Lucas'];
const last = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Ferreira', 'Gomes', 'Lima', 'Martins', 'Nogueira', 'Oliveira', 'Pereira', 'Ribeiro', 'Santos', 'Teixeira', 'Vieira'];
const places = [['Piracicaba', 'SP', '134', '19'], ['Campinas', 'SP', '130', '19'], ['São Paulo', 'SP', '010', '11'], ['Limeira', 'SP', '134', '19'], ['Belo Horizonte', 'MG', '301', '31'], ['Curitiba', 'PR', '800', '41'], ['Rio de Janeiro', 'RJ', '200', '21']];
const strip = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

const rows = [];
for (let i = 0; i < 420; i += 1) {
  const fn = pick(first);
  const ln = pick(last);
  const [cidade, uf, cepPrefix, ddd] = rand() < 0.4 ? places[0] : pick(places);
  const date = new Date(2024, 0, 1 + int(0, 700));
  rows.push({
    codigo: String(1001 + i),
    nome: `${fn} ${ln}`,
    cpf: cpf(),
    email: `${strip(fn)}.${strip(ln)}${i + 1}@exemplo.com.br`,
    telefone: `(${ddd}) 9${int(1000, 9999)}-${int(1000, 9999)}`,
    cidade,
    uf,
    cep: `${cepPrefix}${int(10, 99)}-${int(100, 999)}`,
    cadastro: `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`,
    limite: (int(5, 80) * 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'),
    status: rand() < 0.85 ? 'Ativo' : 'Inativo',
  });
}
// ---- problemas plantados (o analisador tem que achar todos)
rows[12].cpf = rows[12].cpf.slice(0, -1) + ((Number(rows[12].cpf.at(-1)) + 1) % 10); // dígito verificador errado
rows[57].cpf = '111.111.111-11';
rows[88].email = 'joao.lima@exemplo';
rows[140].email = 'contato exemplo.com.br';
rows[31].telefone = '(19) 3421';
rows[200].uf = 'sp';
rows[201].uf = 'Sp';
rows[77].cidade = 'Sao Paulo';
rows[95].cidade = 'Piracicaba ';
rows[96].nome = ` ${rows[96].nome}`;
rows[150].cadastro = '31/02/2025';
rows[151].cadastro = '15/03/2027';
rows[160].limite = '250.000,00'; // era 2.500,00
rows[161].limite = 'sem limite';
rows[170].email = '';
rows[171].email = '';
rows[172].telefone = '';
rows[300].cpf = rows[299].cpf; // cliente cadastrado duas vezes (mesmo CPF)
rows[300].codigo = rows[299].codigo;
rows.splice(250, 0, { ...rows[249] }); // linha inteira repetida
rows[330].nome = `${rows[330].nome}; Jr.`; // ";" no nome, sem aspas: um campo a mais

const header = 'Código;Nome;CPF;E-mail;Telefone;Cidade;UF;CEP;Data de cadastro;Limite de crédito;Status';
const lines = rows.map((r) => [r.codigo, r.nome, r.cpf, r.email, r.telefone, r.cidade, r.uf, r.cep, r.cadastro, r.limite, r.status].join(';'));
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../public/exemplos/clientes.csv');
writeFileSync(out, `﻿${header}\r\n${lines.join('\r\n')}\r\n`);
console.log(`${rows.length} clientes em ${out}`);
