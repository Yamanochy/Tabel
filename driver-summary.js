function driverPayrollMonth(p) {
  const balance =
    p.remain < 0 ? "Переплата " + fmtMoney(-p.remain) : p.remain > 0 ? fmtMoney(p.remain) : "Выплачено";
  const color = p.remain < 0 ? "text-brick" : p.remain > 0 ? "text-emerald-700" : "text-slate-500";
  const detail = el("details", "group");
  detail.dataset.period = p.id;
  detail.innerHTML = `
    <summary class="list-none cursor-pointer px-4 py-3 hover:bg-slate-50">
      <span class="flex items-center gap-2">
        <span class="flex flex-wrap flex-1 items-center justify-between gap-x-2 gap-y-1 text-sm font-semibold text-diesel">
          <span>${MONTHS_RU[p.month]} ${p.year}</span>
          <span class="${color} ${p.remain > 0 ? "font-num" : "text-xs"}">${balance}</span>
        </span>
        <svg aria-hidden="true" class="shrink-0 text-slate-500 group-open:rotate-180" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>
      </span>
      <span class="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
        <span>Начислено ${fmtMoney(p.earned)}</span><span>Выдано ${fmtMoney(p.advanced)}</span>
      </span>
    </summary>`;

  // Подробные строки нужны только для раскрытых месяцев.
  detail.querySelector("summary").setAttribute("title", "Показать выплаты и смены");
  function showEntries() {
    if (!detail.open || detail.children.length > 1) return;
    const box = el("div", "bg-slate-50 px-4 pt-1 pb-2 text-xs text-slate-700");
    const amountRow = (label, amount) => `
      <div class="flex items-start justify-between gap-3 py-1.5">
        <div class="min-w-0 break-words">${label}</div>
        <span class="font-num font-semibold shrink-0">${fmtMoney(amount)}</span>
      </div>`;
    const entry = (item) => {
      const date = item.date ? fmtRU(new Date(item.date + "T00:00:00")) : "Дата не указана";
      const text = [date, item.label, item.note].filter(Boolean).join(" · ");
      return amountRow(escapeHtml(text), item.amount);
    };
    const section = (title, items) =>
      items.length
        ? `
      <div class="border-t border-slate-200 mt-1 pt-2 font-semibold text-diesel">${title} · ${items.length}</div>
      ${items.map(entry).join("")}`
        : "";
    box.innerHTML =
      amountRow("Новосибирск", p.nsk) +
      amountRow("Досатуй", p.dosatuy) +
      section("Выплаты", p.payments) +
      section("Смены и работы", p.work);
    if (p.due > 0 && !locked(p) && !p.person.issue.startsWith("Уточните")) {
      box.append(
        uiButton("Записать выплату · " + fmtMoney(p.due), () => startPayment(p.person, p), "action full"),
      );
    }
    detail.appendChild(box);
  }
  detail.ontoggle = showEntries;
  detail.open = p.expanded;
  if (detail.open) showEntries();
  return detail;
}

function driverTransferInfo(info) {
  const { profile, source, bank, account, multipleActive } = info;
  const card = el("section", "bg-white rounded-xl border border-slate-200 px-4 py-3 text-sm space-y-2");
  card.appendChild(el("h3", "font-semibold text-diesel", "Реквизиты для перевода"));
  const warn = (text) => card.appendChild(el("p", "text-xs text-amber-900 bg-amber-50 rounded-lg p-2", text));
  if (multipleActive) {
    warn("Совпадают фамилия и имя. Проверьте карточки во вкладке «Водители». Реквизиты исключены из реестра.");
    return card;
  }
  if (!driversLoaded || !profile) {
    card.appendChild(
      el(
        "p",
        "text-slate-500 text-xs",
        driversLoaded
          ? "В списке «Водители» нет карточки с такими фамилией и именем. Реквизиты не указаны."
          : "Реквизиты ещё не загружены.",
      ),
    );
    return card;
  }
  if (source.active === false && (bank || account)) {
    warn("Карточка в архиве. Реквизиты исключены из реестра.");
    return card;
  }

  function field(label, value) {
    const row = el("div", "flex items-center gap-2 border-t border-slate-100 pt-2");
    const text = el("div", "flex-1 min-w-0", `<div class="text-xs text-slate-500 mb-0.5">${label}</div>`);
    const number = el(
      "div",
      "font-num font-semibold text-diesel break-all select-all",
      escapeHtml(value || "Не указан"),
    );
    text.appendChild(number);
    row.appendChild(text);
    if (value) {
      const copy = el(
        "button",
        "w-11 h-11 shrink-0 grid place-items-center rounded-lg bg-slate-100 text-diesel hover:bg-slate-200",
        `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v10a1 1 0 0 0 1 1h1"/></svg>`,
      );
      copy.type = "button";
      copy.title = "Скопировать " + label.toLowerCase();
      copy.setAttribute("aria-label", copy.title);
      const status = el("div", "text-xs text-emerald-700");
      status.setAttribute("role", "status");
      text.appendChild(status);
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(String(value));
          status.textContent = "Скопировано";
        } catch {
          window.getSelection().selectAllChildren(number);
          status.textContent = "Номер выделен. Скопируй его вручную.";
        }
        setTimeout(() => {
          status.textContent = "";
        }, 2500);
      };
      row.appendChild(copy);
    }
    card.appendChild(row);
  }
  card.appendChild(
    el(
      "div",
      "flex justify-between gap-3",
      `<span class="text-slate-500">Банк</span><span class="font-semibold text-right break-words min-w-0">${escapeHtml(bank || "Не указан")}</span>`,
    ),
  );
  field("Номер счёта / карты", account);
  field("Контактный телефон", profile.phone);
  return card;
}

