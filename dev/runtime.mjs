import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { createContext, Script } from "node:vm";

const rpcNames = new Set([
  "getDashboardData",
  "registrarGastoV2",
  "getCloseMonthPreview",
  "cerrarMes",
]);
const source = new Script(
  readFileSync(new URL("../src/code.gs", import.meta.url), "utf8"),
  { filename: "code.gs" },
);
const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/ledger.json", import.meta.url), "utf8"),
);
const configContext = createContext({});
source.runInContext(configContext);
const categories = new Script("CONFIG.CATEGORIES").runInContext(configContext);

function formatDate(date, timeZone, pattern) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map(({ type, value }) => [type, value]),
  );
  if (pattern === "yyyy-MM") return parts.year + "-" + parts.month;
  if (pattern === "dd/MM/yyyy HH:mm")
    return (
      parts.day +
      "/" +
      parts.month +
      "/" +
      parts.year +
      " " +
      parts.hour +
      ":" +
      parts.minute
    );
  throw new Error("Formato de fecha no implementado: " + pattern);
}

function seed(now) {
  const [year, month] = formatDate(now, "America/Bogota", "yyyy-MM")
    .split("-")
    .map(Number);
  const date = new Date(Date.UTC(year, month - 2, 15, 17));
  const { concept, amount, categoryIndex, payment, bank } = fixture.example;
  return {
    properties: {},
    sheets: {
      "day-to-day": [
        ...Array.from({ length: 8 }, () => []),
        [
          date.getTime() / 86400000 + 25569 - 5 / 24,
          concept,
          amount,
          categories[categoryIndex],
          formatDate(date, "America/Bogota", "yyyy-MM"),
          payment,
          bank,
        ],
      ],
      Dashboard: [
        ["Mes", formatDate(now, "America/Bogota", "yyyy-MM")],
        [],
        ...categories.map((category, index) => [
          category,
          fixture.budgets[index],
        ]),
      ],
      "Monthly Closing": [
        [
          "Mes",
          "Bolsillo",
          "Presupuesto",
          "Gastado",
          "Saldo",
          "Sobrante",
          "Estado",
          "Fecha",
        ],
      ],
    },
  };
}

function sheet(rows, markDirty, DateType) {
  return {
    getLastRow: () => rows.length,
    getMaxRows: () => Number.MAX_SAFE_INTEGER,
    getRange(row, column, height = 1, width = 1) {
      if (row === "A3:B10") return this.getRange(3, 1, 8, 2);
      if (row === "B1") return this.getRange(1, 2);
      const range = {
        getValues() {
          return Array.from({ length: height }, (_, y) =>
            Array.from({ length: width }, (_, x) => {
              const value = rows[row - 1 + y]?.[column - 1 + x];
              return value?.date ? new DateType(value.date) : (value ?? "");
            }),
          );
        },
        setValues(values) {
          values.forEach((line, y) => {
            const cells = (rows[row - 1 + y] ??= []);
            line.forEach((value, x) => {
              const stored =
                value instanceof DateType
                  ? { date: value.toISOString() }
                  : value;
              cells[column - 1 + x] =
                typeof stored === "string" && stored.startsWith("'")
                  ? stored.slice(1)
                  : stored;
            });
          });
          markDirty();
          return range;
        },
        getValue: () => range.getValues()[0][0],
        setValue: (value) => range.setValues([[value]]),
        setNumberFormat: () => range,
        setDataValidation: () => range,
      };
      return range;
    },
  };
}

export function openLedger(
  file,
  { clock = () => new Date(), pin = "0000", sheetId = "monetra-test" } = {},
) {
  function persist(state) {
    mkdirSync(dirname(file), { recursive: true });
    const temporary = file + ".tmp";
    writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
    renameSync(temporary, file);
  }
  let state;
  try {
    state = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = seed(clock());
  }
  return {
    reset() {
      const fresh = seed(clock());
      persist(fresh);
      state = fresh;
    },
    call(name, args) {
      if (!rpcNames.has(name) || !Array.isArray(args))
        throw new Error("Operación local no válida.");
      const draft = structuredClone(state);
      let dirty = false;
      const markDirty = () => {
        dirty = true;
      };
      class LocalDate extends Date {
        constructor(...parts) {
          super(...(parts.length ? parts : [clock().getTime()]));
        }
      }
      const validation = {
        requireValueInList: () => validation,
        setAllowInvalid: () => validation,
        build: () => ({}),
      };
      const context = createContext({
        Date: LocalDate,
        SpreadsheetApp: {
          openById: () => ({
            getSheetByName: (name) =>
              sheet(draft.sheets[name], markDirty, LocalDate),
          }),
          flush() {},
          newDataValidation: () => validation,
        },
        PropertiesService: {
          getScriptProperties: () => ({
            getProperty: (key) =>
              ({ SPREADSHEET_ID: sheetId, CLOSING_PIN: pin })[key] ??
              draft.properties[key] ??
              null,
            setProperty(key, value) {
              draft.properties[key] = value;
              markDirty();
            },
          }),
        },
        LockService: {
          getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
        },
        Utilities: {
          formatDate,
          DigestAlgorithm: { SHA_256: "sha256" },
          computeDigest: (algorithm, input) =>
            createHash(algorithm).update(input).digest(),
          base64EncodeWebSafe: (bytes) =>
            bytes.toString("base64").replaceAll("+", "-").replaceAll("/", "_"),
        },
        console,
        args,
      });
      source.runInContext(context);
      const result = new Script(name + "(...args)").runInContext(context, {
        timeout: 1000,
      });
      if (dirty) {
        persist(draft);
        state = draft;
      }
      return JSON.parse(JSON.stringify(result));
    },
  };
}
