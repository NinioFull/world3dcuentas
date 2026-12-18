// ─── CONSULTAS ──────────────────────────────────────────────────────────────────
// Grabar la charla con un cliente que todavía no confirmó, y que Claude deje el resumen para el taller:
// piezas, colores, medidas, partes frágiles, qué pedirle al cliente, sugerencias y lo que no hay que olvidar.
// Cada consulta queda en Firestore (colección "consultas") como pendiente / confirmado / descartado.
// "Confirmar" abre el formulario de pedido ya completado; al guardarlo, la consulta queda confirmada con su pedido.
//
// Cómo se pasa la voz a texto:
//   · audio: el iPad graba en partes de 90 s y cada parte se manda a /api/consulta-audio (Groq u OpenAI) mientras la
//     charla sigue. Necesita GROQ_API_KEY u OPENAI_API_KEY en Vercel. El audio no se guarda: solo el texto.
//   · dictado: sin esa clave, usa el dictado del navegador (gratis; en Safari se corta solo y se vuelve a prender).
//   · escrito: notas tipeadas, para cuando no se puede grabar.
// El resumen lo arma Claude en /api/consulta-resumen (la misma ANTHROPIC_API_KEY del control por voz).
import { useState, useEffect } from "react";
import { collection, onSnapshot, addDoc, updateDoc, deleteDoc, doc, query, where } from "./datos";
import { C } from "./tema";
import { DEMO } from "./web";
import { Mic, X, CheckCircle2, RotateCcw, ChevronLeft, AlertTriangle, MessageCircle, Plus, Square, FileText, Sparkles } from "lucide-react";
import { HOJA_TAB } from "./tab";

const DIA = 86400000;
const PARTE_MS = 90000;   // cada parte es un archivo completo y chico (Vercel acepta hasta 4,5 MB por pedido)
const esperar = (ms) => new Promise(r => setTimeout(r, ms));
const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
const telWa = (t) => { let d = String(t || "").replace(/\D/g, ""); if (d.length === 8) d = "591" + d; return d; };
const fechaCorta = (t) => t ? new Date(t).toLocaleString("es-BO", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const duracion = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); const m = Math.floor(s / 60); return `${m}:${String(s % 60).padStart(2, "0")}`; };

// ── ¿Qué hay configurado en Vercel? (transcripción y Claude) ──
let infoApi = null;
export async function estadoApiConsultas() {
  if (DEMO) return { transcripcion: "demo", claude: true };
  if (infoApi) return infoApi;
  try { const r = await fetch("/api/consulta-audio", { cache: "no-store" }); infoApi = r.ok ? await r.json() : { transcripcion: null, claude: true }; }
  catch (e) { return { transcripcion: null, claude: true }; }
  return infoApi;
}
const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const puedeGrabarAudio = () => typeof window !== "undefined" && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia;

// ── Grabadora: una sola para toda la app, así sigue grabando aunque cambies de pantalla ──
const G = { fase: "quieto", modo: null, id: null, cliente: "", telefono: "", inicio: 0, partes: [], dictado: "", provisional: "", error: null, aviso: null,
  stream: null, rec: null, sr: null, wake: null, rotarT: null, guardarT: null, ctx: null };
const oyentes = new Set();
const avisar = () => oyentes.forEach(f => { try { f(); } catch (e) {} });
// Mientras se graba o se cierra la grabación, la app no se recarga sola (ver App.js)
export const grabandoConsulta = () => ["grabando", "cerrando", "resumiendo"].includes(G.fase);
export function useGrabadora() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set(n => n + 1); oyentes.add(f);
    const t = setInterval(() => { if (G.fase === "grabando") f(); }, 1000);   // reloj de la grabación
    return () => { oyentes.delete(f); clearInterval(t); };
  }, []);
  return G;
}
// Audio de partes que no se pudieron pasar a texto (queda en memoria mientras la app está abierta, para reintentar)
const audiosFallidos = new Map();

const textoActual = () => G.modo === "audio"
  ? G.partes.map(p => p.texto).filter(Boolean).join(" ").replace(/\s+/g, " ").trim()
  : [G.dictado, G.provisional].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
const segundos = () => G.inicio ? Math.round((Date.now() - G.inicio) / 1000) : 0;
const guardarAvance = () => {
  if (!G.id || !G.ctx) return;
  updateDoc(doc(G.ctx.db, "consultas", G.id), { transcripcion: textoActual(), duracionSeg: segundos(), actualizadaEn: Date.now() }).catch(() => {});
};
async function pedirPantalla() { try { if (navigator.wakeLock && !G.wake) { G.wake = await navigator.wakeLock.request("screen"); G.wake.addEventListener?.("release", () => { G.wake = null; }); } } catch (e) {} }
function soltarPantalla() { try { G.wake?.release(); } catch (e) {} G.wake = null; }
if (typeof document !== "undefined") document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || G.fase !== "grabando") return;
  pedirPantalla();
  // iOS corta el micrófono si la app pasó a segundo plano: se vuelve a pedir y se sigue en una parte nueva
  if (G.modo === "audio" && G.stream && G.stream.getAudioTracks().every(t => t.readyState === "ended")) {
    try { G.stream = await pedirMicrofono(); G.aviso = "Se cortó el micrófono un momento (la app quedó atrás). Ya sigue grabando."; nuevaParte(); avisar(); }
    catch (e) { G.aviso = "Se cortó el micrófono. Tocá Terminar y empezá otra grabación."; avisar(); }
  }
});

const pedirMicrofono = () => navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
const tipoAudio = () => ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find(t => { try { return window.MediaRecorder.isTypeSupported(t); } catch (e) { return false; } }) || "";

