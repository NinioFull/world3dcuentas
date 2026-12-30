// Seguimiento para el cliente: lo consulta la página world3d.com.bo/seguimiento (el sitio, no el Manager).
//   ?m=<código>  pedido cargado en el Manager (el código lo crea el botón "Seguimiento" y se guarda en cada trabajo)
//   ?c=<uuid>    pedido de la web: se confirma con Supabase y se devuelve solo el avance de impresión de sus trabajos
// Devuelve lo mínimo para el cliente: primer nombre, productos, en qué etapa está cada uno y el % real si se está
// imprimiendo (según la impresora). Nunca teléfonos, notas internas, costos ni fechas prometidas.
import { cuentaServicio, tokenGoogle, aObjeto } from "../alexa/datos.mjs";

const SUPABASE = "https://swlmlwmjicsewwtudeah.supabase.co", SUPA_KEY = "sb_publishable_pbWjcSpwmO1fhBNiYVAoow_OsUHX-y0";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "cache-control": "no-store" };
// Vercel guarda la respuesta 1 min: si el cliente recarga o la abren varios, no se vuelve a leer Firestore cada vez
const responder = (obj, status = 200, cache = status === 200 ? "public, s-maxage=60, stale-while-revalidate=300" : "no-store") =>
  Response.json(obj, { status, headers: { ...CORS, "cache-control": cache } });

const base = () => `https://firestore.googleapis.com/v1/projects/${cuentaServicio().project_id}/databases/(default)/documents`;
async function pedir(url, op = {}) {
  return fetch(url, { ...op, headers: { authorization: "Bearer " + (await tokenGoogle()), "content-type": "application/json" } });
}
async function trabajosDonde(campo, valor) {
  const v = typeof valor === "number" ? { integerValue: String(valor) } : { stringValue: String(valor) };
  const r = await pedir(`${base()}:runQuery`, { method: "POST", body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: "jobs" }], where: { fieldFilter: { field: { fieldPath: campo }, op: "EQUAL", value: v } }, limit: 60,
  } }) });
  if (!r.ok) throw new Error("trabajos " + r.status);
  return (await r.json()).filter((x) => x.document).map((x) => aObjeto(x.document));
}
async function lista(col) {
  const r = await pedir(`${base()}/${col}?pageSize=50`);
  return r.ok ? ((await r.json()).documents || []).map(aObjeto) : [];
}

// Etapa que ve el cliente
const ETAPA = { pending: "recibido", paused: "en produccion", printing: "en produccion", done: "listo", shipping: "listo", shipped: "entregado" };
const ORDEN = ["recibido", "en produccion", "listo", "entregado"];
// Un diseño terminado todavía no es la pieza: para el cliente sigue en producción (también cuando espera su turno para imprimirse)
const etapaDe = (j) => (j.jobType === "design" && ["done", "shipping"].includes(j.status)) || (j.disenoListoAt && j.status === "pending") ? "en produccion" : ETAPA[j.status] || "recibido";
const primerNombre = (n) => { const x = String(n || "").trim().split(/\s+/)[0] || ""; return x ? x[0].toUpperCase() + x.slice(1) : ""; };

