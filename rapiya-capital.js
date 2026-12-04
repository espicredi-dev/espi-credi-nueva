/* Rapiya · Capital de trabajo mensual
   Compatible con la base de datos local existente: KEY=control_prestamo_local_v1.
   No reinicia préstamos, clientes, pagos ni historial. */
(() => {
  "use strict";

  if (typeof db === "undefined" || typeof save !== "function" ||
      typeof money !== "function" || typeof $ !== "function") {
    console.error("Rapiya Capital: no se encontró la base principal.");
    return;
  }

  // Fecha de corte: al configurar el saldo inicial se toma como punto de partida
  // el efectivo disponible en ese momento. Los movimientos anteriores no se
  // vuelven a sumar ni restar; los movimientos de días posteriores sí.
  if (!db.capitalConfig) {
    db.capitalConfig = { openingBalance: null, openingDate: null };
  }

  const escCapital = s => String(s ?? "").replace(/[&<>"']/g, c =>
    ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const todayCapital = () => new Date().toISOString().slice(0, 10);
  const monthStart = () => todayCapital().slice(0, 8) + "01";

  // Agrega la sección y el acceso sin reemplazar las demás pantallas.
  const nav = document.getElementById("nav");
  if (nav && !document.getElementById("capitalNav")) {
    const b = document.createElement("button");
    b.id = "capitalNav";
    b.className = "nav";
    b.dataset.page = "capitalTrabajo";
    b.textContent = "▣  Capital de trabajo";
    nav.appendChild(b);
    b.addEventListener("click", () => {
      document.querySelectorAll(".page").forEach(p =>
        p.classList.toggle("active", p.id === "capitalTrabajo"));
      document.querySelectorAll(".nav").forEach(x =>
        x.classList.toggle("active", x === b));
      renderCapital();
    });
  }

  const main = document.querySelector("main");
  if (main && !document.getElementById("capitalTrabajo")) {
    const section = document.createElement("section");
    section.id = "capitalTrabajo";
    section.className = "page";
    section.innerHTML = `
      <div class="pagehead">
        <div><h2>Capital de trabajo</h2>
        <p>Control mensual del dinero disponible y del capital colocado.</p></div>
      </div>
      <div class="stats" id="capitalStats"></div>
      <div class="panel">
        <h3>Saldo inicial de caja</h3>
        <p class="hint">Escribe cuánto dinero tienes disponible actualmente para prestar.
        Este será el punto de partida; los movimientos anteriores a la fecha de corte
        no se volverán a contar. No modifica los préstamos ni sus intereses.</p>
        <div class="formgrid">
          <label>Dinero disponible ahora (C$)
            <input id="capitalOpeningInput" type="number" min="0" step=".01" placeholder="Ej. 25000">
          </label>
          <div class="actions" style="align-items:end">
            <button class="primary" id="capitalSaveOpening" type="button">Guardar saldo inicial</button>
          </div>
        </div>
        <p class="hint" id="capitalOpeningInfo"></p>
      </div>
      <div class="panel">
        <h3>Agregar dinero al capital</h3>
        <div class="formgrid">
          <label>Monto de la inyección (C$)
            <input id="capitalInjectionAmount" type="number" min=".01" step=".01" placeholder="Ej. 5000">
          </label>
          <label>Fecha
            <input id="capitalInjectionDate" type="date">
          </label>
          <label class="wide">Nota (opcional)
            <input id="capitalInjectionNote" maxlength="100" placeholder="Dinero agregado al negocio">
          </label>
          <div class="wide"><button class="primary" id="capitalAddInjection" type="button">＋ Registrar inyección</button></div>
        </div>
      </div>
      <div class="panel">
        <h3>Retirar dinero de caja</h3>
        <p class="hint">Registra aquí retiros de capital para que el disponible no aparezca inflado.</p>
        <div class="formgrid">
          <label>Monto del retiro (C$)
            <input id="capitalWithdrawalAmount" type="number" min=".01" step=".01" placeholder="Ej. 1000">
          </label>
          <label>Fecha
            <input id="capitalWithdrawalDate" type="date">
          </label>
          <label class="wide">Motivo
            <input id="capitalWithdrawalNote" maxlength="100" placeholder="Motivo del retiro">
          </label>
          <div class="wide"><button class="outline" id="capitalAddWithdrawal" type="button">Registrar retiro</button></div>
        </div>
      </div>
      <div class="panel">
        <h3>Movimientos de capital de este mes</h3>
        <div class="tablewrap"><table>
          <thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th>Monto</th></tr></thead>
          <tbody id="capitalMonthRows"></tbody>
        </table></div>
      </div>`;
    main.appendChild(section);
  }

  const byId = id => document.getElementById(id);
  if (byId("capitalInjectionDate")) byId("capitalInjectionDate").value = todayCapital();
  if (byId("capitalWithdrawalDate")) byId("capitalWithdrawalDate").value = todayCapital();

  function activePrincipal() {
    return (db.loans || [])
      .filter(l => l.status !== "Cancelado")
      .reduce((sum, l) => sum + Math.max(0, Number(l.principal) || 0), 0);
  }

  function cashAvailable() {
    const cfg = db.capitalConfig || {};
    if (cfg.openingBalance === null || cfg.openingBalance === undefined ||
        !cfg.openingDate) return null;
    // Se cuentan los movimientos posteriores a la fecha de corte. El saldo
    // inicial ya incluye todo lo ocurrido hasta el día en que se configuró.
    const excluded = new Set(cfg.excludedCashIds || []);
    const movements = (db.cash || []).filter(x =>
      x.date && x.date >= cfg.openingDate && !excluded.has(x.id));
    return Number(cfg.openingBalance) +
      movements.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
  }

  function renderCapital() {
    if (!byId("capitalStats")) return;
    const cfg = db.capitalConfig || {};
    const cash = cashAvailable();
    const placed = activePrincipal();
    const totalWork = cash === null ? null : cash + placed;
    const thisMonth = monthStart();
    const injections = (db.cash || []).filter(x =>
      x.type === "Inyección de capital" && x.date >= thisMonth && x.date <= todayCapital()
    ).reduce((s, x) => s + Math.max(0, Number(x.amount) || 0), 0);
    const withdrawals = (db.cash || []).filter(x =>
      x.type === "Retiro de capital" && x.date >= thisMonth && x.date <= todayCapital()
    ).reduce((s, x) => s + Math.abs(Number(x.amount) || 0), 0);

    byId("capitalStats").innerHTML =
      `<div class="stat"><span>Capital pendiente en clientes activos</span><strong>${money(placed)}</strong></div>` +
      `<div class="stat"><span>Dinero disponible para prestar</span><strong>${cash === null ? "Configurar" : money(cash)}</strong></div>` +
      `<div class="stat"><span>Capital total de trabajo</span><strong>${totalWork === null ? "Configurar" : money(totalWork)}</strong></div>` +
      `<div class="stat"><span>Inyectado este mes</span><strong>${money(injections)}</strong></div>` +
      `<div class="stat"><span>Retiros este mes</span><strong>${money(withdrawals)}</strong></div>`;

    if (byId("capitalOpeningInput") && document.activeElement !== byId("capitalOpeningInput")) {
      byId("capitalOpeningInput").value =
        cfg.openingBalance === null || cfg.openingBalance === undefined ? "" : cfg.openingBalance;
    }
    byId("capitalOpeningInfo").textContent = cfg.openingDate
      ? `Saldo inicial configurado. Fecha de corte: ${cfg.openingDate}. El saldo se mantiene al cambiar de mes; no se reinicia ni se duplica.`
      : "Todavía no has configurado el dinero disponible inicial. Hazlo una sola vez para comenzar el control.";

    const rows = (db.cash || [])
      .filter(x => (x.type === "Inyección de capital" || x.type === "Retiro de capital") &&
                   x.date && x.date.slice(0, 7) === todayCapital().slice(0, 7))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    byId("capitalMonthRows").innerHTML = rows.map(x =>
      `<tr><td>${escCapital(x.date)}</td><td>${escCapital(x.type)}</td>` +
      `<td>${escCapital(x.detail || "")}</td><td class="money">${money(x.amount)}</td></tr>`
    ).join("") || '<tr><td colspan="4" class="empty">No hay inyecciones ni retiros registrados este mes.</td></tr>';
  }

  byId("capitalSaveOpening").addEventListener("click", () => {
    const value = Number(byId("capitalOpeningInput").value);
    if (!Number.isFinite(value) || value < 0) {
      toast("Escribe un saldo inicial válido.");
      return;
    }
    if (db.capitalConfig && db.capitalConfig.openingDate &&
        !confirm("Ya existe un saldo inicial. ¿Quieres reemplazarlo? Revisa el monto disponible actual antes de continuar.")) return;
    db.capitalConfig = { openingBalance: value, openingDate: todayCapital(), excludedCashIds: (db.cash || []).map(x => x.id) };
    if (typeof log === "function") log("Saldo inicial de capital configurado", money(value));
    save();
    renderCapital();
    toast("Saldo inicial guardado. Los movimientos nuevos se sumarán desde ahora.");
  });

  byId("capitalAddInjection").addEventListener("click", () => {
    const amount = Number(byId("capitalInjectionAmount").value);
    const date = byId("capitalInjectionDate").value || todayCapital();
    if (!Number.isFinite(amount) || amount <= 0) {
      toast("Escribe un monto de inyección válido.");
      return;
    }
    db.cash.unshift({
      id: typeof uid === "function" ? uid() : String(Date.now()),
      date, type: "Inyección de capital",
      detail: byId("capitalInjectionNote").value.trim() || "Dinero agregado al capital",
      amount, user: typeof user === "function" ? user() : "Usuario"
    });
    if (typeof log === "function") log("Inyección de capital registrada", money(amount));
    save();
    byId("capitalInjectionAmount").value = "";
    byId("capitalInjectionNote").value = "";
    renderCapital();
    toast("Inyección de capital registrada.");
  });

  byId("capitalAddWithdrawal").addEventListener("click", () => {
    const amount = Number(byId("capitalWithdrawalAmount").value);
    const date = byId("capitalWithdrawalDate").value || todayCapital();
    if (!Number.isFinite(amount) || amount <= 0) {
      toast("Escribe un monto de retiro válido.");
      return;
    }
    const cash = cashAvailable();
    if (cash !== null && amount > cash) {
      toast("El retiro supera el dinero disponible registrado.");
      return;
    }
    db.cash.unshift({
      id: typeof uid === "function" ? uid() : String(Date.now()),
      date, type: "Retiro de capital",
      detail: byId("capitalWithdrawalNote").value.trim() || "Retiro de dinero",
      amount: -amount, user: typeof user === "function" ? user() : "Usuario"
    });
    if (typeof log === "function") log("Retiro de capital registrado", money(amount));
    save();
    byId("capitalWithdrawalAmount").value = "";
    byId("capitalWithdrawalNote").value = "";
    renderCapital();
    toast("Retiro registrado.");
  });

  // Actualiza el resumen al guardar préstamos, pagos, gastos o movimientos.
  const originalRender = render;
  render = function () {
    originalRender();
    renderCapital();
  };

  // Inicializa el área de capital sin cambiar el resumen principal.
  renderCapital();
})();