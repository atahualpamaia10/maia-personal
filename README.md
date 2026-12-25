# maiaeconomias

App de finanças pessoais do Maia, estilo Minhas Economias. HTML/JS estático, sem build step. Dado no Supabase, sincroniza cel/PC. Instalável como app (PWA).

**No ar:** https://atahualpamaia10.github.io/maia-personal/

## Como funciona

- **Frontend**: HTML/CSS/JS puro, servido pelo GitHub Pages. Sem framework, sem build.
- **Backend**: Supabase (Postgres + Auth). Toda a camada de dados fica isolada no `store.js`.
- **Login**: Supabase Auth (email + senha), **multiusuário**. Cada usuário só vê os próprios dados (RLS por `user_id`). A publishable key exposta no browser não lê nem escreve nada sem sessão. Novo usuário = espaço vazio e isolado.
- **Sync**: escrita otimista (atualiza a tela na hora, empurra pro Supabase em background; se falhar, avisa e recarrega). Puxar pra baixo ou voltar pro app recarrega do servidor. Ao vivo: o app ouve as cinco tabelas pelo Supabase Realtime (`Store.aoVivo`, filtrado pelo `user_id`) e recarrega meio segundo depois de qualquer mudança, então o que o Claude ou o outro aparelho grava aparece sem recarregar. As tabelas estão na publicação `supabase_realtime` (migration `economias_ao_vivo`, 21/12/2026).
- **PWA**: `manifest.webmanifest` + `sw.js` (service worker network-first: sempre pega a versão nova online, cache só como fallback offline).
- Valores monetários sempre em **centavos** (inteiros).

## Arquivos

- `index.html` — shell + modais (transação, escopo de série, conta, prompt, confirmação, login)
- `style.css` — visual, tokens no `:root`, tema verde/dourado, dark mode (escolha nos Ajustes ou segue o sistema)
- `config.js` — URL + publishable key do Supabase (pública por design; vai pro repo)
- `store.js` — camada de dados: auth, CRUD, séries, sync com Supabase
- `app.js` — UI: 4 views (Início/Transações/Contas/Ajustes), Início, saldos, eventos, pull-to-refresh
- `schema.sql` — schema inicial do banco (tabelas + RLS)
- `migration-multiuser.sql` — migração que separou o dado por usuário (`user_id` + RLS por dono); já aplicada
- `manifest.webmanifest`, `sw.js`, `icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` — PWA
- `.env` — credenciais locais (gitignored, não sobe)

## Views

- **Início** (padrão): três blocos, respeitando as contas marcadas. **Card verde do livre**: "Livre até <último dia> de <mês>" (mês passado: "<mês> fechou com"), o mesmo número do Resultado do mês, e embaixo "Ainda falta", as transações do mês ainda não consolidadas (entrada ou saída; tocar abre a edição). **Sobra dos próximos meses**: barras dos 6 meses depois do atual, entradas − saídas lançadas em cada mês, sem estimativa de gasto do dia a dia nem de fatura (decisão do Maia, 22/12/2026). **Reserva** (conta com "Reserva" no nome): saldo e barras dos rendimentos por mês, até 6 meses; rendimento é entrada na Reserva com "rend" na descrição ou sem descrição. No computador as duas últimas caixas ficam lado a lado. Clicar no wordmark volta pra cá.
- **Transações**: extrato do mês por dia, com saldo do dia acumulado e resultado do mês no rodapé. No topo, card **Saldo do mês anterior** com o toggle "trazer pro mês".
- **Contas**: CRUD.
- **Ajustes** (no lugar de Categorias desde 25/12/2026, que ele não usa): tema (Automático, Claro, Escuro), email do login e Sair.

## Regras de negócio

