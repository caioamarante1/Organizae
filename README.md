# Organizaê

Controle financeiro pessoal, offline e manual: contas/bancos (só saldo), cartões de crédito com fatura por fechamento/vencimento, dívidas parceladas e uma agenda de pagamentos e recebimentos.

HTML + CSS + JavaScript puro. Sem build, sem dependências. Os dados ficam no `localStorage` do aparelho.

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | Página do app (com as meta tags para instalar no iPhone) |
| `styles.css` | Visual, com tema claro e escuro automáticos |
| `app.js` | Toda a lógica, dividida em seções (utilidades, estado, motor de lançamentos, views, formulários, eventos) |
| `manifest.json`, `icon-*.png` | Nome e ícone quando instalado na tela de início |
| `sw.js` | Service worker: deixa o app funcionando offline |

## Rodar localmente

```bash
python3 -m http.server 8080
# abra http://localhost:8080
```

## Publicar grátis no GitHub Pages e instalar no iPhone

1. Crie um repositório no GitHub (ex.: `meu-caixa`) e envie estes arquivos para a raiz.
2. No repositório: **Settings → Pages → Source: Deploy from a branch → main / (root)**.
3. Em 1 ou 2 minutos o app fica em `https://SEU-USUARIO.github.io/meu-caixa/`.
4. No iPhone, abra esse endereço **no Safari** → botão Compartilhar → **Adicionar à Tela de Início**.

Ao atualizar o código, aumente a versão em `sw.js` (`meucaixa-v1` → `meucaixa-v2`) para o iPhone baixar a versão nova.

## Modelo de dados (`localStorage['meucaixa.v1']`)

```js
{
  accounts: [{ id, name, type, balance, color }],
  cards:    [{ id, name, limit, closingDay, dueDay, color, accountId, openingInvoice, openingYm }],
  debts:    [{ id, name, creditor, installmentValue, installments, paidBefore, firstYm, dueDay, accountId }],
  events:   [{ id, type: 'pagar'|'receber'|'lembrete'|'transferir', fromId, toId, title, amount, date, repeat: 'none'|'monthly'|'installments',
               count, endYm, accountId, cardId, notes }],
  categories: [{ id, name, kind: 'gasto'|'receita', slot }],   // slot 1–8 = cor da paleta, 0 = cinza
  prefs:    { chart: 'pie'|'bars', kind: 'gasto'|'receita' },
  adjusts:  [{ id, accountId, date, delta }],   // ajustes manuais de saldo (aparecem no extrato)
  done:     { '<chave da ocorrência>': { amount, accountId } }
}
```

As ocorrências da agenda são **geradas** a cada mês por `occurrencesFor(ym)` a partir de eventos, faturas e parcelas.
Os gráficos usam `breakdown(ym, kind)`, que agrupa os lançamentos do mês por categoria (compras no cartão contam no mês da fatura).
Marcar como pago grava em `done` e, se escolher uma conta, movimenta o saldo; desmarcar reverte.

## Ideias de próximos passos

- Notificações de vencimento (Web Push funciona em PWA instalado no iOS 16.4+, mas exige um servidor)
- Sincronizar entre aparelhos (ex.: Supabase ou Firebase no plano grátis)
- Migrar para Vite + TypeScript quando o código crescer
