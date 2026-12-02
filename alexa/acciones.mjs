// Acciones por voz sobre la cola: marcar listo, iniciar/reanudar, pausar y entregar.
// Mismos cambios que hace el Manager (src/App.js: completeJ, startJ, resumeJ, pauseJ, shippedJ/resolverCobro).
// Funciones puras: elegir el trabajo, armar lo que se va a decir y los campos a cambiar. Guardar está en datos.mjs.
import { coincideImpresora, faltan, lista, bs, tiempo } from "./respuestas.mjs";

const num = (x) => Number(x) || 0;
const normal = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
const singular = (t) => normal(t).split(" ").map((w) => w.length > 3 && /s$/.test(w) ? w.slice(0, -1) : w).join(" ");
const saldoDe = (j) => Math.max(0, num(j.price) - num(j.deposit));
const porPrioridad = (a, b) => num(a.priority || a.createdAt) - num(b.priority || b.createdAt);
const nombreImp = (p) => (p?.name || "").replace(/^Creality\s+|^Elegoo\s+/i, "") || "la impresora";
const esDiseno = (j) => j.jobType === "design";
// Pedidos de varias piezas por tandas (igual que el Manager: piezasDe, hechasDe, minPieza, porTandas)
const piezas = (j) => Math.max(1, num(j.quantity) || 1) * Math.max(1, num(j.partes) || 1);
const hechasDe = (j) => Math.min(piezas(j), num(j.hechas));
const minPieza = (j) => num(j.duration) / Math.max(1, num(j.partes) || 1);
const porTandas = (j) => piezas(j) > 1 && num(j.porPlaca) > 0;
export const nombreTrabajo = (j) => (j.fileName || "un trabajo").trim() + (num(j.quantity) > 1 ? ` por ${num(j.quantity)}` : "");

export function coincideCliente(j, dicho) {
  const d = normal(dicho), n = normal(j.clientName);
  if (!d || !n) return false;
  // "Boré" encuentra "Perfumería Boré": vale cualquier palabra del nombre (de 4 letras o más)
  return n === d || n.startsWith(d + " ") || n.split(" ")[0] === d || (d.length >= 4 && !d.includes(" ") && n.split(" ").includes(d));
}
// Parecido entre lo dicho y el nombre del trabajo (0 a 1): cuántas palabras dichas aparecen en el nombre,
// tolerando plurales, palabras pegadas o separadas ("porta lapiceros" / "portalapiceros") y errores chicos de Alexa.
const VACIAS = new Set(["del", "las", "los", "con", "para", "que", "una", "uno", "por", "lo", "de", "la", "el", "en", "y"]);
const lev = (a, b) => {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
};
const palabraPegada = (w, nombre) => {
  const pegado = nombre.replace(/ /g, "");
  if (pegado.includes(w)) return true;
  if (/^\d+$/.test(w)) return false;
  return nombre.split(" ").some((x) => x === w || (w.length >= 4 && (x.startsWith(w) || w.startsWith(x) && x.length >= 4)) || (w.length >= 5 && lev(w, x) <= (w.length >= 8 ? 2 : 1)) || (w.length >= 6 && x.length >= 6 && w.slice(0, 6) === x.slice(0, 6)));
};
// Alexa dice "pe ese cuatro" por "PS4": los números pasan a cifras y las letras sueltas no cuentan
const NUMEROS = { cero: "0", uno: "1", una: "1", dos: "2", tres: "3", cuatro: "4", cinco: "5", seis: "6", siete: "7", ocho: "8", nueve: "9", diez: "10" };
export function parecidoTrabajo(j, dicho) {
  const d = singular(dicho).split(" ").map((w) => NUMEROS[w] || w)
    .filter((w) => /^\d+$/.test(w) || (w.length > 3 && !VACIAS.has(w)) || (w.length > 1 && !VACIAS.has(w) && !["pe", "ese", "ele", "eme", "ene", "erre", "te", "be", "ce", "de", "ge", "ka", "jota", "efe", "equis", "ye", "zeta", "uve", "ve"].includes(w)));
  if (!d.length) return 0;
  const n = singular(j.fileName);
  const pegadoDicho = d.join("");
  if (pegadoDicho.length >= 6 && n.replace(/ /g, "").includes(pegadoDicho)) return 1;
  return d.filter((w) => palabraPegada(w, n)).length / d.length;
}
export const coincideTrabajo = (j, dicho) => parecidoTrabajo(j, dicho) >= 0.99;

