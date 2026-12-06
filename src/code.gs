const CONFIG = Object.freeze({
  DAY_SHEET: "day-to-day",
  DASHBOARD_SHEET: "Dashboard",
  CLOSING_SHEET: "Monthly Closing",
  TIME_ZONE: "America/Bogota",
  CATEGORIES: [
    "🏠 Hogar",
    "🧴 Personales",
    "💳 Suscripciones",
    "🍽️ Comida",
    "🎉 Esparcimiento",
    "💰 Ahorros",
    "🧾 Salud y pensión",
    "🐱 Ashi",
  ],
  PAYMENTS: [
    "CC",
    "DC",
    "Bre-b",
    "Nequi",
    "Daviplata",
    "ACH",
    "PSE",
    "ATM",
    "N/A",
  ],
  BANKS: [
    "Davibank",
    "Lulo Bank",
    "Davivienda",
    "Nubank",
    "Bancolombia",
    "Rappicard",
    "Global66",
    "Nequi",
    "Daviplata",
    "ARQ",
    "N/A",
  ],
});
const DEFAULT_APP_ENV = "production";

function doGet() {
  const template = HtmlService.createTemplateFromFile("index");
  const appEnv = PropertiesService.getScriptProperties().getProperty("APP_ENV");
  const isStaging = DEFAULT_APP_ENV === "staging" || appEnv === "staging";
  const appTitle = isStaging ? "Monetra — Staging" : "Mis Gastos";
  template.appTitle = appTitle;
  template.environmentLabel = isStaging ? "STAGING · Hoja de pruebas" : "";
  template.sheetUrl =
    "https://docs.google.com/spreadsheets/d/" +
    encodeURIComponent(property_("SPREADSHEET_ID")) +
    "/edit";
  return template
    .evaluate()
    .setTitle(appTitle)
    .addMetaTag("viewport", "width=device-width, initial-scale=1");
}
function include_(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}
function property_(name) {
  const value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value || !value.trim())
    throw new Error(
      "Falta configurar " + name + " en las propiedades del proyecto.",
    );
  return value.trim();
}
function book_() {
  return SpreadsheetApp.openById(property_("SPREADSHEET_ID"));
}
function ledgerDate_(v) {
  return typeof v === "number" && Number.isFinite(v)
    ? new Date((v - 25569) * 86400000 + 5 * 3600000)
    : v;
}
function monthKey_(v) {
  v = ledgerDate_(v);
  if (v instanceof Date && !isNaN(v.getTime()))
    return Utilities.formatDate(v, CONFIG.TIME_ZONE, "yyyy-MM");
  const m = String(v || "")
    .trim()
    .match(/^(\d{4})-(0?[1-9]|1[0-2])$/);
  return m ? m[1] + "-" + m[2].padStart(2, "0") : "";
}
function monthLabel_(m) {
  const names = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
  ];
  return names[Number(m.slice(5)) - 1] + " de " + m.slice(0, 4);
}
function nextMonthKey_(m) {
  const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 1));
  return Utilities.formatDate(d, "UTC", "yyyy-MM");
}
function readRows_(sheet, start, width) {
  const count = sheet.getLastRow() - start + 1;
  return count > 0 ? sheet.getRange(start, 1, count, width).getValues() : [];
}
function closingRows_(ss) {
  return readRows_(ss.getSheetByName(CONFIG.CLOSING_SHEET), 2, 8);
}
function data_(requested) {
  const ss = book_(),
    current = monthKey_(new Date()),
    month = monthKey_(requested || current);
  if (!month) throw new Error("Selecciona un mes válido.");
  const rows = readRows_(ss.getSheetByName(CONFIG.DAY_SHEET), 9, 7),
    closing = closingRows_(ss);
  const closed = closing.filter((r) => monthKey_(r[0]) === month);
  const months = new Set([current, month]);
  const movements = [];
  rows.forEach((r, index) => {
    r[0] = ledgerDate_(r[0]);
    const key = monthKey_(r[0]) || monthKey_(r[4]);
    if (!key) return;
    months.add(key);
    if (key !== month) return;
    const amount = Number(r[2]);
    if (!Number.isFinite(amount))
      throw new Error("Valor no numérico en la fila " + (index + 9));
    movements.push({
      id: index + 9,
      concept: String(r[1] || ""),
      amount,
      category: String(r[3] || "").trim(),
      payment: String(r[5] || ""),
      bank: String(r[6] || ""),
      timestamp: r[0] instanceof Date ? r[0].getTime() : 0,
      date:
        r[0] instanceof Date
          ? Utilities.formatDate(r[0], CONFIG.TIME_ZONE, "dd/MM/yyyy HH:mm")
          : String(r[0]),
    });
  });
  closing.forEach((r) => {
    const m = monthKey_(r[0]);
    if (m) months.add(m);
  });
  const base = Object.fromEntries(
    ss
      .getSheetByName(CONFIG.DASHBOARD_SHEET)
      .getRange("A3:B10")
      .getValues()
      .map((r) => [String(r[0]).trim(), Number(r[1])]),
  );
  if (
    closed.length &&
    (closed.length !== 8 || new Set(closed.map((r) => r[1])).size !== 8)
  )
    throw new Error(
      "El cierre de este mes está incompleto o duplicado. Revisa Monthly Closing.",
    );
  const pockets = CONFIG.CATEGORIES.map((category) => {
    const snapshot = closed.find((r) => String(r[1]).trim() === category);
    if (closed.length && !snapshot)
      throw new Error("Falta un bolsillo en el cierre.");
    const budget = snapshot ? Number(snapshot[2]) : base[category];
    if (!Number.isFinite(budget))
      throw new Error("Falta el presupuesto de " + category);
    const spent = snapshot
      ? Number(snapshot[3])
      : movements
          .filter((m) => m.category === category)
          .reduce((n, m) => n + m.amount, 0);
    const balance = snapshot ? Number(snapshot[4]) : budget - spent;
    return {
      category,
      budget,
      spent,
      balance,
      transferred: snapshot ? Number(snapshot[5]) : Math.max(0, balance),
    };
  });
  const unknown = movements.filter(
    (m) => !CONFIG.CATEGORIES.includes(m.category),
  );
  if (unknown.length)
    throw new Error(
      "Hay movimientos con un bolsillo no reconocido. Revisa la fila " +
        unknown[0].id +
        ".",
    );
  return {
    month,
    monthLabel: monthLabel_(month),
    currentMonth: current,
    months: [...months].sort().reverse(),
    closed: closed.length > 0,
    closedAt:
      closed[0] && closed[0][7] instanceof Date
        ? Utilities.formatDate(
            closed[0][7],
            CONFIG.TIME_ZONE,
            "dd/MM/yyyy HH:mm",
          )
        : "",
    budgetSource: closed.length ? "closing" : "current",
    pockets,
    movements: movements.sort(
      (a, b) => b.timestamp - a.timestamp || b.id - a.id,
    ),
    categories: CONFIG.CATEGORIES,
    payments: CONFIG.PAYMENTS,
    banks: CONFIG.BANKS,
  };
}
function getDashboardData(month) {
  return data_(month);
}
function registrarGastoV2(concept, amount, category, payment, bank, requestId) {
  if (!CONFIG.PAYMENTS.includes(payment) || !CONFIG.BANKS.includes(bank))
    throw new Error("Selecciona medio de pago y banco.");
  if (!/^[A-Za-z0-9_-]{16,100}$/.test(String(requestId || "")))
    throw new Error("Identificador de registro inválido. Recarga la página.");
  return saveExpense_(concept, amount, category, payment, bank, requestId);
}
// Punto de entrada compatible con los botones de Google Sheets.
function registrarGasto(concept, amount, category) {
  return saveExpense_(concept, amount, category, "", "", "");
}
function saveExpense_(concept, amount, category, payment, bank, requestId) {
  concept = String(concept || "").trim();
  amount = Number(amount);
  category = String(category || "").trim();
  if (!concept || concept.length > 200)
    throw new Error("Escribe un concepto de hasta 200 caracteres.");
  if (!Number.isSafeInteger(amount) || amount <= 0)
    throw new Error("Ingresa pesos enteros mayores que cero.");
  if (!CONFIG.CATEGORIES.includes(category))
    throw new Error("Selecciona un bolsillo válido.");
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const ss = book_(),
      sheet = ss.getSheetByName(CONFIG.DAY_SHEET),
      now = new Date(),
      month = monthKey_(now);
    const props = PropertiesService.getScriptProperties(),
      key = "expense:" + requestId;
    const previous =
      requestId && props.getProperty(key)
        ? JSON.parse(props.getProperty(key))
        : null;
    if (previous && previous.ok) return previous;
    if (closingRows_(ss).some((r) => monthKey_(r[0]) === month))
      throw new Error(
        "El mes actual está cerrado. No se registró el movimiento.",
      );
    const signature = JSON.stringify([
      concept,
      amount,
      category,
      payment,
      bank,
    ]);
    if (previous && previous.signature !== signature)
      throw new Error(
        "El identificador pertenece a otro envío. Recarga la página.",
      );
    const row = previous ? previous.row : Math.max(9, sheet.getLastRow() + 1);
    const timestamp = previous ? new Date(previous.timestamp) : now;
    if (row > sheet.getMaxRows())
      sheet.insertRowsAfter(sheet.getMaxRows(), 100);
    // La tabla tipada administra sus formatos; copiar/formatear celdas aquí falla.
    const safeConcept = /^[=+@-]/.test(concept) ? "'" + concept : concept;
    if (previous) {
      const existing = sheet.getRange(row, 1, 1, 7).getValues()[0];
      if (
        existing.some((v) => v !== "" && v !== null) &&
        !(
          String(existing[1]).replace(/^'/, "") === concept &&
          Number(existing[2]) === amount &&
          existing[3] === category &&
          existing[5] === payment &&
          existing[6] === bank
        )
      )
        throw new Error(
          "El envío pendiente requiere revisión; no se creó otro gasto.",
        );
    }
    if (requestId && !previous)
      props.setProperty(
        key,
        JSON.stringify({ row, timestamp: timestamp.toISOString(), signature }),
      );
    sheet
      .getRange(row, 1, 1, 7)
      .setValues([
        [
          timestamp.getTime() / 86400000 + 25569 - 5 / 24,
          safeConcept,
          amount,
          category,
          "'" + monthKey_(timestamp),
          payment,
          bank,
        ],
      ]);
    SpreadsheetApp.flush();
    const saved = sheet.getRange(row, 1, 1, 7).getValues()[0];
    saved[0] = ledgerDate_(saved[0]);
    if (
      !(saved[0] instanceof Date) ||
      isNaN(saved[0].getTime()) ||
      monthKey_(saved[0]) !== monthKey_(timestamp) ||
      monthKey_(String(saved[4]).replace(/^'/, "")) !== monthKey_(timestamp)
    )
      throw new Error(
        "No se pudo completar la fecha y el mes. Reintenta el mismo envío para completar esa fila.",
      );
    const result = {
      ok: true,
      message: "Gasto registrado.",
      month: monthKey_(timestamp),
      row,
    };
    if (requestId) props.setProperty(key, JSON.stringify(result));
    // Un fallo de mantenimiento no convierte un gasto guardado en un envío fallido.
    try {
      actualizarSelectorMeses_();
    } catch (error) {
      console.warn("Gasto guardado; selector pendiente: " + error.message);
    }
    return result;
  } finally {
    lock.releaseLock();
  }
}
function actualizarSelectorMeses_() {
  const ss = book_(),
    selector = ss.getSheetByName(CONFIG.DASHBOARD_SHEET).getRange("B1");
  const current = monthKey_(selector.getValue()) || monthKey_(new Date()),
    months = new Set([current, monthKey_(new Date())]);
  readRows_(ss.getSheetByName(CONFIG.DAY_SHEET), 9, 5).forEach((r) => {
    const m = monthKey_(r[0]) || monthKey_(r[4]);
    if (m) months.add(m);
  });
  closingRows_(ss).forEach((r) => {
    const m = monthKey_(r[0]);
    if (m) months.add(m);
  });
  selector
    .setNumberFormat("@")
    .setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireValueInList([...months].sort(), true)
        .setAllowInvalid(false)
        .build(),
    )
    .setValue(current);
}
function preview_(month) {
  const d = data_(month);
  if (d.month >= d.currentMonth && !d.closed)
    throw new Error("El cierre estará disponible cuando termine el mes.");
  const preview = {
    month: d.month,
    monthLabel: d.monthLabel,
    alreadyClosed: d.closed,
    pockets: d.pockets,
    totals: d.pockets.reduce(
      (t, p) => ({
        budget: t.budget + p.budget,
        spent: t.spent + p.spent,
        balance: t.balance + p.balance,
        transferred: t.transferred + p.transferred,
      }),
      { budget: 0, spent: 0, balance: 0, transferred: 0 },
    ),
  };
  preview.fingerprint = Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(
      Utilities.DigestAlgorithm.SHA_256,
      JSON.stringify([d.month, d.pockets, d.movements]),
    ),
  );
  return preview;
}
function getCloseMonthPreview(month) {
  return preview_(
    month ||
      monthKey_(
        book_()
          .getSheetByName(CONFIG.DASHBOARD_SHEET)
          .getRange("B1")
          .getValue(),
      ),
  );
}
function cerrarMes(pin, confirmed, month, fingerprint) {
  if (confirmed !== true) throw new Error("Confirma que revisaste los saldos.");
  if (String(pin || "") !== property_("CLOSING_PIN"))
    throw new Error("PIN incorrecto.");
  if (!monthKey_(month) || !fingerprint)
    throw new Error("Vuelve a abrir el resumen de cierre.");
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const p = preview_(month);
    if (p.alreadyClosed) throw new Error("Este mes ya está cerrado.");
    if (p.fingerprint !== fingerprint)
      throw new Error(
        "Los datos cambiaron. Revisa nuevamente el resumen antes de cerrar.",
      );
    const ss = book_(),
      sheet = ss.getSheetByName(CONFIG.CLOSING_SHEET),
      now = new Date();
    const rows = p.pockets.map((x) => [
      p.month,
      x.category,
      x.budget,
      x.spent,
      x.balance,
      x.transferred,
      "CERRADO",
      now,
    ]);
    const start = sheet.getLastRow() + 1;
    if (start + 7 > sheet.getMaxRows())
      sheet.insertRowsAfter(sheet.getMaxRows(), 100);
    sheet.getRange(start, 1, 8, 1).setNumberFormat("@");
    sheet.getRange(start, 1, 8, 8).setValues(rows);
    sheet.getRange(start, 8, 8, 1).setNumberFormat("dd/MM/yyyy HH:mm:ss");
    SpreadsheetApp.flush();
    return {
      ok: true,
      message:
        monthLabel_(p.month) +
        " quedó cerrado. Sobrante contabilizado en Monthly Closing; no se realizan transferencias bancarias.",
      activeMonth: monthKey_(now),
    };
  } finally {
    lock.releaseLock();
  }
}
