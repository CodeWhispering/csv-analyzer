![Lupa — analisador de CSV](.github/banner.png)

# Lupa — analisador de CSV

[![Testes](https://github.com/CodeWhispering/csv-analyzer/actions/workflows/testes.yml/badge.svg)](https://github.com/CodeWhispering/csv-analyzer/actions/workflows/testes.yml)

Raio-x de um arquivo CSV antes de importar no sistema, mandar para o cliente ou montar um relatório. A Lupa mostra o **perfil de cada coluna** e lista **cada problema de qualidade com a linha do arquivo** onde ele aparece.

O perfil traz o tipo detectado, o quanto está preenchido, os valores mais comuns, as estatísticas e a distribuição. Os problemas encontrados vão de CPF com dígito errado e e-mail inválido a código repetido, "SP" e "sp", espaços sobrando, data que não existe, valor com a vírgula no lugar errado e linha com `;` a mais.

No painel, **o arquivo não sai do computador**. A **linha de comando** serve de porteiro: termina com erro se o arquivo tiver problemas, para barrar uma importação automática.

![Lupa — análise do cadastro de exemplo, com os problemas por gravidade](screenshots/desktop.png)

## O que ela verifica

| Problema | Gravidade | Como é detectado |
|---|---|---|
| CPF e CNPJ inválidos | Erro | Dígitos verificadores, com ou sem pontuação; `111.111.111-11` é recusado |
| E-mail, telefone e CEP fora do formato | Erro | Telefone brasileiro com DDD, celular com 9, aceita +55. A coluna é reconhecida pelo nome ou porque 80% dos valores têm a cara do dado |
| Identificador repetido | Erro | Código, pedido, CPF, CNPJ ou e-mail que aparece mais de uma vez |
| Valor que não é do tipo da coluna | Erro | Texto numa coluna de números (`sem limite`) e datas que não existem (`31/02/2025`) |
| Linha com o número de campos errado | Erro | Quase sempre um `;` dentro de um valor sem aspas. A linha é apontada **uma vez**, e não como um erro em cada coluna |
| O mesmo valor escrito de jeitos diferentes | Aviso | "SP", "sp" e "Sp"; "São Paulo" e "Sao Paulo". Diz quantas vezes aparece cada forma |
| Espaço sobrando no começo ou no fim | Aviso | "Piracicaba " ≠ "Piracicaba" num PROCV |
| Valor muito fora do comum | Aviso | Além de 3 intervalos interquartis (regra de Tukey "extrema"), como `250.000,00` onde o normal é `2.500,00` |
| Data no futuro | Aviso | Comparada com hoje (ou `--hoje`) |
| Linhas vazias numa coluna quase sempre preenchida | Aviso | Mostra quais linhas |
| Linha repetida por inteiro | Aviso | Indica a linha anterior igual |
| Coluna vazia, coluna sempre igual, meses sem nenhuma linha | Observação | Meses vazios no meio do período podem indicar uma exportação incompleta |

A gravidade sempre aparece com texto e símbolo (✕, !, i), nunca só pela cor.

## Perfil de cada coluna

- **Tipo**: número (inteiro, moeda ou percentual, com vírgula ou ponto decimal), data ou texto. CEP, CPF e códigos com zero à esquerda continuam texto.
- **Preenchimento**, vazios e valores distintos.
- **Números**:
  - mínimo, mediana, média, máximo e soma;
  - zeros e negativos;
  - **histograma** com faixas redondas.
- **Datas**:
  - primeira e última;
  - período;
  - dia da semana mais comum;
  - **linhas por mês**, incluindo os meses vazios.
- **Texto**: valores mais comuns com barras, e o tamanho mínimo e máximo.

Na aba **Dados**, as primeiras 200 linhas aparecem com a linha do arquivo, as células com problema marcadas e as linhas repetidas destacadas. A opção "Só linhas com problema" filtra a lista. **Baixar problemas (CSV)** gera uma linha por ocorrência, com gravidade, coluna, problema, linha do arquivo e valor, pronta para mandar para quem vai corrigir.

## Leitura de CSVs brasileiros

A leitura é a mesma do [#43 csv-report-generator](../csv-report-generator):

- separador detectado: `;` do Excel em português, `,`, tabulação ou `|`;
- UTF-8, com ou sem BOM, ou Windows-1252 (o "CSV" salvo pelo Excel);
- `R$ 1.234,56`, `(1.500,00)` e `12,5%`;
- datas `dd/mm/aaaa` e ISO;
- aspas e quebras de linha dentro de campos.

## Linha de comando

```bash
npm run lupa -- clientes.csv
npm run lupa -- clientes.csv --problemas problemas.csv
npm run lupa -- exportacao.csv --falhar-em erro && node importar.js exportacao.csv
npm run lupa -- clientes.csv --json > analise.json
```

Com `npm link`, o comando vira `lupa …`.

| Opção | O que faz |
|---|---|
| `--json` | Resultado completo em JSON (perfil, problemas e totais), para outros programas |
| `--problemas <saida.csv>` | Lista de problemas, uma linha por ocorrência |
| `--falhar-em erro\|aviso` | Termina com código 1 se houver problema dessa gravidade ou pior: barra a importação |
| `--hoje AAAA-MM-DD` | Data de referência para "datas no futuro" |

A saída é colorida; `NO_COLOR=1` desliga as cores. Códigos de saída: 0 (ok), 1 (reprovado pelo `--falhar-em`), 2 (uso errado ou arquivo ilegível).

## Como rodar o painel

> **No Windows:** dois cliques em `iniciar.bat` instalam as dependências (só na primeira vez) e abrem o projeto.

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # site estático em dist/
```

O exemplo `public/exemplos/clientes.csv` é um cadastro **fictício** de 421 clientes, com problemas plantados de propósito. Nomes, CPFs, e-mails (`@exemplo.com.br`) e telefones são gerados aleatoriamente e não pertencem a ninguém. O arquivo é gerado por `npm run exemplo` (determinístico), e um teste confere que a Lupa acha cada problema plantado.

## Tecnologias

- **JavaScript** puro, igual no navegador e no Node:
  - `shared/csv.js`: leitura, codificação, tipos;
  - `shared/profile.js`: perfil, validadores de CPF, CNPJ, e-mail, telefone e CEP, estatística e problemas.
- **Painel**: Vite, sem framework, com gráficos em SVG. Fontes Albert Sans e Red Hat Mono (Fontsource).
- **CLI**: Node.js 20+, sem dependências.
- **Vitest** + **jsdom** nos testes.

## Estrutura

```
csv-analyzer/
├── shared/           # csv.js · profile.js (usados pelo painel e pela CLI)
├── bin/lupa.js       # Linha de comando
├── src/              # Painel: main.js, dom.js, style.css
├── public/exemplos/  # Cadastro fictício com problemas plantados
├── scripts/          # Gerador do exemplo
└── tests/
```

## Testes

```bash
npm test
```

21 testes:

- **Validadores**:
  - CPF e CNPJ (dígitos verificadores, sequências repetidas);
  - e-mail e CEP;
  - telefone fixo, celular e +55.
- **Perfil**:
  - tipo, preenchimento e mais comuns;
  - estatísticas e histograma com faixas redondas;
  - datas com meses vazios;
  - cada problema com a linha do arquivo;
  - identificador repetido, linha repetida, campos a mais (sem erro em cascata nas colunas), valor fora do comum e data no futuro;
  - **o exemplo: todos os problemas plantados encontrados**;
  - CSV de problemas.
- **Linha de comando**:
  - opções;
  - resumo das colunas;
  - **`--falhar-em` reprovando e aprovando**;
  - JSON e CSV de problemas;
  - Windows-1252;
  - erros de leitura;
  - o comando de verdade em processo separado.
- **Painel (jsdom)**:
  - arquivo inválido;
  - resumo e problemas com os erros primeiro;
  - filtro por gravidade e ir para a coluna;
  - cartões das colunas;
  - dados com as células marcadas;
  - baixar problemas;
  - outro arquivo sem problemas.

## Capturas de tela

| Início | Colunas | Dados com as células marcadas | Celular |
|---|---|---|---|
| ![Arrastar o CSV](screenshots/start.png) | ![Perfil das colunas](screenshots/columns.png) | ![Linhas com problema](screenshots/data.png) | ![Problemas no celular](screenshots/mobile.png) |

## Licença

MIT
