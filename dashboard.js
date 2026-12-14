const viewFilters = { query: "", place: "", balance: "", sort: "amount" };
function uiButton(title, click, cls = "action") {
  const b = el("button", cls);
  b.type = "button";
  b.textContent = title;
  b.onclick = click;
  return b;
}
function headerMonth(title) {
  const head = el("div", "screen-head");
  head.append(el("h1", "screen-title", title), monthSwitcher());
  return head;
}
function renderSummary(debt = false) {
  const model = makePayroll(),
    s = syncState();
  const rows = debt
    ? [...model.people.values()]
        .filter((d) => d.due > 0)
        .map((person) => ({
          person,
          due: person.due,
          remain: person.due,
          credit: person.credit,
          nsk: totalBy(person.history, "nsk"),
          dosatuy: totalBy(person.history, "dosatuy"),
        }))
    : model.rows;
  const wrap = el("div", "stack");
  const head = debt
    ? el("div", "screen-head", '<h1 class="screen-title">Долги</h1><span class="tag">Все месяцы</span>')
    : headerMonth("Итого");
  wrap.append(head);
  if (s.reason) wrap.append(el("p", "notice", escapeHtml(s.reason)));
  if (!debt && locked()) wrap.append(el("p", "notice", "Месяц закрыт. Управление периодами в разделе «Ещё»."));
  const owing = totalBy(rows, "due"),
    count = rows.filter((p) => p.due > 0).length;
  const check = rows.filter((p) => p.due > 0 && p.person.issue);
  const paid = totalBy(model.rows, "advanced"),
    earned = totalBy(model.rows, "earned");
  const main = el("section", "dash");
  const hero = el(
    "div",
    "hero",
    `
    <div class="hero-label">${debt ? "Долги за все месяцы" : "Осталось выплатить"}</div>
    <div class="hero-amount">${fmtMoney(owing)}</div>
    <div class="subline">${count ? "С долгом · " + count + " чел." : "Нет открытых долгов"}${check.length ? " · На проверке " + check.length : ""}</div>
    <div class="metrics">${
      debt
        ? `<div><span>Переплаты отдельно</span><b>${fmtMoney(totalBy(model.all, "credit"))}</b></div><div><span>Баланс</span><b>${fmtMoney(owing - totalBy(model.all, "credit"))}</b></div>`
        : `<div><span>Начислено</span><b>${fmtMoney(earned)}</b></div><div><span>Выплачено</span><b>${fmtMoney(paid)}</b></div>`
    }</div>`,
  );
  main.append(hero);
  if (!debt) {
    const extra = el("div", "side-metrics");
    const allDebt = uiButton("", () => goTab("debt"), "all-debt");
    allDebt.innerHTML = `<span>Долги за все месяцы</span><b>${fmtMoney(totalBy(model.all, "due"))}</b><i aria-hidden="true">↗</i>`;
    extra.append(
      allDebt,
      el(
        "div",
        "pair",
        `<div><span>Переплата</span><b>${fmtMoney(totalBy(rows, "credit"))}</b></div><div><span>Баланс месяца</span><b>${fmtMoney(earned - paid)}</b></div>`,
      ),
    );
    main.append(extra);
  }
  wrap.append(main);
  if (debt)
    wrap.append(
      el(
        "p",
        "muted",
        "Показаны все месяцы с долгом, в том числе без смен в текущем месяце. Переплаты не вычитаются автоматически.",
      ),
    );
  else {
    const bar = el("div", "actions");
    const add = uiButton("+ Записать выплату", () => {
      paymentPreset = null;
      advanceFormOpen = true;
      advanceSelectedFiles = [];
      currentTab = "advances";
      render();
      window.scrollTo(0, 0);
    });
    add.disabled = locked() || !driversLoaded;
    const xls = uiButton(
      s.reason ? "Черновик Excel" : "Реестр Excel",
      async () => {
        xls.disabled = true;
        try {
          await refreshPendingQueueCache();
          if (!xls.isConnected) return;
          const r = makePayroll().rows;
          const draft = !!syncState().reason;
          if (draft && !confirm("Данные ещё не подтверждены. Скачать черновик без платёжного листа?")) return;
          payrollExport(r, draft);
        } finally {
          xls.disabled = false;
        }
      },
      "action secondary",
    );
    xls.disabled = !rows.length;
    bar.append(add, xls);
    wrap.append(bar);
    const byPlace = el("details", "breakdown");
    byPlace.innerHTML = `<summary>Начисления по бригадам</summary><div class="pair"><div><span>Новосибирск</span><b>${fmtMoney(totalBy(rows, "nsk"))}</b></div><div><span>Досатуй</span><b>${fmtMoney(totalBy(rows, "dosatuy"))}</b></div></div>`;
    wrap.append(byPlace);
  }
  const panel = el("section", "panel roster");
  const controls = el(
    "div",
    "controls",
    `
    <div class="list-heading"><h2>Водители <span></span></h2>
    <select aria-label="Сортировка" id="pay-sort"><option value="amount">По сумме ↓</option><option value="name">По фамилии</option></select></div>
    <div class="search-group"><input type="search" id="pay-query" autocomplete="off" placeholder="Найти водителя" aria-label="Поиск водителя">
    <select id="pay-place" aria-label="Бригада"><option value="">Все бригады</option><option value="nsk">Новосибирск</option><option value="dosatuy">Досатуй</option></select></div>`,
  );
  const chips = el("div", "chips"),
    list = el("div", "roster-list");
  for (const [id, key] of [
    ["pay-query", "query"],
    ["pay-place", "place"],
    ["pay-sort", "sort"],
  ]) {
    const f = controls.querySelector("#" + id);
    f.value = viewFilters[key];
    f.oninput = () => {
      viewFilters[key] = f.value;
      paint();
    };
  }
  const filters = debt
    ? [
        ["", "Все"],
        ["review", "Проверить"],
      ]
    : [
        ["", "Все"],
        ["due", "Есть долг"],
        ["done", "Рассчитаны"],
        ["review", "Проверить"],
      ];
  for (const [key, title] of filters) {
    const b = uiButton(
      title,
      () => {
        viewFilters.balance = key;
        paint();
      },
      "chip",
    );
    b.dataset.key = key;
    chips.append(b);
  }
  controls.append(chips);
  panel.append(controls, list);
  wrap.append(panel);
  function paint() {
    const { query, place, sort } = viewFilters;
    const filter = filters.some(([v]) => v === viewFilters.balance) ? viewFilters.balance : "";
    for (const b of chips.children) b.setAttribute("aria-pressed", String(filter === b.dataset.key));
    const subset = rows.filter(
      (r) =>
        fullKey(r.person.name).includes(fullKey(query)) &&
        (!place || r[place]) &&
        (!filter ||
          (filter === "due" ? r.due > 0 : filter === "done" ? r.remain === 0 : r.person.issue && r.due > 0)),
    );
    subset.sort(
      (a, b) =>
        (sort === "amount" ? b.remain - a.remain : 0) || a.person.name.localeCompare(b.person.name, "ru"),
    );
    list.replaceChildren();
    controls.querySelector("h2 span").textContent = subset.length;
    if (!subset.length)
      list.append(
        el(
          "p",
          "empty",
          rows.length
            ? "По выбранным фильтрам никого нет."
            : s.reason
              ? "Ждём данные…"
              : debt
                ? "Все месяцы оплачены."
                : "За месяц пока нет записей.",
        ),
      );
    for (const r of subset) {
      const p = r.person,
        name = p.name || "Без имени";
      const row = uiButton("", () => openDriverSummary(p.key), "pay-row");
      row.setAttribute("aria-haspopup", "dialog");
      const amount =
        r.remain < 0 ? "Переплата " + fmtMoney(-r.remain) : r.remain ? fmtMoney(r.remain) : "Выплачено";
      const months = debt ? p.history.filter((m) => m.due > 0) : [];
      const initials = name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((a) => a[0])
        .join("")
        .toUpperCase();
      row.innerHTML = `<span class="avatar" data-tone="${name.charCodeAt(0) % 4}">${escapeHtml(initials)}</span>
        <span class="pay-line"><span class="who">${escapeHtml(name)}</span><b class="${r.remain < 0 ? "red" : r.remain ? "green" : "settled"}">${amount}</b></span>
        <span class="row-caption">${
          debt
            ? months.length === 1
              ? periodTitle(months[0])
              : "Первый долг · " + periodTitle(months.at(-1)) + " · " + months.length + " мес."
            : `<span>Начислено ${fmtMoney(r.earned)}</span><span>Выдано ${fmtMoney(r.advanced)}</span>`
        }</span>
        ${r.due > 0 && p.issue ? `<span class="flag">${escapeHtml(p.issue)}</span>` : ""}
        <span class="arrow" aria-hidden="true">›</span>`;
      list.append(row);
    }
  }
  const search = document.activeElement?.id === "pay-query";
  paint();
  app.replaceChildren(wrap);
  if (search) controls.querySelector("#pay-query").focus({ preventScroll: true });
  document.getElementById("driver-summary")?.refresh();
}
function renderMore() {
  const wrap = el("div", "stack");
  wrap.append(headerMonth("Ещё"));
  const menu = el("section", "panel menu");
  for (const [tab, title] of [
    ["drivers", "Водители и реквизиты"],
    ["equipment", "Техника"],
    ["dosatuy", "Досатуй"],
    ["journal", "История и корзина"],
  ]) {
    menu.append(uiButton(title, () => goTab(tab), "menu-row"));
  }
  wrap.append(menu);
  const status = syncState();
  const panel = el(
    "section",
    "panel stack",
    `<h2>${status.text}</h2><p class="muted">${escapeHtml(status.reason || "Последнее подтверждение · " + (lastSync || "сейчас"))}</p>`,
  );
  for (const q of pendingQueueCache) {
    const a = q.payload;
    panel.append(
      el(
        "div",
        "notice",
        escapeHtml(
          [a.driverName, a.date, fmtMoney(a.amount ?? a.computedPay), q.failure || "Ожидает отправки"].join(
            " · ",
          ),
        ),
      ),
    );
  }
  if (pendingQueueCache.length)
    panel.append(uiButton("Повторить отправку", () => flushOfflineQueue(true), "action secondary"));
  const close = uiButton(
    locked() ? "Открыть месяц для правок" : "Закрыть месяц и скачать реестр",
    changePeriod,
  );
  close.disabled = !!status.reason || (!locked() && !makePayroll().rows.length);
  panel.append(
    el(
      "p",
      "muted",
      locked()
        ? "Изменения в Табеле заблокированы."
        : "Перед закрытием проверьте записи на всех устройствах. Изменения в источнике «Досатуй» возможны и после закрытия.",
    ),
    close,
  );
  for (const ev of locks[periodId(chosenPeriod())]?.log || [])
    panel.append(
      el("p", "muted", (ev.closed ? "Закрыт" : "Открыт") + " · " + new Date(ev.at).toLocaleString("ru-RU")),
    );
  wrap.append(panel);
  const backups = el(
    "section",
    "panel stack",
    "<h2>Резервные копии</h2><p class='muted'>Зашифрованные снимки обновляются на этом устройстве после синхронизации. Хранятся по дням недели и перед закрытием месяца. Фото сохраняются ссылками. Очистка данных браузера удалит локальные копии.</p>",
  );
  const box = el("div", "stack");
  backups.append(box);
  showVault(box);
  const save = uiButton(
    "Сохранить копию на устройстве",
    async () => {
      try {
        await checkpoint();
        await showVault(box);
      } catch (e) {
        alert(e.message);
      }
    },
    "action secondary",
  );
  backups.append(
    save,
    uiButton("Скачать архив с паролем", () => portableVault(), "action secondary"),
  );
  wrap.append(
    backups,
    uiButton("Выйти из аккаунта", () => auth.signOut(), "action secondary"),
  );
  app.replaceChildren(wrap);
}