// Texto libre ("lo de la ka uno", "el freno de mano de Carlos") → { impresora } | { cliente } | { trabajo }
export function interpretar(busqueda, jobs, printers) {
  const b = String(busqueda || "").replace(/^(lo|los|las|el|la)\s+(de|del)\s+(la\s+|el\s+)?/i, "").replace(/^(el|la|los|las|lo)\s+/i, "").trim();
  if (!b) return {};
  if (printers.some((p) => coincideImpresora(p, b))) return { impresora: b };
  if (jobs.some((j) => coincideCliente(j, b))) return { cliente: b };
  // "freno de mano de carlos": trabajo + cliente al final
  const m = /^(.+)\s+de\s+([^ ]+(?:\s+[^ ]+)?)$/i.exec(b);
  if (m && jobs.some((j) => coincideCliente(j, m[2]) && parecidoTrabajo(j, m[1]) >= 0.6)) return { trabajo: m[1], cliente: m[2] };
  return { trabajo: b };
}

function filtrar(jobs, { impresora, cliente, trabajo }, printers) {
  const base = jobs.filter((j) =>
    (!impresora || coincideImpresora(printers.find((p) => p.id === j.printer), impresora)) &&
    (!cliente || coincideCliente(j, cliente)));
  if (!trabajo) return base;
  const conPuntaje = base.map((j) => [j, parecidoTrabajo(j, trabajo)]).filter(([, p]) => p >= 0.6);
  const mejor = Math.max(0, ...conPuntaje.map(([, p]) => p));
  return conPuntaje.filter(([, p]) => p >= mejor - 0.01).map(([j]) => j);
}

// Lo que se guarda en la sesión para hacerlo después de la confirmación
export const foto = (j) => ({ id: j.id, upd: j._upd, printer: j.printer, _faltaVivo: j._faltaVivo ?? null, fileName: j.fileName, quantity: j.quantity, remaining: j.remaining, runStart: j.runStart,
  partes: j.partes ?? null, porPlaca: j.porPlaca ?? null, hechas: j.hechas ?? null, jobType: j.jobType ?? null,
  duration: j.duration, price: j.price, deposit: j.deposit, status: j.status, clientName: j.clientName });

