// ============================================================
// ОФЛАЙН-ОЧЕРЕДЬ — если при сохранении смены нет интернета, запись
// (вместе с уже сжатыми фото) кладётся в IndexedDB на телефоне и сама
// отправляется, как только сеть появится снова.
// ============================================================

const OFFLINE_DB_NAME = "tabel-offline-queue";
const OFFLINE_STORE = "pending";

const localStores = new Map();
function openOfflineDB(legacy = false) {
  const storeName = legacy ? OFFLINE_DB_NAME : OFFLINE_DB_NAME + "-v2";
  if (localStores.has(storeName)) return Promise.resolve(localStores.get(storeName));
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(storeName, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(OFFLINE_STORE)) {
        req.result.createObjectStore(OFFLINE_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => {
      const handle = req.result;
      handle.onversionchange = () => {
        handle.close();
        localStores.delete(storeName);
      };
      localStores.set(storeName, handle);
      resolve(handle);
    };
    req.onerror = () => reject(req.error);
  });
}

async function queueAdd(kind, payload, photoBlobs) {
  const idb = await openOfflineDB();
  const item = {
    id: "t_" + crypto.randomUUID(),
    version: 2,
    kind,
    payload,
    photoBlobs,
    queuedAt: Date.now(),
  };
  await new Promise((resolve, reject) => {
    const tx = idb.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).put(item);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  return item;
}

async function readLocalQueue(legacy) {
  const idb = await openOfflineDB(legacy);
  return new Promise((resolve, reject) => {
    const req = idb.transaction(OFFLINE_STORE, "readonly").objectStore(OFFLINE_STORE).getAll();
    req.onsuccess = () => resolve((req.result || []).map((item) => ({ ...item, legacy })));
    req.onerror = () => reject(req.error);
  });
}
async function queueGetAll() {
  try {
    const [fresh, legacy] = await Promise.all([readLocalQueue(false), readLocalQueue(true)]);
    queueReadFailed = false;
    return [...legacy, ...fresh].sort((a, b) => a.queuedAt - b.queuedAt);
  } catch (e) {
    queueReadFailed = true;
    return pendingQueueCache;
  }
}

async function queueDelete(id, legacy) {
  const idb = await openOfflineDB(legacy);
  await new Promise((resolve, reject) => {
    const tx = idb.transaction(OFFLINE_STORE, "readwrite");
    tx.objectStore(OFFLINE_STORE).delete(id);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

let otherQueueCount = 0,
  pendingQueueCache = [],
  queueReadFailed = false,
  queueReady = false,
  offlineFlushInProgress = false;
async function refreshPendingQueueCache() {
  const uid = ledgerUser;
  const list = await queueGetAll();
  if (!uid || ledgerUser !== uid) return;
  otherQueueCount = list.filter((q) => q.payload.createdByUid && q.payload.createdByUid !== uid).length;
  pendingQueueCache = list.filter((q) => q.payload.createdByUid === uid || !q.payload.createdByUid);
  queueReady = true;
}
function looksLikeNetworkError(e) {
  return (
    !navigator.onLine ||
    /network|fetch|offline|unavailable|deadline-exceeded|aborted|internet/i.test([e.message, e.code].join(" "))
  );
}
async function rememberProgress(item) {
  const store = await openOfflineDB(item.legacy);
  await new Promise((ok, fail) => {
    const tx = store.transaction(OFFLINE_STORE, "readwrite"),
      pending = tx.objectStore(OFFLINE_STORE);
    const req = pending.get(item.id);
    req.onsuccess = () => {
      if (req.result) pending.put(item);
    };
    tx.oncomplete = ok;
    tx.onerror = () => fail(tx.error);
  });
}
async function sendPending(item) {
  const user = ledgerUser;
  if (!user || (item.payload.createdByUid && item.payload.createdByUid !== user)) return;
  const target = db.collection(ledgerCollection(item.kind)).doc(item.id);
  if (!item.uploaded) item.uploaded = [];
  for (const blob of item.photoBlobs.slice(item.uploaded.length)) {
    item.uploaded.push(await uploadToCloudinary(blob));
    await rememberProgress(item);
  }
  // Один ключ для всех повторов, в том числе после аварии между commit и queueDelete.
  await db.runTransaction(async (tx) => {
    if (ledgerUser !== user) throw Error("Сменился пользователь.");
    const cur = await tx.get(target);
    if (cur.exists) {
      if (cur.data().operationId !== item.id) throw Error("Конфликт номера. Сверьте запись.");
      return;
    }
    checkPeriods(await tx.get(lockRef()), periodOf(item.kind, item.payload));
    const field = item.kind === "advance" ? "receiptUrls" : "photoUrls";
    tx.set(target, {
      ...item.payload,
      operationId: item.id,
      [field]: item.uploaded,
      createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    });
  });
  await queueDelete(item.id, item.legacy);
}
async function flushOfflineQueue(manual = false) {
  if (!ledgerUser || !navigator.onLine || offlineFlushInProgress) return;
  offlineFlushInProgress = true;
  try {
    await refreshPendingQueueCache();
    if (queueReadFailed) return;
    for (const item of pendingQueueCache) {
      if (!navigator.onLine || !ledgerUser) break;
      if (item.failure && !manual) continue;
      try {
        if (!item.version) {
          // Раньше идентификатор очереди не сохранялся в Firestore.
          // После сбоя такая запись могла уже дойти. Не отправляем вслепую.
          const matches = (item.kind === "advance" ? allPayments : allShifts).some(
            (r) =>
              r.date === item.payload.date &&
              fullKey(r.driverName) === fullKey(item.payload.driverName) &&
              Number(r.amount ?? r.computedPay) === Number(item.payload.amount ?? item.payload.computedPay),
          );
          if (
            !manual ||
            syncStateForLegacy() ||
            (matches &&
              !confirm(
                "Найдена похожая запись за " +
                  item.payload.date +
                  ". Подтверждаете, что это отдельная операция?",
              ))
          )
            throw Error("Старая очередь. Сверьте дату и сумму и повторите отправку вручную.");
          item.version = 2;
          await rememberProgress(item);
        }
        await sendPending(item);
      } catch (e) {
        if (!looksLikeNetworkError(e)) {
          item.failure = e.message || "Сервер отклонил запись";
          await rememberProgress(item);
        }
      }
    }
  } catch (e) {
    queueReadFailed = true;
  } finally {
    offlineFlushInProgress = false;
    const before = pendingQueueCache.length;
    await refreshPendingQueueCache();
    if (before || manual || pendingQueueCache.length !== before) {
      refreshLedger();
      if (ledgerUser && !formVisible() && ["shifts", "advances"].includes(currentTab)) render();
    }
  }
}
function syncStateForLegacy() {
  return Object.keys(sourceNames).some((k) => statuses[k] !== "ready");
}
async function saveNewEntry(kind, payload, photos) {
  if (!ledgerUser || payload.createdByUid !== ledgerUser) throw Error("Откройте приложение заново.");
  if (locked(periodOf(kind, payload))) throw Error("Месяц закрыт.");
  await queueAdd(kind, payload, photos);
  await refreshPendingQueueCache();
  updateStatus();
  if (navigator.onLine) flushOfflineQueue();
}
window.addEventListener("online", () => flushOfflineQueue());
setInterval(() => {
  if (ledgerUser && navigator.onLine) flushOfflineQueue();
}, 25000);
