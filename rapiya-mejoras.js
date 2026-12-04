/* Rapiya - mejoras de cartera
   Añadir este archivo al repositorio y cargarlo desde index.html.
   Conserva la misma clave de almacenamiento de Rapiya. */
(() => {
  "use strict";

  // Los nombres y datos existentes se mantienen; solo se completan campos
  // de programación semanal que no existían en préstamos anteriores.
  db.loans.forEach(l => {
    if (l.loanType === "fijo" && !l.weeklyDay) {
      const firstDate = l.weeklyStart || l.next || addDays(l.date, 7);
      l.weeklyStart = firstDate;
      l.weeklyDay = String(new Date(firstDate + "T12:00:00").getDay());
    }
  });

  const weekdayNames = [
    ["1", "Lunes"], ["2", "Martes"], ["3", "Miércoles"],
    ["4", "Jueves"], ["5", "Viernes"], ["6", "Sábado"]
  ];

  function nextWeekdayAfter(date, weekday) {
    const d = new Date(date + "T12:00:00");
    const target = Number(weekday);
    let delta = (target - d.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    d.setDate(d.getDate() + delta);
    return d.toISOString().slice(0, 10);
  }

  // Selector de día fijo para los préstamos semanales.
  const loanForm = $("loanForm");
  const weeklyWrap = document.createElement("label");
  weeklyWrap.id = "weeklyDayWrap";
  weeklyWrap.style.display = "none";
  weeklyWrap.innerHTML =
    'Día fijo de pago semanal<select id="loanWeeklyDay">' +
    weekdayNames.map(([v, n]) => `<option value="${v}">${n}</option>`).join("") +
    "</select>";
  $("weeklyLabel").insertAdjacentElement("afterend", weeklyWrap);

  const originalToggleLoanType = window.toggleLoanType;
  window.toggleLoanType = function () {
    originalToggleLoanType();
    weeklyWrap.style.display = $("loanType").value === "fijo" ? "flex" : "none";
  };
  window.toggleLoanType();

  // Al crear un préstamo semanal, conserva el día seleccionado.
  const originalLoanSubmit = loanForm.onsubmit;
  loanForm.onsubmit = function (event) {
    const isWeekly = $("loanType").value === "fijo";
    const chosenDay = $("loanWeeklyDay").value;
    const loanDate = $("loanDate").value;
    const oldLength = db.loans.length;
    originalLoanSubmit.call(this, event);

    if (isWeekly && db.loans.length > oldLength) {
      const loan = db.loans[db.loans.length - 1];
      loan.weeklyDay = chosenDay;
      loan.weeklyStart = nextWeekdayAfter(loanDate, chosenDay);
      loan.next = loan.weeklyStart;
      save();
    }
  };

  // Mantiene el día elegido al generar la tabla del plan semanal.
  const originalShowLoan = window.showLoan;
  window.showLoan = function (id) {
    originalShowLoan(id);
    const loan = db.loans.find(x => x.id === id);
    if (!loan || loan.loanType !== "fijo" || !loan.weeklyStart) return;
    const rows = $("loanDetail").querySelectorAll("table tbody tr");
    rows.forEach((row, index) => {
      const dateCell = row.children[1];
      if (dateCell) dateCell.textContent = addDays(loan.weeklyStart, index * 7);
    });
  };

  // Después de registrar un abono semanal, el próximo vencimiento vuelve
  // a caer en el día de la semana que el cliente tiene asignado.
  const paymentForm = $("paymentForm");
  const originalPaymentSubmit = paymentForm.onsubmit;
  paymentForm.onsubmit = function (event) {
    const loanId = $("paymentLoan").value;
    const paymentDate = $("paymentDate").value;
    const loan = db.loans.find(x => x.id === loanId);
    const isWeekly = !!loan && loan.loanType === "fijo";
    const weeklyDay = loan && loan.weeklyDay;
    originalPaymentSubmit.call(this, event);
    if (isWeekly && loan.status !== "Cancelado") {
      loan.next = nextWeekdayAfter(paymentDate, weeklyDay);
      save();
    }
  };

  // Pestañas de préstamos vigentes y cancelados.
  let loanView = "activos";
  const loanSearch = $("loanSearch");
  const tabs = document.createElement("div");
  tabs.id = "loanStatusTabs";
  tabs.className = "actions";
  tabs.style.margin = "0 0 12px";
  tabs.innerHTML =
    '<button type="button" class="primary" data-loan-view="activos">Vigentes</button>' +
    '<button type="button" class="outline" data-loan-view="cancelados">Cancelados</button>';
  loanSearch.insertAdjacentElement("beforebegin", tabs);

  tabs.querySelectorAll("[data-loan-view]").forEach(button => {
    button.addEventListener("click", () => {
      loanView = button.dataset.loanView;
      tabs.querySelectorAll("button").forEach(b => {
        const selected = b.dataset.loanView === loanView;
        b.className = selected ? "primary" : "outline";
      });
      renderLoans();
    });
  });

  window.renderLoans = function () {
    const query = (loanSearch.value || "").trim().toLowerCase();
    const wantCancelled = loanView === "cancelados";
    const list = db.loans
      .filter(l => (l.status === "Cancelado") === wantCancelled)
      .filter(l => clientName(l.clientId).toLowerCase().includes(query))
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));

    $("loanRows").innerHTML = list.map(l =>
      `<tr><td><b>${esc(clientName(l.clientId))}</b><br><small>${l.date || ""}</small></td>` +
      `<td class="money">${money(l.principal)}</td>` +
      `<td>${l.rate || 0}% ${l.loanType === "fijo" ? "mensual" : "quincenal"}</td>` +
      `<td class="money">${money(interestDue(l))}</td>` +
      `<td>${l.loanType === "fijo" ? "Fijo semanal" : "Sobre saldo"}</td>` +
      `<td>${statusTag(l)}</td>` +
      `<td><button class="smallbtn" data-detail="${l.id}">Ver</button></td></tr>`
    ).join("") || `<tr><td colspan="7" class="empty">${
      wantCancelled ? "Todavía no hay préstamos cancelados." :
      "No hay préstamos vigentes que coincidan con la búsqueda."
    }</td></tr>`;

    document.querySelectorAll("[data-detail]").forEach(button => {
      button.onclick = () => showLoan(button.dataset.detail);
    });
  };

  // Obtiene el interés realmente cobrado desde los movimientos de abonos.
  // Los registros antiguos ya guardan "Réditos C$ ..." en el detalle.
  function interestFromCashEntry(entry) {
    if (typeof entry.interestAmount === "number") return entry.interestAmount;
    const match = String(entry.detail || "").match(/Réditos\s+C\$\s*([\d,]+(?:\.\d{1,2})?)/i);
    return match ? Number(match[1].replace(/,/g, "")) : 0;
  }

  // Resumen de inicio: clientes totales, dinero entregado e intereses
  // recuperados dentro de la quincena actual.
  window.renderStats = function () {
    const activeLoans = db.loans.filter(l => l.status !== "Cancelado");
    const cancelledLoans = db.loans.filter(l => l.status === "Cancelado");
    const principal = activeLoans.reduce((sum, l) => sum + (Number(l.principal) || 0), 0);
    const pendingInterest = activeLoans.reduce((sum, l) => sum + interestDue(l), 0);
    const period = currentFortnight();

    const lentThisFortnight = db.cash
      .filter(x => x.type === "Préstamo entregado" && x.date >= period.start && x.date <= period.end)
      .reduce((sum, x) => sum + Math.abs(Number(x.amount) || 0), 0);

    const interestThisFortnight = db.cash
      .filter(x => x.type === "Abono recibido" && x.date >= period.start && x.date <= period.end)
      .reduce((sum, x) => sum + interestFromCashEntry(x), 0);

    const activeClients = db.clients.filter(c => c.active !== false).length;
    const lateLoans = activeLoans.filter(l => l.next && l.next < today()).length;

    $("stats").innerHTML =
      stat("Clientes registrados", db.clients.length) +
      stat("Clientes activos", activeClients) +
      stat("Préstamos vigentes", activeLoans.length) +
      stat("Préstamos cancelados", cancelledLoans.length) +
      stat("Prestado esta quincena", money(lentThisFortnight)) +
      stat("Intereses recuperados esta quincena", money(interestThisFortnight)) +
      stat("Capital pendiente", money(principal)) +
      stat("Réditos pendientes", money(pendingInterest));

    $("dueList").innerHTML =
      `<p class="hint">Quincena actual: ${period.start} al ${period.end}.<br>` +
      `Dinero prestado: <b>${money(lentThisFortnight)}</b> · ` +
      `Intereses recuperados: <b>${money(interestThisFortnight)}</b>.<br>` +
      `Clientes en mora: <b>${lateLoans}</b>.</p>` +
      (activeLoans.length
        ? `<div class="tablewrap"><table><thead><tr><th>Cliente</th><th>Próximo pago</th><th>Capital</th><th>Estado</th></tr></thead><tbody>` +
          activeLoans.sort((a, b) => (a.next || "").localeCompare(b.next || ""))
            .slice(0, 8)
            .map(l => `<tr><td>${esc(clientName(l.clientId))}</td><td>${l.next || "—"}</td><td>${money(l.principal)}</td><td>${statusTag(l)}</td></tr>`)
            .join("") +
          `</tbody></table></div>`
        : '<div class="empty">Todavía no hay préstamos vigentes.</div>');
  };

  // Repinta las secciones con los nuevos resúmenes y las pestañas.
  render();
})();