// Respuesta: { decir } (no hay nada que hacer), { elegir: [...] } (hay que preguntar cuál) o { accion, pregunta } (confirmar)
export function proponer(tipo, { jobs, printers = [] }, objetivo = {}, ahora = Date.now()) {
  const imp = objetivo.impresora && printers.find((p) => coincideImpresora(p, objetivo.impresora));
  if (objetivo.impresora && !imp) return { decir: `No encontré una impresora que se llame ${objetivo.impresora}.` };
  const deImp = (estados) => jobs.filter((j) => !esDiseno(j) && j.printer === imp.id && estados.includes(j.status));

  if (tipo === "listo") {
    let c = filtrar(jobs.filter((j) => ["printing", "paused"].includes(j.status)), objetivo, printers);
    if (!c.length && (objetivo.cliente || objetivo.trabajo)) c = filtrar(jobs.filter((j) => j.status === "pending"), objetivo, printers);
    if (!c.length) return { decir: imp ? `La ${nombreImp(imp)} no está imprimiendo nada.` : `No encontré ${dichoDe(objetivo)} en lo que se está imprimiendo ni en la cola.` };
    if (c.length > 1) return { elegir: c.slice(0, 4).map(foto), tipo, permiteTodos: true, pregunta: preguntaCual(c, printers) };
    return confirmar(tipo, [c[0]], printers, ahora);
  }
  if (tipo === "pausar") {
    let c = filtrar(jobs.filter((j) => j.status === "printing" && !esDiseno(j)), objetivo, printers);
    if (!c.length) return { decir: imp ? `La ${nombreImp(imp)} no está imprimiendo nada.` : objetivo.trabajo || objetivo.cliente ? `No encontré ${dichoDe(objetivo)} imprimiéndose.` : "No hay nada imprimiéndose que se pueda pausar." };
    if (c.length > 1) return { elegir: c.slice(0, 4).map(foto), tipo, pregunta: preguntaCual(c, printers) };
    return confirmar(tipo, [c[0]], printers, ahora);
  }
  if (tipo === "iniciar") {
    if (!imp) {
      // Sin impresora: un trabajo nombrado de la cola o uno en pausa
      const c = filtrar(jobs.filter((j) => ["pending", "paused"].includes(j.status) && !esDiseno(j)), objetivo, printers).sort(porPrioridad);
      if (!objetivo.cliente && !objetivo.trabajo) return { decir: "¿En qué impresora? Decí, por ejemplo, inicia lo siguiente en la ka uno." };
      if (!c.length) return { decir: `No encontré ${dichoDe(objetivo)} en la cola.` };
      if (c.length > 1) return { elegir: c.slice(0, 4).map(foto), tipo, pregunta: preguntaCual(c, printers) };
      const ocupada = jobs.find((j) => j.printer === c[0].printer && j.status === "printing" && j.id !== c[0].id);
      if (ocupada) return { decir: `La ${nombreImp(printers.find((p) => p.id === c[0].printer))} está ocupada con ${nombreTrabajo(ocupada)}.` };
      return confirmar(tipo, [c[0]], printers, ahora);
    }
    const imprimiendo = deImp(["printing"]);
    if (imprimiendo.length) return { decir: `La ${nombreImp(imp)} ya está imprimiendo ${nombreTrabajo(imprimiendo[0])}.` };
    const pausado = deImp(["paused"]);
    if (pausado.length && !objetivo.trabajo && !objetivo.cliente) return confirmar(tipo, [pausado[0]], printers, ahora);
    const cola = filtrar(deImp(["pending", "paused"]), { cliente: objetivo.cliente, trabajo: objetivo.trabajo }, printers).sort(porPrioridad);
    if (!cola.length) return { decir: objetivo.trabajo || objetivo.cliente ? `No encontré ese trabajo en la cola de la ${nombreImp(imp)}.` : `No hay nada en cola para la ${nombreImp(imp)}.` };
    return confirmar(tipo, [cola[0]], printers, ahora);
  }
  if (tipo === "envio") {
    // Listo para envío: lo que ya está listo (o, si nombró uno que sigue imprimiéndose, ese mismo)
    let c = filtrar(jobs.filter((j) => j.status === "done" && !esDiseno(j)), objetivo, printers);
    if (!c.length && (objetivo.cliente || objetivo.trabajo || imp)) c = filtrar(jobs.filter((j) => ["printing", "paused", "pending"].includes(j.status) && !esDiseno(j)), objetivo, printers);
    if (!c.length) return { decir: objetivo.cliente || objetivo.trabajo ? `No encontré ${dichoDe(objetivo)} para marcar para envío.` : "No hay nada listo esperando para envío." };
    if (c.length > 1) return { elegir: c.slice(0, 4).map(foto), tipo, permiteTodos: true, pregunta: preguntaCual(c, printers) };
    return confirmar(tipo, [c[0]], printers, ahora);
  }
  if (tipo === "hechas") {
    const c = filtrar(jobs.filter((j) => ["pending", "printing", "paused", "done", "shipping"].includes(j.status) && !esDiseno(j) && piezas(j) > 1), objetivo, printers);
    if (!objetivo.cliente && !objetivo.trabajo && !imp) return { decir: "¿De qué trabajo? Decí, por ejemplo, van cuarenta del bore." };
    if (!c.length) return { decir: `No encontré ${dichoDe(objetivo)} entre los pedidos de varias unidades.` };
    if (c.length > 1) return { elegir: c.slice(0, 4).map(foto), tipo, n: objetivo.n, pregunta: preguntaCual(c, printers) };
    return confirmar(tipo, [c[0]], printers, ahora, objetivo.n);
  }
  if (tipo === "entregar") {
    const listos = filtrar(jobs.filter((j) => ["done", "shipping"].includes(j.status)), objetivo, printers);
    if (!objetivo.cliente && !objetivo.trabajo && !listos.length) return { decir: "No hay nada listo para entregar." };
    if (!listos.length) {
      const enProceso = filtrar(jobs.filter((j) => ["pending", "printing", "paused"].includes(j.status)), objetivo, printers);
      return { decir: enProceso.length ? `Lo de ${enProceso[0].clientName || "ese cliente"} todavía no está listo: ${lista(enProceso.map(nombreTrabajo), 3)}.` : `No encontré nada listo para entregar con ${dichoDe(objetivo)}.` };
    }
    // Si coincide más de un cliente ("Juan"), preguntar cuál; si es un solo cliente, se entrega todo lo suyo junto
    const clientes = [...new Set(listos.map((j) => normal(j.clientName)))];
    if (clientes.length > 1) {
      const uno = clientes.map((k) => listos.find((j) => normal(j.clientName) === k));
      return { elegir: uno.slice(0, 4).map(foto), tipo, porCliente: true, pregunta: "¿De quién? " + uno.slice(0, 4).map((j, i) => `${i + 1}: ${j.clientName}`).join(". ") + "." };
    }
    return confirmar(tipo, listos, printers, ahora);
  }
  return { decir: "No entendí qué hacer." };
}

