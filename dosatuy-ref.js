// ============================================================
// ДОСАТУЙ (СПРАВОЧНО) — читает те же данные напрямую из базы Досатуй
// (тот же проект), только для просмотра. Ничего здесь не редактируется —
// править записи можно только в самом приложении Досатуй.
// Подписка стартует сразу при входе (не только при заходе на вкладку),
// чтобы цифры были готовы и во вкладке «Итого».
// ============================================================

let dosatuyTtnCache = [];
let dosatuyMaintCache = [];
let dosatuyTtnLoaded = false, dosatuyMaintLoaded = false;
let dosatuyUnsub1 = null, dosatuyUnsub2 = null;

let dosatuyRates = TripRates.initial, dosatuyRateUnsub = null;

function subscribeDosatuyRef() {
  if (!dosatuyRateUnsub) dosatuyRateUnsub = observeLedger("rates", TripRates.ref(db), snap => {
    try {
      if (snap.exists || !snap.metadata.fromCache) dosatuyRates = TripRates.read(snap);
    } catch { statuses.rates = "error"; }
    if (currentTab === "dosatuy") render();
  });
  if(!dosatuyUnsub1)dosatuyUnsub1=observeLedger("trips",db.collection("ttnDocs"),snap=>{
    dosatuyTtnCache=snap.docs.map(d=>({...d.data(),id:d.id}));dosatuyTtnLoaded=true;
    if(currentTab==="dosatuy")render();
  });
  if(!dosatuyUnsub2)dosatuyUnsub2=observeLedger("service",db.collection("maintenanceDocs"),snap=>{
    dosatuyMaintCache=snap.docs.map(d=>({...d.data(),id:d.id}));dosatuyMaintLoaded=true;
    if(currentTab==="dosatuy")render();
  });
}

function maintBasePayRef(doc) {
  if (Number(doc.repairPrice)>0) return Number(doc.repairPrice);
  return 6000;
}

// Одинаковые начисления для сводки, вкладки «Досатуй» и истории водителя.
function forEachDosatuyPay(visit) {
  dosatuyTtnCache.forEach((d) => {
    if (!d.voided) visit(d.driverName, d.ttnDate, TripRates.amount(d.ttnDate, dosatuyRates), "trip", d, d.driverRef);
  });
  dosatuyMaintCache.forEach((m) => {
    if (m.voided) return;
    const workers = [m.primaryWorker, m.secondaryWorker].filter(Boolean);
    const total = maintBasePayRef(m);
    workers.forEach((w,i) => visit(w, m.date, workers.length===1 ? total :
      (i===0 ? Math.ceil(total/2) : Math.floor(total/2)), "maint", m, i ? m.secondaryRef : m.primaryRef));
  });
}

// { name -> { shifts, maint, total } } за выбранный месяц — используется
// и во вкладке «Досатуй», и во вкладке «Итого». Сначала группируем по
// фамилии+имени (см. nameKey в app.js), чтобы старое и новое написание
// ФИО одного человека не расходились на две строки.
function computeDosatuyTotals() {
  const perKey = {}; // key -> { displayName, shifts, maint, total }
  const ensure = (name) => {
    const key = fullKey(name);
    if (!perKey[key]) perKey[key] = { displayName: name, shifts: 0, maint: 0, total: 0 };
    perKey[key].displayName = bestName(perKey[key].displayName, name);
    return perKey[key];
  };

  forEachDosatuyPay((name, date, amount, kind) => {
    if (!inSelectedMonth(date, selectedYear, selectedMonth)) return;
    const rec = ensure(name);
    if (kind === "trip") rec.shifts += 1;
    else rec.maint += amount;
    rec.total += amount;
  });

  const out = {};
  Object.values(perKey).forEach((v) => { out[v.displayName] = { shifts: v.shifts, maint: v.maint, total: v.total }; });
  return out;
}

function renderDosatuyRef() {
  app.innerHTML = "";
  const wrap = el("div", "space-y-3");
  wrap.appendChild(monthSwitcher());
  if (syncState().reason) wrap.appendChild(el("div", "muted", "Суммы предварительные. " + syncState().reason));

  wrap.appendChild((() => {
    const c = el("div", "bg-white rounded-xl border border-slate-200 p-3 flex items-center gap-2");
    c.innerHTML = `<div class="text-xs text-slate-500">Данные читаются напрямую из приложения Досатуй — только для просмотра. Чтобы что-то поправить, открой само приложение Досатуй.</div>`;
    return c;
  })());

  const perDriver = computeDosatuyTotals();
  const names = Object.keys(perDriver);
  const grandTotal = names.reduce((s, n) => s + perDriver[n].total, 0);

  wrap.appendChild(statCard("Всего начислено бригаде Досатуй", fmtMoney(grandTotal)));

  const card = el("div", "bg-white rounded-xl border border-slate-200 overflow-hidden");
  if (!names.length) {
    card.appendChild(el("div", "p-5 text-sm text-slate-400 text-center", "За этот месяц данных ещё нет."));
  } else {
    const body = el("div", "divide-y divide-slate-100");
    names.sort((a, b) => a.localeCompare(b)).forEach((name) => {
      const d = perDriver[name];
      const row = el("div", "p-4 flex items-center justify-between");
      row.innerHTML = `
        <div>
          <div class="font-semibold text-slate-800">${escapeHtml(name)}</div>
          <div class="text-xs text-slate-400">${d.shifts} рейс${d.shifts === 1 ? "" : d.shifts < 5 ? "а" : "ов"}${d.maint ? " · ТО/ремонт " + fmtMoney(d.maint) : ""}</div>
        </div>
        <div class="font-bold font-num text-diesel">${fmtMoney(d.total)}</div>`;
      body.appendChild(row);
    });
    card.appendChild(body);
  }
  wrap.appendChild(card);
  app.appendChild(wrap);
}
