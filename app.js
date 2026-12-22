/* ── Cofre — UI ──────────────────────────────────────── */

let S;                       // espelho de dados, preenchido no boot após login
const U = Store.util;

const ui = {
  ym: /^#\d{4}-\d{2}$/.test(location.hash) ? location.hash.slice(1) : U.currentYM(),
  view: 'home',
  editingId: null,   // id da transação em edição (null = nova)
  formType: 'expense',
};

/* ── helpers ── */
const $  = sel => document.querySelector(sel);
const $$ = sel => [...document.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmt = cents => (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl = cents => 'R$ ' + fmt(cents);

function parseMoney(str) {
  let s = String(str).trim().replace(/R\$\s*/i, '').replace(/\s/g, '').replace(/^[-+]/, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
  const v = Number(s);
  if (!isFinite(v) || v <= 0) return null;
  return Math.round(v * 100);
}

const MONTHS = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
const ymLabel = ym => {
  const [y, m] = ym.split('-').map(Number);
  return { name: MONTHS[m - 1], year: y };
};
const dmy = dateStr => dateStr.slice(8, 10) + '/' + dateStr.slice(5, 7) + '/' + dateStr.slice(0, 4);
function weekday(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const w = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long' });
  return w.charAt(0).toUpperCase() + w.slice(1);
}

const accById = id => S.accounts.find(a => a.id === id);
const catById = id => S.categories.find(c => c.id === id);

/* ── contabilidade ── */
// efeito numa conta específica
function signedForAccount(t, accId) {
  if (t.type === 'transfer') return t.account_id === accId ? -t.amount : t.account_to === accId ? t.amount : 0;
  if (t.account_id !== accId) return 0;
  return t.type === 'income' ? t.amount : -t.amount;
}
// efeito no conjunto de contas selecionadas (transferência interna se anula)
function signedSel(t, sel) {
  if (t.type === 'transfer') {
    let v = 0;
    if (sel.has(t.account_id)) v -= t.amount;
    if (sel.has(t.account_to)) v += t.amount;
    return v;
  }
  if (!sel.has(t.account_id)) return 0;
  return t.type === 'income' ? t.amount : -t.amount;
}
// a transação toca alguma conta selecionada?
const touches = (t, sel) => sel.has(t.account_id) || (t.type === 'transfer' && sel.has(t.account_to));

// o que vem do mês anterior: receitas menos despesas SÓ do mês imediatamente anterior.
// nunca encadeia meses de trás, nunca entra o saldo inicial da conta.
function prevMonthResult(ym, sel) {
  const prev = U.addMonthsYM(ym, -1);
  let v = 0;
  for (const t of S.transactions) if (U.ymOf(t.date) === prev) v += signedSel(t, sel);
  return v;
}
// a partir de novembro/2026 o mês abre com o fechamento do mês anterior (o "Resultado do mês"
// com o saldo trazido). Até outubro fica como estava.
const CARRY_CHAIN_FROM = '2026-11';
function prevMonthClose(ym, sel) {
  if (ym < CARRY_CHAIN_FROM) return prevMonthResult(ym, sel);
  return prevMonthClose(U.addMonthsYM(ym, -1), sel) + prevMonthResult(ym, sel);
}
function accountBalance(accId) {
  const today = U.todayStr();
  // conta principal: parte do mesmo fechamento do card "Livre" (sem o saldo inicial), até hoje
  if (S.prefs.carry && accId === S.accounts[0].id) {
    const sel = new Set([accId]), cur = U.currentYM();
    return monthTxs(cur).filter(t => t.date <= today).reduce((a, t) => a + signedSel(t, sel), prevMonthClose(cur, sel));
  }
  let v = accById(accId).initial;
  for (const t of S.transactions) if (t.date <= today) v += signedForAccount(t, accId);
  return v;
}
// contas selecionadas (default: só a principal = primeira criada); descarta ids que sumiram
function selectedAccounts() {
  const ids = S.accounts.map(a => a.id);
  if (!ui.accSel) ui.accSel = new Set(ids.slice(0, 1));
  else for (const id of [...ui.accSel]) if (!ids.includes(id)) ui.accSel.delete(id);
  return ui.accSel;
}

const monthTxs = ym => S.transactions.filter(t => U.ymOf(t.date) === ym);
const isLocked = ym => ym < U.currentYM();

/* ── render raiz ── */
function render() {
  $$('.tab').forEach(b => b.classList.toggle('is-active', b.dataset.view === ui.view));
  const v = $('#view');
  if (ui.view === 'home') v.innerHTML = renderHome();
  if (ui.view === 'ledger') v.innerHTML = renderLedger();
  if (ui.view === 'accounts') v.innerHTML = renderAccounts();
  if (ui.view === 'categories') v.innerHTML = renderCategories();
  $('#fab').hidden = !((ui.view === 'home' || ui.view === 'ledger') && !isLocked(ui.ym));
}

/* ── pedaços compartilhados (home + ledger) ── */
function monthNavHTML() {
  const { name, year } = ymLabel(ui.ym);
  return `
    <section class="month-nav">
      <button class="arrow" data-nav="-1" aria-label="Mês anterior">&#9664;</button>
      <div class="month-title">${name}<small>${year}</small></div>
      <button class="arrow" data-nav="1" aria-label="Próximo mês">&#9654;</button>
    </section>
    ${ui.ym !== U.currentYM() ? `<button class="month-today" data-today>voltar pro mês atual</button>` : ''}`;
}
function accStripHTML(sel) {
  return `<div class="acc-strip">
    ${S.accounts.map(a => {
      const on = sel.has(a.id);
      const b = accountBalance(a.id);
      return `<button class="acc-chip sel ${on ? 'on' : ''}" data-accsel="${a.id}">
        <span class="chkbox">${on ? '&#10003;' : ''}</span>
        <span class="acc-txt"><span class="n">${esc(a.name)}</span>
        <span class="v num ${b < 0 ? 'neg' : ''}">${brl(b)}</span></span>
      </button>`;
    }).join('') || '<div class="empty">Nenhuma conta. Crie uma na aba Contas.</div>'}
  </div>`;
}
function parcLabel(t) {
  const sr = Store.seriesOf(t);
  return sr && sr.kind === 'installment' ? ` <span class="parc">(${t.series_index}/${sr.total})</span>` : '';
}

/* ── view: Início ── */
// a linha da fatura do cartão (lançada no dia 2) e o que conta como rendimento da Reserva
const FATURA_DESC = 'Santander';
const isRendimento = t => t.type === 'income' && (/rend/i.test(t.description) || t.description === 'Sem descrição');
const MES_CURTO = ym => MONTHS[Number(ym.slice(5, 7)) - 1].slice(0, 3);
const milhar = c => (c < 0 ? '−' : '') + Math.round(Math.abs(c) / 100).toLocaleString('pt-BR');

// sobra estimada dos 6 meses depois do atual: entradas − saídas lançadas, com a fatura
// pelo menos na média das 3 últimas e o dia a dia (despesas depois do dia 3) pelo menos
// na média dos 3 meses fechados
function sobraProximosMeses(sel) {
  const cur = U.currentYM();
  const partes = ym => {
    let ent = 0, sai = 0, dia = 0, fatura = 0;
    for (const t of monthTxs(ym)) {
      const v = signedSel(t, sel);
      if (v > 0) ent += v;
      if (v < 0) {
        sai -= v;
        if (t.type === 'expense' && Number(t.date.slice(8, 10)) > 3) dia -= v;
        if (t.type === 'expense' && t.description.trim() === FATURA_DESC) fatura -= v;
      }
    }
    return { ent, sai, dia, fatura };
  };
  const media = (ms, k) => Math.round(ms.reduce((a, m) => a + partes(m)[k], 0) / ms.length);
  const mediaDia = media([-3, -2, -1].map(n => U.addMonthsYM(cur, n)), 'dia');
  const mediaFat = media([-2, -1, 0].map(n => U.addMonthsYM(cur, n)), 'fatura');
  return [1, 2, 3, 4, 5, 6].map(n => {
    const ym = U.addMonthsYM(cur, n);
    const p = partes(ym);
    return { ym, v: p.ent - p.sai - Math.max(0, mediaFat - p.fatura) - Math.max(0, mediaDia - p.dia) };
  });
}

// barras verticais com o valor em cima e o mês embaixo
function barsSVG(items, { fill, gold, fmtV }) {
  const W = 330, H = 140, pad = 22, bw = 34;
  const gap = items.length > 1 ? (W - pad * 2 - bw * items.length) / (items.length - 1) : 0;
  const max = Math.max(1, ...items.map(i => i.v));
  return `<svg class="hbars" viewBox="0 0 ${W} ${H}" role="img">${items.map((it, i) => {
    const h = Math.max(2, Math.max(0, it.v) / max * (H - 48));
    const x = pad + i * (bw + gap), y = H - 22 - h;
    const f = it.v < 0 ? 'var(--neg)' : it.ym === gold ? 'var(--gold)' : fill;
    return `<rect x="${x}" y="${y}" width="${bw}" height="${h}" rx="5" fill="${f}"/>
      <text class="bv" x="${x + bw / 2}" y="${y - 6}" text-anchor="middle">${fmtV(it.v)}</text>
      <text class="bm" x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${MES_CURTO(it.ym)}${it.ym === gold ? '*' : ''}</text>`;
  }).join('')}</svg>`;
}

function renderHome() {
  const ym = ui.ym;
  const sel = selectedAccounts();
  const cur = U.currentYM();
  const { name } = ymLabel(ym);

  // livre do mês: o mesmo Resultado do mês da aba Transações
  const livre = (S.prefs.carry ? prevMonthClose(ym, sel) : 0)
    + monthTxs(ym).reduce((a, t) => a + signedSel(t, sel), 0);
  const titulo = ym < cur ? `${name} fechou com` : `Livre até ${U.daysInMonth(ym)} de ${name}`;
  const [inteiro, cent] = fmt(Math.abs(livre)).split(',');

  // o que ainda falta no mês: o que não foi consolidado, entrada ou saída
  const falta = monthTxs(ym).filter(t => !t.cleared && touches(t, sel))
    .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const faltaRow = t => {
    const v = signedSel(t, sel);
    const cls = v < 0 ? 'neg' : v > 0 ? 'pos' : '';
    const sign = v < 0 ? '&minus; ' : v > 0 ? '+ ' : '';
    return `<div class="lv-row" data-edit="${t.id}">
      <span class="lv-desc">${esc(t.description)}${parcLabel(t)} <span class="lv-dia">${t.date.slice(8, 10)}/${t.date.slice(5, 7)}</span></span>
      <span class="lv-v num ${cls}">${sign}${fmt(Math.abs(v) || t.amount)}</span>
    </div>`;
  };

  // sobra dos próximos meses
  const proj = sobraProximosMeses(sel);
  const mediaProj = Math.round(proj.reduce((a, p) => a + p.v, 0) / proj.length);

  // Reserva: saldo e rendimentos dos últimos 6 meses (a partir do primeiro que rendeu)
  const reserva = S.accounts.find(a => /reserva/i.test(a.name));
  let reservaHTML = '';
  if (reserva) {
    let meses = [-5, -4, -3, -2, -1, 0].map(n => U.addMonthsYM(cur, n)).map(m => ({
      ym: m,
      v: S.transactions.filter(t => t.account_id === reserva.id && U.ymOf(t.date) === m && isRendimento(t)).reduce((a, t) => a + t.amount, 0),
    }));
    while (meses.length > 1 && meses[0].v === 0) meses.shift();
    const tot = meses.reduce((a, m) => a + m.v, 0);
    const [ri, rc] = fmt(accountBalance(reserva.id)).split(',');
    reservaHTML = `
    <div class="card">
      <div class="card-h">${esc(reserva.name)}</div>
      <div class="h-body">
        <div class="h-big num">R$ ${ri}<span class="c">,${rc}</span></div>
        <div class="h-sub">Rendimentos desde ${ymLabel(meses[0].ym).name}: <b class="num">+${brl(tot)}</b></div>
        ${barsSVG(meses, { fill: 'var(--rend)', gold: cur, fmtV: fmt })}
        <div class="h-note">* ${ymLabel(cur).name} até hoje.</div>
      </div>
    </div>`;
  }

  return `
    ${monthNavHTML()}
    ${accStripHTML(sel)}

    <div class="lv">
      <div class="lv-lbl">${titulo}</div>
      <div class="lv-big num">${livre < 0 ? '&minus;' : ''}R$ ${inteiro}<span class="c">,${cent}</span></div>
      <div class="lv-falta">AINDA FALTA</div>
      ${falta.length ? falta.map(faltaRow).join('') : `<div class="lv-vazio">Nada. Tudo do mês já foi consolidado.</div>`}
    </div>

    <div class="h-duo">
    <div class="card">
      <div class="card-h">Sobra dos próximos meses <small>estimativa, em R$</small></div>
      <div class="h-body">
        ${barsSVG(proj, { fill: 'var(--sobra)', gold: null, fmtV: milhar })}
        <div class="h-note">Média de <b class="num">${brl(mediaProj)}</b> por mês pra guardar.</div>
      </div>
    </div>
    ${reservaHTML}
    </div>`;
}

/* ── view: transações ── */
function renderLedger() {
  const ym = ui.ym;
  const { name, year } = ymLabel(ym);
  const sel = selectedAccounts();
  const carry = prevMonthClose(ym, sel);
  const carryOn = S.prefs.carry;
  const prev = ymLabel(U.addMonthsYM(ym, -1));

  const txs = monthTxs(ym).filter(t => touches(t, sel)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const byDay = new Map();
  for (const t of txs) {
    if (!byDay.has(t.date)) byDay.set(t.date, []);
    byDay.get(t.date).push(t);
  }

  // saldo do dia parte do mesmo lugar que o Resultado do mês, pra fechar exatamente nele
  let running = carryOn ? carry : 0;
  let days = '';
  for (const [date, list] of byDay) {
    let rows = '';
    for (const t of list) {
      running += signedSel(t, sel);
      rows += txRow(t, ym, sel);
    }
    days += `
      <div class="day">
        <div class="day-head">${dmy(date)}, <span class="wd">${weekday(date)}</span></div>
        ${rows}
        <div class="day-close"><span class="l">SALDO DO DIA</span>
          <span class="v num ${running < 0 ? 'neg' : ''}">${brl(running)}</span></div>
      </div>`;
  }
  const monthResult = running;

  return `
    ${monthNavHTML()}
    ${accStripHTML(sel)}

    <div class="card carry">
      <div>
        <div class="lbl">Saldo do mês anterior (${prev.name} de ${prev.year})</div>
        <div class="val num ${carry < 0 ? 'neg' : ''}">${brl(carry)}</div>
      </div>
      <label class="switch"><input type="checkbox" data-carry ${carryOn ? 'checked' : ''}> trazer pro mês</label>
    </div>

    <div class="card ledger">
      ${isLocked(ym) ? `<div class="lock-note">&#128274; Mês anterior ao atual: somente leitura.</div>` : ''}
      ${sel.size === 0
        ? `<div class="empty">Marque uma conta acima pra ver o extrato.</div>`
        : (days || `<div class="empty">Nenhuma transação em ${name} de ${year}.</div>`)}
    </div>

    <div class="card month-end">
      <div class="row"><span class="l">Resultado do mês ${carryOn ? `(com o saldo de ${prev.name})` : '(receitas &minus; despesas)'}</span>
        <span class="v num ${monthResult < 0 ? 'neg' : ''}">${brl(monthResult)}</span></div>
    </div>`;
}

function txRow(t, ym, sel) {
  const locked = isLocked(ym);
  const cl = t.cleared ? ' cleared' : '';
  const sr = Store.seriesOf(t);
  const parc = sr && sr.kind === 'installment' ? ` <span class="parc">(${t.series_index}/${sr.total})</span>` : '';
  const chk = `<button class="chk num ${t.cleared ? 'on' : ''} ${locked ? 'ro' : ''}" data-chk="${t.id}"
      title="${t.cleared ? 'Consolidada' : 'Não consolidada'}">&#10003;&#10003;</button>`;

  if (t.type === 'transfer') {
    const line = (meta, sign, amount) => `
      <div class="tx ${locked ? 'locked' : ''}${cl}">
        <span class="ico">&#8646;</span>
        <div class="mid" data-edit="${t.id}">
          <div class="desc">${esc(t.description)}${parc}</div>
          <div class="meta">${meta}</div>
        </div>
        <span class="amt num xf">${sign}&nbsp;${fmt(amount)}</span>
        ${chk}
      </div>`;
    let out = '';
    if (sel.has(t.account_id))  // saída da conta de origem
      out += line(`Transferência &rarr; ${esc(accById(t.account_to)?.name ?? '?')}`, '&minus;', t.amount);
    if (sel.has(t.account_to))  // entrada como crédito no destino
      out += line(`Transferência &larr; ${esc(accById(t.account_id)?.name ?? '?')}`, '+', t.amount);
    return out;
  }

  const neg = t.type === 'expense';
  const cat = t.category_id ? esc(catById(t.category_id)?.name ?? '') : 'Sem categoria';
  return `
    <div class="tx ${locked ? 'locked' : ''}${cl}">
      <span class="ico">${sr ? '&#8635;' : ''}</span>
      <div class="mid" data-edit="${t.id}">
        <div class="desc">${esc(t.description)}${parc}</div>
        <div class="meta">${cat} &middot; ${esc(accById(t.account_id)?.name ?? '?')}</div>
      </div>
      <span class="amt num ${neg ? 'neg' : 'pos'}">${neg ? '&minus;' : '+'}&nbsp;${fmt(t.amount)}</span>
      ${chk}
    </div>`;
}

/* ── view: contas ── */
function renderAccounts() {
  return `
    <div class="view-head"><h1>Contas</h1>
      <button class="btn primary" data-add-account>+ Nova conta</button></div>
    <div class="card list-card">
      ${S.accounts.map(a => {
        const b = accountBalance(a.id);
        return `<div class="li">
          <div class="grow">
            <div class="name">${esc(a.name)}</div>
            <div class="sub">Saldo inicial: ${brl(a.initial)}</div>
          </div>
          <div class="right">
            <div class="bal num ${b < 0 ? 'neg' : ''}">${brl(b)}</div>
            <div class="sub">saldo atual</div>
          </div>
          <button class="mini" data-edit-account="${a.id}">Editar</button>
          <button class="mini danger" data-del-account="${a.id}">Excluir</button>
        </div>`;
      }).join('') || '<div class="empty">Nenhuma conta.</div>'}
    </div>`;
}

/* ── view: categorias ── */
function renderCategories() {
  const count = id => S.transactions.filter(t => t.category_id === id).length;
  return `
    <div class="view-head"><h1>Categorias</h1>
      <button class="btn primary" data-add-cat>+ Nova categoria</button></div>
    <div class="card list-card">
      ${S.categories.map(c => `
        <div class="li">
          <div class="grow"><div class="name">${esc(c.name)}</div>
            <div class="sub">${count(c.id)} transação(ões)</div></div>
          <button class="mini" data-ren-cat="${c.id}">Renomear</button>
          <button class="mini danger" data-del-cat="${c.id}">Excluir</button>
        </div>`).join('') || '<div class="empty">Nenhuma categoria.</div>'}
    </div>`;
}

/* ── modal de transação ── */
const txModal = $('#txModal');
const txForm = $('#txForm');

function setFormType(type) {
  ui.formType = type;
  $$('#typeSeg button').forEach(b => b.classList.toggle('is-active', b.dataset.type === type));
  txForm.querySelector('[data-f="category"]').style.display = type === 'transfer' ? 'none' : '';
  txForm.querySelector('[data-f="accountTo"]').style.display = type === 'transfer' ? '' : 'none';
  $('#accLabel').textContent = type === 'transfer' ? 'Conta origem' : 'Conta';
}

function fillCategorySelect(selectedId) {
  txForm.category.innerHTML = '<option value="">Sem categoria</option>' +
    S.categories.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('') +
    '<option value="__new__">+ Nova categoria…</option>';
  txForm.category.value = selectedId ?? '';
}

function fillSelects() {
  const accs = S.accounts.map(a => `<option value="${a.id}">${esc(a.name)}</option>`).join('');
  txForm.account.innerHTML = accs;
  txForm.accountTo.innerHTML = accs;
  fillCategorySelect('');
}

function openTxModal(txId) {
  ui.editingId = txId;
  fillSelects();
  txForm.reset();
  txForm.date.min = `${U.currentYM()}-01`;
  const editing = !!txId;
  $('#txTitle').textContent = editing ? 'Editar transação' : 'Nova transação';
  $('#txDelete').hidden = !editing;
  txForm.querySelector('[data-f="repeat"]').style.display = editing ? 'none' : '';
  txForm.querySelector('[data-f="nparc"]').style.display = 'none';

  if (editing) {
    const t = S.transactions.find(x => x.id === txId);
    setFormType(t.type);
    txForm.date.value = t.date;
    txForm.amount.value = fmt(t.amount);
    txForm.description.value = t.description;
    txForm.category.value = t.category_id ?? '';
    txForm.account.value = t.account_id;
    if (t.account_to) txForm.accountTo.value = t.account_to;
    txForm.cleared.checked = t.cleared;
  } else {
    setFormType('expense');
    txForm.date.value = ui.ym === U.currentYM() ? U.todayStr() : `${ui.ym}-01`;
  }
  txModal.showModal();
  if (!editing) setTimeout(() => txForm.description.focus(), 50);
}

function readForm() {
  const amount = parseMoney(txForm.amount.value);
  if (amount == null) { alert('Valor inválido.'); return null; }
  const date = txForm.date.value;
  if (!date) { alert('Escolha a data.'); return null; }
  if (U.ymOf(date) < U.currentYM()) { alert('Não dá pra criar ou mover transação pra mês anterior ao atual.'); return null; }
  const type = ui.formType;
  const account_id = txForm.account.value;
  const account_to = type === 'transfer' ? txForm.accountTo.value : null;
  if (type === 'transfer' && account_id === account_to) { alert('Origem e destino precisam ser contas diferentes.'); return null; }
  return {
    type, date, amount,
    description: txForm.description.value.trim() || 'Sem descrição',
    category_id: type === 'transfer' ? null : (txForm.category.value && txForm.category.value !== '__new__' ? txForm.category.value : null),
    account_id, account_to,
    cleared: txForm.cleared.checked,
  };
}

/* escopo: 'one' | 'future' | null (cancelou) */
function askScope(what) {
  return new Promise(resolve => {
    const dlg = $('#scopeModal');
    $('#scopeTitle').textContent = what === 'delete' ? 'Excluir' : 'Salvar alteração em';
    $('#scopeHint').textContent = 'Essa transação se repete. Aplicar só nesta ou nesta e em todas as futuras?';
    let done = false;
    const finish = v => {
      if (done) return;
      done = true;
      dlg.removeEventListener('click', onClick);
      dlg.removeEventListener('close', onClose);
      resolve(v);
    };
    const onClick = e => {
      const sc = e.target.dataset.scope;
      if (!sc) return;
      dlg.close();
      finish(sc === 'cancel' ? null : sc);
    };
    const onClose = () => finish(null);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}

/* modal de conta (add/editar). Resolve {name, initial} ou null */
function askAccount(init) {
  return new Promise(resolve => {
    const dlg = $('#accModal'), form = $('#accForm');
    $('#accTitle').textContent = init ? 'Editar conta' : 'Nova conta';
    form.reset();
    if (init) { form.accname.value = init.name; form.initial.value = fmt(init.initial); }
    let done = false;
    const finish = v => { if (done) return; done = true; cleanup(); resolve(v); };
    const onSubmit = e => {
      e.preventDefault();
      const name = form.accname.value.trim();
      if (!name) { form.accname.focus(); return; }
      dlg.close();
      finish({ name, initial: parseMoney(form.initial.value) ?? 0 });
    };
    const onClick = e => { if (e.target.closest('[data-cancel]')) dlg.close(); };
    const onClose = () => finish(null);
    function cleanup() { form.removeEventListener('submit', onSubmit); dlg.removeEventListener('click', onClick); dlg.removeEventListener('close', onClose); }
    form.addEventListener('submit', onSubmit);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    setTimeout(() => form.name.focus(), 50);
  });
}

/* modal de 1 campo de texto. Resolve string ou null */
function askPrompt({ title, label, value = '' }) {
  return new Promise(resolve => {
    const dlg = $('#promptModal'), form = $('#promptForm');
    $('#promptTitle').textContent = title;
    $('#promptLabel').textContent = label;
    form.reset(); form.field.value = value;
    let done = false;
    const finish = v => { if (done) return; done = true; cleanup(); resolve(v); };
    const onSubmit = e => {
      e.preventDefault();
      const val = form.field.value.trim();
      if (!val) { form.field.focus(); return; }
      dlg.close(); finish(val);
    };
    const onClick = e => { if (e.target.closest('[data-cancel]')) dlg.close(); };
    const onClose = () => finish(null);
    function cleanup() { form.removeEventListener('submit', onSubmit); dlg.removeEventListener('click', onClick); dlg.removeEventListener('close', onClose); }
    form.addEventListener('submit', onSubmit);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
    setTimeout(() => { form.field.focus(); form.field.select(); }, 50);
  });
}

/* modal de confirmação. Resolve true/false */
function askConfirm({ title, message = '', okLabel = 'Confirmar' }) {
  return new Promise(resolve => {
    const dlg = $('#confirmModal');
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent = message;
    $('#confirmMsg').hidden = !message;
    $('#confirmOk').textContent = okLabel;
    let done = false;
    const finish = v => { if (done) return; done = true; cleanup(); resolve(v); };
    const onClick = e => { const b = e.target.closest('[data-confirm]'); if (!b) return; dlg.close(); finish(b.dataset.confirm === '1'); };
    const onClose = () => finish(false);
    function cleanup() { dlg.removeEventListener('click', onClick); dlg.removeEventListener('close', onClose); }
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('close', onClose);
    dlg.showModal();
  });
}

async function saveTx() {
  const data = readForm();
  if (!data) return;

  if (!ui.editingId) {
    const repeat = txForm.repeat.value;
    const n = Math.max(2, Math.min(240, Number(txForm.installments.value) || 12));
    Store.addTransaction(data, repeat, n);
  } else {
    const t = S.transactions.find(x => x.id === ui.editingId);
    if (t.series_id) {
      const scope = await askScope('edit');
      if (!scope) return;
      if (scope === 'future') Store.updateTransactionForward(t.id, data);
      else Store.updateTransaction(t.id, data);
    } else {
      Store.updateTransaction(t.id, data);
    }
  }
  txModal.close();
  render();
}

async function deleteTx() {
  const t = S.transactions.find(x => x.id === ui.editingId);
  if (t.series_id) {
    const scope = await askScope('delete');
    if (!scope) return;
    if (scope === 'future') Store.deleteTransactionForward(t.id);
    else Store.deleteTransaction(t.id);
  } else {
    if (!confirm('Excluir esta transação?')) return;
    Store.deleteTransaction(t.id);
  }
  txModal.close();
  render();
}

/* ── eventos ── */
$$('.tab').forEach(b => b.addEventListener('click', () => { ui.view = b.dataset.view; render(); }));
$('.brand').addEventListener('click', () => { if (!S) return; ui.view = 'home'; ui.ym = U.currentYM(); render(); });
$('#fab').addEventListener('click', () => openTxModal(null));

$('#view').addEventListener('click', async e => {
  const nav = e.target.closest('[data-nav]');
  if (nav) { ui.ym = U.addMonthsYM(ui.ym, Number(nav.dataset.nav)); render(); return; }
  if (e.target.closest('[data-today]')) { ui.ym = U.currentYM(); render(); return; }

  const accSel = e.target.closest('[data-accsel]');
  if (accSel) {
    const id = accSel.dataset.accsel;
    const sel = selectedAccounts();
    sel.has(id) ? sel.delete(id) : sel.add(id);
    render(); return;
  }

  const chk = e.target.closest('[data-chk]');
  if (chk && !chk.classList.contains('ro')) {
    const t = S.transactions.find(x => x.id === chk.dataset.chk);
    Store.updateTransaction(t.id, { cleared: !t.cleared });
    render(); return;
  }

  const edit = e.target.closest('[data-edit]');
  if (edit && !isLocked(ui.ym)) { openTxModal(edit.dataset.edit); return; }

  // contas
  if (e.target.closest('[data-add-account]')) {
    const res = await askAccount(null);
    if (!res) return;
    const a = Store.addAccount(res.name, res.initial);
    ui.accSel?.add(a.id);
    render(); return;
  }
  const editAcc = e.target.closest('[data-edit-account]');
  if (editAcc) {
    const a = accById(editAcc.dataset.editAccount);
    const res = await askAccount({ name: a.name, initial: a.initial });
    if (!res) return;
    Store.updateAccount(a.id, { name: res.name, initial: res.initial });
    render(); return;
  }
  const delAcc = e.target.closest('[data-del-account]');
  if (delAcc) {
    const id = delAcc.dataset.delAccount;
    const used = S.transactions.some(t => t.account_id === id || t.account_to === id);
    if (used) { await askConfirm({ title: 'Não dá pra excluir', message: 'Essa conta tem transações. Apague ou mova as transações antes.', okLabel: 'Entendi' }); return; }
    if (await askConfirm({ title: 'Excluir conta?', message: accById(id)?.name ?? '', okLabel: 'Excluir' })) { Store.deleteAccount(id); render(); }
    return;
  }

  // categorias
  if (e.target.closest('[data-add-cat]')) {
    const name = await askPrompt({ title: 'Nova categoria', label: 'Nome' });
    if (name) Store.addCategory(name);
    render(); return;
  }
  const ren = e.target.closest('[data-ren-cat]');
  if (ren) {
    const c = catById(ren.dataset.renCat);
    const name = await askPrompt({ title: 'Renomear categoria', label: 'Novo nome', value: c.name });
    if (name) Store.updateCategory(c.id, { name });
    render(); return;
  }
  const delCat = e.target.closest('[data-del-cat]');
  if (delCat) {
    const c = catById(delCat.dataset.delCat);
    const n = S.transactions.filter(t => t.category_id === c.id).length;
    if (await askConfirm({ title: `Excluir "${c.name}"?`, message: n ? `${n} transação(ões) ficam sem categoria.` : '', okLabel: 'Excluir' })) {
      Store.deleteCategory(c.id); render();
    }
    return;
  }
});

// modal
$$('#typeSeg button').forEach(b => b.addEventListener('click', () => setFormType(b.dataset.type)));
txForm.addEventListener('change', async e => {
  if (e.target.name === 'repeat')
    txForm.querySelector('[data-f="nparc"]').style.display = e.target.value === 'installment' ? '' : 'none';
  if (e.target.name === 'category' && e.target.value === '__new__') {
    const name = await askPrompt({ title: 'Nova categoria', label: 'Nome' });
    if (name) { const c = Store.addCategory(name); fillCategorySelect(c.id); }
    else fillCategorySelect('');
  }
});
$('#view').addEventListener('change', e => {
  if (e.target.matches('[data-carry]')) { Store.setPref('carry', e.target.checked); render(); }
});

txForm.addEventListener('submit', e => { e.preventDefault(); saveTx(); });
$('#txDelete').addEventListener('click', deleteTx);
$$('[data-close]').forEach(b => b.addEventListener('click', () => txModal.close()));

/* ── boot: sessão → login → carrega dados → render ── */
const authModal = $('#authModal');
const authForm = $('#authForm');

authForm.addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#authError');
  const btn = $('#authSubmit');
  err.hidden = true;
  btn.disabled = true;
  const { error } = await Store.signIn(authForm.email.value.trim(), authForm.password.value);
  btn.disabled = false;
  if (error) { err.textContent = 'Não deu: ' + error.message; err.hidden = false; return; }
  authForm.reset();
  authModal.close();
  await start();
});

async function start() {
  try {
    S = await Store.load();
    $('#logout').hidden = false;
    render();
    let espera = null;
    Store.aoVivo(() => { clearTimeout(espera); espera = setTimeout(refreshData, 500); });
  } catch (e) {
    alert('Erro ao carregar dados:\n' + (e.message || e));
    authModal.showModal();
  }
}

$('#logout').addEventListener('click', async () => {
  await Store.signOut();
  location.reload();
});

async function boot() {
  const session = await Store.getSession();
  if (!session) { authModal.showModal(); return; }
  await start();
}

/* ── tema: botão (override) + sistema como padrão ── */
const THEME_KEY = 'cofre.theme';
const themeBtn = $('#theme');
const mql = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const p = localStorage.getItem(THEME_KEY); return p ? p === 'dark' : mql.matches; };
function applyTheme() {
  const dark = isDark();
  document.documentElement.classList.toggle('dark', dark);
  themeBtn.textContent = dark ? '☀' : '☾';
  themeBtn.title = dark ? 'Tema claro' : 'Tema escuro';
}
themeBtn.addEventListener('click', () => {
  localStorage.setItem(THEME_KEY, isDark() ? 'light' : 'dark');
  applyTheme();
});
mql.addEventListener('change', () => { if (!localStorage.getItem(THEME_KEY)) applyTheme(); });
applyTheme();

/* ── refresh: pull-to-refresh + voltar pro app ── */
const anyDialogOpen = () => $$('dialog').some(d => d.open);

async function refreshData() {
  if (!S || anyDialogOpen()) return;
  try { S = await Store.load(); render(); } catch (_) {}
}

const ptr = $('#ptr');
let ptrStartY = null, ptrActive = false;

addEventListener('touchstart', e => {
  ptrActive = window.scrollY <= 0 && e.touches.length === 1 && !anyDialogOpen();
  if (ptrActive) { ptrStartY = e.touches[0].clientY; ptr.style.transition = 'none'; }
}, { passive: true });

addEventListener('touchmove', e => {
  if (!ptrActive) return;
  const dy = e.touches[0].clientY - ptrStartY;
  if (dy > 0 && window.scrollY <= 0) {
    const pull = Math.min(dy * 0.5, 90);
    ptr.style.height = pull + 'px';
    ptr.classList.toggle('ready', pull >= 40);
  } else {
    ptr.style.height = '0px'; ptr.classList.remove('ready');
  }
}, { passive: true });

addEventListener('touchend', async () => {
  if (!ptrActive) return;
  ptrActive = false;
  const ready = ptr.classList.contains('ready');
  ptr.style.transition = '';
  ptr.classList.remove('ready');
  if (ready) {
    ptr.classList.add('loading'); ptr.style.height = '64px';
    await refreshData();
    ptr.classList.remove('loading');
  }
  ptr.style.height = '0px';
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshData();
});

boot();