// Respuesta a "¿Cuál?" con un nombre en vez de número ("el llavero", "lo de Carla"): las opciones que coinciden
export function entreOpciones(opciones, dicho, printers = []) {
  const objetivo = interpretar(dicho, opciones, printers);
  if (!objetivo.trabajo && !objetivo.cliente && !objetivo.impresora) return [];
  return filtrar(opciones, objetivo, printers);
}

const dichoDe = (o) => [o.trabajo && `"${o.trabajo}"`, o.cliente && `de ${o.cliente}`].filter(Boolean).join(" ") || "ese trabajo";

function preguntaCual(c, printers) {
  return "¿Cuál? " + c.slice(0, 4).map((j, i) => {
    const p = printers.find((x) => x.id === j.printer);
    return `${i + 1}: ${nombreTrabajo(j)}${j.clientName ? " de " + j.clientName.trim() : ""}${p && ["printing", "paused"].includes(j.status) ? " en la " + nombreImp(p) : ""}`;
  }).join(". ") + (c.length > 4 ? ". Hay más; si no está, decí el nombre." : ".");
}

// "cuarenta y cinco del bore" / "45 hechas de lo de mario" → { n: 45, resto: "bore" | "lo de mario" }
const UNIDADES = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15,
  dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25,
  veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90, cien: 100, ciento: 100,
  doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900, mil: 1000 };
export function cantidadYResto(texto) {
  const w = normal(texto).split(" ").filter(Boolean);
  let i = 0, n = null;
  if (/^\d+$/.test(w[0] || "")) { n = Number(w[0]); i = 1; }
  else {
    let total = 0, vio = false;
    while (i < w.length && (w[i] in UNIDADES || (vio && w[i] === "y" && w[i + 1] in UNIDADES))) {
      if (w[i] === "y") { i++; continue; }
      const v = UNIDADES[w[i]];
      total = v === 1000 ? (total || 1) * 1000 : total + v; vio = true; i++;
    }
    if (vio) n = total;
  }
  if (n == null) return { n: null, resto: texto };
  while (["hechas", "hechos", "piezas", "unidades", "listas", "listos", "ya"].includes(w[i])) i++;
  if (["de", "del"].includes(w[i])) i++;
  return { n, resto: w.slice(i).join(" ") };
}