function openDriverSummary(key) {
  const dialog = el(
    "dialog",
    "m-auto p-0 w-[calc(100%-1rem)] max-w-md rounded-2xl shadow-2xl bg-slate-100 text-slate-800 backdrop:bg-diesel/60",
  );
  dialog.id = "driver-summary";
  dialog.setAttribute("aria-labelledby", "driver-summary-name");
  dialog.innerHTML = `
    <div class="flex flex-col max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh]">
      <div class="shrink-0 flex items-center bg-white border-b border-slate-200 pl-4 pr-2 py-2 gap-2">
        <div class="min-w-0 flex-1">
          <div class="text-xs text-slate-500">Карточка водителя</div>
          <h2 id="driver-summary-name" class="text-base font-bold text-diesel break-words"></h2>
        </div>
        <button type="button" aria-label="Закрыть" class="shrink-0 w-11 h-11 grid place-items-center rounded-full text-slate-600 hover:bg-slate-100">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
      <div class="overflow-y-auto overscroll-contain p-3 space-y-3"></div>
    </div>`;
  const body = dialog.firstElementChild.lastElementChild;
  dialog.querySelector("button").onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };

  // Подписки могут обновить сводку, пока открыта карточка.
  dialog.refresh = () => {
    const scroll = body.scrollTop;
    const expanded = new Set(Array.from(body.querySelectorAll("details[open]"), (d) => d.dataset.period));
    const person = makePayroll().people.get(key);
    if (!person) {
      dialog.close();
      return;
    }
    const profile = person.profile;
    const name = person.name;
    const info = {
      source: profile,
      profile,
      bank: profile?.bankName,
      account: profile?.bankAccount,
      multipleActive: person.issue.includes("Совпадают") || person.issue.startsWith("Уточните"),
    };
    dialog.querySelector("h2").textContent = name;
    const history = person.history.slice().sort((a, b) => Number(b.selected) - Number(a.selected));
    for (const p of history) {
      for (const list of [p.work, p.payments])
        list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    }
    const earned = history.reduce((sum, p) => sum + p.earned, 0);
    const paid = history.reduce((sum, p) => sum + p.advanced, 0);
    const remain = person.due,
      overpaid = person.credit;
    const caption = "Осталось выплатить";
    body.replaceChildren();
    if (syncState().reason) body.append(el("p", "notice", escapeHtml(syncState().reason)));
    body.appendChild(
      el(
        "section",
        "bg-diesel text-white rounded-xl px-4 py-3",
        `
      <div class="text-xs text-slate-200">${caption} за все месяцы</div>
      <div class="text-2xl font-bold font-num break-words">${fmtMoney(Math.abs(remain))}</div>
      ${overpaid ? `<div class="text-xs text-slate-200">Переплата отдельно · ${fmtMoney(overpaid)}</div>` : ""}
      <div class="mt-2 pt-2 border-t border-white/20 flex flex-wrap gap-x-6 gap-y-1 text-sm font-semibold">
        <div><div class="text-xs text-slate-300 font-normal">Начислено</div>${fmtMoney(earned)}</div>
        <div><div class="text-xs text-slate-300 font-normal">Выдано</div>${fmtMoney(paid)}</div>
      </div>`,
      ),
    );
    body.appendChild(driverTransferInfo(info));
    if (
      person.issue.startsWith("Уточните") ||
      person.profile?.confirmedPayrollNames?.length ||
      (person.issue.includes("Совпадают") && person.profile?.active !== false)
    ) {
      body.append(confirmIdentity(person, dialog));
    }
    const pay =
      currentTab === "summary"
        ? history.find((p) => p.selected && p.due > 0 && !locked(p))
        : history
            .slice()
            .reverse()
            .find((p) => p.due > 0 && !locked(p));
    if (pay && !person.issue.startsWith("Уточните")) {
      body.append(
        uiButton("Записать выплату · " + periodTitle(pay), () => startPayment(person, pay), "action full"),
      );
    }
    const months = el("section", "bg-white rounded-xl border border-slate-200 divide-y divide-slate-100");
    months.appendChild(el("h3", "px-4 py-3 font-semibold text-sm text-diesel", "Остаток по месяцам"));
    history.forEach((p) => {
      months.appendChild(driverPayrollMonth({ ...p, expanded: expanded.has(String(p.id)) }));
    });
    if (!history.length)
      months.appendChild(el("p", "p-4 text-xs text-slate-500", "По водителю больше нет записей."));
    body.appendChild(months);
    if (profile) {
      const rates = [];
      if (profile.hourlyRate) rates.push(fmtMoney(profile.hourlyRate) + "/ч");
      if (profile.shiftRate) rates.push(fmtMoney(profile.shiftRate) + "/смена");
      body.appendChild(
        el(
          "section",
          "bg-white border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-600 space-y-1",
          `
        <h3 class="text-sm text-diesel font-semibold">Данные водителя</h3>
        <div>Ставки в карточке · ${rates.join(" · ") || "Не указаны"}</div>
        <div class="break-words">Удостоверение · ${escapeHtml(profile.licenseNumber || "Не указано")}</div>`,
        ),
      );
    }
    body.scrollTop = scroll;
  };
  dialog.refresh();
  document.getElementById("app-shell").appendChild(dialog);
  dialog.showModal();
  window.addEventListener("offline", dialog.refresh);
  window.addEventListener("online", dialog.refresh);
  dialog.onclose = () => {
    window.removeEventListener("offline", dialog.refresh);
    window.removeEventListener("online", dialog.refresh);
    dialog.remove();
  };
}