- **Tipos**: despesa, receita, transferência.
- **Seletor de conta** (topo de Início e Transações): cada conta é um chip com checkbox. Tudo filtra pelas contas marcadas; marca várias = soma. Sem "total geral". Padrão: só a conta principal (a primeira criada) marcada.
- **Categorias padrão**: conta sem nenhuma categoria recebe um conjunto inicial (Moradia, Mercado, Transporte, Saúde, Educação, Lazer, Assinaturas, Salário, Outros). Cria uma vez por usuário (flag `seeded` em `prefs`). Dá pra criar categoria nova direto no dropdown do modal de transação ("+ Nova categoria…").
- **Transferência**: aparece só a perna da conta em vista — débito (−) na origem, crédito (+) no destino. Marcando as duas contas, aparecem as duas linhas (efeito zero no saldo somado).
- **Parcelamento mensal (N)**: cria N linhas, uma por mês, rótulo (k/N). Dia clampado (31 → 30/28).
- **Recorrente indefinido**: materializa linhas até mês atual + 24; estende sozinho a cada load.
- **Cada linha é individual no seu mês.** Editar/excluir linha de série pergunta: "Só esta" ou "Esta e as futuras".
- **Mês anterior ao atual = somente leitura.**
- **Consolidada**: linha marcada (duplo-check) fica com fundo sombreado.
- **Saldo atual da conta** (chip do seletor) = saldo inicial + transações com data ≤ hoje. É o único lugar onde o saldo inicial entra.
- **Saldo do mês anterior**: a partir de nov/2026, é o fechamento do mês anterior (o Resultado do mês dele, com o saldo trazido), então nov abre com os 252,36 em que out fechou. Até out/2026 fica a regra antiga: entradas − saídas só do mês imediatamente anterior. Nunca inclui o saldo inicial da conta. Não muda com o toggle.
- **Resultado do mês** = entradas − saídas do mês; com o toggle "trazer o saldo do mês anterior" ligado, soma o saldo do mês anterior (um mês, nunca mais). O rótulo do card muda pra "(com o saldo de \<mês\>)" quando o toggle está ligado.
- **Saldo do dia** parte do mesmo ponto que o Resultado do mês (zero, ou o saldo do mês anterior se o toggle estiver ligado), então o último dia do mês fecha exatamente no Resultado do mês. Início e Transações mostram sempre o mesmo número.
- O toggle é uma pref por usuário (`carry`) e vale nas duas abas.
- Deep-link de mês via hash: `#2026-10`.

## Tema, PWA e cache

- **Dark mode**: na aba Ajustes. No Automático, segue o tema do sistema. A escolha fica salva em `localStorage` (`cofre.theme`).
- **Service worker** (`sw.js`): network-first (online = sempre a versão nova; cache = fallback offline). Ao subir versão nova, o app se auto-recarrega quando o SW novo assume. Ainda assim, bumpar `CACHE = 'maiaeconomias-vN'` a cada mudança de CSS/JS ajuda.
- Se um navegador travar numa versão antiga: hard reload (Cmd+Shift+R / Cmd+Option+R) ou DevTools → Application → Service Workers → Unregister.

## Operar

### Mexer no app e publicar
Edita os arquivos e dá push. O GitHub Pages atualiza sozinho em ~1-2 min:
```
git add -A && git commit -m "..." && git push
```
Se mudar CSS/JS, subir a versão do cache no `sw.js` (`CACHE = 'maiaeconomias-vN'`) ajuda a forçar a troca.

O repo é da conta `atahualpamaia10`, mas o git desta máquina pode empurrar com a conta `atahualpa-maia` (erro 403). Nesse caso:
```
gh auth switch --user atahualpamaia10
git -c credential.helper= -c "credential.helper=!gh auth git-credential" push
gh auth switch --user atahualpa-maia
```

### Ajuste direto no banco
Mês anterior ao atual é somente leitura no app. Pra corrigir lançamento antigo, usar a secret key do `.env` (passa por cima da RLS) na API REST do Supabase (`/rest/v1/transactions`), ou colar SQL no SQL Editor. Guardar cópia das linhas antes de apagar.

### Supabase
- Painel → SQL Editor pra rodar/alterar schema (`schema.sql`).
- Painel → Authentication → Users pra o usuário do login.
- Chaves: Project Settings → API Keys. A publishable fica no `config.js`; a secret só no `.env` local (tarefas administrativas), nunca no repo.

### Instalar no cel
Abrir a URL no Safari/Chrome → compartilhar/menu → "Adicionar à Tela de Início". Login uma vez; a sessão fica salva.

## Como o Maia lança

- Salário no dia 1 (receita). Fatura do cartão numa linha só, "Santander", no dia 2: tudo do cartão (assinaturas, anuais, parcelas do cartão) vai dentro dela, com o valor do mês tirado do app de Finanças. Fixos no dia 3 (NOH, AP + Contas, Escola, Futebóis, Pai). Terapia no dia 28, porque as datas das sessões mudam.
- Fixos e salário como série recorrente que termina em dezembro do ano; o ano seguinte é lançado de novo.
- Parcelamento fora do cartão vira parcelamento no app (ex.: Escola Bel 4x, Lucas 9x, Emo 3x).
- Gasto do dia a dia: avulso, sem categoria, consolidado quando acontece. Transferência pra Reserva ele faz à mão.

## Pendências / notas

- Out/2026 fechado em 81,90 (valor real do Maia): a psico de 26/10 (180,00, ele não foi) saiu e entrou "AJUSTE FIM DE MES" em 31/10, despesa de 350,46 consolidada, sem categoria, na Santander. Nov/2026 abre com 81,90.
- Seleção de contas não persiste entre reloads (volta só pra conta principal). Fácil de guardar depois, se quiser.
- Autofill de senha no iOS: salvar primeiro via Safari (navegador); o app instalado passa a sugerir do Keychain.
