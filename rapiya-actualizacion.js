/* Rapiya - reglas de interés diario y aplicación de abonos */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const daysBetween = (a,b) => Math.max(0, Math.floor((new Date(b+"T12:00:00")-new Date(a+"T12:00:00"))/86400000));
  const addMonthsSafe = (date, months) => {
    const d = new Date(date+"T12:00:00");
    const day = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth()+months);
    const last = new Date(d.getFullYear(), d.getMonth()+1, 0).getDate();
    d.setDate(Math.min(day,last));
    return d.toISOString().slice(0,10);
  };
  const weekday = date => String(new Date(date+"T12:00:00").getDay());

  // Migración no destructiva: solo completa campos faltantes; nunca cambia IDs ni borra datos.
  (db.loans || []).forEach(l => {
    if (l.loanType === "fijo") {
      if (!Number.isFinite(Number(l.fixedInterest))) l.fixedInterest = (Number(l.original || l.principal) || 0) * (Number(l.rate)||0) / 100 * (Number(l.months)||0);
      if (!Number.isFinite(Number(l.fixedInterestPaid))) l.fixedInterestPaid = 0;
      if (!Number.isFinite(Number(l.months))) l.months = 3;
      if (!Number.isFinite(Number(l.weeklyCount)) || !l.weeklyCount) l.weeklyCount = Math.max(1, (Number(l.months)||3)*4);
      if (!l.weeklyDay && l.next) l.weeklyDay = weekday(l.next);
      if (!l.weeklyStart) l.weeklyStart = l.next || addDays(l.date,7);
    } else {
      if (!Number.isFinite(Number(l.pendingInterest))) l.pendingInterest = 0;
      if (!l.lastInterestDate) l.lastInterestDate = l.date;
    }
  });
  if (typeof save === "function") localStorage.setItem("control_prestamo_local_v1", JSON.stringify(db));

  // El interés de saldo se calcula cada día: tasa quincenal / 15 sobre capital pendiente.
  // El fijo semanal devenga diariamente una parte del interés pactado, con tope absoluto.
  window.accrued = function(l, asOf = today()) {
    if (!l || l.paused || !l.date) return 0;
    if (l.loanType === "fijo") {
      const total = Math.max(0, Number(l.fixedInterest)||0);
      if (!total) return 0;
      const duration = Math.max(1, (Number(l.weeklyCount)||((Number(l.months)||1)*4)) * 7);
      const elapsed = Math.min(duration, daysBetween(l.date,asOf));
      return Math.min(total, total * elapsed / duration);
    }
    const from = l.lastInterestDate || l.date;
    const days = daysBetween(from,asOf);
    return days * Math.max(0,Number(l.principal)||0) * Math.max(0,Number(l.rate)||0) / 100 / 15;
  };
  window.interestDue = function(l) {
    if (!l) return 0;
    if (l.loanType === "fijo") return Math.max(0, window.accrued(l) - (Number(l.fixedInterestPaid)||0));
    return Math.max(0, Number(l.pendingInterest)||0) + window.accrued(l);
  };

  // Día de cobro elegible en préstamos nuevos y edición de fecha en préstamos existentes.
  const weeklyLabel = $("weeklyLabel");
  if (weeklyLabel && !$("loanWeeklyDay")) {
    const wrap = document.createElement("label");
    wrap.id = "weeklyDayWrap"; wrap.style.display = "none";
    wrap.innerHTML = 'Día fijo de pago semanal<select id="loanWeeklyDay"><option value="1">Lunes</option><option value="2">Martes</option><option value="3">Miércoles</option><option value="4">Jueves</option><option value="5">Viernes</option><option value="6">Sábado</option></select>';
    weeklyLabel.insertAdjacentElement("afterend",wrap);
    const oldToggle = window.toggleLoanType;
    if (oldToggle) {
      window.toggleLoanType = function(){ oldToggle(); wrap.style.display = $("loanType").value === "fijo" ? "flex" : "none"; };
      window.toggleLoanType();
    }
  }
  const loanForm = $("loanForm");
  if (loanForm) {
    const oldSubmit = loanForm.onsubmit;
    loanForm.onsubmit = function(e) {
      const type = $("loanType").value;
      const chosen = $("loanWeeklyDay")?.value || "1";
      const start = $("loanDate").value;
      const before = db.loans.length;
      oldSubmit.call(this,e);
      if (type === "fijo" && db.loans.length > before) {
        const l = db.loans[db.loans.length-1];
        l.weeklyDay = chosen;
        const startDay = new Date(start+"T12:00:00").getDay();
        let delta = (Number(chosen)-startDay+7)%7; if (delta===0) delta=7;
        l.weeklyStart = addDays(start,delta); l.next = l.weeklyStart;
        save();
      }
    };
  }

  // Campos separados de aplicación. El usuario decide cuánto va a réditos;
  // el resto va a capital. El excedente de la cuota siempre queda a capital.
  const paymentForm = $("paymentForm");
  const paymentAmount = $("paymentAmount");
  const paymentMode = $("paymentMode");
  if (paymentMode) paymentMode.style.display = "none";
  const modeLabel = paymentMode?.closest("label"); if (modeLabel) modeLabel.style.display = "none";
  const note = $("paymentNote");
  const split = document.createElement("div");
  split.className = "wide formgrid"; split.id = "paymentSplit";
  split.innerHTML = '<label>Aplicar a réditos (C$)<input id="paymentInterestPart" type="number" min="0" step=".01" value="0"></label><label>Aplicar a capital (C$)<input id="paymentCapitalPart" type="number" readonly value="0"></label><p class="wide hint" id="paymentRuleHint">Puedes cambiar cuánto se aplica a réditos. Todo excedente de la cuota se aplica directamente a capital.</p>';
  if (note) note.closest("label").insertAdjacentElement("beforebegin",split);
  else $("paymentPreview")?.insertAdjacentElement("beforebegin",split);
  let interestWasEdited = false;
  const interestInput = $("paymentInterestPart"), capitalInput = $("paymentCapitalPart");
  function normalQuota(l) {
    if (!l) return 0;
    if (l.loanType === "fijo") return ((Number(l.original)||0) + (Number(l.fixedInterest)||0)) / Math.max(1,Number(l.weeklyCount)||1);
    return Math.max(0,Number(l.installment)||0);
  }
  function normalInterestPart(l) {
    const due = window.interestDue(l);
    if (l.loanType === "fijo") return Math.min(due, (Number(l.fixedInterest)||0) / Math.max(1,Number(l.weeklyCount)||1));
    return Math.min(due, Math.max(0,Number(l.principal)||0) * Math.max(0,Number(l.rate)||0) / 100);
  }
  function interestLimitForPayment(l, amount, date) {
    const due = l.loanType === "fijo"
      ? Math.max(0,window.accrued(l,date)-(Number(l.fixedInterestPaid)||0))
      : Math.max(0,Number(l.pendingInterest)||0)+window.accrued(l,date);
    const late = !!(l.next && date && date > l.next);
    // En el pago atrasado solo se liquida la parte normal de réditos de esa cuota.
    // El interés extra por los días de atraso queda pendiente para la siguiente cuota.
    const ceiling = late ? normalInterestPart(l) : normalQuota(l);
    return Math.min(Math.max(0,Number(amount)||0),due,ceiling);
  }
  function refreshSplit(resetInterest=false) {
    const l = db.loans.find(x=>x.id === $("paymentLoan").value);
    const amount = Number(paymentAmount?.value)||0;
    if (!l || !interestInput || !capitalInput) return;
    const due = window.interestDue(l);
    const maxInterest = interestLimitForPayment(l, amount, $("paymentDate").value || today());
    if (resetInterest || !interestWasEdited) interestInput.value = maxInterest.toFixed(2);
    let i = Math.max(0,Number(interestInput.value)||0);
    i = Math.min(i,maxInterest);
    if (Number(interestInput.value) !== i) interestInput.value = i.toFixed(2);
    capitalInput.value = Math.max(0,amount-i).toFixed(2);
    const quota = normalQuota(l);
    const extra = Math.max(0,amount-quota);
    $("paymentRuleHint").textContent = `Cuota acordada: ${money(quota)}. Réditos pendientes: ${money(due)}. ${extra>0?`Excedente directo a capital: ${money(extra)}. `:""}Los réditos por días de atraso que no pagues permanecen pendientes para la siguiente cuota.`;
    $("paymentPreview").textContent = `Capital pendiente: ${money(l.principal)} · Réditos pendientes: ${money(due)} · Aplicarás ${money(i)} a réditos y ${money(Math.max(0,amount-i))} a capital.`;
  }
  interestInput?.addEventListener("input",()=>{interestWasEdited=true;refreshSplit(false)});
  paymentAmount?.addEventListener("input",()=>refreshSplit(true));
  $("paymentLoan")?.addEventListener("change",()=>{interestWasEdited=false;refreshSplit(true)});
  $("paymentDate")?.addEventListener("change",()=>refreshSplit(false));
  const oldPreview = window.previewPayment;
  window.previewPayment = function(){ if (oldPreview) oldPreview(); refreshSplit(false); };

  if (paymentForm) paymentForm.onsubmit = function(e) {
    e.preventDefault();
    const l = db.loans.find(x=>x.id === $("paymentLoan").value);
    const amount = Number(paymentAmount.value)||0;
    const date = $("paymentDate").value;
    if (!l || amount<=0 || !date) return;
    const due = l.loanType === "fijo"
      ? Math.max(0,window.accrued(l,date)-(Number(l.fixedInterestPaid)||0))
      : Math.max(0,Number(l.pendingInterest)||0)+window.accrued(l,date);
    const maxInterest = interestLimitForPayment(l, amount, date);
    const interest = Math.min(maxInterest,Math.max(0,Number(interestInput.value)||0));
    const principal = Math.min(Math.max(0,amount-interest),Math.max(0,Number(l.principal)||0));
    if (l.loanType === "fijo") l.fixedInterestPaid = (Number(l.fixedInterestPaid)||0)+interest;
    else {
      l.pendingInterest = Math.max(0,(Number(l.pendingInterest)||0)+window.accrued(l,date)-interest);
      l.lastInterestDate = date;
    }
    l.principal = Math.max(0,(Number(l.principal)||0)-principal);
    l.interestPaid = (Number(l.interestPaid)||0)+interest;
    l.principalPaid = (Number(l.principalPaid)||0)+principal;
    if (l.loanType === "fijo") {
      const day = Number(l.weeklyDay ?? weekday(l.next||date));
      let delta = (day-new Date(date+"T12:00:00").getDay()+7)%7; if(delta===0)delta=7;
      l.next = addDays(date,delta);
    } else l.next = addDays(date,15);
    if (l.principal <= 0.005 && window.interestDue(l) <= 0.005) { l.principal=0; l.status="Cancelado"; }
    const c = db.clients.find(x=>x.id===l.clientId);
    const extra = Math.max(0,amount-normalQuota(l));
    const detail = `${clientName(l.clientId)} · Réditos ${money(interest)} · Capital ${money(principal)}${extra>0?` · Excedente a capital ${money(extra)}`:""}${$("paymentNote")?.value?` · ${$("paymentNote").value}`:""}`;
    db.cash.unshift({id:uid(),date,type:"Abono recibido",detail,amount,user:user(),interestAmount:interest,principalAmount:principal});
    log("Abono registrado",`${clientName(l.clientId)} · ${money(amount)} (réditos ${money(interest)}, capital ${money(principal)})`);
    let waUrl = null;
    if (l.loanType !== "fijo" && c?.phone) {
      let phone=String(c.phone).replace(/\D/g,""); if(phone.length===8)phone="505"+phone;
      const msg=`*RAPIYA - COMPROBANTE DE ABONO*\nCliente: ${c.name}\nFecha: ${date}\nAbono recibido: ${money(amount)}\nAplicado a réditos: ${money(interest)}\nAplicado a capital: ${money(principal)}\nCapital pendiente: ${money(l.principal)}\nRéditos pendientes: ${money(window.interestDue(l))}`;
      waUrl=`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`;
    }
    paymentForm.reset(); $("paymentDate").value=today(); interestWasEdited=false;
    save(); if(typeof fillLoanSelect==="function")fillLoanSelect(); refreshSplit(true);
    toast("Abono registrado: réditos y capital separados"); if(waUrl)window.open(waUrl,"_blank","noopener");
  };

  // Permite cambiar el próximo día de cobro desde el expediente del préstamo.
  const oldShowLoan = window.showLoan;
  window.showLoan = function(id) {
    oldShowLoan(id);
    const l = db.loans.find(x=>x.id===id); if(!l) return;
    const holder = $("loanDetail"); if(!holder) return;
    const editor = document.createElement("div"); editor.className="panel"; editor.style.marginTop="12px";
    editor.innerHTML = `<label style="display:flex;flex-direction:column;gap:6px;font-size:13px;font-weight:650">Cambiar próximo día de cobro<input id="editNextDue" type="date" value="${l.next||today()}" style="padding:10px;border:1px solid #dce5df;border-radius:8px"></label><button type="button" class="outline" id="saveNextDue" style="margin-top:8px">Guardar día de cobro</button>`;
    holder.appendChild(editor);
    $("saveNextDue").onclick=()=>{
      const value=$("editNextDue").value; if(!value){toast("Selecciona una fecha");return;}
      l.next=value;
      if(l.loanType==="fijo"){l.weeklyStart=value;l.weeklyDay=weekday(value);}
      log("Día de cobro actualizado",`${clientName(l.clientId)} · ${value}`); save(); showLoan(id); toast("Día de cobro actualizado");
    };
  };

  // Actualiza textos para explicar las reglas correctas.
  const paymentIntro = $("paymentForm")?.previousElementSibling?.querySelector("p");
  if (paymentIntro) paymentIntro.textContent = "Separa el pago entre réditos y capital. Los intereses atrasados que no se paguen quedan pendientes para la siguiente cuota.";
  const hint = $("loanHint");
  if (hint) {
    const originalChange = $("loanType")?.onchange;
    if ($("loanType")) $("loanType").addEventListener("change",()=>{
      setTimeout(()=>{hint.textContent = $("loanType").value==="fijo" ? "Interés fijo mensual sobre el capital original. El total se pacta por los meses contratados (por ejemplo, 14% × 3 meses = 42%). Se distribuye por día solo para calcular pagos anticipados; nunca supera el total pactado y no aumenta por atraso." : "Interés diario sobre el capital pendiente: la tasa quincenal se divide entre 15. Los pagos pueden separarse entre réditos y capital; el excedente de la cuota reduce directamente el capital.";},0);
    });
    hint.textContent = $("loanType")?.value==="fijo" ? "Interés fijo mensual sobre el capital original. El total se pacta por los meses contratados; se distribuye por día para calcular pagos anticipados, sin superar el total pactado ni aumentar por atraso." : "Interés diario sobre el capital pendiente: la tasa quincenal se divide entre 15. Los pagos pueden separarse entre réditos y capital; el excedente de la cuota reduce directamente el capital.";
  }
  if (typeof render === "function") render();
})();
