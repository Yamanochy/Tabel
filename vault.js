// Автоматические копии уже загруженных данных. Без дополнительных чтений Firestore.
let checkpointTimer,
  vaultConnection,
  vaultMessage = "";
function vaultDb() {
  if (!vaultConnection)
    vaultConnection = new Promise((resolve, reject) => {
      const r = indexedDB.open("tabel-private-backups", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("snapshots");
      r.onerror = () => reject(r.error);
      r.onsuccess = () => resolve(r.result);
    });
  return vaultConnection;
}
async function vaultRead(key) {
  const db = await vaultDb();
  return new Promise((ok, fail) => {
    const r = db.transaction("snapshots").objectStore("snapshots").get(key);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}
async function vaultWrite(key, value, add = false) {
  const db = await vaultDb();
  return new Promise((ok, fail) => {
    const tx = db.transaction("snapshots", "readwrite");
    const store = tx.objectStore("snapshots");
    if (add) store.add(value, key);
    else store.put(value, key);
    tx.oncomplete = ok;
    tx.onabort = () => fail(tx.error);
  });
}
function scheduleCheckpoint() {
  clearTimeout(checkpointTimer);
  checkpointTimer = setTimeout(
    () =>
      checkpoint().catch(() => {
        vaultMessage = "Не удалось создать копию на устройстве. Сохраните архив вручную.";
      }),
    1300,
  );
}
async function checkpoint(force = false) {
  const uid = ledgerUser;
  if (!uid || syncState().reason) throw Error("Дождитесь синхронизации.");
  const name = "key:" + uid;
  let key = await vaultRead(name);
  if (!key) {
    key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    try {
      await vaultWrite(name, key, true);
    } catch {
      key = await vaultRead(name);
    }
  }
  if (uid !== ledgerUser || syncState().reason) throw Error("Обновите данные.");
  const createdAt = new Date().toISOString();
  const data = JSON.stringify({
    version: 1,
    createdAt,
    tabelShifts: allShifts,
    tabelAdvances: allPayments,
    tabelDrivers: driversCache,
    tabelEquipment: equipmentCache,
    tripRates: { version: 1, rates: dosatuyRates },
    ttnDocs: dosatuyTtnCache,
    maintenanceDocs: dosatuyMaintCache,
    periods: locks,
  });
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(data));
  // 7 суточных слотов плюс отдельный снимок перед закрытием периода.
  const slot = uid + ":" + (force ? "close" : new Date().getDay());
  await vaultWrite(slot, { iv, bytes, createdAt });
  const row = await vaultRead(slot);
  const decoded = await crypto.subtle.decrypt({ name: "AES-GCM", iv: row.iv }, key, row.bytes);
  if (new TextDecoder().decode(decoded) !== data) throw Error("Ошибка сверки.");
  vaultMessage = "Копия проверена · " + new Date(createdAt).toLocaleString("ru-RU");
}
async function showVault(box) {
  const uid = ledgerUser;
  try {
    const rows = await Promise.all([0, 1, 2, 3, 4, 5, 6, "close"].map((i) => vaultRead(uid + ":" + i)));
    if (uid !== ledgerUser) return;
    const list = rows.filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    box.replaceChildren(
      el("p", "muted", escapeHtml(vaultMessage || "Зашифрованных копий на устройстве · " + list.length)),
    );
    for (const row of list) {
      const b = el(
        "button",
        "action secondary",
        "Проверить · " + new Date(row.createdAt).toLocaleString("ru-RU"),
      );
      b.onclick = async () => {
        try {
          if (ledgerUser !== uid) return;
          const key = await vaultRead("key:" + uid);
          const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: row.iv }, key, row.bytes);
          const data = JSON.parse(new TextDecoder().decode(bytes));
          if (ledgerUser === uid)
            alert(
              "Копия открыта отдельно от базы. Смены — " +
                data.tabelShifts.length +
                ", выплаты — " +
                data.tabelAdvances.length +
                ".",
            );
        } catch {
          alert("Не удалось прочитать копию.");
        }
      };
      box.append(b);
    }
  } catch {
    box.textContent = "Хранилище недоступно.";
  }
}

