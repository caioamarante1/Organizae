# Organizaê

Um app de controle financeiro pessoal, offline e manual: contas/bancos (apenas o saldo, sem dados bancários), cartões de crédito com fatura por fechamento/vencimento, dívidas parceladas e uma agenda de pagamentos e recebimentos. Tenha liberdade, controle e autonomia em suas mãos.

## O que ele faz

- **Início:** saldo total de todas as contas e a previsão, com cada valor que entra no cálculo.
- **Lançamento por texto:** escreva "mercado 45,90 ontem no cartão" e o app preenche tudo.
- **Agenda:** contas a pagar, a receber, transferências e lembretes, em calendário ou lista.
- **Carteira:** contas, cartões, dívidas e metas de economia.
- **Cofrinho:** escolha a rentabilidade (% do CDI ou taxa fixa) e o saldo rende sozinho a cada dia útil.
- **Análise:** gastos e receitas por categoria, últimos 6 meses e orçamento mensal.
- **Importação** de extratos em CSV, OFX e Excel.
- **Privacidade:** os dados ficam só no aparelho, com backup em arquivo, bloqueio por biometria ou PIN e botão para esconder valores.

## Rodar no computador

O app usa módulos JavaScript, então precisa de um endereço (abrir o `index.html` com dois cliques não funciona). Com o [Node.js](https://nodejs.org) instalado:

```
npm start   # abre um servidor local
npm test    # roda os testes
```

No GitHub Pages funciona direto, sem nenhuma etapa de build.

## Organização do código

| Pasta | Conteúdo |
|---|---|
| `js/state.js` | dados, gravação no aparelho, desfazer e backup |
| `js/engine.js` | regras financeiras: faturas, saldos, projeção, orçamento |
| `js/yield.js` | rendimento automático, dias úteis e feriados |
| `js/quickadd.js` | leitura do lançamento por texto |
| `js/parsers.js` | leitura de extratos bancários |
| `js/ui/` | painéis, formulários, importação e segurança |
| `js/views/` | as quatro telas |
| `tests/` | testes das regras |