function nuevaParte() {
  const tipo = tipoAudio();
  let rec; try { rec = new MediaRecorder(G.stream, { ...(tipo ? { mimeType: tipo } : {}), audioBitsPerSecond: 64000 }); } catch (e) { rec = new MediaRecorder(G.stream); }
  const trozos = [], parte = { n: G.partes.length, estado: "grabando", texto: "", blob: null };
  G.partes.push(parte);
  rec.ondataavailable = (e) => { if (e.data && e.data.size) trozos.push(e.data); };
  rec.onstop = () => {
    parte.blob = new Blob(trozos, { type: (rec.mimeType || tipo || "audio/mp4").split(";")[0] });
    if (parte.blob.size < 3000) { parte.estado = "vacia"; parte.blob = null; avisar(); return; }   // menos de un segundo
    parte.estado = "subiendo"; avisar(); transcribirParte(parte);
  };
  rec.start(); G.rec = rec;
}
function rotar() {
  if (G.fase !== "grabando" || !G.rec || G.rec.state === "inactive") return;
  const viejo = G.rec; try { viejo.stop(); } catch (e) {}
  nuevaParte();
}
async function transcribirParte(parte, intento = 0) {
  const ctx = G.ctx;
  if (DEMO) { await esperar(600); parte.texto = DEMO_CHARLA[parte.n % DEMO_CHARLA.length]; parte.estado = "lista"; parte.blob = null; guardarAvance(); avisar(); return; }
  const anterior = G.partes.slice(0, parte.n).map(p => p.texto).join(" ").slice(-300);
  try {
    const token = await ctx.getToken();
    const r = await fetch("/api/consulta-audio", { method: "POST", body: parte.blob,
      headers: { "content-type": parte.blob.type || "audio/mp4", authorization: `Bearer ${token}`, "x-anterior": encodeURIComponent(anterior) } });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(d.error || "err"), { status: r.status });
    parte.texto = d.texto || ""; parte.estado = "lista"; parte.blob = null;
    guardarAvance();
  } catch (e) {
    if (intento < 2 && e.status !== 401 && e.status !== 503) { await esperar(3000 * (intento + 1)); return transcribirParte(parte, intento + 1); }
    parte.estado = "error"; parte.error = e.status === 503 ? "Falta la clave de transcripción en Vercel" : navigator.onLine ? "No se pudo pasar a texto" : "Sin internet";
  }
  avisar();
}

function arrancarDictado() {
  const sr = new SR(); sr.lang = "es-BO"; sr.continuous = true; sr.interimResults = true;
  const base = G.dictado;
  sr.onresult = (e) => {
    let fin = "", prov = "";
    for (let i = 0; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) fin += t + " "; else prov += t; }
    G.dictado = `${base} ${fin}`.replace(/\s+/g, " ").trim(); G.provisional = prov; avisar();
  };
  sr.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { G.error = "El iPad no dio permiso al micrófono o al dictado. Activalo en Configuración › Safari › Micrófono (y Dictado en Teclado)."; avisar(); } };
  // Safari corta el dictado cada tanto: se vuelve a prender solo mientras se graba
  sr.onend = () => {
    if (G.fase !== "grabando" || G.sr !== sr || G.error) return;
    G.dictado = [G.dictado, G.provisional].filter(Boolean).join(" ").trim(); G.provisional = "";
    setTimeout(() => { if (G.fase === "grabando" && G.sr === sr) arrancarDictado(); }, 300);
  };
  G.sr = sr; try { sr.start(); } catch (e) {}
}

function limpiar() {
  clearInterval(G.rotarT); clearInterval(G.guardarT);
  try { if (G.rec && G.rec.state !== "inactive") { G.rec.onstop = null; G.rec.stop(); } } catch (e) {}
  try { if (G.sr) { G.sr.onend = null; G.sr.abort(); } } catch (e) {}
  try { G.stream?.getTracks().forEach(t => t.stop()); } catch (e) {}
  soltarPantalla();
  Object.assign(G, { fase: "quieto", modo: null, id: null, cliente: "", telefono: "", inicio: 0, partes: [], dictado: "", provisional: "", error: null, aviso: null, stream: null, rec: null, sr: null, rotarT: null, guardarT: null });
  avisar();
}

// ctx = { db, getToken, catalogo, colores }
export async function empezarConsulta(ctx, { cliente, telefono, modo }) {
  if (G.fase !== "quieto") throw new Error("Ya hay una grabación en curso");
  let stream = null;
  if (modo === "audio" && !DEMO) {
    try { stream = await pedirMicrofono(); }
    catch (e) { throw new Error(e && e.name === "NotAllowedError" ? "El iPad no dio permiso al micrófono. Activalo en Configuración › Safari › Micrófono y probá de nuevo." : "No se pudo usar el micrófono."); }
  }
  const ahora = Date.now();
  const ref = await addDoc(collection(ctx.db, "consultas"), { cliente: cliente.trim(), telefono: (telefono || "").trim(), estado: "grabando", modo,
    creadaEn: ahora, actualizadaEn: ahora, transcripcion: "", notas: "", resumen: null, duracionSeg: 0 });
  Object.assign(G, { fase: "grabando", modo, id: ref.id, cliente: cliente.trim(), telefono: (telefono || "").trim(), inicio: ahora, partes: [], dictado: "", provisional: "", error: null, aviso: null, stream, ctx });
  if (modo === "audio") {
    if (DEMO) { G.rotarT = setInterval(() => { const p = { n: G.partes.length, estado: "subiendo", texto: "" }; G.partes.push(p); transcribirParte(p); }, 4000); }
    else {
      stream.getAudioTracks().forEach(t => { t.onended = () => { if (G.fase === "grabando") { G.aviso = "Se cortó el micrófono. Dejá la app adelante y la pantalla prendida."; avisar(); } }; });
      nuevaParte(); G.rotarT = setInterval(rotar, PARTE_MS);
    }
  } else if (modo === "dictado") { if (DEMO) G.dictado = DEMO_CHARLA.join(" "); else arrancarDictado(); }
  G.guardarT = setInterval(guardarAvance, 30000);
  pedirPantalla(); avisar();
  return ref.id;
}

export async function cancelarConsulta() {
  const id = G.id, ctx = G.ctx;
  limpiar();
  if (id && ctx) { try { await deleteDoc(doc(ctx.db, "consultas", id)); } catch (e) {} }
}