// Подтверждение точного написания, только для записей без driverId.
// Никаких массовых изменений уже внесённых смен или выплат.
function confirmIdentity(person, dialog) {
  const box = el("section", "panel stack");
  const candidates = driversCache.filter(
    (d) => d.active !== false && nameKey(d.fullName) === nameKey(person.name),
  );
  if (candidates.length !== 1) {
    box.append(
      el(
        "div",
        "muted",
        "Проверьте архив и действующие карточки. Для привязки оставьте одну подходящую действующую карточку.",
      ),
      uiButton(
        "Перейти к водителям",
        () => {
          dialog.close();
          goTab("drivers");
        },
        "action secondary",
      ),
    );
    return box;
  }
  const d = candidates[0],
    names = d.confirmedPayrollNames || [];
  const actions = names.length && person.profile ? names : [fullKey(person.name)];
  for (const name of actions) {
    const remove = names.includes(name);
    const button = uiButton(
      remove ? "Отменить привязку · " + name : "Подтвердить · " + d.fullName,
      async () => {
        if (syncState().reason) return alert(syncState().reason);
        const affects = makePayroll().all.some((p) => locked(p) && nameKey(p.person.name) === nameKey(name));
        if (affects) return alert("Есть закрытый месяц с этим именем. Сначала сверьте его в разделе «Ещё».");
        if (
          !confirm(
            (remove ? "Отменить сопоставление" : "Подтвердить совпадение") +
              " «" +
              name +
              "» и «" +
              d.fullName +
              "» для всех месяцев? Изменится группировка истории без идентификатора. Исходные записи сохранятся.",
          )
        )
          return;
        button.disabled = true;
        try {
          const ref = db.collection("tabelDrivers").doc(d.id);
          await db.runTransaction(async (tx) => {
            const current = (await tx.get(ref)).data();
            if (
              !current ||
              current.active === false ||
              current.fullName !== d.fullName ||
              !equalField(current.confirmedPayrollNames || [], names)
            )
              throw Error("Карточка изменилась. Обновите данные.");
            tx.update(ref, {
              confirmedPayrollNames: remove ? names.filter((n) => n !== name) : [...names, name],
              payrollNameLog: [...(current.payrollNameLog || []), { ...actor(), name, remove }],
            });
          });
          dialog.close();
        } catch (e) {
          alert(e.message);
          button.disabled = false;
        }
      },
      "action secondary",
    );
    box.append(button);
  }
  return box;
}
