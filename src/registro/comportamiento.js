function createRegistro(
  panel,
  { options, escapeHtml: esc, logo, saveExpense, onSaved },
) {
  const q = (selector) => panel.querySelector(selector);
  const form = q("#demo-form");
  const saveButton = q('button[type="submit"]');
  let ready = false;
  let saving = false;
  let pending = null;

  function syncPicker(id) {
    const select = q("#" + id),
      picker = q("#" + id + "-picker"),
      value = select.value;
    picker.querySelector("summary").innerHTML =
      logo(value) +
      "<span>" +
      esc(
        value ||
          (id === "demo-bank" ? "Selecciona el banco" : "Selecciona el medio"),
      ) +
      '</span><span aria-hidden="true">⌄</span>';
    picker.querySelector(".picker-options").innerHTML = Array.from(
      select.options,
    )
      .filter((o) => o.value)
      .map(
        (o) =>
          '<button type="button" data-choice="' +
          esc(o.value) +
          '" aria-pressed="' +
          (value === o.value) +
          '">' +
          logo(o.value) +
          "<span>" +
          esc(o.textContent) +
          "</span></button>",
      )
      .join("");
  }
  function initPickers() {
    ["demo-payment", "demo-bank"].forEach((id) => {
      const select = q("#" + id),
        label = select.parentElement;
      select.hidden = true;
      select.required = false;
      const picker = document.createElement("details");
      picker.id = id + "-picker";
      picker.className = "brand-picker";
      picker.innerHTML =
        '<summary aria-label="' +
        (id === "demo-bank" ? "Banco" : "Medio de pago") +
        '"></summary><div class="picker-options"></div>';
      const wrap = document.createElement("div");
      label.before(wrap);
      wrap.append(label, picker);
      picker.append(select);
      picker.addEventListener("toggle", () => {
        if (picker.open)
          panel.querySelectorAll(".brand-picker").forEach((x) => {
            if (x !== picker) x.open = false;
          });
      });
      picker.addEventListener("click", (e) => {
        const button = e.target.closest("[data-choice]");
        if (!button) return;
        select.value = button.dataset.choice;
        syncPicker(id);
        picker.open = false;
        picker.querySelector("summary").focus();
      });
      picker.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          picker.open = false;
          picker.querySelector("summary").focus();
        }
      });
    });
    document.addEventListener("click", (e) =>
      panel.querySelectorAll(".brand-picker[open]").forEach((x) => {
        if (!x.contains(e.target)) x.open = false;
      }),
    );
  }

  function update(data) {
    q("#demo-form-hint").textContent =
      "El movimiento se registrará con la fecha actual de Bogotá, en " +
      data.currentMonth +
      ".";
    options(q("#demo-category"), data.categories, "Selecciona el bolsillo");
    const pay = q("#demo-payment"),
      bank = q("#demo-bank"),
      oldPay = pay.value,
      oldBank = bank.value;
    pay.innerHTML =
      '<option value="">Selecciona el medio</option>' +
      data.payments
        .map(
          (v) =>
            '<option value="' +
            esc(v) +
            '">' +
            esc(v) +
            (v === "CC" ? " · Crédito" : v === "DC" ? " · Débito" : "") +
            "</option>",
        )
        .join("");
    pay.value = oldPay;
    bank.innerHTML =
      '<option value="">Selecciona el banco</option>' +
      data.banks
        .map((v) => '<option value="' + esc(v) + '">' + esc(v) + "</option>")
        .join("");
    bank.value = oldBank;
    syncPicker("demo-payment");
    syncPicker("demo-bank");
    ready = true;
    saveButton.disabled = saving;
  }

  const amountInput = q("#demo-amount");
  function formatAmount() {
    const raw = amountInput.value,
      caret = amountInput.selectionStart ?? raw.length,
      before = raw.slice(0, caret).replace(/[^0-9]/g, "").length,
      digits = raw
        .replace(/[^0-9]/g, "")
        .replace(/^0+(?=\d)/, "")
        .slice(0, 15);
    amountInput.value = digits
      ? "$ " + digits.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
      : "";
    let pos = digits ? 2 : 0,
      count = 0,
      target = Math.max(
        0,
        before - (raw.replace(/[^0-9]/g, "").length - digits.length),
      );
    while (pos < amountInput.value.length && count < target) {
      if (/[0-9]/.test(amountInput.value[pos])) count++;
      pos++;
    }
    amountInput.setSelectionRange(pos, pos);
    amountInput.setCustomValidity(
      digits && Number(digits) <= 0 ? "Ingresa un valor mayor que cero." : "",
    );
  }
  amountInput.addEventListener("input", formatAmount);
  amountInput.addEventListener("beforeinput", (e) => {
    const s = amountInput.selectionStart;
    if (s !== amountInput.selectionEnd) return;
    if (
      e.inputType === "deleteContentBackward" &&
      amountInput.value[s - 1] === "."
    ) {
      e.preventDefault();
      amountInput.setRangeText("", s - 2, s, "end");
      formatAmount();
    } else if (
      e.inputType === "deleteContentForward" &&
      amountInput.value[s] === "."
    ) {
      e.preventDefault();
      amountInput.setRangeText("", s, s + 2, "start");
      formatAmount();
    }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (saving || !ready) return;
    for (const id of ["demo-payment", "demo-bank"]) {
      if (!q("#" + id).value) {
        q("#form-status").textContent = "Selecciona medio de pago y banco.";
        q("#" + id + "-picker").open = true;
        q("#" + id + "-picker summary").focus();
        return;
      }
    }
    const args = [
      q("#demo-concept").value.trim(),
      Number(amountInput.value.replace(/[^0-9]/g, "")),
      q("#demo-category").value,
      q("#demo-payment").value,
      q("#demo-bank").value,
    ];
    if (!args[0] || !Number.isSafeInteger(args[1]) || args[1] <= 0) return;
    const signature = JSON.stringify(args);
    if (!pending || pending.signature !== signature)
      pending = { signature, id: crypto.randomUUID() };
    saving = true;
    saveButton.disabled = true;
    saveButton.textContent = "Guardando…";
    q("#form-status").textContent = "";
    try {
      const result = await saveExpense(...args, pending.id);
      pending = null;
      form.reset();
      await onSaved(result);
    } catch (error) {
      q("#form-status").textContent =
        error.message +
        " Puedes reintentar: el mismo envío no se registrará dos veces.";
    } finally {
      saving = false;
      saveButton.disabled = false;
      saveButton.textContent = "Registrar gasto";
    }
  });

  initPickers();
  saveButton.disabled = true;
  q("#demo-category").required = true;
  return { update };
}