async function armar(jobs) {
  jobs = jobs.filter((j) => j.status && j.status !== "cancelled").sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
  if (!jobs.length) return null;
  // % real de lo que se está imprimiendo (puente de impresoras), si está andando
  let vivo = () => null;
  if (jobs.some((j) => j.status === "printing")) {
    const [maquinas, printers, config] = await Promise.all([lista("maquinas"), lista("printers"), lista("config")]);
    const cfg = config.find((d) => d.id === "puente") || {};
    if (Date.now() - Math.max(Number(cfg.latidoPc) || 0, Number(cfg.latidoCelu) || 0) < 6 * 60000) {
      vivo = (pid) => {
        const p = printers.find((x) => x.id === pid); if (!p) return null;
        return (p.maquina && maquinas.find((m) => m.id === p.maquina)) || maquinas.find((m) => m.printer === pid && !printers.some((q) => q.maquina === m.id && q.id !== pid)) || null;
      };
    }
  }
  const items = jobs.map((j) => {
    const etapa = etapaDe(j), it = { nombre: j.fileName || "Pedido", cant: Math.max(1, Number(j.quantity) || 1), etapa };
    if (j.color) it.color = j.color;
    if (j.status === "paused") {   // entre tandas o pausa: se sigue mostrando cuántas van listas, nunca "en pausa"
      const partes = Math.max(1, Number(j.partes) || 1), u = Math.max(1, Number(j.quantity) || 1) * partes, hechas = Math.min(u, Number(j.hechas) || 0);
      if (u > 1 && hechas > 0) { it.hechas = hechas; if (partes > 1) it.piezas = u; it.progreso = Math.max(1, Math.min(99, Math.round(hechas / u * 100))); }
    }
    if (j.status === "printing") {
      const m = vivo(j.printer);
      const partes = Math.max(1, Number(j.partes) || 1), u = Math.max(1, Number(j.quantity) || 1) * partes, porPlaca = Number(j.porPlaca) || 0, hechas = Math.min(u, Number(j.hechas) || 0);
      if (u > 1 && hechas > 0) { it.hechas = hechas; if (partes > 1) { it.piezas = u; } }
      if (u > 1 && porPlaca > 0) {   // por tandas: avance del pedido entero (las ya hechas + lo que va de esta placa)
        let placa = 0;
        if (j.status === "printing") {
          if (m && ["imprimiendo", "preparando", "pausada"].includes(m.estado) && m.progreso != null) { placa = m.progreso / 100; }
          else if (Number(j.duration) > 0 && j.runStart) placa = 1 - Math.max(0, Number(j.remaining || 0) - Math.floor((Date.now() - Number(j.runStart)) / 60000)) / Math.max(1, porPlaca * Number(j.duration) / partes);
        }
        it.progreso = Math.max(0, Math.min(99, Math.round((hechas + porPlaca * Math.max(0, Math.min(1, placa))) / u * 100)));
      } else if (m && ["imprimiendo", "preparando", "pausada"].includes(m.estado) && m.progreso != null) { it.progreso = Math.round(m.progreso); }
      else if (Number(j.duration) > 0 && j.runStart) {   // sin puente: avance estimado por tiempo
        const total = Number(j.duration) * it.cant, resta = Math.max(0, Number(j.remaining || 0) - Math.floor((Date.now() - Number(j.runStart)) / 60000));
        it.progreso = Math.max(0, Math.min(99, Math.round((1 - resta / Math.max(1, total)) * 100)));
      }
    }
    return it;
  });
  const idx = items.map((i) => ORDEN.indexOf(i.etapa)), menor = Math.min(...idx);
  const etapa = menor === 0 && idx.some((x) => x > 0) ? "en produccion" : ORDEN[menor];
  const momentos = (campo) => jobs.map((j) => Number(j[campo]) || 0).filter(Boolean);
  const cuando = {
    recibido: Math.min(...momentos("createdAt")) || null,
    "en produccion": [...momentos("startedAt"), ...momentos("disenoInicio")].length ? Math.min(...momentos("startedAt"), ...momentos("disenoInicio")) : null,
    listo: etapa === "listo" || etapa === "entregado" ? Math.max(...momentos("endedAt"), 0) || null : null,
    entregado: etapa === "entregado" ? Math.max(...momentos("shippedAt"), 0) || null : null,
  };
  // Lo mismo que "Por cobrar" en el Manager: precio menos adelanto; entregado sin deuda = pagado
  const total = jobs.reduce((t, j) => t + (Number(j.price) || 0), 0);
  const porCobrar = jobs.reduce((t, j) => { const saldo = Math.max(0, (Number(j.price) || 0) - (Number(j.deposit) || 0)); return t + (j.status === "shipped" ? (j.debe ? saldo : 0) : saldo); }, 0);
  // Tarjeta de sellos, premio: 10% en el pedido 8 (la cuenta el Manager en sellosPrevios: pedidos pagados de Bs 30+ antes de este)
  const previos = Math.max(-1, ...jobs.map((j) => (Number.isFinite(Number(j.sellosPrevios)) && j.sellosPrevios !== null ? Number(j.sellosPrevios) : -1)));
  const totalLleno = jobs.reduce((t, j) => t + (Number(j.price) || 0) + (Number(j.descSellos) || 0), 0);
  // Este pedido suma su sello apenas está pagado (adelanto o entregado sin deuda), si es desde el inicio de la tarjeta
  const SELLOS_DESDE = 1796140800000;   // 1/12/2026 12:00 (La Paz)
  const pagado = jobs.some((j) => Number(j.deposit) > 0) || jobs.every((j) => j.status === "shipped" && !j.debe);
  const desdeInicio = Math.min(...jobs.map((j) => Number(j.createdAt) || 0)) >= SELLOS_DESDE || jobs.some((j) => j.selloAnterior);   // o pedido anterior sumado a mano
  const sellos = previos < 0 ? null : {
    n: previos + (desdeInicio && pagado && totalLleno >= 30 ? 1 : 0), total: 8, minimo: 30, pct: 10,
    esteConPremio: previos % 8 === 7, aplicado: jobs.some((j) => Number(j.descSellos) > 0),
    descuento: Math.round(jobs.reduce((t, j) => t + (Number(j.descSellos) || 0), 0) * 100) / 100 || null,
  };
  return {
    numero: String(jobs[0].id).slice(-6).toUpperCase(), nombre: primerNombre(jobs[0].clientName), etapa, items, cuando, sellos,
    total: total || null, saldo: total ? Math.round(porCobrar * 100) / 100 : null,
  };
}

export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }

export async function GET(request) {
  const u = new URL(request.url), m = (u.searchParams.get("m") || "").trim(), c = (u.searchParams.get("c") || "").trim().toLowerCase();
  try {
    if (/^[a-z0-9]{10,32}$/i.test(m)) {
      const datos = await armar(await trabajosDonde("seguimiento", m));
      return datos ? responder({ ok: true, ...datos }) : responder({ error: "no encontrado" }, 404);
    }
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c)) {
      // Se confirma con la web que el código existe y a qué pedido corresponde
      const r = await fetch(`${SUPABASE}/rest/v1/rpc/ver_pedido`, { method: "POST", headers: { apikey: SUPA_KEY, "content-type": "application/json" }, body: JSON.stringify({ c }) });
      const p = r.ok ? await r.json() : null;
      if (!p || !p.id) return responder({ error: "no encontrado" }, 404);
      const datos = await armar(await trabajosDonde("webPedido", Number(p.id)));
      return responder({ ok: true, items: datos ? datos.items : [], sellos: datos ? datos.sellos : null });
    }
    return responder({ error: "código no válido" }, 400);
  } catch (e) {
    console.error("Seguimiento:", e);
    // Cuota gratis de Firestore agotada: se avisa como "no disponible por un rato" (y no como pedido inexistente)
    if (/ 429$/.test(String(e && e.message))) return responder({ error: "no disponible", cuota: true }, 503, "public, s-maxage=300");
    return responder({ error: "no disponible" }, 503);
  }
}