export function confirmar(tipo, js, printers, ahora = Date.now(), n) {
  const j = js[0], p = printers.find((x) => x.id === j.printer), enImp = p ? ` en la ${nombreImp(p)}` : "";
  const accion = { tipo, trabajos: js.map(foto), ...(tipo === "hechas" ? { n: num(n) } : {}) };
  if (tipo === "listo" && js.length === 1 && porTandas(j) && !esDiseno(j)) {
    const u = piezas(j), h = Math.min(u, hechasDe(j) + num(j.porPlaca));
    return { accion, pregunta: h < u ? `¿Terminó la impresión de ${j.porPlaca} de ${(j.fileName || "").trim()}? Quedarían ${h} de ${u} hechas y el resto sigue en cola.` : `¿Marco ${(j.fileName || "").trim()} como listo? Con esta impresión están las ${u}.` };
  }
  if (tipo === "hechas") {
    const u = piezas(j), n = Math.min(u, accion.n ?? 0);
    return { accion, pregunta: n >= u ? `¿Anoto que están las ${u} de ${(j.fileName || "").trim()} y lo marco como listo?` : `¿Anoto ${n} de ${u} hechas de ${(j.fileName || "").trim()}${j.clientName ? " de " + j.clientName.trim() : ""}?` };
  }
  if (tipo === "listo") return { accion, pregunta: js.length > 1 ? `¿Marco como listos ${lista(js.map(nombreTrabajo), 4)}?` : `¿Marco ${nombreTrabajo(j)}${j.clientName ? " de " + j.clientName.trim() : ""} como listo?` };
  if (tipo === "envio") return { accion, pregunta: js.length > 1 ? `¿Marco ${lista(js.map(nombreTrabajo), 4)} como listos para envío?`
    : `¿Marco ${nombreTrabajo(j)}${j.clientName ? " de " + j.clientName.trim() : ""} como listo para envío?${["printing", "paused", "pending"].includes(j.status) ? " Todavía figura sin terminar." : ""}` };
  if (tipo === "pausar") {
    const f = faltan(j, ahora);
    return { accion, pregunta: `¿Pauso ${nombreTrabajo(j)}${enImp}? ${f > 0 ? `Le faltan ${tiempo(f)}.` : "Según el contador ya debería haber terminado."}` };
  }
  if (tipo === "iniciar") return { accion, pregunta: j.status === "paused" ? `¿Reanudo ${nombreTrabajo(j)}${enImp}?` : `¿Inicio ${nombreTrabajo(j)}${enImp}?` };
  if (tipo === "entregar") {
    const saldo = js.reduce((s, x) => s + saldoDe(x), 0), quien = j.clientName?.trim() || "el cliente";
    const que = `${quien} se lleva ${lista(js.map(nombreTrabajo), 4)}.`;
    if (saldo > 0) return { accion: { ...accion, saldo }, pago: true, pregunta: `${que} Tiene un saldo de ${bs(saldo)}. ¿Te pagó en efectivo, por QR, o queda debiendo?` };
    return { accion: { ...accion, saldo: 0 }, pregunta: `${que} Ya está pagado. ¿Lo marco como entregado?` };
  }
  return { decir: "No entendí qué hacer." };
}

