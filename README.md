# Organizaê

Controle financeiro pessoal, offline e manual: contas/bancos (só saldo), cartões de crédito com fatura por fechamento/vencimento, dívidas parceladas e uma agenda de pagamentos e recebimentos.

HTML + CSS + JavaScript puro. Sem build, sem dependências. Os dados ficam no `localStorage` do aparelho.

## Arquivos

| Arquivo | O que é |
|---|---|
| `index.html` | Página do app (com as meta tags para instalar no iPhone) |
| `styles.css` | Visual, com tema claro e escuro automáticos |
| `parsers.js` | Leitura de extratos (CSV, OFX, Excel): datas e valores no formato brasileiro, reconhecimento de colunas, saldo e duplicatas. Funções puras, testáveis no Node |
| `exemplos/` | Arquivos de extrato de exemplo para testar a importação |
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

## Importar extrato

Perfil → **Importar extrato do banco** (ou o botão na aba Contas). Aceita `.csv`, `.txt`, `.ofx` e `.xlsx`.
O Excel usa a biblioteca SheetJS, carregada do cdnjs só quando necessário.

- **Conta:** cada movimentação vira um lançamento já marcado como feito (`done.nobal = true` quando não mexe no saldo).
  Saldo: usar o do arquivo (OFX ou coluna "Saldo"), somar as movimentações ou não alterar.
- **Cartão:** cada compra vai para a fatura escolhida (`event.fatYm`). Pagamentos e estornos são ignorados por padrão.
- **Duplicatas:** cada lançamento importado guarda `imp` (FITID do OFX ou data+valor+descrição). Reimportar o mesmo arquivo não duplica.

Teste rápido do leitor:

```bash
node -e "const P=require('./parsers.js'),fs=require('fs');console.log(P.parseFile('x.csv',fs.readFileSync('exemplos/nubank-conta.csv')).txs)"
```

## Tela de entrada e bloqueio

- **Primeiro acesso:** boas-vindas com nome e foto, convite para ativar a biometria e escolha entre começar do zero ou com exemplo (`S.onboarded`).
- **Ao abrir:** tela com logo, foto e saudação. Com o bloqueio ativo, pede Face ID/Touch ID (iPhone) ou digital/rosto (Android) via **WebAuthn**
  (`navigator.credentials` com autenticador da plataforma e `userVerification: 'required'`). Se a biometria falhar, o sistema oferece a senha do celular.
- **PIN do app (opcional):** alternativa quando a biometria não está disponível; guardado como SHA-256 com sal.
- **Rebloqueio:** ao voltar do segundo plano depois do tempo escolhido (imediato, 1, 5 ou 15 min).
- Só funciona em HTTPS no endereço do app (GitHub Pages serve). Dentro de iframes, como a prévia do chat, o navegador bloqueia a biometria.
- É uma trava de privacidade: os dados ficam no `localStorage` sem criptografia.