export async function terminarConsulta() {
  if (G.fase !== "grabando") return null;
  G.fase = "cerrando"; avisar();
  clearInterval(G.rotarT); clearInterval(G.guardarT);
  if (G.modo === "audio" && !DEMO) {
    const r = G.rec; G.rec = null;
    if (r && r.state !== "inactive") await new Promise(ok => { const antes = r.onstop; r.onstop = (e) => { antes && antes(e); ok(); }; try { r.stop(); } catch (e) { ok(); } });
    try { G.stream?.getTracks().forEach(t => t.stop()); } catch (e) {}
  }
  if (G.modo === "dictado") { try { if (G.sr) { G.sr.onend = null; G.sr.stop(); } } catch (e) {} G.dictado = textoActual(); G.provisional = ""; }
  // Esperar a que terminen de pasarse a texto las últimas partes (hasta 2 min)
  const hasta = Date.now() + 120000;
  while (G.partes.some(p => p.estado === "subiendo") && Date.now() < hasta) await esperar(500);
  soltarPantalla();
  const ctx = G.ctx, id = G.id, cliente = G.cliente, texto = textoActual();
  const fallidas = G.partes.filter(p => p.estado === "error" && p.blob);
  if (fallidas.length) audiosFallidos.set(id, fallidas.map(p => ({ n: p.n, blob: p.blob })));
  await updateDoc(doc(ctx.db, "consultas", id), { transcripcion: texto, duracionSeg: segundos(), estado: "pendiente", partesSinTexto: fallidas.length || 0, actualizadaEn: Date.now() }).catch(() => {});
  G.fase = "resumiendo"; avisar();
  if (texto) await resumirConsulta(ctx, { id, cliente, transcripcion: texto, notas: "" });
  else await updateDoc(doc(ctx.db, "consultas", id), { resumenError: fallidas.length ? "No se pudo pasar el audio a texto. Probá Reintentar." : "No se escuchó nada en la grabación." }).catch(() => {});
  limpiar();
  return id;
}

// Notas escritas a mano (sin grabar)
export async function guardarConsultaEscrita(ctx, { cliente, telefono, notas }) {
  const ahora = Date.now();
  const ref = await addDoc(collection(ctx.db, "consultas"), { cliente: cliente.trim(), telefono: (telefono || "").trim(), estado: "pendiente", modo: "escrito",
    creadaEn: ahora, actualizadaEn: ahora, transcripcion: "", notas: notas.trim(), resumen: null, duracionSeg: 0 });
  await resumirConsulta(ctx, { id: ref.id, cliente, transcripcion: "", notas });
  return ref.id;
}

// Pasar de nuevo a texto las partes que fallaron (mientras la app siga abierta)
export const tieneAudioPendiente = (id) => (audiosFallidos.get(id) || []).length > 0;
export async function reintentarAudio(ctx, c) {
  const partes = audiosFallidos.get(c.id) || []; if (!partes.length) return false;
  const textos = [], quedan = [];
  for (const p of partes) {
    try {
      const r = await fetch("/api/consulta-audio", { method: "POST", body: p.blob, headers: { "content-type": p.blob.type || "audio/mp4", authorization: `Bearer ${await ctx.getToken()}` } });
      const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.error);
      textos.push(d.texto || "");
    } catch (e) { quedan.push(p); }
  }
  if (quedan.length) audiosFallidos.set(c.id, quedan); else audiosFallidos.delete(c.id);
  // Las partes recuperadas van al final con una marca (su orden exacto se perdió)
  const transcripcion = [c.transcripcion, textos.filter(Boolean).length ? `[recuperado] ${textos.join(" ")}` : ""].filter(Boolean).join(" ");
  await updateDoc(doc(ctx.db, "consultas", c.id), { transcripcion, partesSinTexto: quedan.length, actualizadaEn: Date.now() });
  if (textos.some(Boolean)) await resumirConsulta(ctx, { id: c.id, cliente: c.cliente, transcripcion, notas: c.notas || "" });
  return !quedan.length;
}

export async function resumirConsulta(ctx, { id, cliente, transcripcion, notas }) {
  const ref = doc(ctx.db, "consultas", id);
  await updateDoc(ref, { resumiendo: true, resumenError: null }).catch(() => {});
  try {
    let resumen;
    if (DEMO) { await esperar(800); resumen = DEMO_RESUMEN; }
    else {
      const r = await fetch("/api/consulta-resumen", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken: await ctx.getToken(), cliente, transcripcion, notas, catalogo: (ctx.catalogo || []).filter(x => x && x.name).map(x => ({ id: x.id, nombre: x.name, precio: Number(x.price) || 0 })), colores: ctx.colores || [] }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.falta === "clave" ? "Falta la clave de Claude en Vercel (ANTHROPIC_API_KEY)." : r.status === 401 ? "Solo la cuenta del taller puede usar esto." : "Claude no respondió" + (d.detalle ? ` (${d.detalle})` : "") + ". Probá Resumir de nuevo.");
      resumen = d.resumen;
    }
    const tel = String(resumen?.telefono || "").trim();
    await updateDoc(ref, { resumen: JSON.parse(JSON.stringify(resumen || {})), resumiendo: false, resumenError: null, resumidaEn: Date.now(), ...(tel ? { telefonoDicho: tel } : {}) });
    return true;
  } catch (e) {
    await updateDoc(ref, { resumiendo: false, resumenError: navigator.onLine ? (e.message || "No se pudo resumir") : "Sin internet: tocá Resumir de nuevo cuando vuelva." }).catch(() => {});
    return false;
  }
}

export const marcarConsultaConfirmada = (db, id, jobIds) =>
  updateDoc(doc(db, "consultas", id), { estado: "confirmado", jobIds: jobIds || [], confirmadaEn: Date.now(), actualizadaEn: Date.now() }).catch(() => {});

// Las consultas de los últimos 4 meses (son pocas: no gasta la cuota de Firestore)
export function useConsultas(db, activo) {
  const [lista, setLista] = useState([]);
  useEffect(() => {
    if (!activo) return;
    const q = query(collection(db, "consultas"), where("creadaEn", ">", Date.now() - 120 * DIA));
    return onSnapshot(q, (s) => setLista(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (b.creadaEn || 0) - (a.creadaEn || 0))),
      (e) => console.error("Consultas:", e));
  }, [db, activo]);
  return lista;
}

