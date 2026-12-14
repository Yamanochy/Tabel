// ============================================================
// АВАНСЫ — произвольные суммы, выданные водителю до расчёта,
// с фото чека/подтверждения перевода.
// ============================================================

let advancesCache = [];
let advancesLoaded = false;
let advancesUnsub = null;
let advanceFormOpen = false;
let paymentPreset=null;
function startPayment(person,period){
  if(locked(period))return alert("Месяц закрыт.");
  if(!leaveForm())return;
  document.getElementById("driver-summary")?.close();
  paymentPreset=person.key;
  selectedYear=period.year;selectedMonth=period.month;currentTab="advances";
  advanceFormOpen=true;advanceSelectedFiles=[];render();window.scrollTo(0,0);
}
let advanceSelectedFiles = [];

function subscribeAdvances() {
  if (advancesUnsub) return;
  advancesUnsub = observeLedger("payments", db.collection("tabelAdvances").orderBy("date", "desc"), (snap) => {
    allPayments = snap.docs.map(d=>({...d.data(),id:d.id}));
    advancesCache = allPayments.filter(d=>!d.voided);
    advancesLoaded=true;
    if(currentTab==="advances" && !advanceFormOpen) render();
    });
}

function renderAdvances() {
  app.innerHTML = "";
  const wrap = el("div", "space-y-3");
  wrap.appendChild(monthSwitcher());

  if (advanceFormOpen) {
    wrap.appendChild(renderAdvanceForm());
    app.appendChild(wrap);
    return;
  }

  const addBtn = el("button", "w-full py-2.5 rounded-lg bg-diesel text-white font-semibold text-sm flex items-center justify-center", `${ICONS.plus}<span class="ml-1">Записать выплату</span>`);
  addBtn.onclick = () => { paymentPreset=null; advanceFormOpen = true; advanceSelectedFiles = []; render(); };
  wrap.appendChild(locked()?el("div","notice","Месяц закрыт для изменений."):addBtn);

  renderAdvancePendingBanner(wrap);

  const list = advancesCache.filter((a) => advanceInSelectedMonth(a, selectedYear, selectedMonth));
  const card = el("div", "bg-white rounded-xl border border-slate-200 overflow-hidden");
  if (!list.length) {
    card.appendChild(el("div", "p-5 text-sm text-slate-400 text-center", "За этот месяц выплат ещё нет."));
  } else {
    const body = el("div", "divide-y divide-slate-100");
    list.forEach((a) => {
      const row = el("div", "paid-record p-4 flex items-center gap-3");
      const thumbWrap = el("div", "shrink-0 w-12 h-12 rounded-lg bg-slate-100 overflow-hidden flex items-center justify-center");
      if (a.receiptUrls && a.receiptUrls[0]) {
        const img = el("img", "w-12 h-12 object-cover cursor-pointer");
        img.src = a.receiptUrls[0];
        img.onclick = () => window.open(a.receiptUrls[0], "_blank");
        thumbWrap.appendChild(img);
      } else {
        thumbWrap.innerHTML = ICONS.coin;
      }
      row.appendChild(thumbWrap);
      const info = el("div", "flex-1 min-w-0");
      info.innerHTML = `
        <div class="font-semibold text-slate-800">${escapeHtml(a.driverName)}</div>
        <div class="text-xs text-slate-400">${a.paymentKind==="salary"?"Расчёт":"Аванс"} · ${fmtRU(new Date(a.date + "T00:00:00"))}${a.note ? " · " + escapeHtml(a.note) : ""}</div>`;
      row.appendChild(info);
      row.appendChild(el("div", "font-bold font-num text-route-600 shrink-0", fmtMoney(a.amount)));
      row.appendChild(journalButton("advance",a));
      body.appendChild(row);
    });
    card.appendChild(body);
  }
  wrap.appendChild(card);
  app.appendChild(wrap);
}

