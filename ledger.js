// Читаем признак закрытия периода из общего справочника. В него не попадают
// ФИО, реквизиты или суммы. Изменения денег и проверка периода — в одной транзакции.
const lockRef = () => db.collection("nskConfig").doc("tabelPeriods");
const sourceNames = {
  drivers: "водители",
  shifts: "смены",
  payments: "выплаты",
  rates: "ставки за рейсы",
  trips: "рейсы",
  service: "ТО",
  locks: "периоды",
};
let statuses = {},
  locks = {},
  allShifts = [],
  allPayments = [],
  lockUnsub = null,
  ledgerUser = "",
  lastSync = "";
const periodOf = (kind, row) => (kind === "advance" ? advancePeriod(row) : datePeriod(row.date));
const locked = (p = chosenPeriod()) => !!locks[periodId(p)]?.closed;
const formVisible = () => shiftFormOpen || advanceFormOpen;
function syncState() {
  const entries = Object.keys(sourceNames);
  const bad = entries.filter((k) => statuses[k] === "error").map((k) => sourceNames[k]);
  const n = pendingQueueCache.length;
  if (bad.length)
    return {
      text: "Ошибка загрузки",
      reason: "Не удалось загрузить данные (" + bad.join(", ") + "). Откройте приложение заново.",
    };
  if (!navigator.onLine)
    return {
      text: "Нет сети",
      reason: "Показаны данные устройства. После подключения проверьте синхронизацию.",
    };
  if (queueReadFailed)
    return {
      text: "Ошибка очереди",
      reason: "Не удалось прочитать локальные записи. Не очищайте данные приложения.",
    };
  if (otherQueueCount)
    return {
      text: "Очередь другого аккаунта",
      reason:
        "На устройстве есть неотправленные записи другого пользователя. Для отправки войдите в его аккаунт.",
    };
  if (n)
    return {
      text: "В очереди · " + n,
      reason: "Есть неотправленные записи на этом устройстве. Проверьте очередь в разделе «Ещё».",
    };
  if (!queueReady || entries.some((k) => statuses[k] !== "ready"))
    return { text: "Синхронизация", reason: "Ожидаем подтверждения сервера. Суммы предварительные." };
  return { text: "Синхронизировано", reason: "" };
}
function updateStatus() {
  const b = document.getElementById("sync-status"),
    s = syncState();
  b.textContent = s.text;
  b.className = s.reason ? "waiting" : "";
  b.title = s.reason || lastSync;
}
function refreshLedger() {
  if (!ledgerUser) return;
  if (queueReady && !syncState().reason && !lastSync) lastSync = new Date().toLocaleTimeString("ru-RU");
  updateStatus();
  if (!formVisible() && ["summary", "debt", "journal", "more"].includes(currentTab)) render();
  if (!syncState().reason) scheduleCheckpoint();
}
function observeLedger(key, query, receive) {
  const user = ledgerUser;
  return query.onSnapshot(
    { includeMetadataChanges: true },
    (snap) => {
      if (user !== ledgerUser) return;
      statuses[key] = snap.metadata.fromCache || snap.metadata.hasPendingWrites ? "waiting" : "ready";
      receive(snap);
      if (!syncState().reason) lastSync = new Date().toLocaleTimeString("ru-RU");
      refreshLedger();
    },
    () => {
      if (user === ledgerUser) {
        statuses[key] = "error";
        refreshLedger();
      }
    },
  );
}
function initLedger() {
  ledgerUser = currentUser.uid;
  document.getElementById("home-tab").onclick = () => goTab("summary");
  document.getElementById("sync-status").onclick = () => goTab("more");
  lockUnsub = observeLedger("locks", lockRef(), (s) => {
    locks = s.exists ? s.data() : {};
  });
}
function stopLedger() {
  ledgerUser = "";
  for (const fn of [
    lockUnsub,
    driversUnsub,
    shiftsUnsub,
    advancesUnsub,
    dosatuyRateUnsub,
    dosatuyUnsub1,
    dosatuyUnsub2,
    customersUnsub,
    equipmentUnsub,
    nskUnsubAccess,
    nskUnsubRequests,
  ])
    if (fn) fn();
  lockUnsub =
    driversUnsub =
    shiftsUnsub =
    advancesUnsub =
    dosatuyRateUnsub =
    dosatuyUnsub1 =
    dosatuyUnsub2 =
    customersUnsub =
    equipmentUnsub =
    nskUnsubAccess =
    nskUnsubRequests =
      null;
  driversCache = [];
  shiftsCache = [];
  advancesCache = [];
  allShifts = [];
  allPayments = [];
  dosatuyRates = TripRates.initial;
  dosatuyTtnCache = [];
  dosatuyMaintCache = [];
  customersCache = [];
  equipmentCache = [];
  nskAccessCache = [];
  nskRequestsCache = [];
  pendingQueueCache = [];
  driversLoaded =
    shiftsLoaded =
    advancesLoaded =
    dosatuyTtnLoaded =
    dosatuyMaintLoaded =
    nskAccessLoaded =
    nskRequestsLoaded =
    queueReady =
      false;
  statuses = {};
  locks = {};
  lastSync = "";
  vaultMessage = "";
  viewFilters.query = "";
  viewFilters.balance = "";
  viewFilters.place = "";
  shiftFormOpen = advanceFormOpen = false;
  paymentPreset = null;
  shiftSelectedFiles = [];
  advanceSelectedFiles = [];
  clearTimeout(checkpointTimer);
  app.replaceChildren();
  document.querySelectorAll("body > .fixed,dialog[data-ledger]").forEach((e) => e.remove());
}
function leaveForm() {
  if (!formVisible()) return true;
  if (document.querySelector("#sf-save:disabled,#av-save:disabled")) return false;
  if (!confirm("Ввод ещё не сохранён. Выйти из формы и сбросить изменения?")) return false;
  shiftFormOpen = advanceFormOpen = false;
  shiftEditingId = null;
  paymentPreset = null;
  shiftSelectedFiles = [];
  advanceSelectedFiles = [];
  return true;
}
window.addEventListener("beforeunload", (e) => {
  if (formVisible()) {
    e.preventDefault();
    e.returnValue = "";
  }
});
window.addEventListener("offline", refreshLedger);
window.addEventListener("online", refreshLedger);
function goTab(tab) {
  if (!leaveForm()) return;
  currentTab = tab;
  render();
  window.scrollTo(0, 0);
}
const ledgerCollection = (kind) => (kind === "advance" ? "tabelAdvances" : "tabelShifts");
function checkPeriods(doc, ...dates) {
  for (const p of dates)
    if (doc.data()?.[periodId(p)]?.closed)
      throw new Error(periodTitle(p) + " закрыт. Сначала откройте месяц в разделе «Ещё».");
}
function actor() {
  return { by: currentProfileName, uid: currentUser.uid, at: new Date().toISOString() };
}
function equalField(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
async function updateEntry(kind, original, changes, action, reason) {
  if (!navigator.onLine) throw Error("Для изменения нужна связь.");
  const ref = db.collection(ledgerCollection(kind)).doc(original.id);
  const delta = Object.fromEntries(Object.entries(changes).filter(([k, v]) => !equalField(original[k], v)));
  if (!Object.keys(delta).length) return;
  const event = actor();
  await db.runTransaction(async (tx) => {
    const before = await tx.get(ref),
      lock = await tx.get(lockRef());
    if (!before.exists) throw Error("Запись не найдена. Обновите список.");
    const fresh = before.data();
    checkPeriods(lock, periodOf(kind, fresh), periodOf(kind, { ...fresh, ...delta }));
    // Даже правка комментария не должна откатить чужой расчёт.
    if (
      [...new Set([...Object.keys(original), ...Object.keys(fresh)])].some(
        (k) => k !== "id" && !equalField(fresh[k], original[k]),
      )
    )
      throw Error("Запись уже изменена. Закройте форму, проверьте новые данные и повторите.");
    const keys = Object.keys(delta);
    const previous = Object.fromEntries(keys.map((k) => [k, fresh[k] ?? null]));
    const audit = [...(fresh.audit || []), { ...event, action, reason, previous, changes: delta }];
    tx.update(ref, {
      ...delta,
      audit,
      editedByUid: event.uid,
      editedByName: event.by,
      editedAt: firebase.firestore.FieldValue.serverTimestamp(),
      ...(kind === "shift" ? { managerEdited: true } : {}),
    });
  });
}
async function toggleEntry(kind, item) {
  if (locked(periodOf(kind, item)))
    return alert("Месяц закрыт. Управление периодами находится в разделе «Ещё».");
  const action = item.voided ? "Восстановление" : "Отмена";
  const reason = prompt(
    action +
      " · " +
      item.driverName +
      " · " +
      fmtMoney(kind === "advance" ? item.amount : item.computedPay) +
      "\n" +
      item.date +
      " · " +
      periodTitle(periodOf(kind, item)) +
      "\nУкажите причину. История сохранится.",
  );
  if (!reason?.trim()) return;
  try {
    await updateEntry(kind, item, { voided: !item.voided }, action, reason.trim());
  } catch (e) {
    alert(e.message);
  }
}
function journalButton(kind, item) {
  const b = el("button", "journal-action", item.voided ? "Восстановить" : "Отменить");
  b.onclick = () => toggleEntry(kind, item);
  return b;
}
async function changePeriod() {
  await refreshPendingQueueCache();
  if (syncState().reason) return alert(syncState().reason);
  const p = chosenPeriod(),
    id = periodId(p),
    closed = locked(p),
    user = currentUser.uid;
  const reason = closed
    ? confirm("Открыть для исправлений · " + periodTitle(p) + "?")
      ? "ok"
      : null
    : prompt(
        "Закрыть после сверки · " +
          periodTitle(p) +
          "\nПроверьте отправку со всех телефонов. Введите «Закрыть» для подтверждения.",
      );
  if (!reason?.trim() || (!closed && fullKey(reason) !== "закрыть")) return;
  try {
    if (!closed) {
      await checkpoint(true);
      if (user !== currentUser?.uid || syncState().reason) throw Error("Проверьте синхронизацию и повторите.");
      if (periodId(chosenPeriod()) !== id) throw Error("Выбран другой месяц.");
      const rows = makePayroll().rows;
      if (rows.length) payrollExport(rows, false);
    }
    await db.runTransaction(async (tx) => {
      const ref = lockRef(),
        doc = await tx.get(ref);
      if (!!doc.data()?.[id]?.closed !== closed) throw Error("Статус уже изменился. Обновите страницу.");
      const log = doc.data()?.[id]?.log || [];
      tx.set(
        ref,
        { [id]: { closed: !closed, log: [...log, { closed: !closed, at: new Date().toISOString() }] } },
        { merge: true },
      );
    });
  } catch (e) {
    alert("Статус месяца не изменён. " + e.message);
  }
}
function renderJournal() {
  app.replaceChildren();
  const wrap = el("div", "stack");
  wrap.append(
    monthSwitcher(),
    el("h2", "screen-title", "История и корзина"),
    el(
      "p",
      "muted",
      "Отменённые записи не участвуют в расчётах. Новые изменения сохраняются вместе с записью.",
    ),
  );
  let count = 0;
  for (const [kind, list] of [
    ["advance", allPayments],
    ["shift", allShifts],
  ])
    for (const item of list) {
      if (periodId(periodOf(kind, item)) !== periodId(chosenPeriod())) continue;
      count++;
      const card = el("section", "panel journal");
      card.innerHTML = `<b>${escapeHtml(item.driverName)} · ${fmtMoney(kind === "shift" ? item.computedPay : item.amount)}</b>
      <p>${kind === "shift" ? "Смена" : "Выплата"} · ${escapeHtml(item.date)} · ${item.voided ? "Отменено" : "Учтено"}</p>`;
      if (item.voided) card.append(journalButton(kind, item));
      const log = el("details", "", "<summary>История записи</summary>");
      const original = el("p");
      original.textContent =
        "Создание · " +
        (item.createdByName || "без подписи") +
        (item.createdAt?.toDate ? " · " + item.createdAt.toDate().toLocaleString("ru-RU") : "");
      log.append(original);
      const labels = {
        computedPay: "Начислено",
        amount: "Сумма",
        rate: "Ставка",
        date: "Дата",
        hours: "Часы",
        driverName: "Водитель",
        note: "Заметка",
        equipmentName: "Техника",
        customerName: "Заказчик",
        payType: "Оплата",
        photoUrls: "Фото",
      };
      for (const ev of item.audit || []) {
        const changes = Object.keys(ev.previous)
          .filter((k) => labels[k])
          .map((k) => {
            const fmt = (x) => (Array.isArray(x) ? x.length : (x ?? "—"));
            return labels[k] + " · " + fmt(ev.previous[k]) + " → " + fmt(ev.changes[k]);
          });
        const line = el("p");
        line.textContent = [ev.action, ev.by, new Date(ev.at).toLocaleString("ru-RU"), ev.reason, ...changes]
          .filter(Boolean)
          .join(" · ");
        log.append(line);
      }
      card.append(log);
      wrap.append(card);
    }
  if (!count) wrap.append(el("p", "empty", "За этот месяц нет записей."));
  app.append(wrap);
}