// Campos que cambian en Firestore para un trabajo (igual que el Manager)
export function cambios(tipo, j, ahora = Date.now(), metodo) {
  if (tipo === "listo") {
    if (porTandas(j) && !esDiseno(j)) {   // como cierrePlaca del Manager: suma esta impresión y, si faltan, queda en pausa
      const u = piezas(j), h = Math.min(u, hechasDe(j) + num(j.porPlaca));
      if (h < u) return { status: "paused", hechas: h, remaining: Math.round((u - h) * minPieza(j)), runStart: null, tandaAt: ahora, tandas: num(j.tandas) + 1, pausaManual: false };
      return { status: "done", hechas: u, endedAt: ahora, remaining: 0, runStart: null };
    }
    return { status: "done", endedAt: ahora, remaining: 0, runStart: null, ...(piezas(j) > 1 && !esDiseno(j) ? { hechas: piezas(j) } : {}) };
  }
  if (tipo === "hechas") {   // como guardarHechas del Manager
    const u = piezas(j), h = Math.max(0, Math.min(u, Math.round(num(metodo))));
    if (h >= u) return ["done", "shipping", "shipped"].includes(j.status) ? { hechas: u } : { status: "done", hechas: u, endedAt: ahora, remaining: 0, runStart: null };
    if (j.status === "printing") return { hechas: h, ...(num(j.porPlaca) > u - h ? { porPlaca: u - h } : {}) };
    return { status: j.status === "pending" && h === 0 ? "pending" : "paused", hechas: h, remaining: Math.round((u - h) * minPieza(j)), runStart: null, endedAt: null, pausaManual: false };
  }
  if (tipo === "envio") return j.status === "done" ? { status: "shipping" } : { status: "shipping", endedAt: ahora, remaining: 0, runStart: null };
  if (tipo === "pausar") return { status: "paused", remaining: Math.max(0, faltan(j, ahora)), runStart: null };
  if (tipo === "iniciar") return j.status === "paused"
    ? { status: "printing", runStart: ahora }
    : { status: "printing", startedAt: ahora, runStart: ahora, remaining: num(j.duration) * Math.max(1, num(j.quantity) || 1) };
  if (tipo === "entregar") {
    if (saldoDe(j) <= 0) return { status: "shipped", shippedAt: ahora, debe: false };
    return metodo === "debe"
      ? { status: "shipped", shippedAt: ahora, debe: true, pagoSaldo: null, saldoCobradoAt: null }
      : { status: "shipped", shippedAt: ahora, debe: false, pagoSaldo: metodo, saldoCobradoAt: ahora };
  }
  throw new Error("acción desconocida " + tipo);
}

export function hecho(tipo, js, metodo, saldo) {
  const que = lista(js.map(nombreTrabajo), 3);
  if (tipo === "listo" && js.length === 1 && porTandas(js[0]) && !esDiseno(js[0])) {
    const j = js[0], u = piezas(j), h = Math.min(u, hechasDe(j) + num(j.porPlaca));
    if (h < u) return `Anotado: van ${h} de ${u}. ${(j.fileName || "").trim()} quedó en pausa para la próxima impresión.`;
  }
  if (tipo === "listo") return `Listo, ${que} ${js.length > 1 ? "quedaron listos" : "quedó listo"} para entregar.`;
  if (tipo === "envio") return `Listo, ${que} ${js.length > 1 ? "quedaron" : "quedó"} para envío.`;
  if (tipo === "hechas") { const j = js[0], u = piezas(j), n = Math.min(u, Math.round(num(metodo))); return n >= u ? `Listo, ${que} quedó listo: ${u} de ${u}.` : `Anotado: ${n} de ${u} hechas de ${que}.`; }
  if (tipo === "pausar") return `Pausé ${que}.`;
  if (tipo === "iniciar") return `Listo, ${que} está imprimiendo.`;
  if (tipo === "entregar") {
    if (!saldo) return `Entregado: ${que}.`;
    return metodo === "debe" ? `Entregado. Queda debiendo ${bs(saldo)}.` : `Entregado y cobrado ${bs(saldo)} ${metodo === "qr" ? "por QR" : "en efectivo"}.`;
  }
  return "Listo.";
}

export const metodoDePago = (dicho) => {
  const d = normal(dicho);
  if (/debe|fiado|no pago|despues|deuda|pendiente|todavia no/.test(d)) return "debe";
  if (/qr|cu ?erre|transfer|banco|tigo|deposit/.test(d)) return "qr";
  if (/efectivo|cash|en mano|billete|plata/.test(d)) return "efectivo";
  return null;
};