function renderAdvanceForm() {
  const card = el("div", "bg-white rounded-xl border border-slate-200 p-4 space-y-3");
  const {people}=makePayroll();
  const options=[...people.values()].filter(x=>x.key===paymentPreset || x.profile?.active!==false && (x.profile||x.months.has(periodId(chosenPeriod())))).sort((a,b)=>a.name.localeCompare(b.name,"ru"));
  card.innerHTML = `
    <div class="font-bold font-display text-lg text-diesel">Записать выплату</div>
    <div class="text-xs bg-slate-50 rounded-lg px-3 py-2 text-slate-600">Учитывается за <b>${periodTitle(chosenPeriod())}</b>. Записывайте только состоявшийся перевод. Приложение не отправляет деньги.</div>
    <label class="block text-xs text-slate-500">Дата перевода
      <input id="av-date" type="date" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" value="${todayISO()}" />
    </label>
    <label class="block text-xs text-slate-500">Водитель (Новосибирск или Досатуй)
      <select id="av-driver" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
        <option value="">Выбери водителя</option>
        ${options.map(p=>`<option value="${escapeHtml(p.key)}">${escapeHtml(p.name)}${p.issue.includes("Совпадают")?" · "+escapeHtml(p.key.slice(-5)):""}</option>`).join("")}
      </select>
    </label>
    <label class="block text-xs text-slate-500">Вид выплаты
      <select id="av-kind" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white">
        <option value="advance">Аванс</option><option value="salary">Расчёт за месяц</option>
      </select>
    </label>
    <label class="block text-xs text-slate-500">Сумма, ₽
      <input id="av-amount" type="number" min="0" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm font-num" />
    </label>
    <div id="av-preview" class="notice" aria-live="polite"></div>
    <label class="block text-xs text-slate-500">Комментарий (необязательно)
      <input id="av-note" class="mt-1 w-full border border-slate-200 rounded-lg px-3 py-2 text-sm" />
    </label>
    <div class="text-xs text-slate-500">Чек / подтверждение перевода (фото, необязательно)</div>
    <div class="flex gap-2">
      <button id="av-cam" class="flex-1 py-2.5 rounded-lg bg-slate-100 text-slate-700 font-semibold text-sm flex items-center justify-center">${ICONS.camera}Камера</button>
      <button id="av-gal" class="flex-1 py-2.5 rounded-lg bg-slate-100 text-slate-700 font-semibold text-sm">Галерея</button>
    </div>
    <input type="file" accept="image/*" capture="environment" id="av-cam-input" class="hidden" />
    <input type="file" accept="image/*" multiple id="av-gal-input" class="hidden" />
    <div id="av-thumbs" class="flex gap-2 flex-wrap"></div>
    <div id="av-error" class="text-xs text-brick hidden"></div>
    <div class="flex gap-2 pt-1">
      <button id="av-save" class="flex-1 py-2.5 rounded-lg bg-diesel text-white font-semibold text-sm">Сохранить</button>
      <button id="av-cancel" class="px-4 py-2.5 rounded-lg bg-slate-100 text-slate-600 font-semibold text-sm">Отмена</button>
    </div>`;

  const select=card.querySelector("#av-driver"), amountField=card.querySelector("#av-amount"), kind=card.querySelector("#av-kind");
  const balance=()=>makePayroll().people.get(select.value)?.months.get(periodId(chosenPeriod()))?.remain||0;
  function preview(){
    card.querySelector("#av-error").classList.add("hidden");
    const value=balance(),after=value-Number(amountField.value||0);
    card.querySelector("#av-preview").textContent=select.value?
      "Сейчас "+fmtMoney(value)+" · "+(after<0?"Переплата ":"Останется ")+fmtMoney(Math.abs(after))+(syncState().reason?" · Сумма предварительная":""):"Выберите водителя для расчёта остатка.";
  }
  if(paymentPreset){select.value=paymentPreset;kind.value="salary";amountField.value=Math.max(0,balance())||""}
  select.onchange=()=>{amountField.value="";preview()};amountField.oninput=preview;preview();

  function renderThumbs() {
    const box = card.querySelector("#av-thumbs");
    box.innerHTML = "";
    advanceSelectedFiles.forEach((f, i) => {
      const wrap = el("div", "relative w-16 h-16");
      const img = el("img", "w-16 h-16 object-cover rounded-lg");
      img.src = URL.createObjectURL(f);
      const del = el("button", "absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-brick text-white text-xs flex items-center justify-center", "✕");
      del.onclick = () => { advanceSelectedFiles.splice(i, 1); renderThumbs(); };
      wrap.appendChild(img); wrap.appendChild(del);
      box.appendChild(wrap);
    });
  }
  card.querySelector("#av-cam").onclick = () => card.querySelector("#av-cam-input").click();
  card.querySelector("#av-gal").onclick = () => card.querySelector("#av-gal-input").click();
  card.querySelector("#av-cam-input").onchange = (e) => { if (e.target.files[0]) advanceSelectedFiles.push(e.target.files[0]); renderThumbs(); };
  card.querySelector("#av-gal-input").onchange = (e) => { Array.from(e.target.files).forEach((f) => advanceSelectedFiles.push(f)); renderThumbs(); };

  card.querySelector("#av-cancel").onclick = () => { advanceFormOpen = false; advanceSelectedFiles = []; render(); };

  card.querySelector("#av-save").onclick = async () => {
    const date = card.querySelector("#av-date").value;
    const person=makePayroll().people.get(select.value);
    const driverName=person?.name;
    const amount = Number(card.querySelector("#av-amount").value);
    const errBox = card.querySelector("#av-error");
    const saveBtn = card.querySelector("#av-save");
    if (!date || !driverName || !(amount>0) || !Number.isFinite(amount) || Math.abs(amount*100-Math.round(amount*100))>1e-5) {
      errBox.textContent = "Укажите водителя, дату и положительную сумму с точностью до копеек.";
      errBox.classList.remove("hidden");
      return;
    }
    const matchedDriver=person.profile;
    if(person.issue.startsWith("Уточните"))return alert("Не удалось однозначно определить водителя. Выберите его действующую карточку.");
    const linkedDriver=matchedDriver?.active!==false && matchedDriver?.linkedUid?matchedDriver:null;
    const similar=[...advancesCache,...pendingQueueCache.filter(q=>q.kind==="advance").map(q=>q.payload)].some(x=>
      (x.driverId&&matchedDriver?x.driverId===matchedDriver.id:nameKey(x.driverName)===nameKey(driverName))&&Number(x.amount)===amount&&(x.date===date||advanceInSelectedMonth(x,selectedYear,selectedMonth)));
    if(similar&&!confirm("Уже есть похожая выплата или запись в очереди. Проверили, что это другой перевод?"))return;
    const after=balance()-amount;
    if(!confirm([driverName,periodTitle(chosenPeriod()),"Записать "+fmtMoney(amount)+" за перевод "+date+"?",after<0?"Переплата "+fmtMoney(-after):"Останется "+fmtMoney(after),syncState().reason].filter(Boolean).join("\n")))return;
    errBox.classList.add("hidden");
    saveBtn.disabled = true;

    const payload = {
      date, driverId: matchedDriver ? matchedDriver.id : null, driverName,
      driverUid: linkedDriver ? linkedDriver.linkedUid : null,
      amount:Math.round(amount*100)/100, paymentKind:kind.value,
      // за какой месяц этот аванс — берём месяц, открытый в приложении,
      // а не дату перевода (11 сентября можно выдать аванс за август)
      periodYear: selectedYear, periodMonth: selectedMonth,
      note: card.querySelector("#av-note").value.trim(),
      createdByUid: currentUser.uid, createdByName: currentProfileName,
    };

    let resizedBlobs = [];
    try {
      for (let i = 0; i < advanceSelectedFiles.length; i++) {
        saveBtn.textContent = `Готовлю фото ${i + 1}/${advanceSelectedFiles.length}…`;
        resizedBlobs.push(await resizeImageTabel(advanceSelectedFiles[i]));
      }
    } catch (e) {
      errBox.textContent = "Не получилось обработать фото: " + e.message;
      errBox.classList.remove("hidden");
      saveBtn.disabled = false; saveBtn.textContent = "Сохранить";
      return;
    }

    try {
      await saveNewEntry("advance",payload,resizedBlobs);
      advanceFormOpen=false;paymentPreset=null;advanceSelectedFiles=[];render();
    }catch(e){
      errBox.textContent="Не удалось записать выплату. "+e.message;
      errBox.classList.remove("hidden");saveBtn.disabled=false;saveBtn.textContent="Сохранить";
    }
  };

  return card;
}

function renderAdvancePendingBanner(wrap) {
  const items = (typeof pendingQueueCache !== "undefined" ? pendingQueueCache : []).filter((q) => q.kind === "advance");
  if (!items.length) return;
  const banner = el("div", "bg-route/10 border border-route/40 rounded-xl p-3 flex items-center gap-2");
  banner.innerHTML = `<div class="text-xs text-route-600 font-medium flex-1">В очереди выплат · ${items.length}. Подробнее в «Ещё».</div>`;
  const retryBtn = el("button", "text-[11px] font-semibold text-route-600 bg-white px-2.5 py-1.5 rounded-lg shrink-0", "Проверить сейчас");
  retryBtn.onclick = () => { retryBtn.textContent = "…"; flushOfflineQueue(true); };
  banner.appendChild(retryBtn);
  wrap.appendChild(banner);
}