// ── De consulta a pedido: arma lo que va en el formulario ──
const elegir = (texto, opciones) => {
  const t = norm(texto); if (!t) return "";
  const exacta = opciones.find(o => norm(o) === t); if (exacta) return exacta;
  return [...opciones].sort((a, b) => b.length - a.length).find(o => t.includes(norm(o))) || "";
};
export function armarPedido(c, { catalogo = [], colores = [], materiales = [] } = {}) {
  const r = c.resumen || {}, piezas = Array.isArray(r.piezas) && r.piezas.length ? r.piezas : [{ que: "" }];
  const unaLinea = (l) => (Array.isArray(l) ? l : []).filter(Boolean).join("; ");
  const entrega = r.fecha_entrega && !isNaN(Date.parse(r.fecha_entrega)) ? Date.parse(r.fecha_entrega) : null;
  const item = (p) => {
    const prod = p.producto_id && catalogo.find(x => x.id === p.producto_id);
    const color = elegir(p.colores, colores) || (p.colores ? String(p.colores).slice(0, 40) : "") || prod?.color || "";
    const material = elegir(p.material, materiales) || prod?.material || "";
    const q = Math.max(1, Number(p.cantidad) || 1), unit = Number(prod?.price) || 0;
    return { fileName: prod?.name || p.que || "", quantity: String(q), color, material,
      unitPrice: unit ? String(unit) : "", weight: prod?.weight || "", duration: prod?.duration || "", partes: Number(prod?.partes) > 1 ? String(prod.partes) : "",
      detalle: [p.medidas && `Medidas: ${p.medidas}`, p.colores && `Colores: ${p.colores}`, p.detalles].filter(Boolean).join(" · ") };
  };
  const items = piezas.map(item);
  const comunes = [
    `De la consulta del ${fechaCorta(c.creadaEn)}`,
    r.resumen,
    unaLinea(r.partes_fragiles) && `Frágil: ${unaLinea(r.partes_fragiles)}`,
    unaLinea(r.pedir_al_cliente) && `Pedirle: ${unaLinea(r.pedir_al_cliente)}`,
    unaLinea(r.recordar) && `Recordar: ${unaLinea(r.recordar)}`,
    r.presupuesto && `Precio hablado: ${r.presupuesto}`,
    c.notas && `Notas: ${c.notas}`,
  ].filter(Boolean);
  const telefono = c.telefono || c.telefonoDicho || r.telefono || "";
  if (items.length === 1) {
    const it = items[0];
    const form = { fileName: it.fileName, quantity: it.quantity, clientName: c.cliente || "", clientPhone: telefono, color: it.color, material: it.material,
      notes: [comunes[0], it.detalle, ...comunes.slice(1)].filter(Boolean).join("\n"), consultaId: c.id };
    if (it.unitPrice) { form.unitPrice = it.unitPrice; form.price = String(Number(it.unitPrice) * Number(it.quantity)); }
    if (it.weight) form.weight = it.weight; if (it.duration) form.duration = it.duration; if (it.partes) form.partes = it.partes;
    if (entrega) form.deliveryAt = entrega;
    return { varios: false, form };
  }
  return { varios: true,
    items: items.map(({ detalle, ...x }) => x),
    cliente: { name: c.cliente || "", phone: telefono, zona: "", deliveryAt: entrega, deposit: "",
      notes: [comunes[0], ...items.map(it => it.detalle && `${it.fileName}: ${it.detalle}`), ...comunes.slice(1)].filter(Boolean).join("\n") } };
}

// ── Pantalla ──
const ESTADOS = { pendiente: "Pendiente", confirmado: "Confirmada", descartado: "Descartada", grabando: "Grabando" };
const inputSt = { width: "100%", padding: "14px 16px", borderRadius: C.rMd, border: `1.5px solid ${C.bg5}`, fontSize: "var(--fs-bt)", color: C.t1, background: C.bg3, boxSizing: "border-box", outline: "none", fontFamily: "inherit" };
const btn = (ppal, extra) => ({ minHeight: 46, padding: "0 18px", borderRadius: C.rMd, border: ppal ? "none" : `1px solid ${C.bg5}`, background: ppal ? `linear-gradient(135deg,${C.orange},${C.orangeD})` : "transparent",
  color: ppal ? "#191513" : C.t1, fontSize: "var(--fs-base)", fontWeight: 900, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, ...extra });
const chip = (activo) => ({ minHeight: 38, padding: "0 14px", borderRadius: C.rPill, border: `1px solid ${activo ? C.orange : C.bg5}`, background: activo ? C.orangeBg : "transparent", color: activo ? C.t1 : C.t3, fontSize: "var(--fs-sec)", fontWeight: 800, cursor: "pointer" });
const tarjeta = { background: C.bg2, border: `1px solid ${C.bg4}`, borderRadius: C.r, padding: "14px 16px" };