async function archiveKey(password, salt) {
  const input = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 600000, hash: "SHA-256" },
    input,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
function portableVault() {
  const dialog = el("dialog", "panel stack");
  dialog.dataset.ledger = "vault";
  dialog.style.cssText = "margin:auto;width:min(420px,92vw);border-radius:18px";
  dialog.innerHTML = `<h2>Копия с паролем</h2>
    <p class="muted">Архив содержит данные и ссылки на фото. Сохраните пароль отдельно. Восстановить его нельзя.</p>
    <label>Пароль от 12 символов<input type="password" autocomplete="new-password" id="backup-password" class="w-full border rounded-lg p-2"></label>
    <label>Повторите пароль для скачивания<input type="password" autocomplete="new-password" id="backup-check" class="w-full border rounded-lg p-2"></label>
    <input type="file" accept=".tabel" hidden>
    <p role="status" class="muted"></p>`;
  const uid = ledgerUser;
  const status = dialog.querySelector("[role=status]"),
    input = dialog.querySelector("[type=file]");
  const getPassword = () => dialog.querySelector("#backup-password").value;
  async function run(task) {
    const password = getPassword();
    if (password.length < 12) {
      status.textContent = "Введите минимум 12 символов.";
      return;
    }
    for (const b of dialog.querySelectorAll("button")) b.disabled = true;
    status.textContent = "Проверка…";
    try {
      await task(password);
    } catch {
      status.textContent = "Не удалось открыть копию. Проверьте пароль, файл и синхронизацию.";
    } finally {
      for (const b of dialog.querySelectorAll("button")) b.disabled = false;
    }
  }
  const exportBtn = uiButton("Скачать текущую копию", () =>
    run(async (password) => {
      if (password !== dialog.querySelector("#backup-check").value) {
        status.textContent = "Пароли не совпадают.";
        return;
      }
      if (syncState().reason) {
        status.textContent = syncState().reason;
        return;
      }
      await checkpoint();
      const row = await vaultRead(uid + ":" + new Date().getDay());
      const raw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: row.iv },
        await vaultRead("key:" + uid),
        row.bytes,
      );
      const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12));
      const key = await archiveKey(password, salt);
      const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, raw);
      const file = new Blob(["TBL1", salt, iv, bytes], { type: "application/octet-stream" });
      if (uid !== ledgerUser || !dialog.open) return;
      const a = el("a");
      a.download = "Табель-" + todayISO() + ".tabel";
      a.href = URL.createObjectURL(file);
      dialog.append(a);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      status.textContent = "Архив подготовлен. Его можно проверить через кнопку ниже.";
    }),
  );
  input.onchange = () =>
    run(async (password) => {
      const file = input.files[0];
      if (!file) return;
      if (file.size > 50000000) throw Error();
      const arr = new Uint8Array(await file.arrayBuffer());
      input.value = "";
      if (new TextDecoder().decode(arr.slice(0, 4)) !== "TBL1") throw Error();
      const raw = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: arr.slice(20, 32) },
        await archiveKey(password, arr.slice(4, 20)),
        arr.slice(32),
      );
      const data = JSON.parse(new TextDecoder().decode(raw));
      status.textContent =
        "Копия от " +
        new Date(data.createdAt).toLocaleString("ru-RU") +
        ". Смены — " +
        data.tabelShifts.length +
        ", выплаты — " +
        data.tabelAdvances.length +
        ". Рабочие данные не изменены.";
    });
  dialog.append(
    exportBtn,
    uiButton("Проверить файл без записи в базу", () => input.click(), "action secondary"),
    uiButton("Закрыть", () => dialog.close(), "action secondary"),
  );
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
