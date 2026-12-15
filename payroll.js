// Общая модель реестра, «Итого», долгов и карточки. Только чтение.
const periodId = ({ year, month }) => year + "-" + String(month + 1).padStart(2, "0");
const chosenPeriod = () => ({ year: selectedYear, month: selectedMonth });
const periodTitle = (p) => MONTHS_RU[p.month] + " " + p.year;
const fullKey = (n) =>
  String(n || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const totalBy = (rows, field) => rows.reduce((n, r) => n + r[field], 0);
function makePayroll() {
  const people = new Map(),
    byName = new Map(),
    known = new Map();
  function remember(name) {
    const key = nameKey(name);
    if (!known.has(key)) known.set(key, new Set());
    if (fullKey(name).split(" ").length > 2) known.get(key).add(fullKey(name));
  }
  function add(key, name, profile, issue = "") {
    if (!people.has(key)) people.set(key, { key, name, profile, issue, months: new Map() });
    const person = people.get(key);
    if (!profile && !person.profile) person.name = bestName(person.name, name);
    return person;
  }
  driversCache.forEach((d) => {
    const k = nameKey(d.fullName);
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(d);
    remember(d.fullName);
    add("id:" + d.id, d.fullName, d);
  });
  shiftsCache.forEach((s) => remember(s.driverName));
  advancesCache.forEach((a) => remember(a.driverName));
  forEachDosatuyPay((name) => remember(name));
  function resolve(name, id) {
    if (id) return people.get("id:" + id) || add("id:" + id, name, null, "Карточка не найдена");
    const k = nameKey(name),
      profiles = byName.get(k) || [];
    const explicit = profiles.filter(
      (d) => d.active !== false && d.confirmedPayrollNames?.includes(fullKey(name)),
    );
    if (explicit.length === 1) return people.get("id:" + explicit[0].id);
    const clash = profiles.length > 1 || known.get(k)?.size > 1;
    if (profiles.length === 1 && !clash) return people.get("id:" + profiles[0].id);
    return add(
      "name:" + (clash ? fullKey(name) : k),
      name,
      null,
      clash ? "Уточните, чей это расчёт" : "Нет карточки водителя",
    );
  }
  function slot(person, p) {
    if (!Number.isInteger(p.year) || !Number.isInteger(p.month) || p.month < 0 || p.month > 11) return null;
    const key = periodId(p);
    if (!person.months.has(key))
      person.months.set(key, {
        ...p,
        id: key,
        person,
        nsk: 0,
        dosatuy: 0,
        advanced: 0,
        work: [],
        payments: [],
      });
    return person.months.get(key);
  }
  for (const s of shiftsCache) {
    const p = slot(resolve(s.driverName, s.driverId), datePeriod(s.date));
    if (!p) continue;
    const amount = Number(s.computedPay || 0);
    p.nsk += amount;
    const hours = s.payType === "hourly" ? s.hours + " ч × " + fmtMoney(s.rate) : "";
    p.work.push({
      date: s.date,
      amount,
      label: [s.equipmentName || "Смена", hours, shiftCustomerName(s)].filter(Boolean).join(" · "),
      note: s.note,
    });
  }
  forEachDosatuyPay((name, date, amount, kind, doc, ref) => {
    const p = slot(resolve(name,ref?.payrollId), datePeriod(date));
    if (!p) return;
    p.dosatuy += amount;
    p.work.push({ date, amount, label: (kind === "trip" ? "Рейс" : doc.type || "ТО / ремонт") + " · Досатуй" });
  });
  for (const a of advancesCache) {
    const p = slot(resolve(a.driverName, a.driverId), advancePeriod(a));
    if (!p) continue;
    p.advanced += Number(a.amount || 0);
    p.payments.push({
      date: a.date,
      amount: Number(a.amount || 0),
      note: a.note,
      label: a.paymentKind === "salary" ? "Расчёт" : "Аванс",
    });
  }
  const current = periodId(chosenPeriod()),
    rows = [],
    all = [];
  for (const person of people.values()) {
    const d = person.profile;
    if (d) {
      const peers = byName.get(nameKey(d.fullName));
      if (
        peers.filter((x) => x.active !== false).length > 1 ||
        ((peers.length > 1 || known.get(nameKey(d.fullName))?.size > 1) && !d.confirmedPayrollNames?.length)
      )
        person.issue = "Совпадают фамилия и имя";
      else if (d.active === false) person.issue = "Архивная карточка";
      else if (!String(d.bankName || "").trim() || !String(d.bankAccount || "").trim())
        person.issue = "Проверьте реквизиты";
    }
    for (const p of person.months.values()) {
      p.earned = p.nsk + p.dosatuy;
      p.remain = p.earned - p.advanced;
      p.due = Math.max(0, p.remain);
      p.credit = Math.max(0, -p.remain);
      p.selected = p.id === current;
      if (p.selected) rows.push(p);
      all.push(p);
    }
    const months = [...person.months.values()].sort((a, b) => b.id.localeCompare(a.id));
    person.history = months;
    person.due = totalBy(months, "due");
    person.credit = totalBy(months, "credit");
  }
  return { people, rows, all, resolve };
}
function payrollExport(rows, draft) {
  if (typeof XLSX === "undefined" || typeof xlBuildSheet !== "function")
    return alert("Модуль Excel не загружен. Проверьте подключение.");
  const sorted = rows.slice().sort((a, b) => a.person.name.localeCompare(b.person.name, "ru"));
  const ready = sorted.filter((r) => r.due && !r.person.issue && !draft);
  const review = sorted.filter((r) => r.due && (draft || r.person.issue));
  const title = periodTitle(chosenPeriod());
  const head = {
    subtitle: "Табель · Новосибирск и Досатуй",
    lines: [title + (draft ? " · ДАННЫЕ НЕ ПОДТВЕРЖДЕНЫ" : "")],
  };
  const money = {
    align: "right",
    numFmt: rows.some((p) => [p.nsk, p.earned, p.advanced, p.remain].some((n) => !Number.isInteger(n)))
      ? "#,##0.00"
      : "#,##0",
    width: 19,
  };
  const name = { title: "ФИО", width: 34, wrap: true };
  const wb = XLSX.utils.book_new();
  if (!draft) {
    xlAppendSheet(
      wb,
      xlBuildSheet({
        ...head,
        title: "РЕЕСТР НА ВЫПЛАТУ",
        lines: [
          title,
          review.length
            ? "Требуют проверки — " + review.length + ". Они исключены из перевода."
            : "Все получатели проверены по справочнику",
        ],
        columns: [
          { title: "№", width: 6 },
          name,
          { title: "Банк", width: 20, wrap: true },
          { title: "Счёт / карта", width: 29 },
          { title: "К переводу, ₽", ...money },
        ],
        rows: ready.map(({ person, due }, i) => [
          i + 1,
          person.name,
          person.profile.bankName,
          String(person.profile.bankAccount),
          due,
        ]),
        total: {
          label: "К ПЕРЕВОДУ · " + ready.length + " чел.",
          span: 4,
          values: { 4: totalBy(ready, "due") },
        },
      }),
      "Реестр на выплату",
    );
  }
  if (review.length) {
    xlAppendSheet(
      wb,
      xlBuildSheet({
        ...head,
        title: draft ? "ЧЕРНОВИК · НЕ ДЛЯ ПЕРЕВОДА" : "ПРОВЕРИТЬ ПЕРЕД ПЕРЕВОДОМ",
        columns: [name, { title: "Причина", width: 39, wrap: true }, { title: "Остаток, ₽", ...money }],
        rows: review.map((r) => [r.person.name, r.person.issue || "Ожидается синхронизация", r.due]),
        total: { label: "На проверке", span: 2, values: { 2: totalBy(review, "due") } },
      }),
      "Проверить",
    );
  }
  const fields = ["nsk", "dosatuy", "earned", "advanced", "due", "credit", "remain"];
  xlAppendSheet(
    wb,
    xlBuildSheet({
      ...head,
      title: draft ? "ЧЕРНОВИК · НЕ ДЛЯ ПЕРЕВОДА" : "ДЕТАЛИЗАЦИЯ РАСЧЁТОВ",
      columns: [
        name,
        ...["Новосибирск", "Досатуй", "Начислено", "Выдано", "Долг", "Переплата", "Баланс"].map((t) => ({
          title: t + ", ₽",
          ...money,
        })),
      ],
      rows: sorted.map((r) => [r.person.name, ...fields.map((k) => r[k])]),
      total: {
        label: "ИТОГО",
        span: 1,
        values: Object.fromEntries(fields.map((k, i) => [i + 1, totalBy(sorted, k)])),
      },
    }),
    "Детализация",
    { landscape: true },
  );
  xlSaveFile(wb, (draft ? "Черновик_" : "Табель_") + periodId(chosenPeriod()) + ".xlsx");
}