function Lista({ titulo, items, destacado }) {
  const l = (Array.isArray(items) ? items : []).filter(Boolean);
  if (!l.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div style={{ fontSize: "var(--fs-aux)", fontWeight: 900, color: destacado ? C.orange : C.t3, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>{titulo}</div>
      <ul style={{ margin: 0, paddingLeft: 20, color: C.t1, fontSize: "var(--fs-base)", lineHeight: 1.5 }}>{l.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

function AvisoGrabar({ cliente }) {
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "flex-start", background: C.orangeBg, border: `1px solid ${C.orange}66`, borderRadius: C.rMd, padding: "10px 12px", fontSize: "var(--fs-sec)", color: C.t1, lineHeight: 1.4 }}>
      <AlertTriangle size={18} color={C.orange} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
      <span>Avisale a {cliente ? <b>{cliente}</b> : "tu cliente"} que vas a grabar la charla para no olvidarte de ningún detalle.</span>
    </div>
  );
}

export function ConsultasView({ db, getToken, consultas, isMobile, privado, catalogo, colores, materiales, abrirPedido, toast, jobs, goToJob }) {
  const g = useGrabadora();
  const [filtro, setFiltro] = useState("pendiente");
  const [selId, setSelId] = useState(null);
  const [nueva, setNueva] = useState(null);   // { cliente, telefono, escrito, notas, error, enviando }
  const [api, setApi] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { estadoApiConsultas().then(setApi); }, []);
  const ctx = { db, getToken, catalogo, colores };
  const modo = api?.transcripcion && (puedeGrabarAudio() || DEMO) ? "audio" : SR ? "dictado" : null;
  const sel = consultas.find(c => c.id === selId);
  const interrumpida = (c) => c.estado === "grabando" && c.id !== g.id;
  const cuenta = (e) => consultas.filter(c => e === "todas" || c.estado === e || (e === "pendiente" && interrumpida(c))).length;
  const visibles = consultas.filter(c => c.id !== g.id && (filtro === "todas" || c.estado === filtro || (filtro === "pendiente" && interrumpida(c))));

  const empezar = async () => {
    if (!nueva.cliente.trim()) { setNueva(n => ({ ...n, error: "Poné el nombre del cliente." })); return; }
    setNueva(n => ({ ...n, enviando: true, error: null }));
    try {
      if (nueva.escrito || !modo) {
        if (!nueva.notas.trim()) { setNueva(n => ({ ...n, enviando: false, error: "Escribí lo que te pidió el cliente." })); return; }
        const id = await guardarConsultaEscrita(ctx, nueva); setNueva(null); setSelId(id);
      } else { await empezarConsulta(ctx, { ...nueva, modo }); setNueva(null); }
    } catch (e) { setNueva(n => ({ ...n, enviando: false, error: e.message || "No se pudo empezar." })); }
  };
  const terminar = async () => { const id = await terminarConsulta(); if (id) { setSelId(id); setFiltro("pendiente"); } };
  const cambiar = (c, datos, msg) => updateDoc(doc(db, "consultas", c.id), { ...datos, actualizadaEn: Date.now() }).then(() => msg && toast(msg)).catch(() => toast("No se pudo guardar", "err"));
  const resumirOtraVez = async (c) => { setOcupado(true); const ok = await resumirConsulta(ctx, { id: c.id, cliente: c.cliente, transcripcion: c.transcripcion || "", notas: c.notas || "" }); setOcupado(false); toast(ok ? "Resumen listo" : "No se pudo resumir", ok ? "ok" : "err"); };
  const recuperar = async (c) => { setOcupado(true); await cambiar(c, { estado: "pendiente" }); await resumirConsulta(ctx, { id: c.id, cliente: c.cliente, transcripcion: c.transcripcion || "", notas: c.notas || "" }); setOcupado(false); };

  // ── Grabando ──
  const PanelGrabando = () => {
    if (g.fase === "quieto") return null;
    const listas = g.partes.filter(p => p.estado === "lista").length, subiendo = g.partes.filter(p => p.estado === "subiendo").length, fallas = g.partes.filter(p => p.estado === "err").length;
    const texto = textoActual();
    return (
      <div style={{ ...tarjeta, border: `1.5px solid ${C.orange}`, marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span aria-hidden="true" style={{ width: 44, height: 44, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", background: g.fase === "grabando" ? C.red : C.bg4, color: "#fff", animation: g.fase === "grabando" ? "w3dPulso 1.2s infinite" : "none", flexShrink: 0 }}><Mic size={22} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: "var(--fs-card)", fontWeight: 900, color: C.t1 }}>{g.fase === "grabando" ? `Grabando · ${g.cliente}` : g.fase === "cerrando" ? "Terminando de pasar a texto…" : "Armando el resumen…"}</div>
            <div style={{ fontSize: "var(--fs-sec)", color: C.t3 }}>{duracion(segundos())}{g.modo === "audio" ? ` · ${listas} ${listas === 1 ? "parte" : "partes"} en texto${subiendo ? `, ${subiendo} en camino` : ""}${fallas ? `, ${fallas} con error` : ""}` : " · dictado del iPad"}</div>
          </div>
        </div>
        {g.fase === "grabando" && <div style={{ marginTop: 12 }}><AvisoGrabar cliente={g.cliente} /></div>}
        {g.fase === "grabando" && <div style={{ fontSize: "var(--fs-aux)", color: C.t3, marginTop: 8 }}>Dejá la app abierta y la pantalla prendida mientras grabás.</div>}
        {(g.error || g.aviso) && <div role="alert" style={{ fontSize: "var(--fs-sec)", color: "#FF8A6B", fontWeight: 800, marginTop: 10 }}>{g.error || g.aviso}</div>}
        {texto && <div style={{ marginTop: 12, maxHeight: 140, overflowY: "auto", background: C.bg3, borderRadius: C.rMd, padding: "10px 12px", fontSize: "var(--fs-sec)", color: C.t2, lineHeight: 1.45 }}>{texto.length > 600 ? "…" + texto.slice(-600) : texto}</div>}
        {g.fase === "grabando" && (
          <div style={{ display: "flex", gap: 10, marginTop: 14, flexWrap: "wrap" }}>
            <button onClick={terminar} style={btn(true, { flex: 1 })}><Square size={16} aria-hidden="true" /> Terminar y resumir</button>
            <button onClick={() => { cancelarConsulta(); toast("Grabación descartada"); }} style={btn(false)}>Cancelar</button>
          </div>
        )}
      </div>
    );
  };

  // ── Nueva consulta ──
  const VentanaNueva = () => !nueva ? null : (
    <div onClick={e => { if (e.target === e.currentTarget && !nueva.enviando) setNueva(null); }} className="w3d-fondo" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 60, display: "flex", alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", padding: isMobile ? 0 : 20 }}>
      <div role="dialog" aria-modal="true" aria-label="Nueva consulta" {...HOJA_TAB} style={{ outline: "none", background: C.bg2, width: "100%", maxWidth: 520, borderRadius: isMobile ? "20px 20px 0 0" : C.r, border: `1px solid ${C.bg4}`, padding: "20px 18px calc(env(safe-area-inset-bottom) + 18px)", maxHeight: "94vh", overflowY: "auto" }}>
        <div style={{ display: "flex", alignItems: "center", marginBottom: 14 }}>
          <div style={{ flex: 1, fontSize: "var(--fs-card)", fontWeight: 900, color: C.t1 }}>Nueva consulta</div>
          <button onClick={() => setNueva(null)} aria-label="Cerrar" style={{ minWidth: 40, minHeight: 40, background: "transparent", border: "none", color: C.t3, cursor: "pointer" }}><X size={20} aria-hidden="true" /></button>
        </div>
        <label style={{ display: "block", fontSize: "var(--fs-sec)", fontWeight: 800, color: C.t2, marginBottom: 6 }}>¿Cómo se llama el cliente?</label>
        <input autoFocus value={nueva.cliente} onChange={e => setNueva(n => ({ ...n, cliente: e.target.value, error: null }))} placeholder="ej: César López" style={inputSt} />
        <label style={{ display: "block", fontSize: "var(--fs-sec)", fontWeight: 800, color: C.t2, margin: "12px 0 6px" }}>Teléfono (opcional)</label>
        <input value={nueva.telefono} onChange={e => setNueva(n => ({ ...n, telefono: e.target.value }))} inputMode="tel" placeholder="ej: 70012345" style={inputSt} />
        {(nueva.escrito || !modo) ? (
          <>
            <label style={{ display: "block", fontSize: "var(--fs-sec)", fontWeight: 800, color: C.t2, margin: "12px 0 6px" }}>¿Qué te pidió?</label>
            <textarea value={nueva.notas} onChange={e => setNueva(n => ({ ...n, notas: e.target.value, error: null }))} rows={6} placeholder="Piezas, colores, medidas, para cuándo, lo que hay que pedirle…" style={{ ...inputSt, resize: "vertical", lineHeight: 1.45 }} />
            {!modo && api && <div style={{ fontSize: "var(--fs-aux)", color: C.t3, marginTop: 8 }}>Este navegador no puede grabar: escribí las notas y Claude arma el resumen igual.</div>}
          </>
        ) : (
          <div style={{ marginTop: 14 }}>
            <AvisoGrabar cliente={nueva.cliente.trim()} />
            {modo === "dictado" && <div style={{ fontSize: "var(--fs-aux)", color: C.t3, marginTop: 8 }}>Se usa el dictado del iPad. Para que entienda mejor una charla larga, se puede conectar un servicio de transcripción (ver README).</div>}
          </div>
        )}
        {nueva.error && <div role="alert" style={{ fontSize: "var(--fs-sec)", color: "#FF8A6B", fontWeight: 800, marginTop: 12 }}>{nueva.error}</div>}
        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          <button data-tab="guardar" onClick={empezar} disabled={nueva.enviando} style={btn(true, { flex: 1, opacity: nueva.enviando ? .6 : 1 })}>
            {(nueva.escrito || !modo) ? <><Sparkles size={16} aria-hidden="true" /> {nueva.enviando ? "Resumiendo…" : "Guardar y resumir"}</> : <><Mic size={16} aria-hidden="true" /> {nueva.enviando ? "Abriendo el micrófono…" : "Empezar a grabar"}</>}
          </button>
          {modo && <button onClick={() => setNueva(n => ({ ...n, escrito: !n.escrito, error: null }))} style={btn(false)}>{nueva.escrito ? "Mejor grabar" : "Escribir en vez de grabar"}</button>}
        </div>
      </div>
    </div>
  );

  // ── Detalle ──
  const Detalle = () => {
    if (!sel) return null;
    const r = sel.resumen || {}, tel = sel.telefono || sel.telefonoDicho || r.telefono || "";
    const pedidos = (sel.jobIds || []).map(id => jobs.find(j => j.id === id)).filter(Boolean);
    const pedir = (r.pedir_al_cliente || []).filter(Boolean);
    const waPedir = tel && pedir.length ? `https://wa.me/${telWa(tel)}?text=${encodeURIComponent(`Hola ${String(sel.cliente || "").split(" ")[0]}! Para avanzar con tu pedido necesito:\n${pedir.map(x => `• ${x}`).join("\n")}\nGracias!`)}` : null;
    return (
      <div onClick={e => { if (e.target === e.currentTarget) setSelId(null); }} className="w3d-fondo" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 60, display: "flex", alignItems: isMobile ? "flex-end" : "center", justifyContent: "center", padding: isMobile ? 0 : 20 }}>
        <div role="dialog" aria-modal="true" aria-label={`Consulta de ${sel.cliente}`} {...HOJA_TAB} style={{ outline: "none", background: C.bg2, width: "100%", maxWidth: 640, borderRadius: isMobile ? "20px 20px 0 0" : C.r, border: `1px solid ${C.bg4}`, padding: "18px 18px calc(env(safe-area-inset-bottom) + 18px)", maxHeight: "94vh", overflowY: "auto" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
            <button onClick={() => setSelId(null)} aria-label="Volver" style={{ minWidth: 40, minHeight: 40, background: "transparent", border: "none", color: C.t3, cursor: "pointer", marginLeft: -8 }}><ChevronLeft size={22} aria-hidden="true" /></button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "var(--fs-h)", fontWeight: 900, color: C.t1, overflowWrap: "anywhere" }}>{sel.cliente || "Sin nombre"}</div>
              <div style={{ fontSize: "var(--fs-sec)", color: C.t3 }}>{[fechaCorta(sel.creadaEn), sel.duracionSeg ? `${duracion(sel.duracionSeg)} de charla` : sel.modo === "escrito" ? "notas escritas" : null, tel && (privado ? "•••" : tel)].filter(Boolean).join(" · ")}</div>
            </div>
            <span style={{ fontSize: "var(--fs-aux)", fontWeight: 900, padding: "4px 10px", borderRadius: C.rPill, background: sel.estado === "confirmado" ? C.orangeBg : C.bg4, color: sel.estado === "confirmado" ? C.orange : C.t2, whiteSpace: "nowrap" }}>{interrumpida(sel) ? "Se cortó" : ESTADOS[sel.estado] || sel.estado}</span>
          </div>

          {interrumpida(sel) && <div style={{ ...tarjeta, marginTop: 14, background: C.bg3 }}>
            <div style={{ fontSize: "var(--fs-sec)", color: C.t1 }}>La grabación se cortó antes de terminar (la app se cerró o se recargó). Quedó guardado lo que alcanzó a pasarse a texto.</div>
            <button onClick={() => recuperar(sel)} disabled={ocupado} style={btn(true, { marginTop: 10, width: "100%" })}>Resumir lo que quedó</button>
          </div>}

          {sel.resumiendo && <div style={{ marginTop: 14, fontSize: "var(--fs-base)", color: C.t2 }}>Claude está armando el resumen…</div>}
          {sel.resumenError && !sel.resumiendo && <div role="alert" style={{ marginTop: 14, fontSize: "var(--fs-sec)", color: "#FF8A6B", fontWeight: 800 }}>{sel.resumenError}</div>}
          {sel.partesSinTexto > 0 && <div style={{ marginTop: 10, fontSize: "var(--fs-sec)", color: C.t2 }}>
            {sel.partesSinTexto} {sel.partesSinTexto === 1 ? "parte de la grabación no se pudo" : "partes de la grabación no se pudieron"} pasar a texto.
            {tieneAudioPendiente(sel.id) && <button onClick={async () => { setOcupado(true); const ok = await reintentarAudio(ctx, sel); setOcupado(false); toast(ok ? "Listo, ya está todo en texto" : "Todavía no se pudo", ok ? "ok" : "err"); }} disabled={ocupado} style={btn(false, { minHeight: 36, marginLeft: 8 })}>Reintentar</button>}
          </div>}

          {r.resumen && <div style={{ marginTop: 14, fontSize: "var(--fs-base)", color: C.t1, lineHeight: 1.5 }}>{r.resumen}</div>}
          {(r.piezas || []).filter(p => p && p.que).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontSize: "var(--fs-aux)", fontWeight: 900, color: C.t3, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>Piezas</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {r.piezas.filter(p => p && p.que).map((p, i) => (
                  <div key={i} style={{ background: C.bg3, border: `1px solid ${C.bg5}`, borderRadius: C.rMd, padding: "10px 12px" }}>
                    <div style={{ fontSize: "var(--fs-base)", fontWeight: 900, color: C.t1 }}>{Number(p.cantidad) > 1 ? `${p.cantidad} × ` : ""}{p.que}</div>
                    <div style={{ fontSize: "var(--fs-sec)", color: C.t2, lineHeight: 1.45 }}>{[p.medidas, p.colores, p.material, p.detalles].filter(Boolean).join(" · ") || "Sin medidas ni colores todavía"}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <Lista titulo="Colores" items={r.colores} />
          <Lista titulo="Medidas" items={r.medidas} />
          <Lista titulo="Partes frágiles" items={r.partes_fragiles} destacado />
          <Lista titulo="Pedirle al cliente" items={pedir} destacado />
          {waPedir && sel.estado !== "descartado" && <a href={waPedir} target="_blank" rel="noopener noreferrer" style={{ ...btn(false, { marginTop: 8, textDecoration: "none" }) }}><MessageCircle size={16} aria-hidden="true" /> Pedírselo por WhatsApp</a>}
          <Lista titulo="Sugerencias" items={r.sugerencias} />
          <Lista titulo="Para no olvidar" items={r.recordar} />
          {(r.fecha_entrega || r.presupuesto) && <div style={{ marginTop: 14, fontSize: "var(--fs-base)", color: C.t1, lineHeight: 1.5 }}>
            {r.fecha_entrega && !isNaN(Date.parse(r.fecha_entrega)) && <div><b>Para cuándo:</b> {fechaCorta(Date.parse(r.fecha_entrega))}</div>}
            {r.presupuesto && <div><b>Precio hablado:</b> {privado ? "•••" : r.presupuesto}</div>}
          </div>}

          <div style={{ marginTop: 16 }}>
            <label style={{ display: "block", fontSize: "var(--fs-aux)", fontWeight: 900, color: C.t3, textTransform: "uppercase", letterSpacing: ".04em", marginBottom: 6 }}>Tus notas</label>
            <textarea key={sel.id} defaultValue={sel.notas || ""} onBlur={e => { if (e.target.value !== (sel.notas || "")) cambiar(sel, { notas: e.target.value }, "Notas guardadas"); }} rows={3} placeholder="Lo que quieras agregar (se suma al pedido al confirmar)" style={{ ...inputSt, resize: "vertical", lineHeight: 1.45 }} />
          </div>
          {sel.transcripcion && <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: "pointer", fontSize: "var(--fs-sec)", fontWeight: 800, color: C.t2, minHeight: 36, display: "flex", alignItems: "center", gap: 6 }}><FileText size={16} aria-hidden="true" /> Ver lo que se habló</summary>
            <div style={{ marginTop: 8, background: C.bg3, borderRadius: C.rMd, padding: "10px 12px", fontSize: "var(--fs-sec)", color: C.t2, lineHeight: 1.5, whiteSpace: "pre-wrap", maxHeight: 280, overflowY: "auto" }}>{sel.transcripcion}</div>
          </details>}

          <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
            {sel.estado === "pendiente" && <>
              <button data-tab="guardar" onClick={() => { setSelId(null); abrirPedido(sel); }} disabled={!!sel.resumiendo} style={btn(true, { flex: 1, minWidth: 220 })}><CheckCircle2 size={18} aria-hidden="true" /> Confirmó: crear pedido</button>
              <button onClick={() => { cambiar(sel, { estado: "descartado", descartadaEn: Date.now() }, "Consulta descartada"); setSelId(null); }} style={btn(false)}>No confirmó</button>
            </>}
            {sel.estado === "confirmado" && <>
              {pedidos.length > 0 && <button onClick={() => { setSelId(null); goToJob(pedidos[0].id); }} style={btn(true, { flex: 1 })}>Ver {pedidos.length > 1 ? "los pedidos" : "el pedido"}</button>}
              <button onClick={() => { setSelId(null); abrirPedido(sel); }} style={btn(false)}><Plus size={16} aria-hidden="true" /> Otro pedido</button>
            </>}
            {sel.estado === "descartado" && <button onClick={() => cambiar(sel, { estado: "pendiente" }, "Volvió a pendientes")} style={btn(false, { flex: 1 })}><RotateCcw size={16} aria-hidden="true" /> Volver a pendiente</button>}
            {!sel.resumiendo && (sel.transcripcion || sel.notas) && !interrumpida(sel) && <button onClick={() => resumirOtraVez(sel)} disabled={ocupado} style={btn(false)}><Sparkles size={16} aria-hidden="true" /> {sel.resumen ? "Resumir de nuevo" : "Resumir"}</button>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="view-pad" style={{ maxWidth: 820, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 6, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: "var(--fs-h)", fontWeight: 900, color: C.t1 }}>Consultas</div>
          <div style={{ fontSize: "var(--fs-sec)", color: C.t3 }}>Grabá la charla con el cliente y Claude te deja el resumen. Si confirma, lo pasás a pedido.</div>
        </div>
        {g.fase === "quieto" && <button onClick={() => setNueva({ cliente: "", telefono: "", escrito: false, notas: "", error: null, enviando: false })} style={btn(true)}><Mic size={18} aria-hidden="true" /> Nueva consulta</button>}
      </div>
      {api && !api.claude && <div role="alert" style={{ ...tarjeta, margin: "10px 0", color: C.t1, fontSize: "var(--fs-sec)" }}>Falta conectar Claude: hay que cargar ANTHROPIC_API_KEY en Vercel.</div>}
      <div style={{ height: 10 }} />
      {PanelGrabando()}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {[["pendiente", "Pendientes"], ["confirmado", "Confirmadas"], ["descartado", "Descartadas"], ["todas", "Todas"]].map(([k, l]) =>
          <button key={k} onClick={() => setFiltro(k)} style={chip(filtro === k)}>{l} · {cuenta(k)}</button>)}
      </div>
      {!visibles.length && <div style={{ ...tarjeta, color: C.t3, fontSize: "var(--fs-base)", textAlign: "center", padding: "28px 16px" }}>
        {filtro === "pendiente" ? "No hay consultas pendientes. Tocá «Nueva consulta» cuando llegue un cliente." : "Nada por acá."}
      </div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {visibles.map(c => {
          const r = c.resumen || {}, piezas = (r.piezas || []).filter(p => p && p.que), pedir = (r.pedir_al_cliente || []).filter(Boolean).length;
          return (
            <button key={c.id} onClick={() => setSelId(c.id)} style={{ ...tarjeta, textAlign: "left", cursor: "pointer", width: "100%", color: C.t1, fontFamily: "inherit" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ flex: 1, minWidth: 0, fontSize: "var(--fs-card)", fontWeight: 900, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.cliente || "Sin nombre"}</div>
                <span style={{ fontSize: "var(--fs-aux)", color: C.t3, whiteSpace: "nowrap" }}>{fechaCorta(c.creadaEn)}</span>
              </div>
              <div style={{ fontSize: "var(--fs-sec)", color: C.t2, marginTop: 4, lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                {interrumpida(c) ? "La grabación se cortó: tocá para resumir lo que quedó." : c.resumiendo ? "Armando el resumen…" : r.resumen || c.resumenError || (c.notas ? c.notas : "Sin resumen todavía")}
              </div>
              {(piezas.length > 0 || pedir > 0 || c.estado !== filtro) && <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                {piezas.slice(0, 3).map((p, i) => <span key={i} style={{ fontSize: "var(--fs-aux)", fontWeight: 800, padding: "3px 9px", borderRadius: C.rPill, background: C.bg3, color: C.t2 }}>{Number(p.cantidad) > 1 ? `${p.cantidad} × ` : ""}{p.que}</span>)}
                {pedir > 0 && c.estado === "pendiente" && <span style={{ fontSize: "var(--fs-aux)", fontWeight: 800, padding: "3px 9px", borderRadius: C.rPill, background: C.orangeBg, color: C.orange }}>Pedirle {pedir} {pedir === 1 ? "cosa" : "cosas"}</span>}
                {filtro === "todas" && <span style={{ fontSize: "var(--fs-aux)", fontWeight: 800, padding: "3px 9px", borderRadius: C.rPill, background: C.bg4, color: C.t2 }}>{interrumpida(c) ? "Se cortó" : ESTADOS[c.estado] || c.estado}</span>}
              </div>}
            </button>
          );
        })}
      </div>
      {VentanaNueva()}
      {Detalle()}
    </div>
  );
}

// ── Modo demo ──
const DEMO_CHARLA = [
  "Buenas, quería ver si me pueden hacer una figura de mi perro, es un golden, para el cumpleaños de mi esposa el 28 de diciembre.",
  "Más o menos de unos 15 centímetros de alto, sentado. Que sea dorado clarito con la base negra y que diga Thor en la base.",
  "Ah y también dos llaveros chiquitos del mismo perro, de unos 5 centímetros. Le mando fotos por WhatsApp. ¿Más o menos cuánto saldría?",
];
const DEMO_RESUMEN = {
  resumen: "Quiere una figura de su golden retriever (Thor) sentado, de 15 cm, y dos llaveros del mismo perro. Es regalo de cumpleaños para el 28 de diciembre.",
  piezas: [
    { que: "Figura de perro golden personalizada", cantidad: 1, medidas: "15 cm de alto, sentado", colores: "Dorado claro, base negra", material: "PLA", detalles: "Texto «Thor» en la base" },
    { que: "Llavero de perro golden", cantidad: 2, medidas: "5 cm", colores: "Dorado claro", material: "", detalles: "Mismo diseño que la figura" },
  ],
  colores: ["Dorado claro", "Negro (base)"], medidas: ["Figura: 15 cm de alto", "Llaveros: 5 cm"],
  partes_fragiles: ["Orejas y cola de la figura", "Llaveros de 5 cm: el detalle de la cara puede perderse en FDM"],
  pedir_al_cliente: ["Fotos del perro de frente, de perfil y sentado", "Confirmar el tono de dorado", "Adelanto para empezar el diseño"],
  sugerencias: ["Hacer los llaveros en resina para que se vea la cara", "Imprimir la base aparte para el texto en relieve"],
  recordar: ["Es regalo de cumpleaños para su esposa", "El perro se llama Thor"],
  fecha_entrega: "2026-12-27T18:00:00-04:00", presupuesto: "Preguntó el precio; no se cerró", telefono: "", confirmo: false,
};

// Aviso chico en la barra de arriba mientras se graba y estás en otra pantalla
export function IndicadorGrabando({ onClick, visible }) {
  const g = useGrabadora();
  if (!visible || g.fase === "quieto") return null;
  return (
    <button onClick={onClick} aria-label={`Grabando la consulta de ${g.cliente}. Ir a Consultas`} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 34, padding: "0 12px", borderRadius: C.rPill, border: "none", background: C.red, color: "#fff", fontSize: "var(--fs-sec)", fontWeight: 900, cursor: "pointer", whiteSpace: "nowrap" }}>
      <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", background: "#fff", animation: g.fase === "grabando" ? "w3dPulso 1.2s infinite" : "none" }} />
      {g.fase === "grabando" ? duracion(segundos()) : "Resumiendo…"}
    </button>
  );
}
