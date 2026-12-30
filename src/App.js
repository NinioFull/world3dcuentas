import { useState, useEffect, useRef, useMemo, Fragment } from "react";
import { initializeApp } from "firebase/app";
import {
  getFirestore, collection, onSnapshot, addDoc, updateDoc,
  deleteDoc, doc, setDoc, runTransaction, query, where, getDocs, alEscribir, leerUno,
} from "./datos";
import { ZONAS, zonaDeTexto, zonaPorNombre } from "./zonas";
import { getAuth, onAuthStateChanged, signInWithCredential, GoogleAuthProvider, signOut } from "firebase/auth";
import { C, STATUS, COLORS, ISOTIPO, FUENTE_TEXTO, etiquetaColor } from "./tema";
import "./estilos.css";
import { sb, DEMO, esAdmin, sesionGuardada, entrarConGoogle, salir as salirSupabase, cargarPedidos, cambiarEstadoPedido, actualizarPedido, ESTADO_WEB, numPedido, partirNombre } from "./web";
import WebView from "./WebView";
import LoginView from "./LoginView";
import Icono from "./Icono";
import { Mic, Bell, EyeOff, Eye, WifiOff, Undo2, ChevronDown, SlidersHorizontal, Play, Pause, CheckCircle2, Clock, User, PackageOpen, Home, ListOrdered, Globe, Truck, Users, BarChart3, Package, Printer, MoreHorizontal, FileSpreadsheet, MonitorSmartphone, X, Hourglass, CalendarClock, AlertTriangle, ChevronRight, ChevronLeft, CalendarDays, Wallet, Search, Banknote, QrCode, MessageCircle, Plus, Video, NotebookPen } from "lucide-react";
import { ConsultasView, IndicadorGrabando, useConsultas, armarPedido, marcarConsultaConfirmada, grabandoConsulta } from "./consultas";
import { instalarTab, HOJA_TAB } from "./tab";
import { desbloquearSonido, sonarCampana, ponerNumerito, leerAvisados, guardarAvisados } from "./aviso";

const firebaseConfig = {
  apiKey: "AIzaSyCZ2MG8VEPL7WcLQCojJk4Ola3SUkkud70",
  authDomain: "printmanager-dae85.firebaseapp.com",
  projectId: "printmanager-dae85",
  storageBucket: "printmanager-dae85.firebasestorage.app",
  messagingSenderId: "1050513732631",
  appId: "1:1050513732631:web:453cfe9f5f7ae6d6139852",
};
const fbApp = initializeApp(firebaseConfig);
const db = getFirestore(fbApp);
// La cola en Firebase solo la puede leer/escribir la cuenta admin (ver firestore.rules).
// Se entra a Firebase con la misma cuenta de Google que a Supabase: no hay que iniciar sesión dos veces.
const fbAuth = getAuth(fbApp);
const salir = () => Promise.all([salirSupabase(), signOut(fbAuth)]);

// ─── RESPONSIVE HOOK ─────────────────────────────────────────────────────────
const useBreakpoint = () => {
  const [w, setW] = useState(typeof window !== "undefined" ? window.innerWidth : 430);
  useEffect(() => {
    const handler = () => setW(window.innerWidth);
    window.addEventListener("resize", handler);
    return () => window.removeEventListener("resize", handler);
  }, []);
  return { w, isMobile: w < 640, isTablet: w >= 640 && w < 1024, isDesktop: w >= 1024 };
};



const IMG = {
  k1max: "https://cdn.shopify.com/s/files/1/0893/0603/8637/files/k1MAX-01-01.png?v=1762200517",
  hi: "https://cdn.shopify.com/s/files/1/0893/0603/8637/files/PNG.png?v=1764033706",
  ld002r: "https://cdn.shopify.com/s/files/1/0593/2587/4251/files/d25803d93bb8fcdc8b0ce533bbe5ed41.png?v=1734924489",
};

const DEFAULT_PRINTERS = [
  { id: "p1", name: "Creality K1 Max", type: "FDM", brand: "Creality", connected: true, img: IMG.k1max, imgBg: "#1e1e1e" },
  { id: "p2", name: "Creality Hi 1", type: "FDM", brand: "Creality", connected: true, img: IMG.hi, imgBg: "#1e1e1e" },
  { id: "p3", name: "Creality Hi 2", type: "FDM", brand: "Creality", connected: true, img: IMG.hi, imgBg: "#1e1e1e" },
  { id: "p4", name: "Creality LD-002R", type: "Resina", brand: "Creality", connected: false, img: IMG.ld002r, imgBg: "#000000" },
];

const FLOW = [
  { key: "pending", icon: "⏳", label: "Cola" },
  { key: "printing", icon: "🖨", label: "Imprimiendo" },
  { key: "done", icon: "✅", label: "Listo" },
  { key: "shipping", icon: "📦", label: "Envío" },
  { key: "shipped", icon: "🚚", label: "Entregado" },
];
const FLOW_STEP = { pending: 0, printing: 1, paused: 1, done: 2, shipping: 3, shipped: 4 };
const FLOW_DESIGN = [
  { key: "pending",  icon: "📝", label: "Pendiente" },
  { key: "printing", icon: "🎨", label: "En diseño"  },
  { key: "done",     icon: "✅", label: "Listo"      },
  { key: "shipped",  icon: "🚚", label: "Entregado"  },
];


// Costo de máquina por hora (editable en Stats > Utilidad). Luz: ~Bs 225/mes con 4 máquinas. Desgaste: K1 Max Bs 12.000 en ~6.000 h.
const OP0 = { luzHora: 0.15, desgasteHora: 2, margenMin: 30, margenImp: 10 };   // margenImp: min entre impresiones (sacar pieza, limpiar cama)
// Mantenimiento por horas impresas (se puede cambiar cada intervalo en Máquinas)
const MANT_FDM = [
  { id:"cama",     nombre:"Lavar la cama (agua y jabón)",  cada:50  },
  { id:"lubricar", nombre:"Limpiar y lubricar ejes",       cada:200 },
  { id:"correas",  nombre:"Revisar correas y tornillos",   cada:300 },
  { id:"boquilla", nombre:"Cambiar boquilla",              cada:600 },
];
const MANT_RESINA = [
  { id:"fep",        nombre:"Revisar y limpiar el FEP",     cada:40  },
  { id:"filtrar",    nombre:"Filtrar la resina del tanque", cada:60  },
  { id:"plataforma", nombre:"Nivelar la plataforma",        cada:150 },
];
const MOTIVOS_FALLA = ["Se despegó / warping", "Atasco o sin extrusión", "Capas corridas", "Se cortó la luz", "Problema del archivo", "Otro"];

const MATERIALS = ["PLA","PLA+","PETG","ABS","ASA","TPU","Nylon","Resina","Resina ABS-Like","Resina Water Wash"];

const fmtTime = (m) => { if (!m || m <= 0) return "—"; const h = Math.floor(m/60), r = m%60; return h===0?`${r}min`:r===0?`${h}h`:`${h}h ${r}m`; };
const fmtDate = (ts) => { if (!ts) return ""; return new Date(ts).toLocaleDateString("es-ES",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}); };
const fmtDateShort = (ts) => { if (!ts) return ""; return new Date(ts).toLocaleDateString("es-ES",{day:"2-digit",month:"short",year:"2-digit"}); };
// ── Tiempo de un trabajo ──
// "duration" es por unidad; "remaining" guarda lo que falta para TODAS las unidades (desde esta versión).
const unidades = (j) => Math.max(1, Number(j?.quantity) || 1);
const minutosTotales = (j) => (Number(j?.duration) || 0) * unidades(j);
// Pedidos de varias unidades por tandas: "porPlaca" = piezas de la impresión que está en marcha, "hechas" = las que ya salieron
// "partes": en cuántas piezas se imprime cada unidad (ej. porta audífonos de 2 partes). Se cuentan piezas: unidades × partes.
const partesDe = (j) => Math.max(1, Number(j?.partes) || 1);
const piezasDe = (j) => unidades(j) * partesDe(j);
const minPieza = (j) => (Number(j?.duration) || 0) / partesDe(j);
const porTandas = (j) => piezasDe(j) > 1 && Number(j?.porPlaca) > 0;
const hechasDe = (j) => Math.min(piezasDe(j), Number(j?.hechas) || 0);
// "4/20 hechas" o, si cada unidad tiene varias partes, "1/2 piezas"
const txtHechas = (j) => `${hechasDe(j)}/${piezasDe(j)} ${partesDe(j) > 1 ? "piezas" : "hechas"}`;
// Al terminar una placa: suma sus piezas y, si faltan, queda en pausa para la próxima (igual que hace el puente)
const cierrePlaca = (j, ahora) => {
  const u = piezasDe(j), hechas = Math.min(u, hechasDe(j) + Number(j.porPlaca));
  if (hechas < u) return { status:"paused", hechas, remaining:Math.round((u - hechas) * minPieza(j)), runStart:null, tandaAt:ahora, tandas:(Number(j.tandas) || 0) + 1, pausaManual:false };
  return { status:"done", hechas, endedAt:ahora, finAuto:ahora, remaining:0, runStart:null };
};
const avanceJob = (j) => {
  if (porTandas(j)) {   // avance del pedido entero: las ya hechas más lo que va de esta placa
    const u = piezasDe(j), h = hechasDe(j);
    if (j.status !== "printing") return Math.round(h / u * 100);
    const placa = j?.vivo && j.vivo.progreso != null ? j.vivo.progreso / 100
      : (minPieza(j) > 0 ? 1 - (Number(j.remaining) || 0) / (Number(j.porPlaca) * minPieza(j)) : 0);
    return Math.max(0, Math.min(100, Math.round((h + Number(j.porPlaca) * Math.max(0, Math.min(1, placa))) / u * 100)));
  }
  if (j?.vivo && j.vivo.progreso != null) return Math.max(0, Math.min(100, Math.round(j.vivo.progreso)));   // lo que dice la impresora
  const t = minutosTotales(j); return t > 0 ? Math.max(0, Math.min(100, Math.round((1 - (Number(j.remaining) || 0) / t) * 100))) : 0; };
// ── Entregas ──
// Atrasado = la fecha acordada ya pasó y el trabajo todavía no está hecho (en cola, imprimiendo o en pausa).
// Lo que ya está listo o para envío no se cuenta como atrasado: solo falta entregarlo.
const EN_PRODUCCION = ["pending", "printing", "paused"];
// Nombre de archivo de laminador → nombre legible + datos (material, capa, tiempo). El original se ve en el detalle.
const MAT_RE = /(?:^|[^A-Za-z])(PLA\+?|PETG|ABS|ASA|TPU|PA|Nylon|Resina)(?![A-Za-z])/i;   // sin lookbehind: iPads viejos no lo entienden
const nombreArchivo = (a) => {
  let orig = String(a || "").trim(); if (!orig) return { nombre:"", meta:"" };
  try { if (/%[0-9A-F]{2}/i.test(orig)) orig = decodeURIComponent(orig); } catch (e) {}
  orig = orig.replace(/\+/g, " ");   // "titan+or+dummy+13" (nombres que vienen de una URL)
  let t = orig.replace(/\.(gcode|3mf|stl|bgcode|ctb|goo)(\.\w+)?$/i, "")
  t = t.replace(/\.(stl|3mf|obj|step)(?=[_\s]|$)/gi, "");   // Creality: "back-plate.stl_PLA_13m28s.gcode"
  const mat = (t.match(MAT_RE) || [])[1], capa = (t.match(/_(0[.,]\d{1,2})(?=_|$)/g) || []).map(x => x.slice(1)).pop(), tiempo = (t.match(/(?:^|_)(\d+h\d*m?|\d+m)(?=$|_)/i) || [])[1];
  t = t.replace(/^(ECC2|CC2|K1M?|K1\s?Max|K1C|Hi|HI)?_?0[.,]\d_?/i, "")                 // prefijo de máquina y boquilla
       .replace(/(^|[_\s])(Elegoo|Creality|Generic|Generico|Bambu)?\s*(PLA\+?|PETG|ABS|ASA|TPU|PA|Nylon)(?![A-Za-z]).*$/i, "")   // perfil de material y lo que sigue
       .replace(/_(0[.,]\d{1,2})(_.*)?$/, "").replace(/_?\d+h\d*m?$/i, "")
       .replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  if (!t || t.length < 3) t = orig.replace(/[_]+/g, " ");
  t = t.replace(/(\s|^)-+(\s|$)/g, " ").replace(/\s+/g, " ").trim();
  // todo en minúsculas ("titan or dummy 13") → "Titan or Dummy 13"
  if (t === t.toLowerCase()) t = t.replace(/(^|\s)([a-záéíóúñ])([a-záéíóúñ]{2,})/g, (m, s, l, r, i) => s + (i === 0 || r.length >= 3 ? l.toUpperCase() : l) + r).replace(/^./, c => c.toUpperCase()).replace(/\b(i{1,3}|iv|vi{0,3}|ix|x)\b/g, m => m.toUpperCase());
  const h = tiempo ? tiempo.replace(/(\d+)h(\d+)m?/i, "$1 h $2 min").replace(/^(\d+)m$/i, "$1 min") : null;
  return { nombre: t, meta: [mat && mat.toUpperCase(), capa && `${capa.replace(".", ",")} mm`, h].filter(Boolean).join(" · ") };
};
// ─── Miniaturas de los archivos de las impresoras ────────────────────────────
// El puente sube la imagen de cada archivo a miniaturas/<clave> y en la lista de archivos de la máquina viene la clave (m).
// Se leen solo cuando aparecen en pantalla y quedan guardadas en el aparato (no se vuelven a pedir).
const MINIS = new Map(), MINIS_PEND = new Map();
const cargarMini = (k) => {
  if (MINIS.has(k)) return Promise.resolve(MINIS.get(k));
  if (!MINIS_PEND.has(k)) MINIS_PEND.set(k, leerUno(doc(db, "miniaturas", k)).then(d => { const src = d && typeof d.img === "string" && d.img.startsWith("data:image/") ? d.img : null; MINIS.set(k, src); return src; })
    .catch(() => null).finally(() => MINIS_PEND.delete(k)));
  return MINIS_PEND.get(k);
};
const sinExt = (t) => String(t || "").split("/").pop().replace(/\.(gcode|bgcode|g)$/i, "");
// La entrada de la lista de archivos de la máquina que corresponde a un archivo (el que imprime o uno programado)
const archivoDeMaq = (m, nombre) => { const n = sinExt(nombre); return n && Array.isArray(m?.archivos) ? m.archivos.find(a => sinExt(a.n) === n || sinExt(a.p) === n) || null : null; };
function Miniatura({ k, size = 48, alt = "" }) {
  const [src, setSrc] = useState(() => (k ? MINIS.get(k) : null) || null);
  const ref = useRef(null);
  useEffect(() => {
    if (!k) { setSrc(null); return; }
    if (MINIS.has(k)) { setSrc(MINIS.get(k)); return; }
    let vivo = true;
    const traer = () => cargarMini(k).then(x => { if (vivo) setSrc(x); });
    // Solo cuando se ve (en una lista larga no se piden las 60 de golpe)
    if (typeof IntersectionObserver === "undefined" || !ref.current) { traer(); return () => { vivo = false; }; }
    const io = new IntersectionObserver((es) => { if (es.some(e => e.isIntersecting)) { io.disconnect(); traer(); } }, { rootMargin: "120px" });
    io.observe(ref.current);
    return () => { vivo = false; io.disconnect(); };
  }, [k]);
  return (
    <div ref={ref} style={{ width:size, height:size, borderRadius:C.rSm, background: src ? "#ECECEC" : C.bg4, border:`1px solid ${C.bg5}`, overflow:"hidden", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center" }}>
      {src ? <img src={src} alt={alt} loading="lazy" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
        : <Package size={Math.round(size * .45)} color={C.t4} aria-hidden="true" />}
    </div>
  );
}
const HIST_KEY = "w3d-historial-v1", HIST_DIAS = 21;
const leerHistorial = () => { try { const h = JSON.parse(localStorage.getItem(HIST_KEY) || "null"); if (h && Array.isArray(h.docs)) return h; } catch (e) {} return { at: 0, docs: [] }; };
const guardarHistorial = (h) => { try { localStorage.setItem(HIST_KEY, JSON.stringify(h)); } catch (e) { /* sin lugar: queda solo en memoria */ } };
const finDelDia = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return d.getTime(); };
const esAtrasado = (j) => EN_PRODUCCION.includes(j.status) && !!j.deliveryAt && Number(j.deliveryAt) < Date.now();
const esParaHoy = (j) => j.status !== "shipped" && !!j.deliveryAt && Number(j.deliveryAt) >= Date.now() && Number(j.deliveryAt) <= finDelDia();
// Plata de un trabajo. Al entregar se puede marcar "queda debiendo" (debe: true): sigue en Por cobrar hasta que se cobre.
const saldoDe = (j) => Math.max(0, (Number(j?.price) || 0) - (Number(j?.deposit) || 0));
const porCobrarDe = (j) => j.status === "shipped" ? (j.debe ? saldoDe(j) : 0) : saldoDe(j);
const DIA = 86400000;
// Puente de impresoras: estados que manda la PC/celu del taller (public/puente/puente.mjs)
const OCUPADA_M = ["preparando","imprimiendo","pausada"];
const ESTADO_M = {
  // Solo colores de la marca (tema.js): naranja = en marcha, heliconia = listo, rojo = problema, crema = esperando
  libre:{ t:"Libre", c:"#9C8E85" }, preparando:{ t:"Preparando", c:"#FFF0DE" }, imprimiendo:{ t:"Imprimiendo", c:"#F1841B" },
  pausada:{ t:"Pausada", c:"#E53212" }, terminada:{ t:"Terminó", c:"#E9521E" }, cancelada:{ t:"Cancelada", c:"#E53212" }, apagada:{ t:"Apagada", c:"#473D39" },
};
const MAQ_DEMO = [
  { id:"creality-k1max", marca:"Creality", modelo:"K1 Max", nombre:"K1Max-3A2F", ip:"192.168.1.40", estado:"imprimiendo", archivo:"Soporte_pikachu_x2", progreso:22, faltaSeg:5880, printer:"p1", camara:true, at:Date.now(), ultimaFin:Date.now()-26*3600000,
    archivos:[{ n:"K1M_Trofeo_padel_PLA_3h30m.gcode", p:"/usr/data/printer_data/gcodes/K1M_Trofeo_padel_PLA_3h30m.gcode", s:12600, g:88, t:Date.now()-2*86400000, m:"d0d0d0d0d0d0d0d0d0d0d0d1" },
              { n:"Soporte_pikachu_x2.gcode", p:"/usr/data/printer_data/gcodes/Soporte_pikachu_x2.gcode", s:8400, g:61, t:Date.now()-3*86400000, m:"d0d0d0d0d0d0d0d0d0d0d0d2" },
              { n:"llavero_leo_PLA_0.2_35m.gcode", p:"/usr/data/printer_data/gcodes/llavero_leo_PLA_0.2_35m.gcode", s:2100, g:7, t:Date.now()-5*86400000 }] },
  { id:"creality-hi-7c1d", marca:"Creality", modelo:"Creality Hi", nombre:"Hi-7C1D", ip:"192.168.1.41", estado:"imprimiendo", archivo:"llavero_nightwing_negro", progreso:61, faltaSeg:1500, printer:"p2", at:Date.now(), cambioAt:Date.now()-40*60000 },
  { id:"elegoo-CC2DEMO", marca:"Elegoo", modelo:"Centauri Carbon 2", nombre:"Centauri Carbon 2", ip:"192.168.1.42", estado:"pausada", archivo:"PortaMochilas", progreso:48, faltaSeg:3600, printer:"p3", at:Date.now(), cambioAt:Date.now()-5*60000,
    archivos:[{ n:"ECC2_PortaMochilas_PETG.gcode", p:"ECC2_PortaMochilas_PETG.gcode", s:10800, m:"d0d0d0d0d0d0d0d0d0d0d0d3" }, { n:"ECC2_Llavero_corazon_x5.gcode", p:"ECC2_Llavero_corazon_x5.gcode", s:5400 }] },
  { id:"creality-hi-90be", marca:"Creality", modelo:"Creality Hi", nombre:"Hi-90BE", ip:"192.168.1.43", estado:"libre", printer:null, at:Date.now() },
];
const DENSIDAD = { PLA:1.24, PETG:1.27, ABS:1.04, ASA:1.07, TPU:1.21, NYLON:1.14 };
const gramosDeMm = (mm, material) => Number(mm) > 0 ? Math.round(Number(mm) * Math.PI * 0.875 * 0.875 / 1000 * (DENSIDAD[String(material||"").toUpperCase().replace(/[^A-Z]/g,"")] || 1.24) * 10) / 10 : null;
const normNombre = (t) => String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/\s+/g," ").trim();
// Cámaras WebRTC (K1 Max, Hi): el puente manda un cuadro suelto en MP4 (H.264). Se dibuja en un canvas y
// queda como imagen, igual que las JPEG.
// 1º el decodificador del navegador (WebCodecs: Chrome y Safari 16.4+, también en iPad); si no, un <video> oculto.
const cajasMp4 = (u8, ini, fin, cb) => { for (let i = ini; i + 8 <= fin;) { const n = new DataView(u8.buffer, u8.byteOffset + i).getUint32(0); const t = String.fromCharCode(u8[i+4], u8[i+5], u8[i+6], u8[i+7]); if (n < 8) break; cb(t, i + 8, i + n); i += n; } };
const mp4WebCodecs = async (u8) => {
  if (typeof window.VideoDecoder === "undefined") return null;
  let avcC = null, datos = null;
  const buscar = (ini, fin) => cajasMp4(u8, ini, fin, (t, a, b) => {
    if (["moov","trak","mdia","minf","stbl"].includes(t)) buscar(a, b);
    else if (t === "stsd") buscar(a + 8, b);
    else if (t === "avc1") buscar(a + 78, b);
    else if (t === "avcC") avcC = u8.slice(a, b);
    else if (t === "mdat" && !datos) datos = u8.slice(a, b);
  });
  buscar(0, u8.length);
  if (!avcC || !datos) return null;
  const hex = (x) => x.toString(16).padStart(2, "0"), codec = `avc1.${hex(avcC[1])}${hex(avcC[2])}${hex(avcC[3])}`;
  return new Promise((res) => {
    let listo = false; const fin = (r) => { if (!listo) { listo = true; res(r); } };
    const dec = new window.VideoDecoder({
      output: (frame) => {
        try { const c = document.createElement("canvas"); c.width = frame.displayWidth; c.height = frame.displayHeight; c.getContext("2d").drawImage(frame, 0, 0); fin(c.toDataURL("image/jpeg", 0.85)); }
        catch (e) { fin(null); } finally { frame.close(); }
      },
      error: () => fin(null),
    });
    try {
      dec.configure({ codec, description: avcC, optimizeForLatency: true });
      dec.decode(new window.EncodedVideoChunk({ type: "key", timestamp: 0, data: datos }));
      dec.flush().then(() => setTimeout(() => fin(null), 50), () => fin(null)).finally(() => { try { dec.close(); } catch (e) {} });
    } catch (e) { fin(null); }
    setTimeout(() => fin(null), 4000);
  });
};
const mp4AImagen = async (b64) => {
  let u8;
  try { const bin = atob(b64); u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); } catch (e) { return null; }
  try { const r = await mp4WebCodecs(u8); if (r) return r; } catch (e) {}
  return mp4Video(b64);
};
const mp4Video = (b64) => new Promise((res) => {
  let url = null, hecho = false;
  const fin = (r) => { if (hecho) return; hecho = true; if (url) URL.revokeObjectURL(url); res(r); };
  try {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    url = URL.createObjectURL(new Blob([u8], { type: "video/mp4" }));
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.preload = "auto";
    const dibujar = () => {
      try {
        if (!v.videoWidth) return fin(null);
        const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0); fin(c.toDataURL("image/jpeg", 0.85));
      } catch (e) { fin(null); }
    };
    v.onloadeddata = () => { if (v.requestVideoFrameCallback) { v.requestVideoFrameCallback(() => dibujar()); setTimeout(dibujar, 400); } else setTimeout(dibujar, 60); };
    v.onerror = () => fin(null);
    setTimeout(() => fin(null), 6000);
    v.src = url;
    const pr = v.play && v.play(); if (pr && pr.catch) pr.catch(() => {});
  } catch (e) { fin(null); }
});
const palabrasDe = (t) => String(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").split(/[^a-z0-9]+/).filter(x=>x.length>2 && !["gcode","copia","the"].includes(x));
const parecido = (a, b) => { const x = palabrasDe(a), y = palabrasDe(b); if (!x.length || !y.length) return 0; return x.filter(w=>y.some(v=>v.startsWith(w)||w.startsWith(v))).length / Math.max(x.length, y.length); };
// Listo hace más de 3 días y nadie lo recogió
const sinRecoger = (j) => ["done", "shipping"].includes(j.status) && j.jobType !== "design" && !!j.endedAt && Date.now() - Number(j.endedAt) > 3 * DIA;
const haceDias = (ts) => { const d = Math.floor((Date.now() - Number(ts)) / DIA); return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };
// Modo privado: con gente cerca, la plata y los datos de clientes se muestran tapados (solo en pantalla; no cambia nada guardado)
const PRIV = { on: false };
const fmtMoney = (n) => PRIV.on ? "Bs. •••" : `Bs. ${Number(n||0).toFixed(2)}`;
// El modo privado ya no achica los nombres a iniciales (con iniciales no se sabe quién es quién): se ven completos
const vNom = (n) => n;
const vTel = (t) => !PRIV.on || !t ? t : "••• " + String(t).replace(/\D/g, "").slice(-2);
const vNota = (t) => !PRIV.on || !t ? t : "Nota oculta (modo privado)";
// Red de seguridad del modo privado: recorre lo que se ve en pantalla (textos, títulos, avisos, buscador, mapa)
// y tapa teléfonos y montos en Bs, aunque alguna parte del Manager no lo haga por su cuenta.
// Solo cambia lo que se muestra; los datos guardados no se tocan. Al apagarlo, la pantalla se vuelve a dibujar.
const filtroPrivado = () => {
  const reTel = /(\+?591[\s-]?)?\b[67]\d{7}\b/g, reBs = /Bs\.?\s?-?\d[\d.,]*/g;
  const tapar = (t) => { if (!t) return t; return t.replace(reTel, "••• ••").replace(reBs, "Bs. •••"); };   // nombres: completos
  const nodo = (n) => {
    if (n.nodeType === 3) {
      const p = n.parentNode; if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.nodeName)) return;
      let v = tapar(n.nodeValue);
      // React parte "Bs." y el número en dos textos: si el anterior termina en "Bs." y este es solo un número, se tapa
      const ant = n.previousSibling;
      if (/^\s*-?\d[\d.,]*\s*$/.test(v) && ant && ant.nodeType === 3 && /Bs\.?\s*$/.test(ant.nodeValue)) v = "•••";
      if (v !== n.nodeValue) n.nodeValue = v;
      return;
    }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|INPUT|TEXTAREA|SELECT)$/.test(n.nodeName)) return;
    ["title", "aria-label"].forEach(a => { const v = n.getAttribute(a); if (v) { const w = tapar(v); if (w !== v) n.setAttribute(a, w); } });
    n.childNodes.forEach(nodo);
  };
  nodo(document.body);
  const mo = new MutationObserver(ms => ms.forEach(m => { if (m.type === "characterData") nodo(m.target); else if (m.type === "attributes") nodo(m.target); else m.addedNodes.forEach(nodo); }));
  mo.observe(document.body, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["title","aria-label"] });
  return () => mo.disconnect();
};
const startOfDay = (d=new Date()) => { const x=new Date(d); x.setHours(0,0,0,0); return x.getTime(); };
const startOfMonth = (d=new Date()) => new Date(d.getFullYear(),d.getMonth(),1).getTime();
const initials = (n) => n.split(" ").slice(0,2).map(w=>w[0]?.toUpperCase()||"").join("");
const todayMidnight = () => { const d=new Date(); d.setHours(0,0,0,0); return d.getTime(); };

const waUrl = (job) => {
  if (!job.clientPhone) return null;
  const phone = job.clientPhone.replace(/\D/g,"");
  const name = job.clientName||"cliente";
  const msgs = {
    pending:`Hola ${name}! Tu pedido *${job.fileName}* esta en cola. Te avisamos cuando empiece. 🖨`,
    printing:`Hola ${name}! Tu pedido *${job.fileName}* se esta imprimiendo ahora mismo. 🖨`,
    paused:`Hola ${name}! Tu pedido *${job.fileName}* esta pausado temporalmente.`,
    done:`Hola ${name}! Tu pedido *${job.fileName}* esta listo para recoger. 🎉`,
    shipping:`Hola ${name}! Tu pedido *${job.fileName}* esta listo y en camino. 📦`,
    shipped:`Hola ${name}! Tu pedido *${job.fileName}* ya fue entregado. Gracias! 🚚`,
  };
  return `https://wa.me/${phone}?text=${encodeURIComponent(msgs[job.status]||"")}`;
};

// La librería de Excel pesa ~280 KB: se baja recién cuando tocás Exportar
const exportExcel = async (jobs, printers) => {
  const XLSX = await import("xlsx");
  const rows = jobs.map(j => {
    const p = printers.find(x=>x.id===j.printer);
    return { Archivo:j.fileName||"", Impresora:p?.name||"", Estado:STATUS[j.status]?.label||j.status, Material:j.material||"", Color:j.color||"", Cantidad:j.quantity||1, "Precio unitario (Bs.)":j.unitPrice||"", "Adelanto (Bs.)":j.deposit||"", "Por cobrar (Bs.)":j.deposit&&j.price?(Number(j.price)-Number(j.deposit)).toFixed(2):"", "Precio total (Bs.)":j.price||"", "Peso (g)":j.weight||"", "Duracion (min)":j.duration||"", Cliente:j.clientName||"", Telefono:j.clientPhone||"", "Fecha creacion":j.createdAt?fmtDate(j.createdAt):"", "Fecha fin":j.endedAt?fmtDate(j.endedAt):"", Notas:j.notes||"" };
  });
  const fin = jobs.filter(j=>["done","shipping","shipped"].includes(j.status));
  const rev = fin.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),"Trabajos");
  XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet([{Resumen:"Total",Valor:jobs.length},{Resumen:"Completados",Valor:fin.length},{Resumen:"Ingresos",Valor:rev.toFixed(2)}]),"Resumen");
  XLSX.writeFile(wb,`WORLD3D_cola_${new Date().toISOString().slice(0,10)}.xlsx`);
};

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────

// ─── SHARED STYLES ────────────────────────────────────────────────────────────
const inputSt = {
  width: "100%",
  padding: "14px 16px",
  borderRadius: C.rMd,
  border: `1.5px solid ${C.bg5}`,
  fontSize:"var(--fs-bt)",
  color: C.t1,
  background: C.bg3,
  boxSizing: "border-box",
  outline: "none",
  fontFamily: "inherit",
  transition: "border-color .15s",
};

const FormField = ({ label, hint, children }) => (
  <div style={{ marginBottom: 18 }}>
    <label style={{ display:"block", fontSize:"var(--fs-aux)", fontWeight:700, color:C.t3, marginBottom:8, textTransform:"uppercase", letterSpacing:0.8 }}>{label}</label>
    {children}
    {hint && <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:6, lineHeight:1.5 }}>{hint}</div>}
  </div>
);


const FormDivider = ({ label }) => (
  <div style={{ display:"flex", alignItems:"center", gap:10, margin:"4px 0 20px" }}>
    <div style={{ flex:1, height:1, background:C.bg4 }} />
    <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t4, textTransform:"uppercase", letterSpacing:1, whiteSpace:"nowrap" }}>{label}</span>
    <div style={{ flex:1, height:1, background:C.bg4 }} />
  </div>
);

// ─── iOS WHEEL PICKER ─────────────────────────────────────────────────────────
const ITEM_H = 44;

const WheelColumn = ({ items, selected, onChange, width=80 }) => {
  const ref = useRef(null);
  const startY = useRef(0);
  const startIdx = useRef(0);
  const clamp = (v,mn,mx) => Math.max(mn,Math.min(mx,v));
  const scrollTo = (idx) => { if (!ref.current) return; ref.current.scrollTop = idx*ITEM_H; };
  useEffect(() => { scrollTo(selected); }, [selected]);
  const onTouchStart = (e) => { startY.current=e.touches[0].clientY; startIdx.current=selected; };
  const onTouchMove = (e) => { e.preventDefault(); const moved=startY.current-e.touches[0].clientY; const delta=Math.round(moved/ITEM_H); const ni=clamp(startIdx.current+delta,0,items.length-1); if(ni!==selected) onChange(ni); };
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const handler = (e) => { e.preventDefault(); const dir=e.deltaY>0?1:-1; onChange(clamp(selected+dir,0,items.length-1)); };
    el.addEventListener("wheel",handler,{passive:false});
    return () => el.removeEventListener("wheel",handler);
  }, [selected,items.length]);
  return (
    <div style={{ position:"relative", width, height:ITEM_H*5, overflow:"hidden", flexShrink:0 }}>
      <div style={{ position:"absolute", inset:0, background:"linear-gradient(to bottom,#191513 0%,transparent 30%,transparent 70%,#191513 100%)", zIndex:2, pointerEvents:"none" }} />
      <div style={{ position:"absolute", top:ITEM_H*2, left:6, right:6, height:ITEM_H, background:"rgba(241,132,27,0.08)", border:"1.5px solid rgba(241,132,27,0.25)", borderRadius:C.rSm, zIndex:1, pointerEvents:"none" }} />
      <div ref={ref} onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={()=>{}} style={{ height:"100%", overflowY:"hidden", scrollbarWidth:"none" }}>
        <div style={{ height:ITEM_H*2 }} />
        {items.map((item,i) => (
          <div key={i} onClick={() => onChange(i)} style={{ height:ITEM_H, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", fontSize:i===selected?17:15, fontWeight:i===selected?800:400, color:i===selected?C.t1:C.t4, transition:"font-size .1s,color .1s", userSelect:"none" }}>
            {item}
          </div>
        ))}
        <div style={{ height:ITEM_H*2 }} />
      </div>
    </div>
  );
};

// Fecha que se propone al tocar "Poner fecha de entrega": mañana a esta hora, redondeada a 5 minutos
const fechaPropuesta = () => { const d = new Date(Date.now() + 86400000); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0); return d.getTime(); };
const BotonPonerFecha = ({ onClick }) => (
  <button type="button" onClick={onClick} style={{ width:"100%", minHeight:48, borderRadius:C.rMd, border:`1.5px dashed ${C.bg5}`, background:"transparent", color:C.t2, fontSize:"var(--fs-bt)", fontWeight:700, cursor:"pointer" }}>
    + Poner fecha de entrega
  </button>
);
const DateTimePicker = ({ value, onChange }) => {
  const MONTHS = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const WEEKDAYS = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
  const dayLabels = Array.from({length:31},(_,i) => { const d=new Date(todayMidnight()+i*86400000); if(i===0)return`Hoy, ${d.getDate()} ${MONTHS[d.getMonth()]}`; if(i===1)return`Mañana, ${d.getDate()} ${MONTHS[d.getMonth()]}`; return`${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`; });
  const hours = Array.from({length:24},(_,i)=>String(i).padStart(2,"0"));
  const minutes = Array.from({length:12},(_,i)=>String(i*5).padStart(2,"0"));
  const computeInits = () => { const now=todayMidnight(); const base=value?value:Date.now()+3600000; const d=new Date(base); const dMid=new Date(d); dMid.setHours(0,0,0,0); const dayI=Math.min(30,Math.max(0,Math.round((dMid.getTime()-now)/86400000))); const hourI=d.getHours(); const minI=Math.min(11,Math.round(d.getMinutes()/5)); return [dayI,hourI,minI]; };
  const [inits] = useState(computeInits);
  const [dayIdx,setDayIdx] = useState(inits[0]);
  const [hourIdx,setHourIdx] = useState(inits[1]);
  const [minIdx,setMinIdx] = useState(inits[2]);
  // Solo avisa cuando la persona mueve una rueda: abrir el formulario (o editar un trabajo viejo) no cambia la fecha
  const primeraVez = useRef(true);
  useEffect(() => { if (primeraVez.current) { primeraVez.current = false; return; } const base=new Date(todayMidnight()+dayIdx*86400000); base.setHours(parseInt(hours[hourIdx]),parseInt(minutes[minIdx]),0,0); onChange(base.getTime()); }, [dayIdx,hourIdx,minIdx]);
  return (
    <div style={{ background:C.bg2, borderRadius:C.rMd, border:`1.5px solid ${C.bg5}`, overflow:"hidden" }}>
      <div style={{ display:"flex", borderBottom:`1px solid ${C.bg4}`, padding:"8px 0 6px" }}>
        {[{w:140,l:"Día"},{w:54,l:"Hora"},{w:54,l:"Min"}].map(({w,l},i) => (
          <div key={l} style={{ width:w+(i===0?0:10), textAlign:"center", fontSize:"var(--fs-aux)", fontWeight:800, color:C.t4, textTransform:"uppercase", letterSpacing:0.8, ...(i>0?{marginLeft:i>0?10:0}:{}) }}>{l}</div>
        ))}
      </div>
      <div style={{ display:"flex", alignItems:"center", justifyContent:"center" }}>
        <WheelColumn items={dayLabels} selected={dayIdx} onChange={setDayIdx} width={140} />
        <div style={{ fontSize:"var(--fs-card)", fontWeight:800, color:C.t4, flexShrink:0, marginBottom:4 }}>:</div>
        <WheelColumn items={hours} selected={hourIdx} onChange={setHourIdx} width={54} />
        <div style={{ fontSize:"var(--fs-card)", fontWeight:800, color:C.t4, flexShrink:0, marginBottom:4 }}>:</div>
        <WheelColumn items={minutes} selected={minIdx} onChange={setMinIdx} width={54} />
      </div>
    </div>
  );
};

// ─── STATUS BADGE ─────────────────────────────────────────────────────────────
// ¿Cuántas piezas van hechas? (pedidos de varias unidades). Todas = listo; menos = sigue en cola con lo que falta.
const CuantasVan = ({ j, u, h, listo, sugerido, partes, onGuardar, onCerrar }) => {
  const [v, setV] = useState(String(sugerido));
  // Antes se recortaba a u sin avisar: al tocar el campo y escribir "40" quedaba "10040" → 100. Ahora se selecciona todo al tocar y se avisa si se pasa.
  const crudo = Math.round(Number(v) || 0), pasado = crudo > u;
  const n = Math.max(0, Math.min(u, crudo));
  const palabra = partes > 1 ? "piezas" : "hechas";
  const rapidas = [...new Set([h, listo && Number(j.porPlaca) > 0 ? Math.min(u, h + Number(j.porPlaca)) : null, u].filter(x => x != null && x >= 0))].sort((a,b)=>a-b);
  const btnPaso = { width:48, height:56, borderRadius:C.rMd, border:`1px solid ${C.bg5}`, background:C.bg3, color:C.t1, fontSize:26, fontWeight:900, cursor:"pointer" };
  return (
    <div onClick={e=>{ if(e.target===e.currentTarget) onCerrar(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:76, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="cuantas-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:440, border:`1px solid ${C.bg4}` }}>
        <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>{j.fileName}{j.clientName ? ` · ${j.clientName}` : ""}</div>
        <div id="cuantas-titulo" style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1 }}>¿Cuántas van {partes > 1 ? "piezas hechas" : "hechas"}?</div>
        <div style={{ fontSize:"var(--fs-base)", color:C.t3, marginTop:6 }}>Pedido de <b style={{ color:C.t1 }}>{u}</b>{h>0 ? <> · hasta ahora {h}</> : null}{listo && Number(j.porPlaca) > 0 ? <> · esta impresión tenía {j.porPlaca}</> : null}</div>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:8, margin:"20px 0 14px" }}>
          <button aria-label="Diez menos" onClick={()=>setV(String(Math.max(0, n-10)))} style={{ ...btnPaso, width:42, fontSize:"var(--fs-base)" }}>−10</button>
          <button aria-label="Una menos" onClick={()=>setV(String(Math.max(0, n-1)))} style={btnPaso}>−</button>
          <input type="text" inputMode="numeric" pattern="[0-9]*" value={v} aria-label={`Piezas ${palabra}`} onChange={e=>setV(e.target.value.replace(/\D/g, ""))} onFocus={e=>{ const el=e.target; setTimeout(()=>{ try { el.setSelectionRange(0, el.value.length); } catch(_){} }, 0); }} onKeyDown={e=>{ if(e.key==="Enter" && !pasado) onGuardar(n); }} autoFocus
            style={{ width:96, height:64, textAlign:"center", fontSize:34, fontWeight:900, color:C.t1, background:C.bg3, border:`2px solid ${C.orange}`, borderRadius:C.rMd }} />
          <button aria-label="Una más" onClick={()=>setV(String(Math.min(u, n+1)))} style={btnPaso}>+</button>
          <button aria-label="Diez más" onClick={()=>setV(String(Math.min(u, n+10)))} style={{ ...btnPaso, width:42, fontSize:"var(--fs-base)" }}>+10</button>
        </div>
        {rapidas.length > 1 && <div style={{ display:"flex", gap:8, justifyContent:"center", flexWrap:"wrap", marginBottom:14 }}>
          {rapidas.map(x => <button key={x} onClick={()=>setV(String(x))} style={{ minHeight:36, padding:"0 14px", borderRadius:C.rPill, border:`1px solid ${x===n?C.orange:C.bg5}`, background:x===n?C.orangeBg:"transparent", color:x===n?C.orange:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>{x===u ? `Todas (${u})` : x===h ? `${x} (como estaba)` : `${x} (+ esta impresión)`}</button>)}
        </div>}
        <div style={{ fontSize:"var(--fs-sec)", color:C.t3, textAlign:"center", marginBottom:14 }}>
          {pasado ? <b style={{ color:C.red }}>El pedido es de {u}: revisá el número.</b> : n >= u ? "Queda listo para entregar." : j.status === "printing" ? `Sigue imprimiendo; después faltan ${u-n}.` : `Faltan ${u-n}: el pedido sigue en cola, no pasa a listo.`}
        </div>
        <button onClick={()=>{ if (!pasado) onGuardar(n); }} disabled={pasado} style={{ width:"100%", minHeight:52, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rMd, fontSize:"var(--fs-bt)", fontWeight:900, cursor:pasado?"not-allowed":"pointer", opacity:pasado?.5:1 }}>Guardar: {pasado ? crudo : n} de {u}</button>
        <button onClick={onCerrar} style={{ width:"100%", marginTop:8, minHeight:44, background:"transparent", border:"none", color:C.t3, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Cancelar</button>
      </div>
    </div>
  );
};

const StatusBadge = ({ status, pulse=false }) => {
  const st = STATUS[status] || STATUS.pending;
  return (
    <div style={{ display:"flex", alignItems:"center", gap:6, background:st.bg, border:`1px solid ${st.border}`, borderRadius:C.rPill, padding:"4px 12px", flexShrink:0 }}>
      <div style={{ width:6, height:6, borderRadius:"50%", background:st.dot, boxShadow: pulse?`0 0 8px ${st.dot}`:undefined }} />
      <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:st.color, letterSpacing:0.2 }}>{st.label}</span>
    </div>
  );
};

// ─── CHIP ─────────────────────────────────────────────────────────────────────
const Chip = ({ children, color=C.t3, bg=C.bg4 }) => (
  <span style={{ fontSize:"var(--fs-aux)", background:bg, color, borderRadius:C.rPill, padding:"3px 10px", fontWeight:600, flexShrink:0, whiteSpace:"nowrap" }}>{children}</span>
);

// ─── APP ─────────────────────────────────────────────────────────────────────
export default function App() {
  const { w, isMobile, isTablet, isDesktop } = useBreakpoint();
  const [view, setView] = useState("dashboard");
  const [showMas, setShowMas] = useState(false);
  // Densidad de la pantalla (por aparato): compacta / normal / cómoda. Cambia la escala de letra y los márgenes (estilos.css).
  const [densidad, setDensidad] = useState(() => { try { return localStorage.getItem("w3d-densidad") || "normal"; } catch (e) { return "normal"; } });
  useEffect(() => { document.documentElement.dataset.densidad = densidad; try { localStorage.setItem("w3d-densidad", densidad); } catch (e) {} }, [densidad]);
  // Alto real del encabezado: la barra lateral se pega justo debajo
  const cabRef = useRef(null);
  useEffect(() => {
    const el = cabRef.current; if (!el || !window.ResizeObserver) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--w3d-cab", el.offsetHeight + "px"));
    ro.observe(el); return () => ro.disconnect();
  });
  // jobsDb: tal cual vienen de Firebase. jobs: con el tiempo restante calculado al momento (ver más abajo)
  // La cola se arma con dos partes (antes era una sola escucha de los 600+ pedidos, que se volvían a bajar enteros
  // cada vez que un aparato se conectaba de cero):
  //  · en vivo: lo activo (en cola, imprimiendo, pausado, listo, para envío), lo entregado en las últimas 3 semanas
  //    y lo que quedó debiendo. Son unas decenas de pedidos.
  //  · historial: lo entregado antes. Se baja una vez por día por aparato y se guarda en el aparato; lo que el Manager
  //    escribe sobre esos pedidos se aplica también a la copia guardada.
  const [jobsVivo, setJobsVivo] = useState([]);
  const [historial, setHistorial] = useState(() => leerHistorial());
  const jobsDb = useMemo(() => {
    const m = new Map(); historial.docs.forEach(j => m.set(j.id, j)); jobsVivo.forEach(j => m.set(j.id, j));
    return [...m.values()];
  }, [jobsVivo, historial]);
  const [ahora, setAhora] = useState(Date.now());
  const [kioskMode, setKioskMode] = useState(false);
  // Al cambiar de sección o entrar/salir del kiosco se empieza desde arriba
  useEffect(() => { try { window.scrollTo(0, 0); } catch (e) {} }, [view, kioskMode]);
  // Kiosco: "maquinas" (una columna por impresora) o "calendario" (entregas de la semana). Se recuerda en el dispositivo.
  // Kiosco: "tablero" (todos los pedidos por etapa) o "calendario". "maquinas" era la vista vieja por impresora.
  const [kioskVista, setKioskVistaE] = useState(() => { try { const v = localStorage.getItem("w3d-kiosco-vista"); return v === "calendario" ? v : "tablero"; } catch (e) { return "tablero"; } });
  const setKioskVista = (v) => { setKioskVistaE(v); try { localStorage.setItem("w3d-kiosco-vista", v); } catch (e) {} };
  const [kioskSemana, setKioskSemana] = useState(0);
  const [kioskSel, setKioskSel] = useState(null);   // id del trabajo tocado en el calendario
  const [showRevenue, setShowRevenue] = useState(false); // default pin
  const [privado, setPrivado] = useState(() => { try { return localStorage.getItem("w3d-privado") === "1"; } catch (e) { return false; } });
  PRIV.on = privado;
  const [vueltaPriv, setVueltaPriv] = useState(0);   // al apagar el modo privado se redibuja todo con los datos reales
  const cambiarPrivado = () => setPrivado(v => { const n = !v; try { localStorage.setItem("w3d-privado", n ? "1" : "0"); } catch (e) {} toast_(n ? "Modo privado: plata, teléfonos y notas tapados" : "Modo privado desactivado"); if (!n) setVueltaPriv(x => x + 1); return n; });
  const [printers, setPrinters] = useState([]);
  // ── Puente de impresoras: lo que la PC (o el celu de respaldo) lee de cada máquina por el wifi ──
  const [maquinas, setMaquinas] = useState(DEMO ? MAQ_DEMO : []);
  const [puenteCfg, setPuenteCfg] = useState(DEMO ? { clave:"demo-demo-demo-demo-demo", latidoPc:Date.now(), activo:"pc" } : null);
  // Impresiones programadas: las que esperan su hora (o están arrancando) y lo que pasó con las de las últimas 24 h
  const [programadas, setProgramadas] = useState([]);
  const puenteAt = Math.max(Number(puenteCfg?.latidoPc)||0, Number(puenteCfg?.latidoCelu)||0);
  const puenteVivo = DEMO || (puenteAt > 0 && ahora - puenteAt < 6*60000);
  // Máquina de una impresora del Manager: la elegida a mano (printer.maquina) o la que el servidor reconoció por el nombre
  const maqDe = (pid) => {
    const p = printers.find(x=>x.id===pid); if (!p) return null;
    return (p.maquina && maquinas.find(m=>m.id===p.maquina)) || maquinas.find(m=>m.printer===pid && !printers.some(q=>q.maquina===m.id && q.id!==pid)) || null;
  };
  const vivaDe = (pid) => { const m = maqDe(pid); return m && puenteVivo && m.estado !== "apagada" ? m : null; };
  const pidDeMaq = (m) => printers.find(p => maqDe(p.id)?.id === m.id)?.id || null;
  // jobs: con el tiempo restante calculado al momento. Si la impresora está conectada, manda lo que dice ella.
  // Los cancelados van aparte (cancelados): así no cuentan en la cola, los clientes, los sellos ni las estadísticas.
  const cancelados = useMemo(() => jobsDb.filter(j => j.status === "cancelled").sort((a,b) => (b.canceladoAt||0) - (a.canceladoAt||0)), [jobsDb]);
  const jobs = useMemo(() => jobsDb.filter(j => j.status !== "cancelled").map(j => {
    if (j.status !== "printing" || !j.runStart) return j;
    const pasados = Math.floor(Math.max(0, ahora - j.runStart) / 60000);  // el reloj de la pantalla puede ir unos segundos atrás
    let rem = Math.max(0, (Number(j.remaining) || 0) - pasados);
    const m = vivaDe(j.printer);
    if (m && OCUPADA_M.includes(m.estado)) {
      const fm = m.faltaSeg != null ? Math.ceil(m.faltaSeg / 60) : null;
      // Varias unidades con mucho más por delante que esta impresión = quedan más tandas: se respeta el contador
      if (fm != null && (porTandas(j) || !(unidades(j) > 1 && rem - fm > Math.max(20, minutosTotales(j) * 0.25)))) rem = fm;
      return { ...j, remaining: rem, vivo: m };
    }
    return { ...j, remaining: rem };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [jobsDb, ahora, maquinas, puenteCfg, printers]);
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [prodTab, setProdTab] = useState("catalogo");
  const [prodCatFilter, setProdCatFilter] = useState("all");
  const [prodSearch, setProdSearch] = useState("");
  const [showProductForm, setShowProductForm] = useState(false);
  const [editProduct, setEditProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [multiMode, setMultiMode] = useState(false);
  const [orderItems, setOrderItems] = useState([]);
  const [orderClient, setOrderClient] = useState({name:'',phone:'',zona:'',deliveryAt:null,deposit:'',notes:''});
  const [orderClientSugOpen, setOrderClientSugOpen] = useState(false);
  const [showPForm, setShowPForm] = useState(false);
  const [editJob, setEditJob] = useState(null);
  const [editP, setEditP] = useState(null);
  const [fStatus, setFStatus] = useState("all");
  const [fPrinter, setFPrinter] = useState("all");
  const [toast, setToast] = useState(null);
  // Conexión: sin internet la cola sigue funcionando desde el dispositivo (ver datos.js)
  const [enLinea, setEnLinea] = useState(typeof navigator === "undefined" ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setEnLinea(true), off = () => setEnLinea(false);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);
  const [selectedClient, setSelectedClient] = useState(null);
  // Buscador rápido (lupa del encabezado, o "/" en teclado)
  const [showBuscar, setShowBuscar] = useState(false);
  const [buscarQ, setBuscarQ] = useState("");
  useEffect(() => {
    const tecla = (e) => {
      const escribiendo = /input|textarea|select/i.test(e.target?.tagName || "") || e.target?.isContentEditable;
      if ((e.key === "/" && !escribiendo) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); setBuscarQ(""); setShowBuscar(true); }
      else if (e.key === "Escape") setShowBuscar(false);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, []);
  const [sortMode, setSortMode] = useState(false);
  const [queueViewMode, setQueueViewMode] = useState("detail"); // "detail" | "summary" | "calendar"
  const [queueSearch, setQueueSearch] = useState("");
  const [queueSort, setQueueSort] = useState("priority"); // "priority" | "delivery" | "created" | "waiting"
  const [queueWeekOffset, setQueueWeekOffset] = useState(0);
  const [confirmDel, setConfirmDel] = useState(null);
  const [clientSugOpen, setClientSugOpen] = useState(false);
  const [prodSugOpen, setProdSugOpen] = useState(false);
  const [showAllWeek, setShowAllWeek] = useState(false);
  const [highlightJob, setHighlightJob] = useState(null);
  // Listas largas (entregados, historial): de a 30, con "Ver más". Cada lista se identifica con una clave
  // que incluye sus filtros, así al cambiar de filtro vuelve a empezar en 30.
  const PASO = 30;
  const [cuantos, setCuantos] = useState({});
  const lim = (clave) => cuantos[clave] || PASO;
  const VerMas = (clave, total) => total <= lim(clave) ? null : (
    <button onClick={()=>setCuantos(c=>({...c,[clave]:lim(clave)+PASO}))} style={{ display:"block", width:"100%", minHeight:48, margin:"8px 0 20px", borderRadius:C.rMd, border:`1px solid ${C.bg5}`, background:C.bg2, color:C.t2, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer" }}>
      Ver {Math.min(PASO, total-lim(clave))} más · quedan {total-lim(clave)}
    </button>
  );
  // Tarjetas de trabajo: resumidas por defecto; las que abrís quedan abiertas
  const [abiertas, setAbiertas] = useState(() => new Set());
  const [gruposCerrados, setGruposCerrados] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem("w3d-grupos-cerrados")||"[]")); } catch (e) { return new Set(); } });
  const alternarTarjeta = (id) => setAbiertas(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [statPeriod, setStatPeriod] = useState("month");
  const [graf, setGraf] = useState({ p:"month", o:0, sel:null, m:"vendido" }); // gráfica de ingresos: período, cuántos para atrás, barra elegida, vendido/cobrado
  const [matCosts, setMatCosts] = useState({});
  const [operacion, setOperacion] = useState(OP0);
  const [recontactos, setRecontactos] = useState({});
  const [cotizadasWeb, setCotizadasWeb] = useState({});   // cotizaciones web con precio ya enviado
  // Colores que agregás desde el Manager (se suman a los del catálogo). config/colores = { lista: [{ nombre, recargo }] }
  const [coloresExtra, setColoresExtra] = useState([]);
  const [nuevoColor, setNuevoColor] = useState(null);   // { aplicar: (nombre) => ..., nombre, recargo }   // clave de cliente → cuándo se le escribió
  const [fallas, setFallas] = useState([]);
  const [editingCost, setEditingCost] = useState(null);
  const [costInput, setCostInput] = useState("");
  const timerRef = useRef(null);

  // ── Cuenta (Google vía Supabase, misma base que el sitio) ──
  // Arranque rápido: se usa la sesión guardada en el dispositivo y se confirma por detrás.
  // Antes se esperaban en fila la sesión (que a veces se renueva por internet) y la consulta de admin.
  const ADMIN_OK = "w3d-admin-ok";
  const adminGuardado = (uid) => { try { return !!uid && localStorage.getItem(ADMIN_OK) === uid; } catch (e) { return false; } };
  const [sesion, setSesion] = useState(() => sesionGuardada());   // undefined = todavía no sabemos
  const [admin, setAdmin] = useState(() => { const s = sesionGuardada(); return s && adminGuardado(s.user.id) ? true : null; });   // null = revisando, true/false
  // Cuánto tardó en abrir (se muestra abajo en el menú): momento en que se vio la cola y en que quedó en vivo
  const arranque = useRef({ ui: null, vivo: null });
  // ── Pedidos de world3d.com.bo ──
  const [pedidos, setPedidos] = useState([]);
  const [pedidosCargando, setPedidosCargando] = useState(false);
  const [pedidosError, setPedidosError] = useState("");
  const pedidosListos = useRef(false);

  useEffect(() => {
    if (DEMO) { setSesion({ user: { id: "demo", email: "demo@world3d.com.bo" } }); return; }
    sb.auth.getSession().then(({ data }) => setSesion(data.session || null));
    const { data: sub } = sb.auth.onAuthStateChange((_ev, s) => setSesion(s || null));
    return () => sub.subscription.unsubscribe();
  }, []);
  // ── Firebase: se conecta con el token de Google que trae la sesión de Supabase justo después de entrar ──
  const [fbUser, setFbUser] = useState(DEMO ? { email: "demo" } : undefined); // undefined = revisando
  const [fbError, setFbError] = useState("");
  useEffect(() => { if (DEMO) return; return onAuthStateChanged(fbAuth, u => setFbUser(u || null)); }, []);
  useEffect(() => {
    if (DEMO || !sesion || fbUser !== null || !sesion.provider_token) return;
    signInWithCredential(fbAuth, GoogleAuthProvider.credential(null, sesion.provider_token))
      .then(() => setFbError(""))
      .catch(e => setFbError(e.code || e.message || String(e)));
  }, [sesion, fbUser]);
  // Si la cuenta de Firebase no es la misma que la de Supabase (cambiaste de cuenta), se vuelve a conectar
  useEffect(() => {
    if (DEMO || !sesion || !fbUser || !fbUser.email || !sesion.user?.email) return;
    if (fbUser.email.toLowerCase() !== sesion.user.email.toLowerCase()) signOut(fbAuth);
  }, [sesion, fbUser]);

  const uidSesion = sesion?.user?.id;
  useEffect(() => {
    if (!uidSesion) { if (sesion === null) setAdmin(null); return; }
    let vivo = true, t;
    if (adminGuardado(uidSesion)) setAdmin(true);   // ya confirmado antes en este dispositivo: entra al instante
    const preguntar = () => esAdmin(uidSesion).then(ok => {
      if (!vivo) return;
      if (ok === true) { try { localStorage.setItem(ADMIN_OK, uidSesion); } catch (e) {} setAdmin(true); }
      else if (ok === false) { try { localStorage.removeItem(ADMIN_OK); } catch (e) {} setAdmin(false); }
      else t = setTimeout(preguntar, 5000);   // sin respuesta (sin señal): se sigue como estaba y se reintenta
    });
    preguntar();
    return () => { vivo = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uidSesion, sesion === null]);

  const recargarPedidos = async () => {
    if (!admin) return;
    setPedidosCargando(true);
    try { setPedidos(await cargarPedidos()); setPedidosError(""); pedidosListos.current = true; }
    catch (e) { setPedidosError(e.message || String(e)); }
    setPedidosCargando(false);
  };
  // Se actualizan solos: al entrar, cada minuto y cada vez que volvés a la app (el iPad al lado de las impresoras)
  useEffect(() => {
    if (!admin) return;
    recargarPedidos();
    // En vivo: Supabase avisa apenas cambia un pedido (nuevo, pagado, cancelado) y recargamos.
    // Respaldo: igual se revisa cada 60 s por si la conexión en vivo se corta.
    let canal = null;
    if (!DEMO) {
      canal = sb.channel("pedidos-manager")
        .on("postgres_changes", { event: "*", schema: "public", table: "pedidos" }, () => recargarPedidos())
        .subscribe();
    }
    const t = setInterval(recargarPedidos, 60000);
    const alVolver = () => { if (document.visibilityState === "visible") recargarPedidos(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", alVolver); if (canal) sb.removeChannel(canal); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin]);

  // ── Aviso de pedido nuevo (con la app abierta en el iPad) ──
  const [avisoNuevo, setAvisoNuevo] = useState(null); // pedido que se muestra en el cartel
  const avisados = useRef(null);
  useEffect(() => {
    const desbloquear = () => desbloquearSonido();
    window.addEventListener("pointerdown", desbloquear);
    return () => window.removeEventListener("pointerdown", desbloquear);
  }, []);
  useEffect(() => {
    if (!admin) return;
    const atender = pedidos.filter(p => p.estado === "enviado" || p.estado === "pago confirmado");
    ponerNumerito(atender.filter(p => !cotizadaWeb(p)).length);
    if (!pedidosListos.current) return;          // todavía no llegó la primera carga
    if (avisados.current === null) {
      const previos = leerAvisados();
      if (!previos || !previos.size) {           // primera vez en este dispositivo: se toma lo que hay como ya visto, sin sonar
        avisados.current = new Set(atender.map(p => p.id)); guardarAvisados(avisados.current); return;
      }
      avisados.current = previos;
    }
    const nuevos = atender.filter(p => !avisados.current.has(p.id));
    if (!nuevos.length) return;
    nuevos.forEach(p => avisados.current.add(p.id));
    guardarAvisados(avisados.current);
    sonarCampana();
    setAvisoNuevo({ ...nuevos[0], otros: nuevos.length - 1 });
  }, [pedidos, admin, cotizadasWeb]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ── Cotizaciones web: a cuáles ya les pasaste precio (config/cotizacionesWeb: { id del pedido: { at, precio } }) ──
  const cotizadaWeb = (p) => p.tipo === "cotizacion" && p.estado === "enviado" ? cotizadasWeb[p.id] || null : null;
  const marcarCotizada = (id, v) => { setCotizadasWeb(m => ({ ...m, [id]: v })); return setDoc(doc(db,"config","cotizacionesWeb"), { ...cotizadasWeb, [id]: v }, { merge:true }); };
  const cambiarPedidoLocal = (id, cambios) => setPedidos(prev => prev.map(x => x.id === id ? { ...x, ...cambios } : x));

  const ponerEstadoWeb = async (p, estado) => {
    // Con vale: al volver a "enviado" se pasa antes por "cancelado", que es lo que le devuelve el saldo al vale
    if (estado === "enviado" && p.estado !== "cancelado" && /^VALE/.test(p.codigo || "")) await cambiarEstadoPedido(p.id, "cancelado");
    await cambiarEstadoPedido(p.id, estado);
    cambiarPedidoLocal(p.id, { estado });
  };
  const cambiarEstadoWeb = async (p, estado, volviendo = false) => {
    try {
      // Reabrir un pedido cancelado recupera también sus trabajos
      const suyos = p.estado === "cancelado" ? cancelados.filter(j => j.webPedido === p.id) : [];
      if (suyos.length) { estado = "en produccion"; await Promise.all(suyos.map(j => updateDoc(doc(db,"jobs",j.id), datosRecuperado(j)))); }
      await ponerEstadoWeb(p, estado);
      const eti = estado === "enviado" ? (p.tipo === "cotizacion" ? "Cotizaciones abiertas" : "Esperando pago") : ESTADO_WEB[estado]?.label || estado;
      if (volviendo || p.estado === "cancelado") { toast_(`${numPedido(p)} volvió a «${eti}»`); return; }
      const msg = p.tipo === "cotizacion" && p.estado === "enviado" && estado === "cancelado" ? `${numPedido(p)} pasó a Cotizaciones no aceptadas` : `${numPedido(p)} → ${eti}${estado === "cancelado" ? "" : ". Avisale por WhatsApp desde la tarjeta"}`;
      toast_(msg, "ok", () => cambiarEstadoWeb({ ...p, estado }, p.estado, true));
    } catch (e) { toast_("No se pudo cambiar el estado: " + (e.message || e), "err"); }
  };
  // "Ya le pasé precio": queda guardado el monto y la cotización pasa a esperar respuesta
  const pasarPrecioWeb = async (p, precio) => {
    const antes = Number(p.total) || 0, marca = cotizadasWeb[p.id] || null;
    try {
      await actualizarPedido(p.id, { total: precio }); cambiarPedidoLocal(p.id, { total: precio });
      marcarCotizada(p.id, { at: Date.now(), precio });
      toast_(`${numPedido(p)}: precio enviado, ${fmtMoney(precio)}`, "ok", async () => {
        try { await actualizarPedido(p.id, { total: antes }); cambiarPedidoLocal(p.id, { total: antes }); marcarCotizada(p.id, marca); toast_("Se deshizo el cambio"); } catch (e) { toast_("No se pudo deshacer: " + (e.message || e), "err"); }
      });
    } catch (e) { toast_("No se pudo guardar el precio: " + (e.message || e), "err"); }
  };
  // "Aceptó": con pago completo, adelanto o nada. Si es un carrito del catálogo entra directo a la cola; si no, abre el trabajo para completarlo
  const aceptarCotizacion = async (p, { precio, adelanto }) => {
    try {
      if (precio !== (Number(p.total) || 0)) { await actualizarPedido(p.id, { total: precio }); cambiarPedidoLocal(p.id, { total: precio }); }
      const q = { ...p, total: precio };
      if (p.origen === "carrito" && p.items.length && p.items.every(it => Number(it.precio) > 0)) await pasarACola(q, { adelanto });
      else anotarDesdeWeb(q, { precio, adelanto });
    } catch (e) { toast_("No se pudo aceptar la cotización: " + (e.message || e), "err"); }
  };

  // Un pedido web pagado entra a la cola: un trabajo por ítem, con el pago ya registrado como adelanto
  // ¿Es una cotización (pedido a medida sin precio de catálogo)? Esas no se pasan solas a la cola:
  // el trabajo se anota a mano con su nombre corto y su precio real, o se relaciona con uno ya anotado.
  const esCotizacionWeb = (p) => p.tipo === "cotizacion" || p.origen === "formulario" || !p.items.some(it => Number(it.precio) > 0);
  const datoNota = (p, etiqueta) => { const m = new RegExp("^" + etiqueta + ":\\s*(.+)$", "im").exec(p.nota || ""); return m ? m[1].trim() : ""; };
  const anotarDesdeWeb = (p, trato) => {
    const texto = (p.items[0]?.nombre || "").replace(/\s+/g, " ").trim();
    const sinLinks = texto.replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim();
    const corto = (sinLinks.split(/[.:;!?]/)[0] || sinLinks).replace(/^(quiero|necesito|me gustar[ií]a|quisiera)\s+(cotizar\s+)?/i, "").replace(/^(un|una|unos|unas|este|esta|estos|estas)\s+/i, "").trim();
    const fotos = (Array.isArray(p.fotos) ? p.fotos : []).map(r => `https://swlmlwmjicsewwtudeah.supabase.co/storage/v1/object/public/ideas/${r}`);
    const cant = parseInt(datoNota(p, "Cantidad"), 10), unid = cant > 0 ? cant : 1;
    const plata = trato && trato.precio > 0 ? { price: String(trato.precio), unitPrice: String(Math.round(trato.precio / unid * 100) / 100), deposit: trato.adelanto > 0 ? String(trato.adelanto) : "" }
      : trato && trato.adelanto > 0 ? { deposit: String(trato.adelanto) } : {};
    abrirNuevoTrabajo({
      fileName: corto ? corto.charAt(0).toUpperCase() + corto.slice(1, 60) : `Pedido web ${numPedido(p)}`,
      clientName: p.cliente_nombre || "", clientPhone: p.cliente_telefono || "",
      quantity: String(unid), color: datoNota(p, "Color"), ...plata,
      notes: [`Pedido web ${numPedido(p)}`, texto, datoNota(p, "Tamaño aproximado") && `Tamaño: ${datoNota(p, "Tamaño aproximado")}`, fotos.length ? `Fotos: ${fotos.join(" ")}` : ""].filter(Boolean).join("\n"),
      webPedido: p.id, webItem: 0,
    });
  };
  // Relacionar un pedido web con un trabajo que ya anotaste a mano (sin crear otro).
  // Los trabajos que se habían creado solos desde ese pedido se sacan de la cola (con Deshacer).
  const relacionarConTrabajo = async (p, job) => {
    try {
      const viejos = jobs.filter(j => j.webPedido === p.id && j.id !== job.id);
      await updateDoc(doc(db, "jobs", job.id), { webPedido: p.id, webItem: 0, ...(job.clientPhone ? {} : { clientPhone: p.cliente_telefono || "" }) });
      for (const v of viejos) {
        const automatico = v.webItem !== undefined && v.webItem !== null && !(Number(v.price) > 0);
        if (automatico) borrarConDeshacer("jobs", v.id, jobsDb.find(x => x.id === v.id), `Se quitó "${String(v.fileName).slice(0, 40)}" (creado solo desde la web)`);
        else await updateDoc(doc(db, "jobs", v.id), { webPedido: null, webItem: null });
      }
      const nuevo = job.status === "shipped" ? "entregado" : ["done", "shipping"].includes(job.status) ? "listo" : "en produccion";
      if (nuevo !== p.estado) { await cambiarEstadoPedido(p.id, nuevo); setPedidos(prev => prev.map(x => x.id === p.id ? { ...x, estado: nuevo } : x)); }
      if (!viejos.length) toast_(`${numPedido(p)} relacionado con "${String(job.fileName).slice(0, 40)}"`);
    } catch (e) { toast_("No se pudo relacionar: " + (e.message || e), "err"); }
  };
  const pasarACola = async (p, trato = null) => {   // trato: { adelanto } de una cotización aceptada; sin trato, ya está todo pagado
    if (jobs.some(j => j.webPedido === p.id)) { toast_(`${numPedido(p)} ya está en la cola`); return; }
    if (!trato && esCotizacionWeb(p)) { anotarDesdeWeb(p); return; }
    const pid = printers[0]?.id ?? "";
    const notaBase = [`Pedido web ${numPedido(p)}`, p.recepcion, p.nota].filter(Boolean).join(" · ");
    const items = p.items.filter(it => !/^vale:/.test(it.id || ""));
    // Precio real: el sitio guarda en p.total lo que el cliente paga (productos − referido − cupón).
    // Se reparte ese total entre los productos según su precio de lista; lo pagado con vale de regalo
    // (p.vale_monto) es plata ya cobrada cuando se vendió el vale, así que el pedido entra como pagado completo.
    const bruto = p.items.reduce((t, it) => t + (Number(it.precio) || 0) * (Number(it.cant) || 1), 0);
    const factor = bruto > 0 && Number(p.total) >= 0 ? (trato ? Number(p.total) / bruto : Math.min(1, Number(p.total) / bruto)) : 1;
    const precios = items.map(it => Math.round((Number(it.precio) || 0) * (Number(it.cant) || 1) * factor * 100) / 100);
    const objetivo = Math.round(items.reduce((t, it) => t + (Number(it.precio) || 0) * (Number(it.cant) || 1), 0) * factor * 100) / 100;
    if (precios.length) precios[precios.length - 1] = Math.round((precios[precios.length - 1] + objetivo - precios.reduce((a, b) => a + b, 0)) * 100) / 100;  // que sume exacto
    let quedaAdel = trato ? Number(trato.adelanto) || 0 : Infinity;
    const adelantos = precios.map(t => { const a = Math.min(t, quedaAdel); quedaAdel -= a; return Math.round(a * 100) / 100; });
    try {
      await Promise.all(items.map((it, i) => {
        const { nombre, color } = partirNombre(it.nombre);
        const cant = Number(it.cant) || 1, total = precios[i], unit = Math.round(total / cant * 100) / 100;
        const prod = products.find(x => x.name && nombre && x.name.trim().toLowerCase() === nombre.trim().toLowerCase());
        const dur = Number(prod?.duration) || 0;
        return addDoc(collection(db, "jobs"), {
          fileName: nombre, printer: pid, jobType: "print",
          material: prod?.material || "", color: COLORS.includes(color) ? color : (color || prod?.color || ""),
          weight: Number(prod?.weight) || 0, duration: dur, remaining: dur * cant,
          price: total, unitPrice: unit, quantity: cant, deposit: adelantos[i],
          notes: [notaBase, factor < 1 ? `Con descuento (lista ${fmtMoney((Number(it.precio)||0)*cant)})` : "", Number(p.vale_monto) > 0 && i === 0 ? `Pagado en parte con vale ${p.codigo || ""} (${fmtMoney(p.vale_monto)})` : "", it.det].filter(Boolean).join("\n"),
          status: "pending", clientName: p.cliente_nombre || "", clientPhone: p.cliente_telefono || "",
          deliveryAt: null, createdAt: Date.now(), startedAt: null, endedAt: null, shippedAt: null, priority: Date.now() + i,
          webPedido: p.id, webItem: i,
        });
      }));
      await cambiarEstadoPedido(p.id, "en produccion");
      setPedidos(prev => prev.map(x => x.id === p.id ? { ...x, estado: "en produccion" } : x));
      toast_(`${numPedido(p)}: ${items.length} trabajo${items.length === 1 ? "" : "s"} en la cola`);
    } catch (e) { toast_("No se pudo pasar a la cola: " + (e.message || e), "err"); }
  };

  // Sincronía automática: cuando todos los trabajos de un pedido web terminan, el pedido pasa a "listo";
  // cuando todos se entregan, a "entregado". Así el seguimiento del sitio se mueve solo.
  // También vuelve atrás: si una pieza que estaba lista falla o vuelve a la cola, el pedido deja de decir "listo".
  // Un diseño terminado no cuenta como listo: todavía falta imprimirlo.
  const sincronizando = useRef(new Set()), etapasPrevias = useRef(null), bajarWeb = useRef(new Map());
  useEffect(() => {
    const ETAPA = ["en produccion", "listo", "entregado"];
    const etapaDe = (j) => j.status === "shipped" ? 2 : ["done", "shipping"].includes(j.status) && j.jobType !== "design" ? 1 : 0;
    const etapas = {}; jobs.forEach(j => { if (j.webPedido) etapas[j.id] = etapaDe(j); });
    const antes = etapasPrevias.current; etapasPrevias.current = etapas;
    // Solo baja si acabamos de ver retroceder un trabajo: un "listo" puesto a mano en la pestaña Web se respeta
    if (antes && alDia) jobs.forEach(j => { if (j.webPedido && antes[j.id] > etapas[j.id]) bajarWeb.current.set(j.webPedido, Date.now()); });
    pedidos.forEach(p => {
      const baja = Date.now() - (bajarWeb.current.get(p.id) || 0) < 60000;
      if (!(["en produccion", "listo"].includes(p.estado) || (p.estado === "entregado" && baja)) || sincronizando.current.has(p.id)) return;
      const tj = jobs.filter(j => j.webPedido === p.id);
      if (!tj.length) return;
      const va = Math.min(...tj.map(etapaDe)), esta = ETAPA.indexOf(p.estado), nuevo = ETAPA[va];
      if (va === esta || (va < esta && !baja)) return;
      if (va < esta) bajarWeb.current.delete(p.id);
      sincronizando.current.add(p.id);
      cambiarEstadoPedido(p.id, nuevo)
        .then(() => {
          setPedidos(prev => prev.map(x => x.id === p.id ? { ...x, estado: nuevo } : x));
          if (va > esta) toast_(`${numPedido(p)} ${nuevo} · avisale desde Web`);
        })
        .catch(() => {})
        .finally(() => sincronizando.current.delete(p.id));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobs, pedidos]);

  const goToJob = (jobId) => { setView("queue"); setFStatus("all"); setFPrinter("all"); setHighlightJob(jobId); setTimeout(()=>setHighlightJob(null),3000); };

  const consultas = useConsultas(db, !!fbUser);
  const jobsDeConsulta = (id, nuevos) => [...new Set([...(consultas.find(c => c.id === id)?.jobIds || []), ...nuevos])];
  const todosColores = [...COLORS, ...coloresExtra.map(c=>c.nombre).filter(n=>n&&!COLORS.includes(n))];
  const etiquetaCol = (n) => { const x = coloresExtra.find(c=>c.nombre===n); return x && Number(x.recargo)>0 ? `${n} (+${x.recargo} Bs)` : etiquetaColor(n); };
  // Opciones del selector de color: catálogo + agregados + el color actual si vino de otro lado (pedido web viejo) + "Agregar otro"
  const opcionesColor = (actual) => (<>
    {todosColores.map(c=><option key={c} value={c}>{etiquetaCol(c)}</option>)}
    {actual && !todosColores.includes(actual) && <option value={actual}>{actual}</option>}
    <option value="__nuevo">+ Agregar otro color…</option>
  </>);
  const elegirColor = (valor, aplicar) => { if (valor === "__nuevo") setNuevoColor({ aplicar, nombre:"", recargo:"" }); else aplicar(valor); };
  const guardarColorNuevo = async () => {
    const nombre = (nuevoColor?.nombre||"").trim().replace(/\s+/g," ");
    if (!nombre) return;
    const nom = nombre.charAt(0).toUpperCase()+nombre.slice(1);
    const existe = todosColores.find(c=>c.toLowerCase()===nom.toLowerCase());
    if (!existe) await setDoc(doc(db,"config","colores"), { lista:[...coloresExtra, { nombre:nom, recargo:Math.max(0, Number(nuevoColor.recargo)||0) }] });
    nuevoColor.aplicar(existe || nom);
    setNuevoColor(null);
    toast_(existe ? `"${existe}" ya estaba en la lista` : `Color "${nom}" agregado`);
  };
  const borrarColorExtra = (nombre) => setDoc(doc(db,"config","colores"), { lista:coloresExtra.filter(c=>c.nombre!==nombre) });

  const J0 = { fileName:"", printer:"", material:"", weight:"", duration:"", notes:"", status:"pending", color:"", clientName:"", clientPhone:"", zona:"", price:"", quantity:"1", partes:"", unitPrice:"", deliveryAt:null, deposit:"", jobType:"print" };
  const P0 = { name:"", type:"FDM", brand:"", connected:true, img:"", imgBg:"#1e1e1e" };
  const [form, setForm] = useState(J0);
  const [pForm, setPForm] = useState(P0);

  // ── Borradores: lo que estás cargando se guarda en el dispositivo mientras escribís.
  // Si el formulario se cierra sin querer (tocar afuera), al volver a abrirlo sigue donde quedó.
  const BORR = { trabajo:"w3d-borrador-trabajo", pedido:"w3d-borrador-pedido", edicion:"w3d-borrador-edicion" };
  const leerBorr = (k) => { try { const d = JSON.parse(localStorage.getItem(k)||"null"); return d && Date.now()-(d.at||0) < 3*DIA ? d : null; } catch (e) { return null; } };
  const guardarBorr = (k, d) => { try { localStorage.setItem(k, JSON.stringify({ ...d, at:Date.now() })); } catch (e) {} };
  const borrarBorr = (k) => { try { localStorage.removeItem(k); } catch (e) {} };
  const [borradorAviso, setBorradorAviso] = useState(null);   // cuándo se guardó el borrador que se recuperó
  const formOriginal = useRef("");   // al editar: cómo estaba el trabajo, para no guardar borrador si no cambiaste nada
  useEffect(() => { showFormRef.current = showForm; }, [showForm]);
  useEffect(() => {
    if (!showForm) return;
    if (multiMode) {
      const vacio = !orderClient.name && !orderClient.phone && !orderClient.notes && orderItems.every(i=>!i.fileName && !i.unitPrice);
      vacio ? borrarBorr(BORR.pedido) : guardarBorr(BORR.pedido, { orderItems, orderClient });
    } else if (editJob) {
      JSON.stringify(form) === formOriginal.current ? borrarBorr(BORR.edicion) : guardarBorr(BORR.edicion, { jobId:editJob.id, status:editJob.status, form });
    } else {
      const vacio = !form.fileName && !form.clientName && !form.clientPhone && !form.price && !form.unitPrice && !form.notes && !form.deposit;
      vacio ? borrarBorr(BORR.trabajo) : guardarBorr(BORR.trabajo, { form });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm, multiMode, editJob, form, orderItems, orderClient]);
  const abrirNuevoTrabajo = (prefill = {}) => {
    setMultiMode(false); setEditJob(null);
    const b = leerBorr(BORR.trabajo), conPrefill = Object.keys(prefill).length > 0;
    if (b && b.form && (!conPrefill || normNombre(b.form.clientName) === normNombre(prefill.clientName))) {
      // Con el borrador de ese mismo pedido web: se conserva lo cargado, pero manda el precio que se acaba de acordar
      const trato = prefill.webPedido && b.form.webPedido === prefill.webPedido ? Object.fromEntries(["price","unitPrice","deposit"].filter(k => prefill[k] !== undefined).map(k => [k, prefill[k]])) : {};
      setForm({ ...J0, ...b.form, ...trato }); setBorradorAviso(b.at);
    }
    else { setForm({ ...J0, printer:printers[0]?.id??"", ...prefill }); setBorradorAviso(null); }
    setShowForm(true);
  };
  const empezarDeCero = () => {
    setBorradorAviso(null);
    if (multiMode) { borrarBorr(BORR.pedido); setOrderItems([{...ITEM0, id:Date.now(), printer:printers[0]?.id??""}]); setOrderClient({name:'',phone:'',zona:'',deliveryAt:null,deposit:'',notes:''}); }
    else if (editJob) { borrarBorr(BORR.edicion); setForm(JSON.parse(formOriginal.current)); }
    else { borrarBorr(BORR.trabajo); setForm({ ...J0, printer:printers[0]?.id??"" }); }
  };
  // Tocar afuera cierra pero conserva el borrador; Cancelar lo descarta
  const cerrarForm = (descartar) => {
    const k = multiMode ? BORR.pedido : editJob ? BORR.edicion : BORR.trabajo;
    if (descartar) borrarBorr(k); else if (leerBorr(k)) toast_(editJob ? "Tus cambios quedaron como borrador" : "Quedó guardado como borrador");
    setShowForm(false); setEditJob(null); setMultiMode(false); setBorradorAviso(null);
  };
  // Consulta que el cliente confirmó: abre el formulario de siempre ya completado (al guardar, la consulta queda confirmada)
  const abrirDesdeConsulta = (c) => {
    const p = armarPedido(c, { catalogo: products, colores: todosColores, materiales: MATERIALS });
    if (!p.varios) {
      const b = leerBorr(BORR.trabajo);
      if (b && b.form && normNombre(b.form.clientName) !== normNombre(c.cliente)) { abrirNuevoTrabajo(); toast_("Tenías un trabajo a medio cargar: guardalo o descartalo, y volvé a tocar Confirmó en la consulta", "err"); return; }
      setMultiMode(false); setEditJob(null); setForm({ ...J0, printer:printers[0]?.id??"", ...p.form }); setBorradorAviso(null); setShowForm(true);
    } else {
      if (leerBorr(BORR.pedido)) { openMultiForm(); toast_("Tenías un pedido a medio cargar: guardalo o descartalo, y volvé a tocar Confirmó en la consulta", "err"); return; }
      setMultiMode(true); setEditJob(null);
      setOrderItems(p.items.map((it, i) => ({ ...ITEM0, printer:printers[0]?.id??"", ...it, id:Date.now()+i })));
      setOrderClient({ ...p.cliente, consultaId: c.id }); setBorradorAviso(null); setShowForm(true);
    }
  };

  useEffect(() => {
    document.title = "WORLD3D Manager";

  }, []);

  useEffect(() => {
    if (!fbUser) return;
    const unsubC = onSnapshot(collection(db,"config"),(snap) => { snap.docs.forEach(d => { if(d.id==="matCosts") setMatCosts(d.data()||{}); if(d.id==="operacion") setOperacion({...OP0, ...(d.data()||{})}); if(d.id==="recontactos") setRecontactos(d.data()||{}); if(d.id==="cotizacionesWeb") setCotizadasWeb(d.data()||{}); if(d.id==="colores") setColoresExtra(Array.isArray(d.data()?.lista)?d.data().lista:[]); if(d.id==="puente" && !DEMO) setPuenteCfg(d.data()||{}); }); });
    return () => unsubC();
  }, [fbUser]);

  const saveCost = async (material, value) => {
    const val = Number(value); if(isNaN(val)||val<=0) return;
    const updated = {...matCosts,[material]:val};
    await setDoc(doc(db,"config","matCosts"),updated);
    setMatCosts(updated); setEditingCost(null); setCostInput("");
    toast_("Costo guardado");
  };
  const deleteCost = async (material) => {
    const updated = {...matCosts}; delete updated[material];
    await setDoc(doc(db,"config","matCosts"),updated); setMatCosts(updated);
  };

  // ── ¿Los datos están al día? ──
  // Firestore muestra primero lo guardado en el dispositivo y después se conecta. Si la conexión se cae y no vuelve
  // (iPad días en kiosco, la app suspendida por iOS), la pantalla queda mostrando datos viejos sin avisar.
  // alDia = el último aviso de la cola vino del servidor. Si no, se reconecta y, si hace falta, se recarga la página.
  const [reintentoFs, setReintentoFs] = useState(0);
  // Cuota gratis de Firestore (50.000 lecturas por día): si se acaba, Google rechaza todo hasta las 00:00 de California
  // (04:00 en Bolivia en invierno de allá, 03:00 en verano). Reintentar antes no sirve y solo gasta: se espera hasta esa hora.
  const [cuotaAgotada, setCuotaAgotada] = useState(null);   // null o la hora (ms) en que vuelve
  const cuotaRef = useRef(null), fallosFs = useRef(0);
  const vuelveCuota = () => {
    const ahoraLA = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
    const medianoche = new Date(ahoraLA); medianoche.setHours(24, 3, 0, 0);   // 3 min de margen
    return Date.now() + (medianoche - ahoraLA);
  };
  const [alDia, setAlDia] = useState(false);
  const [sinDiaDesde, setSinDiaDesde] = useState(Date.now());
  const alDiaRef = useRef(false), sinDiaDesdeRef = useRef(Date.now()), ultimaVezVisible = useRef(Date.now());
  const marcarAlDia = (v) => { if (v === alDiaRef.current) return; alDiaRef.current = v; setAlDia(v); if (!v) { sinDiaDesdeRef.current = Date.now(); setSinDiaDesde(Date.now()); } };
  const showFormRef = useRef(false);
  useEffect(() => {
    if (!fbUser || DEMO) return;
    const revisar = () => {
      if (alDiaRef.current || !navigator.onLine) return;
      if (cuotaRef.current) { if (Date.now() > cuotaRef.current) { cuotaRef.current = null; setCuotaAgotada(null); setReintentoFs(n => n + 1); } return; }
      const min = (Date.now() - sinDiaDesdeRef.current) / 60000;
      // Recargar la página vuelve a bajar todo: como mucho una vez cada 30 min (antes era cada 6 y gastaba la cuota del día)
      let ultimaRecarga = 0; try { ultimaRecarga = Number(localStorage.getItem("w3d-recarga") || 0); } catch (e) {}
      if (min > 6 && !showFormRef.current && !grabandoConsulta() && Date.now() - ultimaRecarga > 30 * 60000) { try { localStorage.setItem("w3d-recarga", String(Date.now())); } catch (e) {} window.location.reload(); }
      else if (min > 1.5 && fallosFs.current === 0) setReintentoFs(n => n + 1);   // reconectar la cola (si hubo error, ya reintenta con espera creciente)
    };
    const t = setInterval(revisar, 45000);
    const alVolver = () => {
      if (document.visibilityState !== "visible") { ultimaVezVisible.current = Date.now(); return; }
      const fuera = (Date.now() - ultimaVezVisible.current) / 60000;
      // Al volver a la app se reconecta (sin recargar: así abre al instante). Si en 6 min no quedó al día, el control
      // de arriba recarga la página. Mientras tanto nada escribe con datos viejos (el cierre automático exige alDia).
      // Solo si quedó desactualizada: reconectar estando al día vuelve a leer todo sin necesidad
      if (fuera > 2 && !alDiaRef.current && !cuotaRef.current) { setReintentoFs(n => n + 1); sinDiaDesdeRef.current = Date.now(); }
    };
    document.addEventListener("visibilitychange", alVolver);
    window.addEventListener("online", alVolver);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", alVolver); window.removeEventListener("online", alVolver); };
  }, [fbUser]);

  useEffect(() => {
    if (!fbUser) return;
    // Tres escuchas chicas en vez de una de toda la colección (ver jobsVivo arriba)
    const partes = { activos:null, recientes:null, deudas:null }, delServidor = { activos:false, recientes:false, deudas:false };
    const juntar = () => { if (!partes.activos) return; const m = new Map(); Object.values(partes).forEach(l => (l || []).forEach(j => m.set(j.id, j))); setJobsVivo([...m.values()]); };
    const ACTIVOS = ["pending","printing","paused","done","shipping"];
    const escuchar = (nombre, q, primaria) => onSnapshot(q, { includeMetadataChanges:true }, (snap) => {
      partes[nombre] = snap.docs.map(d=>({id:d.id,...d.data()})); delServidor[nombre] = !(snap.metadata && snap.metadata.fromCache);
      juntar(); if (primaria) setLoading(false);
      alSnapshot(snap);
    }, alError);
    const alSnapshot = (snap) => {
      const srv = delServidor.activos && delServidor.recientes && delServidor.deudas;
      if (srv) { fallosFs.current = 0; if (cuotaRef.current) { cuotaRef.current = null; setCuotaAgotada(null); } }
      marcarAlDia(srv);
      if (arranque.current.ui === null) arranque.current.ui = Math.round(performance.now());
      if (srv && arranque.current.vivo === null) { arranque.current.vivo = Math.round(performance.now()); try { localStorage.setItem("w3d-arranque", JSON.stringify({ ...arranque.current, at: Date.now() })); } catch (e) {} }
    };
    const alError = (e) => {
      console.error("Cola desconectada:", e); marcarAlDia(false); setLoading(false);
      if (e && e.code === "resource-exhausted") {   // cuota del día agotada: no insistir hasta que se renueve
        const v = vuelveCuota(); cuotaRef.current = v; setCuotaAgotada(v);
        setTimeout(() => { cuotaRef.current = null; setCuotaAgotada(null); setReintentoFs(n => n + 1); }, Math.min(v - Date.now(), 2147000000));
        return;
      }
      // Otros errores: esperar cada vez más (15 s, 30 s, 1 min… hasta 10 min) en vez de reintentar cada 15 s para siempre
      const espera = Math.min(15000 * 2 ** fallosFs.current, 600000); fallosFs.current++;
      setTimeout(()=>setReintentoFs(n=>n+1), espera);
    };
    const col = collection(db,"jobs");
    const u1 = escuchar("activos", query(col, where("status", "in", ACTIVOS)), true);
    const u2 = escuchar("recientes", query(col, where("shippedAt", ">=", Date.now() - HIST_DIAS * DIA)));
    const u3 = escuchar("deudas", query(col, where("debe", "==", true)));
    const u4 = escuchar("cancelados", query(col, where("status", "==", "cancelled")));
    const unsubJ = () => { u1(); u2(); u3(); u4(); };
    const unsubProd = onSnapshot(collection(db,"products"),(snap)=>{ setProducts(snap.docs.map(d=>({id:d.id,...d.data()}))); });
    const unsubStock = onSnapshot(collection(db,"stock"),(snap)=>{ const s={}; snap.docs.forEach(d=>{s[d.id]=d.data();}); setStock(s); });
    const unsubF = onSnapshot(collection(db,"fallas"),(snap)=>setFallas(snap.docs.map(d=>({id:d.id,...d.data()}))));
    const unsubM = DEMO ? ()=>{} : onSnapshot(collection(db,"maquinas"),(snap)=>setMaquinas(snap.docs.map(d=>({id:d.id,...d.data()}))));
    const progVivas = {}, progRec = {}, juntarProg = () => setProgramadas(Object.values({ ...progRec, ...progVivas }));
    const colProg = collection(db,"programadas");
    const unsubPr1 = onSnapshot(query(colProg, where("estado", "in", ["pendiente","arrancando"])), (snap) => { Object.keys(progVivas).forEach(k => delete progVivas[k]); snap.docs.forEach(d => { progVivas[d.id] = { id:d.id, ...d.data() }; }); juntarProg(); }, () => {});
    const unsubPr2 = onSnapshot(query(colProg, where("resultadoAt", ">=", Date.now() - DIA)), (snap) => { Object.keys(progRec).forEach(k => delete progRec[k]); snap.docs.forEach(d => { const x = { id:d.id, ...d.data() }; if (!["pendiente","arrancando"].includes(x.estado)) progRec[d.id] = x; }); juntarProg(); }, () => {});
    const unsubP = onSnapshot(collection(db,"printers"),(snap) => { const data=snap.docs.map(d=>({id:d.id,...d.data()})); if(data.length===0) DEFAULT_PRINTERS.forEach(p=>setDoc(doc(db,"printers",p.id),p)); else setPrinters(data); });
    return () => { unsubJ(); unsubP(); unsubProd(); unsubStock(); unsubF(); unsubM(); unsubPr1(); unsubPr2(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbUser, reintentoFs]);

  // ── Historial: lo entregado (se baja como mucho una vez por día por aparato) ──
  const [bajandoHist, setBajandoHist] = useState(false);
  const bajarHistorial = async (forzar) => {
    if (!fbUser || bajandoHist) return;
    if (!forzar && Date.now() - historial.at < DIA && historial.docs.length) return;
    setBajandoHist(true);
    try {
      const snap = await getDocs(query(collection(db,"jobs"), where("status", "==", "shipped")));
      const h = { at: Date.now(), docs: snap.docs.map(d => ({ id:d.id, ...d.data() })) };
      setHistorial(h); guardarHistorial(h);
      if (forzar) toast_(`Historial actualizado: ${h.docs.length} pedidos entregados`);
    } catch (e) { console.warn("No se pudo bajar el historial:", e); if (forzar) toast_("No se pudo actualizar el historial"); }
    setBajandoHist(false);
  };
  useEffect(() => { if (fbUser && alDia) bajarHistorial(false); }, [fbUser, alDia]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Lo que el Manager escribe en un pedido que está en el historial se aplica también a la copia guardada
  useEffect(() => {
    alEscribir((tipo, col, id, data) => {
      if (col !== "jobs" || !id) return;
      setHistorial(h => {
        const i = h.docs.findIndex(j => j.id === id); if (i < 0) return h;
        const docs = [...h.docs];
        if (tipo === "delete") docs.splice(i, 1);
        else docs[i] = tipo === "set" ? { id, ...data } : { ...docs[i], ...data };
        const n = { ...h, docs }; guardarHistorial(n); return n;
      });
    });
    return () => alEscribir(null);
  }, []);

  // ── Contador de impresión ──
  // Antes cada pantalla abierta restaba 1 minuto por su cuenta: con iPad + celu + compu el tiempo corría 3 veces más rápido.
  // Ahora se guarda cuándo arrancó el tramo actual (runStart) y lo que faltaba en ese momento (remaining);
  // cada pantalla calcula lo que falta con el reloj, sin escribir nada mientras imprime.
  useEffect(() => {
    timerRef.current = setInterval(() => setAhora(Date.now()), 20000);
    return () => clearInterval(timerRef.current);
  }, []);
  // Destello en la tarjeta que acaba de cambiar de etapa (desde cualquier pantalla o dispositivo)
  const estadosPrevios = useRef(null);
  const [recienCambiados, setRecienCambiados] = useState(() => new Set());
  useEffect(() => {
    const ahoraE = {}; jobsDb.forEach(j => { ahoraE[j.id] = j.status; });
    const prev = estadosPrevios.current; estadosPrevios.current = ahoraE;
    if (!prev) return;
    const cambiados = Object.keys(ahoraE).filter(id => prev[id] && prev[id] !== ahoraE[id]);
    if (!cambiados.length) return;
    setRecienCambiados(new Set(cambiados));
    const t = setTimeout(() => setRecienCambiados(new Set()), 1600);
    return () => clearTimeout(t);
  }, [jobsDb]);
  const cerrando = useRef(new Set());
  const cierreEspera = useRef({});   // id -> hasta cuándo no reintentar (cada intento es una lectura en el servidor)
  // Cerrar solo lo que terminó: SOLO con datos al día, y con una transacción que vuelve a leer del servidor y
  // escribe únicamente si el trabajo sigue imprimiendo igual. Así una pantalla con datos viejos nunca pisa
  // un trabajo que ya se entregó (pasó el 18/11 con el iPad: volvió a "Listo" dos máscaras ya entregadas).
  useEffect(() => {
    if (!alDia && !DEMO) return;
    jobsDb.forEach(j => {
      if (j.status !== "printing" || j.jobType === "design" || cerrando.current.has(j.id) || (cierreEspera.current[j.id] || 0) > Date.now()) return;
      const ref = doc(db,"jobs",j.id);
      const siSigueIgual = (cambios) => {
        cerrando.current.add(j.id);
        runTransaction(db, async (tx) => {
          const s = await tx.get(ref); if (!s.exists()) return;
          const d = s.data();
          if (d.status !== "printing" || Number(d.runStart||0) !== Number(j.runStart||0)) return;
          tx.update(ref, cambios);
        }).catch(e => console.warn("No se cerró (sin conexión o cambió):", e)).finally(()=>{ cerrando.current.delete(j.id); cierreEspera.current[j.id] = Date.now() + 120000; });
      };
      // Trabajos que ya imprimían con la versión anterior: arrancan a contar desde ahora con lo que les quedaba
      if (!j.runStart) { siSigueIgual({ runStart:Date.now() }); return; }
      const m = vivaDe(j.printer);
      if (m && OCUPADA_M.includes(m.estado)) return;   // la impresora dice que sigue: manda ella, no el contador
      const dur = Number(j.duration) || 0, falta = (Number(j.remaining) || 0) - Math.floor(Math.max(0, ahora - j.runStart) / 60000);
      if (dur > 0 && falta <= 0) {
        // finAuto = endedAt: marca que terminó solo (por el contador). El aviso de Telegram usa esa marca.
        const fin = Date.now();
        if (porTandas(j)) { siSigueIgual(cierrePlaca(j, fin)); return; }   // terminó una placa: suma piezas y sigue si faltan
        siSigueIgual({ status:"done", endedAt:fin, finAuto:fin, remaining:0, runStart:null });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsDb, ahora, alDia, maquinas, puenteCfg]);

  // Botones de guardar: un solo envío a la vez (un doble toque ya no crea el trabajo dos veces)
  const [guardando, setGuardando] = useState(false);
  const guardandoRef = useRef(false);
  const conGuardado = (fn) => async (...a) => {
    if (guardandoRef.current) return;
    guardandoRef.current = true; setGuardando(true);
    try { await fn(...a); } finally { guardandoRef.current = false; setGuardando(false); }
  };
  // Avisos cortos abajo. Con "deshacer" quedan 5 s y muestran el botón Deshacer.
  const toastTimer = useRef(null);
  const toast_ = (msg,type="ok",deshacer=null) => {
    clearTimeout(toastTimer.current);
    setToast({msg,type,deshacer,id:Date.now()});
    toastTimer.current = setTimeout(()=>setToast(null), deshacer?5000:3000);
  };
  // Borrar con red de seguridad: se guarda una copia y Deshacer la vuelve a escribir con el mismo id
  const borrarConDeshacer = (col, id, datos, msg) => {
    if (!datos) return;
    const { id: _x, ...copia } = datos;
    deleteDoc(doc(db,col,id));
    toast_(msg, "err", () => { setDoc(doc(db,col,id), copia); toast_("Recuperado"); });
  };

  const movePriority = async (jobId,dir) => {
    const sorted=[...pending]; const idx=sorted.findIndex(j=>j.id===jobId); const ni=idx+dir;
    if(ni<0||ni>=sorted.length) return;
    const a=sorted[idx],b=sorted[ni];
    await Promise.all([updateDoc(doc(db,"jobs",a.id),{priority:b.priority??b.createdAt??0}),updateDoc(doc(db,"jobs",b.id),{priority:a.priority??a.createdAt??0})]);
  };

  const PROD0 = { name:"", price:"", duration:"", weight:"", material:"", color:"", notes:"", category:"", partes:"" };
  const [prodForm, setProdForm] = useState({ name:"", price:"", duration:"", weight:"", material:"", color:"", notes:"", category:"" });

  const submitProduct = conGuardado(async () => {
    if(!prodForm.name.trim()) return;
    if(editProduct) {
      await updateDoc(doc(db,"products",editProduct.id), prodForm);
      toast_("Producto actualizado");
    } else {
      await addDoc(collection(db,"products"), { ...prodForm, createdAt:Date.now() });
      toast_("Producto guardado");
    }
    setProdForm({ name:"", price:"", duration:"", weight:"", material:"", color:"", notes:"" });
    setShowProductForm(false); setEditProduct(null);
  });

  const deleteProduct = (id) => borrarConDeshacer("products", id, products.find(x=>x.id===id), "Producto eliminado");

  const addToStock = async (prod) => {
    const existing = stock[prod.id];
    const qty = existing ? (existing.qty||0)+1 : 1;
    await setDoc(doc(db,"stock",prod.id),{ productId:prod.id, name:prod.name, qty, material:prod.material||"", color:prod.color||"", price:prod.price||"", updatedAt:Date.now() });
    toast_("Stock actualizado: " + prod.name);
  };

  const removeFromStock = async (prodId, currentQty) => {
    if(currentQty<=1) { await deleteDoc(doc(db,"stock",prodId)); }
    else { await setDoc(doc(db,"stock",prodId),{ ...stock[prodId], qty:currentQty-1, updatedAt:Date.now() }); }
  };

  const quickAddFromStock = async (prodId) => {
    const prod = products.find(p=>p.id===prodId);
    if(!prod) return;
    // La pieza ya está impresa: entra como "Listo" (no se vuelve a imprimir) y sale del stock
    await addDoc(collection(db,"jobs"),{ fileName:prod.name, printer:"", material:prod.material||"", color:prod.color||"", weight:Number(prod.weight)||0, duration:Number(prod.duration)||0, remaining:0, price:prod.price||"", unitPrice:prod.price||"", quantity:1, deposit:"", notes:"Desde stock", status:"done", clientName:"", clientPhone:"", deliveryAt:null, createdAt:Date.now(), startedAt:null, endedAt:Date.now(), shippedAt:null, priority:Date.now() });
    await removeFromStock(prodId, stock[prodId]?.qty||1);
    toast_(prod.name + " (de stock) listo para entregar");
  };

  const sellFromStock = async (prodId) => {
    const s = stock[prodId];
    const prod = products.find(p=>p.id===prodId);
    if(!prod||!s||s.qty<=0) return;
    // Register as a completed sold job so it shows in revenue/stats
    await addDoc(collection(db,"jobs"),{
      fileName: prod.name,
      printer: "",   // venta de stock: no se imprimió ahora, no cuenta para ninguna máquina
      material: prod.material||"",
      color: prod.color||"",
      weight: Number(prod.weight)||0,
      duration: Number(prod.duration)||0,
      remaining: 0,
      price: prod.price||"",
      unitPrice: prod.price||"",
      quantity: 1,
      deposit: prod.price||"",
      notes: prod.notes||"",
      status: "shipped",
      clientName: "",
      clientPhone: "",
      deliveryAt: null,
      createdAt: Date.now(),
      startedAt: Date.now(),
      endedAt: Date.now(),
      shippedAt: Date.now(),
      priority: Date.now(),
    });
    await removeFromStock(prodId, s.qty);
    toast_("Vendido: " + prod.name + (prod.price?" · Bs. "+Number(prod.price).toFixed(2):""));
  };

  const quickAddProduct = async (prod) => {
    const pid = printers[0]?.id ?? "";
    await addDoc(collection(db,"jobs"),{
      fileName: prod.name,
      printer: pid,
      material: prod.material||"",
      color: prod.color||"",
      weight: Number(prod.weight)||0,
      duration: Number(prod.duration)||0,
      remaining: Number(prod.duration)||0,
      partes: Math.max(1, Number(prod.partes)||1),
      price: prod.price||"",
      unitPrice: prod.price||"",
      quantity: 1,
      deposit: "",
      notes: prod.notes||"",
      status: "pending",
      clientName: "",
      clientPhone: "",
      deliveryAt: null,
      createdAt: Date.now(),
      startedAt: null,
      endedAt: null,
      shippedAt: null,
      priority: Date.now(),
    });
    toast_(prod.name + " agregado a la cola");
  };


  const ITEM0 = { fileName:"", material:"", color:"", weight:"", duration:"", quantity:"1", unitPrice:"", printer:"", partes:"" };

  const addOrderItem = (prefill={}) => setOrderItems(prev=>[...prev, {...ITEM0,...prefill, id:Date.now()+Math.random()}]);
  const removeOrderItem = (id) => setOrderItems(prev=>prev.filter(x=>x.id!==id));
  const updateOrderItem = (id, field, value) => setOrderItems(prev=>prev.map(x=>x.id===id?{...x,[field]:value}:x));

  const openMultiForm = () => {
    setMultiMode(true); setEditJob(null);
    const b = leerBorr(BORR.pedido);
    if (b && Array.isArray(b.orderItems) && b.orderItems.length) { setOrderItems(b.orderItems); setOrderClient(b.orderClient||{name:'',phone:'',zona:'',deliveryAt:null,deposit:'',notes:''}); setBorradorAviso(b.at); }
    else {
      setOrderItems([{...ITEM0, id:Date.now(), printer:printers[0]?.id??""}]);
      setOrderClient({name:'',phone:'',zona:'',deliveryAt:null,deposit:'',notes:''});
      setBorradorAviso(null);
    }
    setShowForm(true);
  };

  const submitOrder = conGuardado(async () => {
    const validItems = orderItems.filter(x=>x.fileName.trim());
    if(validItems.length===0) return;
    const orderId = 'order_'+Date.now();
    const pid = printers[0]?.id??"";
    const refs = await Promise.all(validItems.map(item =>
      addDoc(collection(db,"jobs"),{
        fileName: item.fileName.trim(),
        printer: item.printer||pid,
        material: item.material||"",
        color: item.color||"",
        weight: Number(item.weight)||0,
        duration: Number(item.duration)||0,
        remaining: (Number(item.duration)||0) * (Number(item.quantity)||1),
        partes: Math.max(1, Number(item.partes)||1),
        price: item.unitPrice?String(Number(item.unitPrice)*(Number(item.quantity)||1)):"",
        unitPrice: item.unitPrice||"",
        quantity: Number(item.quantity)||1,
        deposit: "",
        notes: orderClient.notes||"",
        status: "pending",
        clientName: orderClient.name||"",
        clientPhone: orderClient.phone||"",
        zona: orderClient.zona||"",
        deliveryAt: orderClient.deliveryAt||null,
        createdAt: Date.now(),
        startedAt: null,
        endedAt: null,
        shippedAt: null,
        priority: Date.now(),
        orderId,
        ...(orderClient.consultaId ? { consultaId: orderClient.consultaId } : {}),
      })
    ));
    if (orderClient.consultaId) marcarConsultaConfirmada(db, orderClient.consultaId, jobsDeConsulta(orderClient.consultaId, refs.map(r => r && r.id).filter(Boolean)));
    // Also auto-add to catalog if not exists
    for(const item of validItems) {
      const nameKey = item.fileName.trim().toLowerCase();
      const alreadyExists = products.some(p=>p.name.toLowerCase()===nameKey);
      if(!alreadyExists) {
        await addDoc(collection(db,"products"),{
          name: item.fileName.trim(),
          price: item.unitPrice||"",
          duration: Number(item.duration)||"",
          weight: Number(item.weight)||"",
          material: item.material||"",
          color: item.color||"",
          notes: "",
          category: "",
          createdAt: Date.now(),
        });
      }
    }
    const totalPrice = validItems.reduce((s,x)=>(s+Number(x.unitPrice||0)*(Number(x.quantity)||1)),0);
    toast_("Pedido con "+validItems.length+" productos agregado" + (totalPrice>0?" · Bs."+totalPrice.toFixed(2):""));
    borrarBorr(BORR.pedido); setBorradorAviso(null);
    setShowForm(false);
    setMultiMode(false);
    setOrderItems([]);
  });

  const submitJob = conGuardado(async () => {
    if(!form.fileName.trim()) return;
    const pid = form.printer||(printers[0]?.id??"");
    const data = {...form, printer:form.jobType==="design"?"":pid, duration:Number(form.duration), weight:Number(form.weight), quantity:Number(form.quantity)||1, partes:Math.max(1, Number(form.partes)||1)};
    if(editJob) {
      const deDiseno = editJob.jobType==="design" && data.jobType!=="design";
      await updateDoc(doc(db,"jobs",editJob.id),{...data,
        // Si sigue en marcha o en pausa, se conserva lo que falta; si no, se recalcula para todas las unidades
        ...(["printing","paused"].includes(editJob.status)&&data.status===editJob.status
            ? {remaining:editJob.remaining, runStart:data.status==="printing"?Date.now():null}
            : {remaining:data.status==="done"||data.status==="shipping"||data.status==="shipped"?0:minutosTotales(data), runStart:data.status==="printing"?Date.now():null}),
        // Al cambiar el estado desde el formulario también se registran las fechas
        ...(data.status!==editJob.status&&["done","shipping","shipped"].includes(data.status)&&!editJob.endedAt?{endedAt:Date.now()}:{}),
        ...(data.status==="shipped"&&editJob.status!=="shipped"?{shippedAt:Date.now()}:{}),
        // Un diseño que pasa a impresión empieza de nuevo en la cola; quedan guardados el tiempo y la fecha del diseño
        ...(deDiseno&&["pending","printing","paused"].includes(data.status)?{startedAt:data.status==="pending"?null:Date.now(),endedAt:null,finAuto:null,priority:Date.now(),
            disenoMin:Number(editJob.duration)||0,disenoInicio:editJob.startedAt||null,disenoListoAt:editJob.endedAt||Date.now()}:{})});
      toast_(deDiseno ? "Pasó a la cola de impresión" : "Trabajo actualizado");
    } else {
      // Se puede anotar ya empezado, terminado o entregado: van las fechas de ese estado. Sin shippedAt, un entregado
      // no lo trae ninguna de las escuchas en vivo y no se ve hasta la próxima bajada del historial.
      const t = Date.now(), fin = ["done","shipping","shipped"].includes(data.status), imp = data.status==="printing";
      const nuevo = await addDoc(collection(db,"jobs"),{...data,remaining:fin?0:minutosTotales(data),createdAt:t,startedAt:imp?t:null,...(imp?{runStart:t}:{}),endedAt:fin?t:null,shippedAt:data.status==="shipped"?t:null,priority:t});
      if (data.consultaId) marcarConsultaConfirmada(db, data.consultaId, jobsDeConsulta(data.consultaId, nuevo && nuevo.id ? [nuevo.id] : []));
      // Anotado desde un pedido web (cotización): el pedido pasa a "en producción" y su seguimiento se mueve con este trabajo
      if (data.webPedido) {
        const pw = pedidos.find(x => x.id === data.webPedido);
        if (pw && ["enviado", "pago confirmado"].includes(pw.estado)) { try { await cambiarEstadoPedido(pw.id, "en produccion"); setPedidos(prev => prev.map(x => x.id === pw.id ? { ...x, estado: "en produccion" } : x)); } catch (e) {} }
      }
      // Auto-add to catalog if product doesn't exist yet
      const nameKey = form.fileName.trim().toLowerCase();
      const alreadyExists = products.some(p=>p.name.toLowerCase()===nameKey);
      if(!alreadyExists && form.fileName.trim()) {
        await addDoc(collection(db,"products"),{
          name: form.fileName.trim(),
          price: form.unitPrice||form.price||"",
          duration: Number(form.duration)||"",
          weight: Number(form.weight)||"",
          material: form.material||"",
          color: form.color||"",
          notes: data.consultaId ? "" : form.notes||"",
          category: "",
          createdAt: Date.now(),
        });
      }
      toast_(data.status==="shipped" ? "Guardado como entregado: está en Envíos › Ya entregados" : "Agregado a la cola");
    }
    borrarBorr(editJob ? BORR.edicion : BORR.trabajo); setBorradorAviso(null);
    setForm(J0); setShowForm(false); setEditJob(null);
  });

  const submitP = conGuardado(async () => {
    if(!pForm.name.trim()) return;
    if(editP) { await updateDoc(doc(db,"printers",editP.id),pForm); toast_("Impresora actualizada"); }
    else { await addDoc(collection(db,"printers"),pForm); toast_("Impresora agregada"); }
    setPForm(P0); setShowPForm(false); setEditP(null);
  });

  // Cambio de estado con Deshacer (5 s): se guarda cómo estaba el trabajo y Deshacer lo deja igual
  const CAMPOS_ESTADO = ["status","remaining","runStart","startedAt","endedAt","shippedAt","debe","pagoSaldo","saldoCobradoAt","finAuto","fallas","porPlaca","hechas","pausaManual"];
  const cambiarEstadoJ = (id, cambios, msg) => {
    const antes = jobsDb.find(x=>x.id===id);
    updateDoc(doc(db,"jobs",id), cambios);
    if (!antes) { toast_(msg); return; }
    const previo = {}; CAMPOS_ESTADO.forEach(k => { previo[k] = antes[k] ?? null; });
    toast_(msg, "ok", () => { updateDoc(doc(db,"jobs",id), previo); toast_("Se deshizo el cambio"); });
  };
  // Pedidos de varias unidades: antes de cada impresión pregunta cuántas piezas van en la placa
  const placaCambios = (j, n, t) => ({ porPlaca:n, pausaManual:false, remaining: minPieza(j) > 0 ? Math.round(n * minPieza(j)) : 0, runStart:t });
  const startJ  = (j)  => {
    const t=Date.now();
    if (piezasDe(j) > 1 && j.jobType !== "design") { setPlaca({ j, ok:(n)=>{ const t2=Date.now(); cambiarEstadoJ(j.id, {status:"printing",startedAt:t2,...placaCambios(j,n,t2)}, `Imprimiendo ${n} de ${piezasDe(j)}`); } }); return; }
    cambiarEstadoJ(j.id, {status:"printing",startedAt:t,runStart:t,remaining:minutosTotales(j)}, "Impresión iniciada");
  };
  // Al pausar se congela lo que falta; al reanudar arranca un tramo nuevo
  const pauseJ  = (id) => { const j=jobs.find(x=>x.id===id); cambiarEstadoJ(id, {status:"paused",remaining:j?Number(j.remaining)||0:0,runStart:null,pausaManual:true}, "Trabajo pausado"); };
  const resumeJ = (id) => {
    const j = jobs.find(x=>x.id===id);
    // Terminó una tanda y faltan piezas: la próxima impresión es una placa nueva
    if (j && piezasDe(j) > 1 && j.jobType !== "design" && !j.pausaManual) { setPlaca({ j, ok:(n)=>cambiarEstadoJ(id, {status:"printing",...placaCambios(j,n,Date.now())}, `Imprimiendo ${n} más (${hechasDe(j)} de ${piezasDe(j)} hechas)`) }); return; }
    cambiarEstadoJ(id, {status:"printing",runStart:Date.now(),pausaManual:false}, "Impresión reanudada");
  };
  const completeJ= (id) => {
    const j=jobs.find(x=>x.id===id);
    // Pedido de varias piezas: no se da todo por hecho de una; se pregunta cuántas van (por defecto, lo de esta impresión)
    if (j && piezasDe(j)>1 && j.jobType!=="design") { setCuantas({ j, listo:true }); return; }
    cambiarEstadoJ(id, {status:"done",endedAt:Date.now(),remaining:0,runStart:null,...(j&&piezasDe(j)>1?{hechas:piezasDe(j)}:{})}, j?.jobType==="design" ? "Diseño terminado" : "Listo para entregar");
  };
  // Cuántas piezas van hechas (a mano: sin puente, o para corregir). Todas → listo; menos → queda en pausa con lo que falta.
  const [cuantas, setCuantas] = useState(null);   // { j, listo }
  const guardarHechas = (j, n) => {
    const u = piezasDe(j), h = Math.max(0, Math.min(u, Math.round(Number(n) || 0))), t = Date.now();
    if (h >= u) {
      const yaListo = ["done","shipping","shipped"].includes(j.status);
      cambiarEstadoJ(j.id, yaListo ? { hechas:u } : { status:"done", hechas:u, endedAt:t, remaining:0, runStart:null }, `${u} de ${u} hechas · listo para entregar`);
      return;
    }
    const falta = Math.round((u - h) * minPieza(j));
    const cambios = j.status === "printing"
      ? { hechas:h, ...(Number(j.porPlaca) > u - h ? { porPlaca:u - h } : {}) }
      : { status: j.status === "pending" && h === 0 ? "pending" : "paused", hechas:h, remaining:falta, runStart:null, endedAt:null, pausaManual:false };
    cambiarEstadoJ(j.id, cambios, `${h} de ${u} hechas${j.status === "printing" ? "" : ` · faltan ${u - h}`}`);
  };
  const toShipJ = (id) => cambiarEstadoJ(id, {status:"shipping"}, "Marcado para envío");
  // Entregar: si falta cobrar algo, primero pregunta si lo cobraste (efectivo o QR) o si queda debiendo
  const [cobro, setCobro] = useState(null);   // { job, modo: "entrega" | "deuda" }
  const shippedJ= (id,job) => {
    const j = job || jobs.find(x=>x.id===id);
    if (j && saldoDe(j) > 0) { setCobro({ job:j, modo:"entrega" }); return; }
    cambiarEstadoJ(id, {status:"shipped",shippedAt:Date.now(),debe:false}, "Entregado");
  };
  const cobrarDeuda = (job) => setCobro({ job, modo:"deuda" });
  // ── Fallas: se anota motivo y filamento perdido, y el trabajo vuelve a la cola ──
  const [falla, setFalla] = useState(null);   // { job, motivo, gramos, minutos }
  const abrirFalla = (job) => {
    const hecho = job.status==="done" ? 1 : avanceJob(job)/100;
    // Si la impresora informó cuánto filamento gastó hasta cortarse, eso es lo perdido
    const mq = maqDe(job.printer), gReal = mq && OCUPADA_M.concat("cancelada").includes(mq.estado) ? gramosDeMm(mq.usadoMm, job.material) : null;
    const minReal = mq && mq.tiempoSeg > 0 && OCUPADA_M.concat("cancelada").includes(mq.estado) ? Math.round(mq.tiempoSeg/60) : null;
    setFalla({ job, motivo:"", gramos:String(gReal != null ? Math.round(gReal) : Math.round((Number(job.weight)||0)*unidades(job)*hecho)), minutos: minReal ?? Math.round(minutosTotales(job)*hecho), real: gReal != null });
  };
  const registrarFalla = async () => {
    if (!falla || !falla.motivo) return;
    const { job, motivo, minutos } = falla, gramos = Math.max(0, Number(falla.gramos)||0);
    const kg = matCosts[job.material]||0, porHora = (Number(operacion.luzHora)||0)+(Number(operacion.desgasteHora)||0);
    const costo = Math.round((gramos/1000*kg + minutos/60*porHora)*100)/100;
    setFalla(null);
    await addDoc(collection(db,"fallas"), { jobId:job.id, fileName:job.fileName||"", clientName:job.clientName||"", printer:job.printer||"", material:job.material||"", motivo, gramos, minutos, costo, at:Date.now() });
    cambiarEstadoJ(job.id, {status:"pending",remaining:minutosTotales(job),runStart:null,startedAt:null,endedAt:null,finAuto:null,fallas:(Number(job.fallas)||0)+1}, `Falla anotada (${fmtMoney(costo)}) · volvió a la cola`);
  };
  const resolverCobro = (metodo) => {   // metodo: "efectivo" | "qr" | null (queda debiendo)
    if (!cobro) return;
    const { job, modo } = cobro, t = Date.now(), monto = fmtMoney(saldoDe(job));
    setCobro(null);
    if (modo === "deuda") {
      if (!metodo) return;
      cambiarEstadoJ(job.id, {debe:false,pagoSaldo:metodo,saldoCobradoAt:t}, `Cobrado ${monto} (${metodo==="qr"?"QR":"efectivo"})`);
      return;
    }
    cambiarEstadoJ(job.id, metodo
      ? {status:"shipped",shippedAt:t,debe:false,pagoSaldo:metodo,saldoCobradoAt:t}
      : {status:"shipped",shippedAt:t,debe:true,pagoSaldo:null,saldoCobradoAt:null},
      metodo ? `Entregado · cobraste ${monto}` : `Entregado · queda debiendo ${monto}`);
  };
  // jobsDb guarda los datos tal cual (sin el tiempo restante recalculado)
  const deleteJ = (id) => { borrarConDeshacer("jobs", id, jobsDb.find(x=>x.id===id), "Trabajo eliminado"); setConfirmDel(null); };
  const deleteP = (id) => borrarConDeshacer("printers", id, printers.find(x=>x.id===id), "Impresora eliminada");
  const duplicateJ = async (job) => {
    const {id,...rest} = job;
    await addDoc(collection(db,"jobs"),{...rest,fileName:job.fileName+" (copia)",createdAt:Date.now(),startedAt:null,endedAt:null,shippedAt:null,status:"pending",remaining:minutosTotales(job),runStart:null,webPedido:null,webItem:null,priority:Date.now()});
    toast_("Trabajo duplicado");
  };
  const datosForm = (job) => ({ fileName:job.fileName, printer:job.printer, material:job.material||"", jobType:job.jobType||"print", weight:job.weight||"", duration:job.duration||"", notes:job.notes||"", status:job.status, color:job.color||"", clientName:job.clientName||"", clientPhone:job.clientPhone||"", zona:job.zona||"", price:job.price||"", quantity:job.quantity||"1", partes:job.partes||"", unitPrice:job.unitPrice||"", deliveryAt:job.deliveryAt||null, deposit:job.deposit||"" });
  // Diseño terminado → impresión: es el mismo pedido (cliente, precio, adelanto), solo faltan los datos de la impresión
  const pasarAImpresion = (job) => {
    const f = { ...datosForm(job), jobType:"print", status:"pending", printer:job.printer||(printers[0]?.id??""), duration:"", weight:"" };
    setKioskMode(false); setKioskSel(null); setMultiMode(false); setBorradorAviso(null);
    setToast(null);   // que el aviso no tape el botón de guardar
    formOriginal.current = JSON.stringify(f); setEditJob(job); setForm(f); setShowForm(true);
  };
  // ── Cancelar un pedido: queda en Cola › Cancelados. price y deposit pasan a ser lo que te quedaste (0 si devolviste el
  // adelanto), así lo cobrado y la utilidad dan bien en todos lados; lo original queda en precioAntes / adelantoAntes. ──
  const [cancelar, setCancelar] = useState(null);   // { ids, elegidos, pedido }
  const abrirCancelar = (job) => {
    const ids = job.orderId ? jobs.filter(j => j.orderId === job.orderId && j.status !== "shipped").map(j => j.id) : [job.id];
    setConfirmDel(null); setCancelar({ ids, elegidos: ids, uno: job.id });
  };
  const abrirCancelarWeb = (p) => { const ids = jobs.filter(j => j.webPedido === p.id && j.status !== "shipped").map(j => j.id); setCancelar({ ids, elegidos: ids }); };
  const adelantoDe = (j) => Math.min(Number(j.deposit) || 0, Number(j.price) || Infinity);
  // Pedidos web que se quedan sin ningún trabajo si se cancelan estos
  const webDeCancelar = (ids) => [...new Set(jobs.filter(j => ids.includes(j.id) && j.webPedido).map(j => j.webPedido))]
    .filter(w => !jobs.some(j => j.webPedido === w && !ids.includes(j.id))).map(w => pedidos.find(p => p.id === w)).filter(p => p && !["cancelado", "entregado"].includes(p.estado));
  // Lo pagado con vale no es plata para devolver: el saldo vuelve solo al vale
  const valeDeCancelar = (ids) => webDeCancelar(ids).reduce((t, p) => t + (Number(p.vale_monto) || 0), 0);
  const resolverCancelar = async (devuelto) => {
    if (!cancelar) return;
    const ids = cancelar.elegidos, lista = ids.map(id => jobsDb.find(j => j.id === id)).filter(Boolean), webs = webDeCancelar(ids), t = Date.now();
    let vale = valeDeCancelar(ids);
    setCancelar(null);
    try {
      const previos = [];
      await Promise.all(lista.map(j => {
        const adel = adelantoDe(j), conVale = Math.min(adel, vale); vale -= conVale;
        const queda = devuelto ? 0 : Math.round((adel - conVale) * 100) / 100;
        previos.push([j.id, { status:j.status, price:j.price ?? "", deposit:j.deposit ?? "", remaining:j.remaining ?? 0, runStart:j.runStart ?? null, canceladoAt:null, canceladoDesde:null, precioAntes:null, adelantoAntes:null, adelantoDevuelto:null }]);
        return updateDoc(doc(db,"jobs",j.id), { status:"cancelled", canceladoAt:t, canceladoDesde:j.status, precioAntes:j.price ?? "", adelantoAntes:j.deposit ?? "", adelantoDevuelto: adel > 0 ? !!devuelto : null,
          price:queda, deposit:queda, remaining:0, runStart:null });
      }));
      const progs = programadas.filter(x => x.estado === "pendiente" && ids.includes(x.jobId));
      progs.forEach(x => updateDoc(doc(db,"programadas",x.id), { estado:"cancelada", canceladaAt:t }));
      for (const p of webs) await ponerEstadoWeb(p, "cancelado");
      toast_(`${lista.length > 1 ? `${lista.length} trabajos cancelados` : "Pedido cancelado"}${progs.length ? " · también su impresión programada" : ""}`, "ok", async () => {
        await Promise.all(previos.map(([id, d]) => updateDoc(doc(db,"jobs",id), d)));
        for (const p of webs) { try { await ponerEstadoWeb({ ...p, estado:"cancelado" }, p.estado); } catch (e) {} }
        toast_("Se deshizo la cancelación");
      });
    } catch (e) { toast_("No se pudo cancelar: " + (e.message || e), "err"); }
  };
  const datosRecuperado = (j) => {
    const est = ["done","shipping"].includes(j.canceladoDesde) ? j.canceladoDesde : "pending";
    return { status:est, price:j.precioAntes ?? j.price ?? "", deposit:j.adelantoAntes ?? j.deposit ?? "", remaining: est === "pending" ? minutosTotales(j) : 0, runStart:null, ...(est === "pending" ? { startedAt:null, endedAt:null, priority:Date.now() } : {}),
      canceladoAt:null, canceladoDesde:null, precioAntes:null, adelantoAntes:null, adelantoDevuelto:null };
  };
  const recuperarCancelado = async (j) => {
    await updateDoc(doc(db,"jobs",j.id), datosRecuperado(j));
    const p = j.webPedido && pedidos.find(x => x.id === j.webPedido);
    if (p && p.estado === "cancelado") { try { await ponerEstadoWeb(p, "en produccion"); } catch (e) {} }
    toast_(`"${String(j.fileName).slice(0, 40)}" volvió a la cola`);
  };
  const openEJ = (job) => {
    setEditJob(job); setMultiMode(false);
    const original = datosForm(job);
    formOriginal.current = JSON.stringify(original);
    // Borrador de edición: solo si es de este trabajo y el trabajo no cambió de estado mientras tanto
    const b = leerBorr(BORR.edicion);
    if (b && b.jobId===job.id && b.status===job.status && b.form) { setForm(b.form); setBorradorAviso(b.at); setShowForm(true); return; }
    setBorradorAviso(null);
    setForm(original);
    setShowForm(true);
  };
  const openEP = (p) => { setEditP(p); setPForm({name:p.name,type:p.type,brand:p.brand,connected:p.connected,img:p.img||"",imgBg:p.imgBg||"#1e1e1e"}); setShowPForm(true); };

  // ─── DERIVED ──────────────────────────────────────────────────────────────
  const printing = jobs.filter(j=>j.status==="printing");
  const pending  = jobs.filter(j=>j.status==="pending").sort((a,b)=>(a.priority??a.createdAt??0)-(b.priority??b.createdAt??0));
  const paused   = jobs.filter(j=>j.status==="paused");
  const done     = jobs.filter(j=>j.status==="done");
  const shipping = jobs.filter(j=>j.status==="shipping");
  const shipped  = jobs.filter(j=>j.status==="shipped");
  // Para Inicio: lo de impresión (los diseños tienen su propio filtro)
  const enMarcha = [...printing, ...paused].filter(j=>j.jobType!=="design");
  const soloImprimiendo = printing.filter(j=>j.jobType!=="design"), soloPausados = paused.filter(j=>j.jobType!=="design");
  useEffect(() => { if (!privado) return; return filtroPrivado(); }, [privado, jobs.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const enCola   = pending.filter(j=>j.jobType!=="design");
  // Abre la Cola mostrando exactamente lo que cuenta la tarjeta tocada (sin filtros viejos de impresora o búsqueda)
  const abrirCola = (filtro) => { setFStatus(filtro); setFPrinter("all"); setQueueSearch(""); setQueueViewMode("detail"); setQueueSort(filtro==="hoy"||filtro==="atrasados"?"delivery":"priority"); setSortMode(false); setView("queue"); };
  const finished = jobs.filter(j=>["done","shipping","shipped"].includes(j.status));
  const revenue  = jobs.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
  const filtered = jobs.filter(j=>(fPrinter==="all"||j.printer===fPrinter)&&(fStatus==="all"||(fStatus==="design"?j.jobType==="design":j.status===fStatus))).sort((a,b)=>a.status==="pending"&&b.status==="pending"?(a.priority??a.createdAt??0)-(b.priority??b.createdAt??0):0);
  const pActive  = (pid) => jobs.find(j=>j.printer===pid&&j.status==="printing");
  const pPend    = (pid) => jobs.filter(j=>j.printer===pid&&j.status==="pending").length;
  // ── Cobrado: la plata que entró de verdad ──
  // El adelanto se cuenta el día que se tomó el pedido; el saldo (precio − adelanto), el día que se entregó.
  // De un pedido cancelado solo queda (como adelanto) lo que no se devolvió.
  const cobradoEntre = (desde, hasta = Infinity) => [...jobs, ...cancelados].reduce((s,j) => {
    const precio = Number(j.price)||0, adel = Math.min(Number(j.deposit)||0, precio || Infinity);
    const tPedido = j.createdAt||0, tSaldo = j.saldoCobradoAt||j.shippedAt||j.endedAt||j.createdAt||0;
    if (adel>0 && tPedido>=desde && tPedido<hasta) s += adel;
    // El saldo cuenta el día que lo cobraste (al entregar, o después si quedó debiendo)
    if (j.status==="shipped" && !j.debe && precio>adel && tSaldo>=desde && tSaldo<hasta) s += precio-adel;
    return s;
  }, 0);
  const cobradoHoy = cobradoEntre(startOfDay()), cobradoMes = cobradoEntre(startOfMonth());

  const getPeriodStart = (period) => {
    const now=new Date();
    if(period==="day") return startOfDay(now);
    if(period==="week") { const d=new Date(now); d.setDate(d.getDate()-((d.getDay()+6)%7)); d.setHours(0,0,0,0); return d.getTime(); }  // desde el lunes
    if(period==="month") return startOfMonth(now);
    if(period==="year") return new Date(now.getFullYear(),0,1).getTime();
    return 0;
  };
  const periodStart = getPeriodStart(statPeriod);
  const periodJobs = jobs.filter(j=>j.price&&(j.createdAt||0)>=periodStart);
  const periodRev  = periodJobs.reduce((s,j)=>s+Number(j.price),0);
  const periodByPrinter = printers.map(p=>({name:p.name,total:periodJobs.filter(j=>j.printer===p.id).length,rev:periodJobs.filter(j=>j.printer===p.id&&j.price).reduce((s,j)=>s+Number(j.price),0)})).filter(p=>p.total>0).sort((a,b)=>b.rev-a.rev);
  const periodByMaterial = {};
  periodJobs.forEach(j=>{ if(j.material) periodByMaterial[j.material]=(periodByMaterial[j.material]||0)+1; });
  const topMaterials = Object.entries(periodByMaterial).sort((a,b)=>b[1]-a[1]).slice(0,5);
  const periodLabels = {day:"Hoy",week:"Esta semana",month:"Este mes",year:"Este año"};

  // Clientes: el mismo teléfono es la misma persona aunque el nombre esté escrito distinto;
  // sin teléfono, se compara el nombre sin tildes, mayúsculas ni espacios de más ("Juan Pérez" = "juan  perez")
  const normNombre = (n) => (n||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/\s+/g," ").trim();
  // Zona del pedido: la anotada, o la que se saca del pedido web ("Envío a Montero", "Delivery … zona Equipetrol")
  const zonaDeJob = (j) => { if (j.zona) return j.zona; if (j.webPedido) { const p = pedidos.find(x => x.id === j.webPedido); return p ? zonaDeTexto(p.recepcion) : null; } return null; };
  const normTel = (t) => { const d=(t||"").replace(/\D/g,""); return d.length>=7 ? d.slice(-8) : ""; };
  const telDeNombre = {};
  jobs.forEach(j=>{ const t=normTel(j.clientPhone), n=normNombre(j.clientName); if(t&&n&&!telDeNombre[n]) telDeNombre[n]=t; });
  const clientMap = {};
  [...jobs].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).forEach(j=>{
    const n=normNombre(j.clientName); if(!n) return;
    const t=normTel(j.clientPhone)||telDeNombre[n]||"";
    const k=t?"tel:"+t:"nom:"+n;
    if(!clientMap[k]) clientMap[k]={key:k,name:j.clientName.trim(),phone:j.clientPhone||"",jobs:[]};   // nombre y teléfono del pedido más reciente
    clientMap[k].jobs.push(j);
    if(!clientMap[k].phone&&j.clientPhone) clientMap[k].phone=j.clientPhone;
    if(!clientMap[k].zona&&zonaDeJob(j)) clientMap[k].zona=zonaDeJob(j);
  });
  const clients = Object.values(clientMap).map(c=>({...c,totalJobs:c.jobs.length,totalRevenue:c.jobs.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0),completed:c.jobs.filter(j=>j.status==="shipped").length,active:c.jobs.filter(j=>["pending","printing","paused"].includes(j.status)).length,lastJob:Math.max(...c.jobs.map(j=>j.createdAt||0))})).sort((a,b)=>b.lastJob-a.lastJob);

  // ── Tarjeta de sellos: desde el 1/12/2026 12:00, cada pedido pagado (aunque sea el adelanto) de Bs 30 o más suma un sello; el 8º tiene 10% de descuento ──
  const SELLOS = { total: 8, minimo: 30, pct: 10, desde: 1796140800000 };
  const pedidosDe = (lista) => { const m = {}; lista.forEach(j => { const k = j.orderId || j.id; (m[k] = m[k] || []).push(j); }); return Object.values(m); };
  // Pagado: dio un adelanto, o se entregó sin quedar debiendo. Los pedidos anteriores al inicio de la tarjeta no cuentan.
  const pagado = (ped) => ped.some(j => Number(j.deposit) > 0) || ped.every(j => j.status === "shipped" && !j.debe);
  const desdeInicio = (ped) => Math.min(...ped.map(j => Number(j.createdAt) || 0)) >= SELLOS.desde;
  // Pedidos de antes del inicio que se le pueden regalar como sellos a un cliente (botón en su ficha)
  const anterioresDe = (c) => pedidosDe(c.jobs.filter(j => j.jobType !== "design" || Number(j.price) > 0)).filter(ped => !desdeInicio(ped) && pagado(ped) && totalPed(ped) >= SELLOS.minimo);
  const contarAnteriores = async (c, si) => {
    const peds = anterioresDe(c); if (!peds.length) return;
    await Promise.all(peds.flat().map(j => updateDoc(doc(db,"jobs",j.id), { selloAnterior: si ? true : null })));
    toast_(si ? `${peds.length} pedido${peds.length>1?"s":""} anterior${peds.length>1?"es":""} sumado${peds.length>1?"s":""} a la tarjeta` : "Pedidos anteriores quitados de la tarjeta");
  };
  const totalPed = (ped) => ped.reduce((t, j) => t + (Number(j.price) || 0) + (Number(j.descSellos) || 0), 0);   // el descuento no le quita el sello
  // Sellos de un cliente sin contar el pedido "excluir" (el que está en curso)
  const sellosDeCliente = (clave, excluir) => {
    const c = clave && clientMap[clave]; if (!c) return 0;
    return pedidosDe(c.jobs.filter(j => j.jobType !== "design" || Number(j.price) > 0)).filter(ped => (ped[0].orderId || ped[0].id) !== excluir && (desdeInicio(ped) || ped.some(j => j.selloAnterior)) && pagado(ped) && totalPed(ped) >= SELLOS.minimo).length;
  };
  const sellosDeJob = (j) => {
    const k = j.orderId || j.id, n = sellosDeCliente(claveCliente(j), k), grupo = j.orderId ? jobs.filter(x => x.orderId === j.orderId) : [j];
    const aplicado = grupo.some(x => Number(x.descSellos) > 0);
    return { n, enTarjeta: n % SELLOS.total, premio: n % SELLOS.total === SELLOS.total - 1, aplicado, grupo };
  };
  const aplicarSellos = async (j) => {
    const s = sellosDeJob(j); if (!s.premio || s.aplicado) return;
    // 10% del total del pedido (todos sus productos), redondeado; se descuenta del producto más caro
    const totalGrupo = s.grupo.reduce((t, x) => t + (Number(x.price) || 0), 0);
    const desc = Math.round(totalGrupo * SELLOS.pct / 100 * 100) / 100; if (!(desc > 0)) return;
    const primero = s.grupo.reduce((a, x) => (Number(x.price) || 0) > (Number(a.price) || 0) ? x : a, s.grupo[0]);
    const aplicar = Math.min(desc, Number(primero.price) || 0);
    await updateDoc(doc(db,"jobs",primero.id), { descSellos: aplicar, price: String(Math.round(((Number(primero.price) || 0) - aplicar) * 100) / 100) });
    toast_(`Tarjeta completa: ${SELLOS.pct}% de descuento (Bs ${aplicar}) aplicado`);
  };
  const quitarSellos = async (j) => {
    const x = sellosDeJob(j).grupo.find(y => Number(y.descSellos) > 0); if (!x) return;
    await updateDoc(doc(db,"jobs",x.id), { descSellos: null, price: String((Number(x.price) || 0) + Number(x.descSellos)) });
    toast_("Descuento de la tarjeta quitado");
  };
  const PuntosSellos = ({ n, chico }) => (
    <span aria-label={`${n % SELLOS.total} de ${SELLOS.total} sellos`} style={{ display:"inline-flex", gap: chico ? 3 : 4, verticalAlign:"middle" }}>
      {Array.from({ length: SELLOS.total }, (_, i) => <span key={i} style={{ width: chico ? 8 : 12, height: chico ? 8 : 12, borderRadius:"50%", background: i < n % SELLOS.total ? C.orange : "transparent", border:`1.5px solid ${i === SELLOS.total - 1 ? C.red : C.orange}88` }} />)}
    </span>
  );
  useEffect(() => {
    if (DEMO || !fbUser || !alDia) return;
    jobsDb.forEach(j => {
      if (["shipped", "cancelled"].includes(j.status) || !j.clientName) return;
      const n = sellosDeCliente(claveCliente(j), j.orderId || j.id);
      if (j.sellosPrevios !== n) updateDoc(doc(db,"jobs",j.id), { sellosPrevios: n }).catch(() => {});
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobsDb, alDia, fbUser]);
  const claveCliente = (j) => { const n=normNombre(j?.clientName); if(!n) return null; const t=normTel(j.clientPhone)||telDeNombre[n]||""; return t?"tel:"+t:"nom:"+n; };
  const abrirCliente = (j) => { const k=claveCliente(j); if(!k) return; setSelectedClient(k); setShowBuscar(false); setShowMas(false); setKioskMode(false); setView("clients"); };
  // ── Link de seguimiento para el cliente: abre la página de world3d.com.bo, que consulta al Manager ──
  // Pedido de la web: su link de siempre (?c=). Pedido cargado acá: un código propio (?m=) en todos los trabajos del pedido.
  const linkSeguimientoDe = async (job) => {
    const SITIO = "https://world3d.com.bo";
    if (job.webPedido) { const p = pedidos.find(x => x.id === job.webPedido); if (p?.rastreo) return `${SITIO}/seguimiento?c=${p.rastreo}`; }
    const grupo = job.orderId ? jobs.filter(x => x.orderId === job.orderId) : [job];
    let cod = grupo.map(x => x.seguimiento).find(Boolean);
    if (!cod) { const a = new Uint8Array(12); crypto.getRandomValues(a); cod = Array.from(a, b => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join(""); }
    await Promise.all(grupo.filter(x => x.seguimiento !== cod).map(x => updateDoc(doc(db,"jobs",x.id), { seguimiento: cod })));
    return `${SITIO}/seguimiento?m=${cod}`;
  };
  const enviarSeguimiento = async (job) => {
    // En el iPad/celu, abrir WhatsApp después de esperar a la base se bloquea: se abre la ventana primero
    const ventana = job.clientPhone ? window.open("about:blank", "_blank") : null;
    try {
      const link = await linkSeguimientoDe(job);
      const nom = String(job.clientName || "").trim().split(/\s+/)[0] || "";
      const msg = `Hola${nom ? " " + nom : ""}, te escribimos de WORLD3D. Puedes ver el avance de tu pedido acá:\n${link}`;
      if (ventana) ventana.location.href = `https://wa.me/${job.clientPhone.replace(/\D/g,"")}?text=${encodeURIComponent(msg)}`;
      else copiar(link, "Link de seguimiento copiado");
    } catch (e) { if (ventana) ventana.close(); toast_("No pude crear el link: " + (e.message || e), "err"); }
  };
  // Recordatorio por WhatsApp a quien no recogió su pedido (queda anotado cuándo se le recordó)
  const recordarRecojo = (job) => {
    if (!job.clientPhone) return;
    const fecha = new Date(Number(job.endedAt)).toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"long"});
    const saldo = porCobrarDe(job);
    const msg = `Hola ${job.clientName||""}! Te escribimos de WORLD3D 👋 Tu pedido *${job.fileName}* está listo desde el ${fecha}. ¿Cuándo podrías pasar a recogerlo?${saldo>0?` Queda un saldo de Bs ${saldo.toFixed(2)}.`:""}`;
    window.open(`https://wa.me/${job.clientPhone.replace(/\D/g,"")}?text=${encodeURIComponent(msg)}`,"_blank","noopener,noreferrer");
    updateDoc(doc(db,"jobs",job.id),{recordadoAt:Date.now()});
  };
  // ── Nota de entrega: imagen con el logo para mandar por WhatsApp (en iPad/celu se comparte directo) ──
  const notaEntrega = async (job) => {
    try {
      const grupo = job.orderId ? jobs.filter(x=>x.orderId===job.orderId) : job.webPedido ? jobs.filter(x=>x.webPedido===job.webPedido) : [job];
      const total = grupo.reduce((t,j)=>t+(Number(j.price)||0),0), adel = grupo.reduce((t,j)=>t+Math.min(Number(j.deposit)||0, Number(j.price)||0),0);
      const debe = grupo.reduce((t,j)=>t+porCobrarDe(j),0), cobradoAhora = total-adel-debe;
      const fecha = new Date(Math.max(...grupo.map(j=>Number(j.shippedAt)||Number(j.endedAt)||Date.now())));
      const numero = job.webPedido ? `Pedido web #${String(job.webPedido).padStart(5,"0")}` : `N.º ${String(job.id).slice(-6).toUpperCase()}`;
      try { await document.fonts.ready; } catch (e) {}
      const W = 1080, filaH = 92, H = 448 + grupo.length*filaH + 80 + 60 + (adel>0?52:0) + (cobradoAhora>0.004?52:0) + 16 + 92 + 150;
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const x = cv.getContext("2d");
      const F = (peso, tam, fam="Outfit") => `${peso} ${tam}px '${fam}', system-ui, sans-serif`;
      x.fillStyle = "#191513"; x.fillRect(0,0,W,H);
      x.fillStyle = "#F1841B"; x.fillRect(0,0,W,14);
      const logo = await new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = ISOTIPO; });
      if (logo) x.drawImage(logo, 70, 70, 86, 108);
      x.fillStyle = "#FFF7F3"; x.font = F(900, 58, "Rubik"); x.fillText("WORLD", 180, 140);
      const wW = x.measureText("WORLD").width; x.fillStyle = "#F1841B"; x.fillText("3D", 180+wW, 140);
      x.fillStyle = "#D9CCC4"; x.font = F(600, 26); x.fillText("Impresión y diseño 3D · Santa Cruz", 182, 176);
      x.textAlign = "right"; x.fillStyle = "#FFF7F3"; x.font = F(900, 34); x.fillText("NOTA DE ENTREGA", W-70, 118);
      x.fillStyle = "#D9CCC4"; x.font = F(600, 26); x.fillText(numero, W-70, 156);
      x.fillText(fecha.toLocaleDateString("es-ES",{day:"numeric",month:"long",year:"numeric"}), W-70, 190); x.textAlign = "left";
      let y = 260;
      x.fillStyle = "#2A2421"; x.fillRect(70, y, W-140, 110);
      x.fillStyle = "#A8998F"; x.font = F(700, 22); x.fillText("CLIENTE", 100, y+42);
      x.fillStyle = "#FFF7F3"; x.font = F(800, 34); x.fillText(job.clientName||"—", 100, y+86);
      if (job.clientPhone) { x.textAlign = "right"; x.fillStyle = "#D9CCC4"; x.font = F(600, 28); x.fillText(job.clientPhone, W-100, y+86); x.textAlign = "left"; }
      y += 170;
      x.fillStyle = "#A8998F"; x.font = F(700, 22); x.fillText("PRODUCTO", 70, y); x.textAlign = "right"; x.fillText("CANT.", W-300, y); x.fillText("IMPORTE", W-70, y); x.textAlign = "left";
      y += 18; x.fillStyle = "#3A322E"; x.fillRect(70, y, W-140, 2);
      const corta = (t, max) => { let r = t; while (x.measureText(r).width > max && r.length > 3) r = r.slice(0,-2); return r===t ? t : r+"…"; };
      grupo.forEach(j => {
        y += filaH;
        x.fillStyle = "#FFF7F3"; x.font = F(700, 32); x.fillText(corta(j.fileName||"", W-520), 70, y-30);
        const det = [j.material, j.color].filter(Boolean).join(" · ");
        if (det) { x.fillStyle = "#A8998F"; x.font = F(500, 22); x.fillText(det, 70, y-2); }
        x.textAlign = "right"; x.fillStyle = "#D9CCC4"; x.font = F(700, 30); x.fillText(String(unidades(j)), W-300, y-30);
        x.fillStyle = "#FFF7F3"; x.fillText(`Bs ${(Number(j.price)||0).toFixed(2)}`, W-70, y-30); x.textAlign = "left";
        x.fillStyle = "#2A2421"; x.fillRect(70, y+10, W-140, 1);
      });
      y += 80;
      const linea = (l, v, color="#D9CCC4", tam=30, peso=700) => { x.font = F(peso, tam); x.fillStyle = "#A8998F"; x.fillText(l, W-520, y); x.textAlign = "right"; x.fillStyle = color; x.fillText(v, W-70, y); x.textAlign = "left"; y += tam+22; };
      linea("Total", `Bs ${total.toFixed(2)}`, "#FFF7F3", 38, 900);
      if (adel > 0) linea("Adelanto", `Bs ${adel.toFixed(2)}`);
      if (cobradoAhora > 0.004) linea("Pagado al entregar", `Bs ${cobradoAhora.toFixed(2)}`);
      y += 16;
      const pagado = debe < 0.005;
      x.fillStyle = pagado ? "#F1841B" : "#3A1510"; x.fillRect(70, y, W-140, 92);
      x.textAlign = "center"; x.font = F(900, 40); x.fillStyle = pagado ? "#191513" : "#FF8A6B";
      x.fillText(pagado ? "PAGADO ✓" : `SALDO PENDIENTE: Bs ${debe.toFixed(2)}`, W/2, y+60); x.textAlign = "left";
      x.textAlign = "center"; x.fillStyle = "#D9CCC4"; x.font = F(600, 28); x.fillText("¡Gracias por confiar en WORLD3D!", W/2, H-70); x.textAlign = "left";
      const blob = await new Promise(r => cv.toBlob(r, "image/png"));
      const nombreArchivo = `nota-world3d-${(job.clientName||"cliente").replace(/\s+/g,"-").toLowerCase()}.png`;
      const archivo = new File([blob], nombreArchivo, { type:"image/png" });
      const texto = `Hola ${job.clientName||""}! Te enviamos la nota de entrega de tu pedido. ¡Gracias por tu compra! — WORLD3D`;
      if (navigator.canShare && navigator.canShare({ files:[archivo] })) {
        try { await navigator.share({ files:[archivo], text:texto }); return; } catch (e) { if (e && e.name === "AbortError") return; }
      }
      const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = nombreArchivo; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast_(job.clientPhone ? "Nota descargada · adjuntala en el chat que se abrió" : "Nota descargada");
      if (job.clientPhone) window.open(`https://wa.me/${job.clientPhone.replace(/\D/g,"")}?text=${encodeURIComponent(texto)}`,"_blank","noopener,noreferrer");
    } catch (e) { toast_("No se pudo armar la nota: " + (e.message||e), "err"); }
  };
  const listosSinRecoger = jobs.filter(sinRecoger).sort((a,b)=>(a.endedAt||0)-(b.endedAt||0));
  const deudores = jobs.filter(j=>j.status==="shipped"&&j.debe&&saldoDe(j)>0).sort((a,b)=>(a.shippedAt||0)-(b.shippedAt||0));

  // ── Costo real de un trabajo: filamento + horas de máquina (luz + desgaste). Los diseños no gastan máquina. ──
  const porHoraMaq = (Number(operacion.luzHora)||0) + (Number(operacion.desgasteHora)||0);
  const costoDe = (j) => {
    if (j.jobType==="design") return { mat:0, maq:0, luz:0, desgaste:0, total:0, sinMat:false, sinPeso:false, sinDatos:true };
    // Si la impresora informó lo que gastó de verdad, se usa eso (gramos y minutos reales del trabajo entero)
    const g = Number(j.gramosReales) > 0 ? Number(j.gramosReales) : (Number(j.weight)||0)*unidades(j), kg = matCosts[j.material]||0;
    const horas = (Number(j.minReales) > 0 && ["done","shipping","shipped"].includes(j.status) ? Number(j.minReales) : minutosTotales(j))/60;
    const luz = horas*(Number(operacion.luzHora)||0), desgaste = horas*(Number(operacion.desgasteHora)||0);
    const mat = kg>0 ? g/1000*kg : 0, maq = luz+desgaste;
    return { mat, maq, luz, desgaste, horas, total:mat+maq, sinMat:g>0&&!kg, sinPeso:!g&&horas>0, sinDatos:!g&&!horas, real: Number(j.gramosReales) > 0 || Number(j.minReales) > 0 };
  };
  // Promedio real por unidad de cada producto: trabajos que la impresora cerró de una sola vez (sin tandas)
  const realesPorProducto = useMemo(() => {
    const m = {};
    jobsDb.forEach(j => {
      if (!j.finImpresora || Number(j.tandas) > 0 || !(Number(j.minReales) > 0) || !["done","shipping","shipped"].includes(j.status)) return;
      const k = normNombre(j.fileName); (m[k] = m[k] || []).push(j);
    });
    const out = {};
    Object.entries(m).forEach(([k, l]) => {
      const ult = l.sort((a,b)=>Number(b.endedAt||0)-Number(a.endedAt||0)).slice(0, 10);
      const min = ult.reduce((t,j)=>t+Number(j.minReales)/unidades(j),0)/ult.length;
      const conG = ult.filter(j=>Number(j.gramosReales)>0);
      out[k] = { veces: l.length, min: Math.round(min), g: conG.length ? Math.round(conG.reduce((t,j)=>t+Number(j.gramosReales)/unidades(j),0)/conG.length*10)/10 : null };
    });
    return out;
  }, [jobsDb]);
  const realDeProducto = (prod) => realesPorProducto[normNombre(prod?.name)] || null;
  // Si el trabajo ya se hizo antes (mismo nombre) y faltan datos, los toma de la última vez: duración (la real si la
  // impresora la midió), peso, material, color, máquina y precio. Solo completa lo vacío; se puede cambiar antes de guardar.
  const completarDeHistorial = () => {
    const f = form, k = normNombre(f.fileName || "");
    if (!k || f.jobType === "design" || (Number(f.duration) > 0 && Number(f.unitPrice) > 0)) return;
    const prev = jobsDb.filter(j => j.id !== editJob?.id && normNombre(j.fileName) === k && (Number(j.duration) > 0 || Number(j.unitPrice) > 0))
      .sort((a,b) => Number(b.createdAt||0) - Number(a.createdAt||0))[0];
    if (!prev) return;
    const r = realesPorProducto[k], cambios = {};
    if (!(Number(f.duration) > 0) && (r?.min || Number(prev.duration) > 0)) cambios.duration = String(r?.min || prev.duration);
    if (!(Number(f.weight) > 0) && (r?.g || Number(prev.weight) > 0)) cambios.weight = String(r?.g ? Math.round(r.g) : prev.weight);
    if (!f.material && prev.material) cambios.material = prev.material;
    if (!f.color && prev.color) cambios.color = prev.color;
    if (!f.printer && prev.printer && printers.some(p => p.id === prev.printer)) cambios.printer = prev.printer;
    if (!(Number(f.unitPrice) > 0) && Number(prev.unitPrice || prev.price) > 0) {
      const u = Number(prev.unitPrice) || Number(prev.price) / unidades(prev), q = Number(f.quantity) || 1;
      cambios.unitPrice = String(u); cambios.price = String(Math.round(u * q * 100) / 100);
    }
    if (Number(prev.partes) > 1 && !f.partes) cambios.partes = String(prev.partes);
    if (!Object.keys(cambios).length) return;
    setForm(x => ({ ...x, ...cambios }));
    toast_(`Completado con la última vez (${new Date(Number(prev.createdAt||Date.now())).toLocaleDateString("es-ES",{ day:"numeric", month:"short" })}${r?.min ? ", tiempo real medido" : ""}). Revisalo antes de guardar.`);
  };
  const usarReales = (prod, r) => {
    const cambios = { duration: String(r.min), ...(r.g ? { weight: String(Math.round(r.g)) } : {}) };
    updateDoc(doc(db,"products",prod.id), cambios);
    toast_(`${prod.name}: ahora ${fmtTime(r.min)}${r.g?` y ${Math.round(r.g)} g`:""} por unidad`);
  };
  const precioSugerido = (j) => { const m = Math.min(90, Number(operacion.margenMin)||30)/100; return costoDe(j).total/(1-m); };

  // ── Horas impresas por máquina ──
  // Desde que el puente la lee (segPuenteDesde), cuentan las horas reales que informó la impresora (todas sus impresiones,
  // también las de prueba y las canceladas) más lo que va de la actual. Antes de eso, lo estimado por los trabajos y fallas.
  const horasDe = (pid) => {
    const p = printers.find(x => x.id === pid) || {}, desde = Number(p.segPuenteDesde) || Infinity;
    let min = 0;
    jobs.forEach(j => {
      if (j.printer!==pid || j.jobType==="design") return;
      if (["done","shipping","shipped"].includes(j.status)) { if (Number(j.endedAt || j.createdAt || 0) < desde) min += Number(j.minReales) > 0 ? Number(j.minReales) : minutosTotales(j); }
      else if (["printing","paused"].includes(j.status) && desde === Infinity) min += Math.max(0, minutosTotales(j)-(Number(j.remaining)||0));
    });
    fallas.forEach(f => { if (f.printer===pid && Number(f.at || 0) < desde) min += Number(f.minutos)||0; });
    let h = min/60 + (Number(p.segPuente) || 0)/3600;
    const m = vivaDe(pid);
    if (desde !== Infinity && m && OCUPADA_M.includes(m.estado) && Number(m.tiempoSeg) > 0) h += Number(m.tiempoSeg)/3600;
    return h;
  };
  const tareasDe = (p) => (p.mant || (p.type==="FDM"?MANT_FDM:MANT_RESINA).map(t=>({...t, ultima:0}))).map(t => {
    const horas = horasDe(p.id), uso = horas-(Number(t.ultima)||0), faltan = (Number(t.cada)||0)-uso;
    return { ...t, horas, uso, faltan, vencida:faltan<=0, pronto:faltan>0&&faltan<=Math.max(5,(Number(t.cada)||0)*0.1) };
  });
  const mantPendiente = printers.flatMap(p => p.mant ? tareasDe(p).filter(t=>t.vencida).map(t=>({p,t})) : []);
  const mantHecho = (p, tid) => {
    const lista = tareasDe(p).map(({horas,uso,faltan,vencida,pronto,...t}) => t.id===tid ? {...t, ultima:Math.round(horas*10)/10, hechoAt:Date.now()} : t);
    updateDoc(doc(db,"printers",p.id), { mant:lista }); toast_("Mantenimiento anotado");
  };
  const mantCada = (p, tid, cada) => {
    const n = Number(cada); if (!n || n<=0) return;
    const lista = tareasDe(p).map(({horas,uso,faltan,vencida,pronto,...t}) => t.id===tid ? {...t, cada:n} : t);
    updateDoc(doc(db,"printers",p.id), { mant:lista });
  };

  // Primera vez: cada máquina arranca su plan de mantenimiento desde las horas que ya lleva (no todo "vencido")
  const mantIniciado = useRef(new Set());
  useEffect(() => {
    if (loading || !jobsDb.length) return;
    printers.forEach(p => {
      if (p.mant || mantIniciado.current.has(p.id)) return;
      mantIniciado.current.add(p.id);
      const h = Math.round(horasDe(p.id)*10)/10;
      updateDoc(doc(db,"printers",p.id), { mant:(p.type==="FDM"?MANT_FDM:MANT_RESINA).map(t=>({...t, ultima:h})) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, printers, jobsDb.length]);

  // ── Clientes para recontactar: compraron, no piden hace 60+ días y no se les escribió en los últimos 30 ──
  const paraRecontactar = clients.filter(c => c.phone && c.completed>0 && !c.jobs.some(j=>j.status!=="shipped")
    && Date.now()-c.lastJob > 60*DIA && Date.now()-(Number(recontactos[c.key])||0) > 30*DIA)
    .sort((a,b)=>b.totalRevenue-a.totalRevenue);
  const marcarRecontacto = (c) => setDoc(doc(db,"config","recontactos"), { ...recontactos, [c.key]:Date.now() });
  const recontactar = (c) => {
    const ultimo = [...c.jobs].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0))[0];
    const nombre = (c.name||"").split(" ")[0];
    const msg = `Hola ${nombre}! Te saluda WORLD3D 👋 Hace un tiempo te hicimos *${ultimo?.fileName||"tu pedido"}*. ¿Necesitas algo más? Tenemos diseños nuevos y podemos imprimir en 3D lo que imagines 🖨✨`;
    window.open(`https://wa.me/${c.phone.replace(/\D/g,"")}?text=${encodeURIComponent(msg)}`,"_blank","noopener,noreferrer");
    marcarRecontacto(c);
  };

  const todayDeliveries = (() => { const dayStart=startOfDay(); return jobs.filter(j=>j.deliveryAt&&j.deliveryAt>=dayStart&&j.deliveryAt<dayStart+86400000&&j.status!=="shipped").sort((a,b)=>a.deliveryAt-b.deliveryAt); })();
  const upcomingDeliveries = (() => { const dayEnd=startOfDay()+86400000; return jobs.filter(j=>j.deliveryAt&&j.deliveryAt>=dayEnd&&j.deliveryAt<startOfDay()+7*86400000&&j.status!=="shipped").sort((a,b)=>a.deliveryAt-b.deliveryAt); })();
  const overdueDeliveries = jobs.filter(esAtrasado);
  const needs_attention = [...printing,...paused,...shipping].length;

  const getPrinterQueueInfo = (pid) => {
    const activeJob=jobs.find(j=>j.printer===pid&&j.status==="printing");
    const activeMins=activeJob?Number(activeJob.remaining)||0:0;
    const queuedJobs=jobs.filter(j=>j.printer===pid&&j.status==="pending").sort((a,b)=>(a.priority??a.createdAt??0)-(b.priority??b.createdAt??0));
    const queuedMins=queuedJobs.reduce((s,j)=>s+minutosTotales(j),0);
    return {activeMins,queuedMins,queueCount:queuedJobs.length,totalWait:activeMins+queuedMins,activeJob};
  };
  const getEstimatedReady = (pid,dur) => { const {totalWait}=getPrinterQueueInfo(pid); return Date.now()+(totalWait+Number(dur||0))*60000; };
  const fmtReadyDate = (ts) => { if(!ts) return ""; const d=new Date(ts); const now=new Date(); const diff=ts-Date.now(); const diffH=Math.floor(diff/3600000); const diffD=Math.floor(diff/86400000); const DAYS=["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"]; const MONTHS=["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"]; const t=d.toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"}); const isSameDay=d.getDate()===now.getDate()&&d.getMonth()===now.getMonth(); if(isSameDay) return`hoy ${t}`; const tom=new Date(now); tom.setDate(tom.getDate()+1); const isTom=d.getDate()===tom.getDate()&&d.getMonth()===tom.getMonth(); if(isTom) return`mañana ${t}`; return`${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${t}`; };
  const suggestBestPrinter = (type="FDM") => { const compat=printers.filter(p=>p.type===type||(type==="FDM"&&["FDM"].includes(p.type))||(type==="Resina"&&["Resina","SLA","DLP"].includes(p.type))); if(compat.length===0) return null; return compat.reduce((best,p)=>getPrinterQueueInfo(p.id).totalWait<getPrinterQueueInfo(best.id).totalWait?p:best); };

  // ─── JOB CARD ─────────────────────────────────────────────────────────────
  const JobCard = ({ job, compact=false, showPriority=false, idx=0, total=0 }) => {
    const printer = printers.find(x=>x.id===job.printer);
    const pct = avanceJob(job);
    const qty = Number(job.quantity)||1;
    const wa = waUrl(job);
    const st = STATUS[job.status]||STATUS.pending;
    const flowStep = FLOW_STEP[job.status]??0;
    const isPrinting = job.status==="printing";
    const isPaused = job.status==="paused";
    const isHighlighted = highlightJob===job.id;
    const isDesign = job.jobType==="design";
    // Resumida: nombre, avance, cliente y plata en una línea y la acción principal. El resto, al tocar "Ver detalle".
    const resumida = !compact && !abiertas.has(job.id) && !isHighlighted;

    // Acción principal de cada trabajo, solo con colores de la marca
    const primaryAction = () => {
      const naranja = `linear-gradient(135deg,${C.orange},${C.orangeD})`, sombra = "0 4px 20px rgba(241,132,27,0.30)";
      if(job.status==="pending")   return {label:isDesign?"Iniciar diseño":"Iniciar impresión",fn:()=>startJ(job),bg:naranja,shadow:sombra};
      if(job.status==="printing")  return {label:isDesign?"Diseño terminado":"Marcar como listo",fn:()=>completeJ(job.id),bg:"#E9521E",color:"#191513",shadow:"0 4px 20px rgba(233,82,30,0.30)"};
      if(job.status==="paused")    return {label:"Reanudar",fn:()=>resumeJ(job.id),bg:naranja,shadow:sombra};
      if(job.status==="done"&&isDesign) return {label:"Pasar a impresión",fn:()=>pasarAImpresion(job),bg:naranja,shadow:sombra};
      if(job.status==="done")      return {label:"Listo para envío",fn:()=>toShipJ(job.id),bg:"#FFF0DE",color:"#191513",shadow:"none"};
      if(job.status==="shipping")  return {label:"Marcar como entregado",fn:()=>shippedJ(job.id,job),bg:"#FFF7F3",color:"#191513",shadow:"none"};
      if(job.status==="shipped"&&job.debe) return {label:`Cobrar saldo ${fmtMoney(saldoDe(job))}`,fn:()=>cobrarDeuda(job),bg:naranja,shadow:sombra};
      return null;
    };
    const action = primaryAction();
    // Deslizar con el dedo: a la derecha hace la acción principal, a la izquierda pausa (si está imprimiendo).
    // Sin hooks (JobCard se llama como función): el arrastre se guarda en el propio elemento.
    const puedeDeslizar = !showPriority && (!!action || isPrinting);
    const capas = (el) => [el.querySelector("[data-capa]"), el.querySelector("[data-pista]")];
    const soltar = (el) => { const [capa, pista] = capas(el); if (capa) { capa.style.transition = "transform .2s"; capa.style.transform = "none"; } if (pista) pista.style.opacity = 0; };
    const gestos = !puedeDeslizar ? {} : {
      onTouchStart: (e) => { const t = e.touches[0]; e.currentTarget._g = { x:t.clientX, y:t.clientY, dx:0, eje:null }; },
      onTouchMove: (e) => {
        const el = e.currentTarget, g = el._g; if (!g) return;
        const t = e.touches[0], dx = t.clientX - g.x, dy = t.clientY - g.y;
        if (!g.eje) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; g.eje = Math.abs(dx) > Math.abs(dy) * 1.3 ? "x" : "y"; }
        if (g.eje !== "x") return;
        let d = dx; if (d > 0 && !action) d = 0; if (d < 0 && !isPrinting) d = 0;
        d = Math.max(-140, Math.min(140, d)); g.dx = d;
        const [capa, pista] = capas(el);
        capa.style.transition = "none"; capa.style.transform = `translateX(${d}px)`;
        pista.style.opacity = 1;
        pista.children[0].style.opacity = d > 0 ? Math.min(1, d / 90) : 0;
        pista.children[1].style.opacity = d < 0 ? Math.min(1, -d / 90) : 0;
      },
      onTouchEnd: (e) => {
        const el = e.currentTarget, g = el._g; el._g = null; soltar(el);
        if (!g || g.eje !== "x") return;
        if (g.dx >= 90 && action) action.fn(); else if (g.dx <= -90 && isPrinting) pauseJ(job.id);
      },
      onTouchCancel: (e) => { e.currentTarget._g = null; soltar(e.currentTarget); },
    };

    return (
      <div style={{ display:"flex", gap:0, marginBottom:10 }}>
        {showPriority && (
          <div style={{ width:42, flexShrink:0, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:6, background:C.bg2, borderRadius:`${C.r}px 0 0 ${C.r}px`, border:`1px solid ${C.bg5}`, borderRight:"none", paddingBlock:10 }}>
            <div style={{ fontSize:"var(--fs-aux)", fontWeight:900, color:C.orange, lineHeight:1 }}>#{idx+1}</div>
            <button onClick={()=>movePriority(job.id,-1)} disabled={idx===0} style={{ width:28, height:28, borderRadius:C.rXs, border:`1px solid ${C.bg5}`, background:C.bg3, cursor:idx===0?"not-allowed":"pointer", fontSize:"var(--fs-aux)", color:idx===0?C.bg5:C.t2, opacity:idx===0?.3:1 }}>▲</button>
            <button onClick={()=>movePriority(job.id,+1)} disabled={idx===total-1} style={{ width:28, height:28, borderRadius:C.rXs, border:`1px solid ${C.bg5}`, background:C.bg3, cursor:idx===total-1?"not-allowed":"pointer", fontSize:"var(--fs-aux)", color:idx===total-1?C.bg5:C.t2, opacity:idx===total-1?.3:1 }}>▼</button>
          </div>
        )}
        <div {...gestos} style={{ flex:1, minWidth:0, position:"relative", touchAction:puedeDeslizar?"pan-y":undefined }}>
        {puedeDeslizar && (
          <div data-pista aria-hidden="true" style={{ position:"absolute", inset:0, borderRadius:C.r, background:C.bg3, display:"flex", alignItems:"center", justifyContent:"space-between", padding:"0 18px", opacity:0, fontSize:"var(--fs-base)", fontWeight:900 }}>
            <span style={{ color:C.orange, opacity:0 }}>{action ? `${action.label} →` : ""}</span>
            <span style={{ color:C.t2, opacity:0 }}>← Pausar</span>
          </div>
        )}
        <div data-capa className={recienCambiados.has(job.id)?"w3d-cambio":undefined} style={{ background:isHighlighted?C.orangeBg:C.bg2, borderRadius:showPriority?`0 ${C.r}px ${C.r}px 0`:C.r, border:`1px solid ${isHighlighted?C.orange:isPrinting?STATUS.printing.border:isPaused?STATUS.paused.border:C.bg4}`, overflow:"hidden", transition:"border-color .3s,background .3s", position:"relative" }}>
          {/* Left status accent bar */}
          <div style={{ position:"absolute", left:0, top:0, bottom:0, width:4, background:isDesign?"#E9521E":st.dot, borderRadius:"4px 0 0 4px", opacity:0.9 }} />

          <div style={{ padding:"16px 16px 14px 20px" }}>
            {/* Row 1: filename + status */}
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8, marginBottom:8 }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                  {isDesign && <span style={{ fontSize:"var(--fs-aux)", background:"#2E1309", color:"#FFF0DE", border:"1px solid #6B2812", borderRadius:C.rPill, padding:"2px 8px", fontWeight:800, flexShrink:0 }}>Diseño 3D</span>}
                  <div className="w3d-tit-tarjeta" style={{ fontSize:compact?17:19, fontWeight:900, color:C.t1, lineHeight:1.25, letterSpacing:-.2 }}>{job.fileName}</div>
                </div>
                {/* Cliente y máquina, como en el kiosco */}
                <div style={{ display:"flex", alignItems:"center", flexWrap:"wrap", gap:"2px 12px", marginTop:4, fontSize:"var(--fs-base)", color:C.t2 }}>
                  {job.clientName && !compact && <button onClick={()=>abrirCliente(job)} style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:"var(--fs-base)", fontWeight:800, color:C.t1, background:"none", border:"none", padding:0, minHeight:0, minWidth:0, cursor:"pointer", textAlign:"left" }}><User size={15} color={C.t3} aria-hidden="true" />{vNom(job.clientName)}</button>}
                  {printer && !isDesign && <span style={{ display:"inline-flex", alignItems:"center", gap:5, fontSize:"var(--fs-sec)", color:C.t3 }}><Printer size={14} aria-hidden="true" />{printer.name}</span>}
                </div>
                {isDesign && job.quantity>1 && <div style={{ fontSize:"var(--fs-aux)", color:"#FFF0DE", marginTop:2 }}>{job.quantity} piezas</div>}
              </div>
              <StatusBadge status={job.status} pulse={isPrinting} />
            </div>

            {/* Row 2: chips */}
            <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginBottom:10 }}>
              {!isDesign && job.material && <Chip bg={C.bg4} color={C.t2}>{job.material}</Chip>}
              {!isDesign && job.color    && <Chip bg={C.bg4} color={C.t2}>{job.color}</Chip>}
              {!isDesign && job.weight>0 && <Chip bg={C.bg4} color={C.t3}>{job.weight}g</Chip>}
              {job.duration>0 && <Chip bg={C.bg4} color={C.t3}>{fmtTime(job.duration * (qty>1?qty:1))}{qty>1&&<span style={{opacity:.6}}> (×{qty})</span>}</Chip>}
              {qty>1 && (!isDesign && job.status!=="shipped"
                ? <button onClick={(e)=>{ e.stopPropagation(); setCuantas({ j:job }); }} aria-label="Corregir cuántas van hechas" title="Tocá para corregir cuántas van" style={{ display:"inline-flex", alignItems:"center", gap:4, fontSize:"var(--fs-aux)", fontWeight:700, color:C.purple, background:C.purpleBg, border:`1px dashed ${C.purple}`, borderRadius:C.rPill, padding:"3px 9px", minHeight:0, cursor:"pointer" }}>{hechasDe(job)>0 ? txtHechas(job) : `0/${piezasDe(job)} hechas`} ✎</button>
                : <Chip bg={C.purpleBg} color={C.purple}>{!isDesign && hechasDe(job)>0 ? txtHechas(job) : `×${qty} ${isDesign?"piezas":"uds."}`}</Chip>)}
              {!isDesign && partesDe(job)>1 && <Chip bg={C.purpleBg} color={C.purple}>{hechasDe(job)>0 && qty===1 ? txtHechas(job) : `${partesDe(job)} partes c/u`}</Chip>}
              {isPrinting && porTandas(job) && <Chip bg={C.bg4} color={C.t2}>{job.porPlaca} en la impresora</Chip>}
            </div>

            {/* Progress */}
            {isPrinting && (
              <div style={{ marginBottom:12 }}>
                <div style={{ display:"flex", justifyContent:"space-between", fontSize:"var(--fs-aux)", marginBottom:6 }}>
                  <span style={{ color:C.green, fontWeight:800 }}>{pct}% completado</span>
                  <span style={{ color:C.t2 }}><Icono e="⏳" /><strong style={{ color:C.t1 }}>{fmtTime(job.remaining)}</strong> restante</span>
                </div>
                <div style={{ height:7, background:C.bg4, borderRadius:C.rXs }}>
                  <div style={{ height:"100%", width:`${pct}%`, background:`linear-gradient(90deg,${C.green},#F1841B)`, borderRadius:C.rXs, transition:"width 1s" }} />
                </div>
              </div>
            )}

            {/* Status messages */}
            {job.status==="shipping"&&job.endedAt && <div style={{ fontSize:"var(--fs-aux)", color:C.purple, marginBottom:8 }}>Impreso el {fmtDate(job.endedAt)} — esperando envío</div>}
            {job.status==="shipped"&&job.shippedAt && <div style={{ fontSize:"var(--fs-aux)", color:C.teal, marginBottom:8 }}>Entregado el {fmtDate(job.shippedAt)}</div>}
            {job.status==="done"&&job.endedAt && <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:8 }}>Terminado el {fmtDate(job.endedAt)}</div>}
            {isPaused && <div style={{ fontSize:"var(--fs-aux)", color:STATUS.paused.color, marginBottom:8 }}>En pausa — toca Reanudar para continuar</div>}
            {sinRecoger(job) && (
              <div style={{ display:"flex", alignItems:"center", gap:10, background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"8px 8px 8px 12px", marginBottom:10 }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.yellow }}>Listo {haceDias(job.endedAt)} · no lo recogieron</div>
                  {job.recordadoAt && <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Le recordaste {haceDias(job.recordadoAt)}</div>}
                </div>
                {job.clientPhone && <button onClick={()=>recordarRecojo(job)} style={{ display:"flex", alignItems:"center", gap:6, background:C.waBg, color:C.wa, border:"1px solid #6B3A12", borderRadius:C.rSm, padding:"0 12px", minHeight:40, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}><MessageCircle size={16} aria-hidden="true" />Recordar</button>}
              </div>
            )}

            {/* Client + price */}
            {!compact&&!resumida&&(job.clientPhone||job.price) && (
              <div style={{ background:C.bg3, borderRadius:C.rSm, padding:"12px 14px", marginBottom:12, border:`1px solid ${C.bg5}`, display:"flex", gap:14, flexWrap:"wrap", alignItems:"center" }}>
                {job.clientPhone && (
                  <div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700, textTransform:"uppercase", letterSpacing:.5, marginBottom:2 }}>Teléfono</div>
                    <div style={{ fontSize:"var(--fs-base)", color:C.t1, fontWeight:700 }}>{vTel(job.clientPhone)}</div>
                  </div>
                )}
                {job.clientName && job.status !== "shipped" && (()=>{ const sl = sellosDeJob(job); return (
                  <div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700, textTransform:"uppercase", letterSpacing:.5, marginBottom:4 }}>Tarjeta de sellos</div>
                    <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                      <PuntosSellos n={sl.n} chico />
                      {sl.premio && !sl.aplicado && <button onClick={()=>aplicarSellos(job)} style={{ minHeight:32, padding:"0 10px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rXs, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer" }}>🎁 Aplicar {SELLOS.pct}%</button>}
                      {sl.aplicado && <span style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800 }}>−Bs {sl.grupo.reduce((t, x) => t + (Number(x.descSellos) || 0), 0)} ({SELLOS.pct}%) aplicado <button onClick={()=>quitarSellos(job)} style={{ background:"none", border:"none", color:C.t3, fontSize:"var(--fs-aux)", textDecoration:"underline", cursor:"pointer", padding:0 }}>quitar</button></span>}
                      {!sl.premio && !sl.aplicado && <span style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{sl.enTarjeta} de {SELLOS.total}</span>}
                    </div>
                  </div>
                ); })()}
                {job.price&&(()=>{
                  const total=Number(job.price)||0, dep=Number(job.deposit)||0, pend=porCobrarDe(job);
                  return (
                    <div style={{ marginLeft:"auto", textAlign:"right" }}>
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700, textTransform:"uppercase", letterSpacing:.5, marginBottom:3 }}>{qty>1?`×${qty} unidades`:"Total"}</div>
                      <div style={{ fontSize:"var(--fs-card-l)", color:C.t1, fontWeight:900, letterSpacing:-.5 }}>{fmtMoney(total)}</div>
                      {qty>1&&job.unitPrice && <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>{fmtMoney(job.unitPrice)} c/u</div>}
                      {job.status==="shipped"&&job.debe ? <div style={{ fontSize:"var(--fs-bt)", color:C.orange, fontWeight:900, marginTop:4 }}>Debe {fmtMoney(pend)}</div>
                        : job.status==="shipped" ? <div style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:700, marginTop:3 }}>Cobrado{job.pagoSaldo?` · ${job.pagoSaldo==="qr"?"QR":"efectivo"}`:""}</div>
                        : dep>0 ? <div style={{ marginTop:4 }}>
                            <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>Adelanto recibido · {fmtMoney(dep)}</div>
                            {pend>0 && <div style={{ fontSize:"var(--fs-bt)", color:C.orange, fontWeight:900, marginTop:2 }}>Por cobrar · {fmtMoney(pend)}</div>}
                            {pend<=0 && <div style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:800 }}>Pagado completo</div>}
                          </div>
                        : <div style={{ fontSize:"var(--fs-bt)", color:C.orange, fontWeight:900, marginTop:4 }}>Por cobrar · {fmtMoney(total)}</div>}
                    </div>
                  );
                })()}
              </div>
            )}
            {/* Ganancia real: precio − (filamento + luz + desgaste) */}
            {!compact && !resumida && Number(job.price)>0 && !isDesign && (()=>{
              const c = costoDe(job); if (c.sinDatos) return null;
              const total = Number(job.price)||0, gan = total-c.total, margen = total>0 ? gan/total*100 : 0, bajo = margen < (Number(operacion.margenMin)||30);
              return (
                <div style={{ background:bajo?C.redBg:C.bg3, border:`1px solid ${bajo?"#5C1F14":C.bg5}`, borderRadius:C.rSm, padding:"10px 14px", marginBottom:12, fontSize:"var(--fs-aux)", color:C.t2 }}>
                  <div style={{ display:"flex", justifyContent:"space-between", gap:8, flexWrap:"wrap" }}>
                    <span>Costo {fmtMoney(c.total)} <span style={{ color:C.t3 }}>= filamento {c.sinPeso?"—":fmtMoney(c.mat)} · luz {fmtMoney(c.luz)} · desgaste {fmtMoney(c.desgaste)}</span></span>
                    <span style={{ fontWeight:900, color:gan<0?"#FF8A6B":bajo?C.yellow:C.green }}>Ganás {fmtMoney(gan)} · {margen.toFixed(0)}%</span>
                  </div>
                  {c.real && <div style={{ color:C.t3, marginTop:3 }}>Con lo que gastó de verdad según la impresora:{Number(job.gramosReales)>0?` ${Math.round(job.gramosReales)} g`:""}{Number(job.minReales)>0?` · ${fmtTime(Number(job.minReales))}`:""}{Number(job.tandas)>0?` (en ${Number(job.tandas)+(job.status==="paused"?0:1)} tandas)`:""}</div>}
                  {c.sinMat && <div style={{ color:C.yellow, marginTop:3 }}>Falta el costo del {job.material||"material"} en Estadísticas › Utilidad: el filamento no se está contando</div>}
                  {c.sinPeso && (
                    <div style={{ marginTop:6 }}>
                      <div style={{ color:C.yellow, fontWeight:800 }}>Falta el peso: el filamento no se está contando</div>
                      <div style={{ display:"flex", gap:6, alignItems:"center", marginTop:6 }}>
                        <input type="number" inputMode="numeric" placeholder={unidades(job)>1?"gramos por unidad":"gramos"} aria-label="Peso en gramos" onKeyDown={e=>{ if(e.key==="Enter"){ const v=Number(e.currentTarget.value); if(v>0) updateDoc(doc(db,"jobs",job.id),{weight:v}); } }} style={{ ...inputSt, flex:1, padding:"8px 10px", fontSize:"var(--fs-base)" }} />
                        <button onClick={e=>{ const v=Number(e.currentTarget.previousSibling.value); if(v>0){ updateDoc(doc(db,"jobs",job.id),{weight:v}); toast_("Peso guardado"); } }} style={{ minHeight:40, padding:"0 14px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer" }}>Guardar</button>
                      </div>
                    </div>
                  )}
                  {bajo && <div style={{ color:"#FF8A6B", fontWeight:800, marginTop:3 }}>Precio bajo: con {Number(operacion.margenMin)||30}% de margen sería {fmtMoney(precioSugerido(job))}</div>}
                  {Number(job.fallas)>0 && <div style={{ color:C.t3, marginTop:3 }}>Falló {job.fallas} {Number(job.fallas)===1?"vez":"veces"}</div>}
                </div>
              );
            })()}
            {(compact||resumida)&&job.price&&(()=>{
              const total=Number(job.price)||0,dep=Number(job.deposit)||0,pend=porCobrarDe(job);
              return (
                <div style={{ marginBottom:8, display:"flex", flexWrap:"wrap", alignItems:"baseline", columnGap:8 }}>
                  <span style={{ fontSize:"var(--fs-base)",color:C.t1,fontWeight:800 }}>{fmtMoney(total)}{qty>1?` (×${qty})`:""}</span>
                  {job.status==="shipped"&&job.debe?<span style={{ fontSize:"var(--fs-base)",color:C.orange,fontWeight:900,marginLeft:8 }}>Debe {fmtMoney(pend)}</span>
                    :job.status==="shipped"?<span style={{ fontSize:"var(--fs-sec)",color:C.t3,fontWeight:700,marginLeft:8 }}>Cobrado</span>
                    :pend>0?<span style={{ fontSize:"var(--fs-base)",color:C.orange,fontWeight:900,marginLeft:8 }}>Por cobrar {fmtMoney(pend)}</span>
                    :total>0&&!dep?<span style={{ fontSize:"var(--fs-base)",color:C.orange,fontWeight:900,marginLeft:8 }}>Por cobrar {fmtMoney(total)}</span>:null}
                </div>
              );
            })()}

            {/* Pedido web */}
            {!resumida && job.webPedido && <button onClick={()=>setView("web")} style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.orange, background:C.orangeBg, border:`1px solid ${C.orange}44`, borderRadius:C.rPill, padding:"3px 10px", marginBottom:10, cursor:"pointer" }}>Pedido web #{String(job.webPedido).padStart(5,"0")}</button>}
            {/* Notes */}
            {!resumida && job.notes && <div data-nota style={{ fontSize:"var(--fs-aux)", color:C.t2, background:C.bg3, borderRadius:C.rSm, padding:"8px 12px", marginBottom:12, borderLeft:`3px solid ${C.orange}`, whiteSpace:"pre-wrap" }}>{vNota(job.notes)}</div>}

            {/* Delivery date */}
            {job.deliveryAt&&job.status!=="shipped"&&(!resumida||esAtrasado(job)||esParaHoy(job))&&(()=>{
              const diff=job.deliveryAt-Date.now(); const diffH=Math.floor(diff/3600000); const diffD=Math.floor(diff/86400000);
              const isLate=esAtrasado(job); const dDel=new Date(job.deliveryAt); const dNow=new Date();
              const isToday=dDel.toDateString()===dNow.toDateString();
              const dTom=new Date(dNow); dTom.setDate(dTom.getDate()+1);
              const isTomorrow=dDel.toDateString()===dTom.toDateString();
              const dotColor=isLate?"#E53212":isToday?"#FFF0DE":isTomorrow?"#FFF0DE":"#F1841B";
              const bgColor=isLate?C.redBg:isToday?C.yellowBg:isTomorrow?C.purpleBg:C.blueBg;
              const bdColor=isLate?"#4A1A10":isToday?"#4A3F36":isTomorrow?"#6B2812":"#372F2C";
              const pasada=diff<0; // ya pasó la fecha (si está listo, solo falta entregarlo: no es "vencida")
              const title=isLate?"Entrega vencida":pasada?"Listo · fecha acordada":isToday?"Entrega HOY":isTomorrow?"Mañana":"Entrega acordada";
              const atrasoH=Math.floor(-diff/3600000), atrasoD=Math.floor(-diff/86400000);  // horas/días que pasaron (sin redondear negativos)
              const timeLeft=pasada?`hace ${atrasoD>0?`${atrasoD}d`:atrasoH>0?`${atrasoH}h`:`${Math.max(1,Math.floor(-diff/60000))}min`}`:diffH<1?"en menos de 1h":isToday?`en ${diffH}h`:isTomorrow?`en ${diffH}h`:`en ${diffD}d`;
              const fmtDel=new Date(job.deliveryAt).toLocaleDateString("es-ES",{weekday:"short",day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"});
              return (
                <div style={{ background:bgColor, border:`1px solid ${bdColor}`, borderRadius:C.rSm, padding:"10px 14px", marginBottom:10, display:"flex", alignItems:"center", gap:10 }}>
                  <div>
                    <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:dotColor }}>{title}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t2, marginTop:1 }}>{fmtDel} · <span style={{ color:dotColor, fontWeight:700 }}>{timeLeft}</span></div>
                  </div>
                </div>
              );
            })()}

            {/* Flow tracker */}
            {!compact && !resumida && (
              <div role="list" aria-label="Etapas del trabajo" style={{ display:"flex", alignItems:"flex-start", marginBottom:14, paddingBottom:2 }}>
                {(isDesign?FLOW_DESIGN:FLOW).map((step,i,arr) => {
                  const isActive=i===flowStep, isDone=i<flowStep;
                  return (
                    <div key={step.key} role="listitem" aria-current={isActive?"step":undefined} title={step.label} style={{ display:"flex", alignItems:"center", flex: i<arr.length-1 ? 1 : "0 0 auto", minWidth:0 }}>
                      <div style={{ display:"flex", flexDirection:"column", alignItems:"center", gap:3, flexShrink:0, position:"relative" }}>
                        <div style={{ width:28, height:28, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-sec)", background:isActive?st.dot:isDone?C.bg4:C.bg3, border:`2px solid ${isActive?st.dot:isDone?C.bg5:C.bg4}`, boxShadow:isActive?`0 0 10px ${st.dot}44`:undefined, opacity:isDone?.4:1 }}>
                          {isDone?<Icono e="✓" size={14} />:<Icono e={step.icon} size={14} />}
                        </div>
                        <div style={ isActive ? { fontSize:"var(--fs-aux)", color:C.t1, fontWeight:800, textAlign:"center", lineHeight:1.2, whiteSpace:"nowrap" } : { position:"absolute", width:1, height:1, overflow:"hidden", clip:"rect(0 0 0 0)" } }>{step.label}</div>
                      </div>
                      {i<arr.length-1 && <div style={{ flex:1, minWidth:8, height:2, background:i<flowStep?C.t4:C.bg4, margin:"14px 4px 0", borderRadius:2 }} />}
                    </div>
                  );
                })}
              </div>
            )}

            {/* PRIMARY ACTION (resumida: con Pausar al lado) */}
            {action && (
              <div style={{ display:"flex", gap:8 }}>
              <button onClick={action.fn} style={{ flex:1, width:"100%", padding:"14px 0", background:action.bg, color:action.color||"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-bt)", fontWeight:800, cursor:"pointer", marginBottom:8, letterSpacing:.2, boxShadow:action.shadow }}>
                {action.label}
              </button>
              {resumida && isPrinting && <button onClick={()=>pauseJ(job.id)} aria-label="Pausar impresión" title="Pausar" style={{ width:52, marginBottom:8, display:"flex", alignItems:"center", justifyContent:"center", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, cursor:"pointer" }}><Pause size={20} aria-hidden="true" /></button>}
              </div>
            )}
            {isDesign && job.status==="done" && (
              <button onClick={()=>shippedJ(job.id,job)} style={{ width:"100%", minHeight:44, background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer", marginBottom:8 }}>
                Solo era el diseño: entregado
              </button>
            )}
            {!resumida && isPrinting && (
              <button onClick={()=>pauseJ(job.id)} style={{ width:"100%", padding:"10px 0", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer", marginBottom:8 }}>
                Pausar impresión
              </button>
            )}

            {/* SECONDARY ACTIONS */}
            {!compact && (
              <button onClick={()=>alternarTarjeta(job.id)} aria-expanded={!resumida} style={{ width:"100%", display:"flex", alignItems:"center", justifyContent:"center", gap:6, padding:"8px 0", marginBottom:resumida?0:8, background:"transparent", border:"none", color:C.t3, fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer" }}>
                {resumida?"Ver detalle":"Ocultar detalle"}<ChevronDown size={16} aria-hidden="true" style={{ transform:resumida?"none":"rotate(180deg)", transition:"transform .2s" }} />
              </button>
            )}
            {!resumida && <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
              {wa && (
                <button onClick={()=>window.open(wa,"_blank","noopener,noreferrer")} style={{ flex:1, padding:"10px 4px", background:C.waBg, color:C.wa, border:`1px solid #6B3A12`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>
                  WhatsApp
                </button>
              )}
              {job.status !== "shipped" && <button onClick={()=>enviarSeguimiento(job)} title="Mandarle al cliente el link para ver el avance en la página web" style={{ flex:1, padding:"10px 4px", background:C.orangeBg, color:C.orange, border:`1px solid ${C.orange}55`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>Seguimiento</button>}
              {!isDesign && ["printing","paused","done"].includes(job.status) && <button onClick={()=>abrirFalla(job)} style={{ flex:1, padding:"10px 4px", background:C.redBg, color:"#FF8A6B", border:`1px solid #5C1F14`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>Falló</button>}
              {["done","shipping","shipped"].includes(job.status) && Number(job.price)>0 && <button onClick={()=>notaEntrega(job)} style={{ flex:1, padding:"10px 4px", background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>Nota</button>}
              <button onClick={()=>duplicateJ(job)} style={{ flex:1, padding:"10px 4px", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer" }}>Duplicar</button>
              {!compact && <button onClick={()=>openEJ(job)} style={{ flex:1, padding:"10px 4px", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer" }}>Editar</button>}
              {!compact && <button onClick={()=>setConfirmDel(job.id)} style={{ width:38, padding:"10px 0", background:C.redBg, color:C.red, border:`1px solid #4A1A10`, borderRadius:C.rSm, fontSize:"var(--fs-base)", cursor:"pointer" }}><Icono e="🗑" /></button>}
            </div>}
          </div>
        </div>
        </div>
      </div>
    );
  };

  // ─── PRINTER CARD ─────────────────────────────────────────────────────────
  // Tarjeta de impresora: nombre en una línea, estado, % grande con barra, lo que falta y botones (cámara, vincular).
  // El nombre del archivo se corta con "…" (completo al pasar el mouse) para que nunca se salga de la tarjeta.
  const PrinterCard = ({ p, showActions=false }) => {
    const active = pActive(p.id);
    // Con el puente andando, "En línea" y lo que hace salen de la impresora misma
    const mq = maqDe(p.id), viva = vivaDe(p.id), est = viva ? (ESTADO_M[viva.estado] || ESTADO_M.libre) : null;
    const enLinea = mq && puenteVivo ? !!viva : p.connected;
    const sinPedido = !active && viva && OCUPADA_M.includes(viva.estado);
    const pct = active ? avanceJob(active) : sinPedido && viva.progreso != null ? Math.round(viva.progreso) : null;
    const falta = active ? (Number(active.remaining) > 0 ? fmtTime(active.remaining) : null) : sinPedido && Number(viva.faltaSeg) > 0 ? fmtTime(Math.round(viva.faltaSeg / 60)) : null;
    const estadoTxt = est ? est.t : mq && puenteVivo ? "Apagada" : enLinea ? "En línea" : "Sin conexión";
    const colorEst = est ? est.c : enLinea ? C.green : C.t4;
    const material = active ? [active.material, active.color].filter(Boolean).join(" ") : "";
    const archivo = active ? active.fileName : sinPedido ? (nombreArchivo(viva.archivo).nombre || "sin nombre") : null;
    const pend = pPend(p.id);
    return (
      <div style={{ background:C.bg2, borderRadius:C.r, padding:"14px 14px 12px", marginBottom:10, border:`1px solid ${active?STATUS.printing.border:sinPedido?`${C.orange}66`:C.bg4}`, minWidth:0, overflow:"hidden" }}>
        <div style={{ display:"flex", alignItems:"center", gap:12, minWidth:0 }}>
          <div style={{ width:44, height:44, borderRadius:C.rSm, background:p.imgBg||C.bg3, border:`1px solid ${C.bg5}`, display:"flex", alignItems:"center", justifyContent:"center", overflow:"hidden", flexShrink:0 }}>
            {p.img ? <img src={p.img} alt="" style={{ width:40, height:40, objectFit:"contain" }} onError={e=>{e.target.style.display="none"}} /> : <span style={{ color:C.t3 }}><Icono e={p.type==="FDM"?"🖨":"🧪"} size={22} /></span>}
          </div>
          <div style={{ flex:1, minWidth:0 }}>
            <div title={p.name} style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
            <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-aux)", color:C.t3, minWidth:0 }}>
              <span aria-hidden="true" style={{ width:8, height:8, borderRadius:"50%", background:colorEst, flexShrink:0 }} />
              <span style={{ color:colorEst, fontWeight:800, flexShrink:0 }}>{estadoTxt}</span>
              <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>· {material || p.type}</span>
            </div>
          </div>
          {showActions && (
            <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            <button onClick={()=>openEP(p)} style={{ padding:"8px 12px", borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:C.bg3, cursor:"pointer", fontSize:"var(--fs-sec)", color:C.t2 }}><Icono e="✏️" /></button>
            <button onClick={()=>deleteP(p.id)} style={{ padding:"8px 12px", borderRadius:C.rSm, border:`1px solid #4A1A10`, background:C.redBg, cursor:"pointer", fontSize:"var(--fs-sec)", color:C.red }}><Icono e="🗑" /></button>
          </div>
        )}
        </div>
        {archivo && (() => { const ent = viva && OCUPADA_M.concat("terminada").includes(viva.estado) ? archivoDeMaq(mq, viva.archivo) : null; return (
          <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, minWidth:0 }}>
            {ent?.m && <Miniatura k={ent.m} size={52} alt={`Lo que está imprimiendo: ${nombreArchivo(viva.archivo).nombre}`} />}
            <div title={sinPedido ? viva.archivo : archivo} style={{ flex:1, minWidth:0, fontSize:"var(--fs-sec)", color:C.t1, fontWeight:800, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{archivo}</div>
          </div>
        ); })()}
        {sinPedido && (
          <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, marginTop:2 }}>
            <span aria-hidden="true" style={{ width:8, height:8, borderRadius:"50%", background:C.orange, flexShrink:0 }} />Sin pedido vinculado
          </div>
        )}
        {pct != null && (
          <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:6 }}>
            <span style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, minWidth:52 }}>{pct}%</span>
            <div style={{ flex:1, height:6, background:C.bg4, borderRadius:4 }}><div style={{ height:"100%", width:`${pct}%`, background:`linear-gradient(90deg,${C.orangeD},${C.orange})`, borderRadius:4 }} /></div>
          </div>
        )}
        {falta && (() => { const minF = active ? Number(active.remaining) || 0 : Math.round((Number(viva.faltaSeg) || 0) / 60), finF = new Date(Date.now() + minF * 60000);
          const finTxt = (finF.toDateString() === new Date().toDateString() ? "" : finF.toLocaleDateString("es-ES",{ weekday:"short" }).replace(".","") + " ") + finF.toLocaleTimeString("es-ES",{ hour:"2-digit", minute:"2-digit" });
          return <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:4 }}>Quedan {falta} · <b style={{ color:C.t1 }}>termina a las {finTxt}</b>{active?.vivo || sinPedido ? " · según la impresora" : ""}</div>; })()}
        {!archivo && <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:8 }}>{pend>0?`${pend} trabajo${pend>1?"s":""} esperando`:"Sin trabajos pendientes"}</div>}
        {mq && progDeMaq(mq.id).map(x => { const falta = esperaCama(x, mq); return (
          <div key={x.id} style={{ display:"flex", alignItems:"center", gap:8, marginTop:8, padding:"8px 10px", background:C.bg3, border:`1px solid ${falta ? C.orange+"88" : C.bg5}`, borderRadius:C.rSm, minWidth:0 }}>
            {archivoDeMaq(mq, x.ruta || x.archivo)?.m ? <Miniatura k={archivoDeMaq(mq, x.ruta || x.archivo).m} size={40} /> : <CalendarClock size={16} color={C.orange} aria-hidden="true" style={{ flexShrink:0 }} />}
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:"var(--fs-sec)", color:C.t1, fontWeight:800, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }} title={x.archivo}>{x.estado === "arrancando" ? "Arrancando" : hhmmProg(x.hora)} · {nombreArchivo(x.archivo).nombre || x.archivo}</div>
              <div style={{ fontSize:"var(--fs-aux)", color: falta ? C.orange : C.t3, fontWeight: falta ? 800 : 600 }}>{falta ? "Retirá la pieza y confirmá: si no, no arranca" : x.pedido ? `Pedido: ${x.pedido}` : "Sin pedido vinculado"}</div>
            </div>
            {falta && <button onClick={()=>camaLibreProg(x)} style={{ minHeight:36, padding:"0 10px", borderRadius:C.rSm, border:"none", background:C.orange, color:"#191513", fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>Cama libre</button>}
            {x.estado === "pendiente" && <button onClick={()=>cancelarProg(x)} aria-label={`Cancelar la impresión programada de las ${hhmmProg(x.hora)}`} style={{ minHeight:36, padding:"0 8px", borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:"transparent", color:C.t3, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>Cancelar</button>}
          </div>
        ); })}
        {((viva?.camara && (camTema || DEMO)) || sinPedido || (mq && puenteVivo && mq.estado !== "apagada")) && (
          <div style={{ display:"flex", gap:8, marginTop:10, flexWrap:"wrap" }}>
            {viva?.camara && (camTema || DEMO) && <button onClick={()=>abrirCamara(viva.id)} aria-label={`Ver la cámara de ${p.name}`} style={{ flex:"1 1 auto", minHeight:38, padding:"0 12px", borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:C.bg3, cursor:"pointer", color:C.t1, display:"flex", alignItems:"center", justifyContent:"center", gap:6, fontSize:"var(--fs-sec)", fontWeight:800 }}><Video size={16} aria-hidden="true" />Ver cámara</button>}
            {sinPedido && <button onClick={()=>setAsignarM({ m:viva, pid:p.id })} style={{ flex:"1 1 auto", minHeight:38, padding:"0 12px", borderRadius:C.rSm, border:"none", background:C.orange, color:"#191513", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:900 }}>Vincular pedido</button>}
            {mq && puenteVivo && mq.estado !== "apagada" && <button onClick={()=>abrirProgramar({ maqId:mq.id, pid:p.id })} aria-label={`Programar una impresión en ${p.name}`} style={{ flex:"1 1 auto", minHeight:38, padding:"0 12px", borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:C.bg3, cursor:"pointer", color:C.t1, display:"flex", alignItems:"center", justifyContent:"center", gap:6, fontSize:"var(--fs-sec)", fontWeight:800 }}><CalendarClock size={16} aria-hidden="true" />Programar</button>}
          </div>
        )}
      </div>
    );
  };

  const Empty = ({ icon, title, sub }) => (
    <div style={{ textAlign:"center", padding:"56px 20px" }}>
      <div style={{ marginBottom:16, color:C.t4 }}><Icono e={icon} size={48} strokeWidth={1.5} /></div>
      <div style={{ fontSize:"var(--fs-card)", fontWeight:800, color:C.t1, marginBottom:8 }}>{title}</div>
      {sub && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, lineHeight:1.7 }}>{sub}</div>}
    </div>
  );

  // ─── SECTION HEADER ───────────────────────────────────────────────────────
  const SectionLabel = ({ children, color=C.t3, dot }) => (
    <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color, textTransform:"uppercase", letterSpacing:.9, margin:"20px 0 10px", display:"flex", alignItems:"center", gap:6 }}>
      {dot && <div style={{ width:7, height:7, borderRadius:"50%", background:dot, boxShadow:`0 0 6px ${dot}` }} />}
      {children}
    </div>
  );

  // ─── DASHBOARD ────────────────────────────────────────────────────────────
  // Estado de cada pantalla (vive acá arriba porque solo se arma la pantalla que estás viendo)
  const [verFiltros, setVerFiltros] = useState(false);
  const [verDisp, setVerDisp] = useState(false);
  // Control por voz (Claude): { fase: "escuchando"|"pensando"|"propuesta"|"error", texto, acciones, error }
  const [voz, setVoz] = useState(null);
  const recVoz = useRef(null);
  const charlaVoz = useRef([]);   // lo hablado mientras el panel está abierto, para poder repreguntar ("¿y si lo hago en la K1?")     // capacidad: lista de máquinas libres desplegada (en el celu)
  const [planHoras, setPlanHoras] = useState(24);     // planificador: cuántas horas se ven (12, 24 o 72)
  const [planSel, setPlanSel] = useState(null);       // bloque elegido en el planificador
  const [planModo, setPlanModo] = useState(null);     // "agenda" o "linea"; sin elegir: agenda en el celu, línea en la compu
  const [shipFilter, setShipFilter] = useState("pending");
  const [shipSearch, setShipSearch] = useState("");
  const [clientSearch, setClientSearch] = useState("");
  const [statsTab, setStatsTab] = useState('stats');
  // Impresiones registradas por el puente (solo se leen con Estadísticas › Máquinas abierta: últimos 31 días)
  const [impresiones, setImpresiones] = useState(null);
  const [usoDias, setUsoDias] = useState(7);
  const [zonaVista, setZonaVista] = useState("sc");   // "sc" = Santa Cruz, "bo" = Bolivia
  // Mapa (Leaflet, se carga solo al abrir Estadísticas › Zonas). Mapa de OpenStreetMap oscurecido con un filtro (estilos.css).
  useEffect(() => {
    if (view !== "stats" || statsTab !== "zonas") return;
    let cancelado = false, mapa = null;
    (async () => {
      const L = (await import("leaflet")).default; await import("leaflet/dist/leaflet.css");
      await new Promise(r => setTimeout(r, 60));
      const el = document.getElementById("mapa-zonas"); if (cancelado || !el) return;
      let datos; try { datos = datosZonas(); } catch (e) { return; }
      mapa = L.map(el, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "© OpenStreetMap", maxZoom: 18, className: "w3d-mapa-oscuro" }).addTo(mapa);
      if (zonaVista === "sc") mapa.setView([-17.775, -63.185], 12); else mapa.setView([-16.7, -64.7], 5);
      const max = Math.max(1, ...datos.lista.map(z => z.clientes)), esc = (t) => String(t).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
      datos.lista.forEach(z => {
        if (!z.info) return;
        L.circleMarker([z.info.lat, z.info.lng], { radius: 7 + Math.sqrt(z.clientes / max) * 22, color: "#F1841B", weight: 2, fillColor: "#F1841B", fillOpacity: .35 })
          .bindTooltip(`<b>${esc(z.zona)}</b><br>${z.clientes} cliente${z.clientes!==1?"s":""} · Bs ${Math.round(z.bs)}`, { direction: "top" }).addTo(mapa);
      });
    })();
    return () => { cancelado = true; if (mapa) mapa.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, statsTab, zonaVista, jobsDb.length, pedidos.length]);
  useEffect(() => {
    if (!fbUser || view !== "stats" || statsTab !== "maquinas") return;
    const q = query(collection(db,"impresiones"), where("fin", ">=", Date.now() - 31*DIA));
    return onSnapshot(q, (snap) => setImpresiones(snap.docs.map(d=>({id:d.id,...d.data()}))), () => setImpresiones([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fbUser, view, statsTab]);
  const [showDetail, setShowDetail] = useState(false);

  const DashboardView = () => {
    // Borradores sin terminar (trabajo nuevo o pedido múltiple), visibles para retomarlos
    const bT = !showForm && leerBorr(BORR.trabajo), bP = !showForm && leerBorr(BORR.pedido);
    const borradores = [
      bT && bT.form && { k:"t", titulo:bT.form.fileName||"Trabajo sin nombre", sub:bT.form.clientName, at:bT.at, seguir:()=>abrirNuevoTrabajo(), borrar:()=>{ borrarBorr(BORR.trabajo); setAhora(Date.now()); toast_("Borrador descartado"); } },
      bP && bP.orderItems && { k:"p", titulo:`Pedido de ${bP.orderItems.filter(i=>i.fileName).length||1} producto${bP.orderItems.filter(i=>i.fileName).length>1?"s":""}`, sub:bP.orderClient?.name, at:bP.at, seguir:openMultiForm, borrar:()=>{ borrarBorr(BORR.pedido); setAhora(Date.now()); toast_("Borrador descartado"); } },
    ].filter(Boolean);
    // Inicio, en este orden: lo urgente (web, atrasados, hoy) → producción → impresoras → próximas entregas → plata → seguimiento.
    // En la compu las impresoras y la cola van en la columna derecha.
    // Entregas en tres grupos: vencidas (la fecha ya pasó y no se entregó), hoy y los próximos 4 días
    const conFecha = jobs.filter(j => j.deliveryAt && j.status !== "shipped").sort((a,b) => a.deliveryAt - b.deliveryAt);
    const grupoEntregas = [
      { k:"venc", titulo:"Entregas vencidas", color:C.red, lista: conFecha.filter(j => j.deliveryAt < Date.now()) },
      { k:"hoy",  titulo:"Entregas de hoy",   color:C.orange, lista: conFecha.filter(esParaHoy) },
      { k:"prox", titulo:"Próximas entregas", color:C.t3, lista: conFecha.filter(j => j.deliveryAt > finDelDia() && j.deliveryAt - Date.now() < 4 * DIA) },
    ].filter(g => g.lista.length);
    const filaEntrega = (j, g) => { const d = new Date(j.deliveryAt); return (
      <button key={j.id} onClick={()=>goToJob(j.id)} style={{ display:"flex", alignItems:"center", gap:12, padding:"10px 12px", background:C.bg2, border:`1px solid ${g.k==="venc"?"#5C1F14":C.bg4}`, borderLeft:`4px solid ${g.color}`, borderRadius:C.rSm, cursor:"pointer", color:"inherit", textAlign:"left", minWidth:0 }}>
        <div style={{ width:50, flexShrink:0, textAlign:"center", lineHeight:1.15 }}>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, fontWeight:800, textTransform:"capitalize" }}>{d.toLocaleDateString("es-ES",{ weekday:"short" }).replace(".","")}</div>
          <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1 }}>{d.getDate()}</div>
        </div>
        <div style={{ flex:1, minWidth:0 }}>
          <div className="w3d-tit-tarjeta" style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:C.t1, lineHeight:1.3 }}>{j.fileName}</div>
          <div style={{ fontSize:"var(--fs-base)", color:C.t3, marginTop:2 }}>{j.clientName||"Sin cliente"} · {STATUS[j.status]?.label || j.status}</div>
        </div>
        <span style={{ fontSize:"var(--fs-base)", color: g.k==="venc" ? "#FF8A6B" : C.t2, fontWeight:700, flexShrink:0 }}>{g.k==="venc" ? haceDias(j.deliveryAt) : d.toLocaleTimeString("es-ES",{ hour:"2-digit", minute:"2-digit" })}</span>
      </button>
    ); };
    const seccionProximas = grupoEntregas.length > 0 && (<>
      {grupoEntregas.map(g => (<Fragment key={g.k}>
        {SectionLabel({color:g.color, dot:g.k!=="prox"?g.color:undefined, children:<>{g.titulo} ({g.lista.length})</>})}
        <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:12 }}>
          {g.lista.slice(0,5).map(j => filaEntrega(j, g))}
          {g.lista.length > 5 && <button onClick={()=>abrirCola(g.k==="venc"?"atrasados":g.k==="hoy"?"hoy":"all")} style={{ fontSize:"var(--fs-base)", color:C.t2, background:"transparent", border:"none", padding:"6px 0", cursor:"pointer", fontWeight:700 }}>Ver {g.lista.length-5} más ›</button>}
        </div>
      </Fragment>))}
    </>);
    const seccionImpresoras = (<>
        {SectionLabel({color:C.t3, children:<>Impresoras</>})}
        {BarraCapacidad()}
        {printers.map(p=><Fragment key={p.id}>{PrinterCard({p:p})}</Fragment>)}
        <button onClick={()=>setView("plan")} style={{ width:"100%", minHeight:40, background:"transparent", border:`1px dashed ${C.bg5}`, borderRadius:C.rSm, color:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", marginBottom:6 }}>Ver planificador de las máquinas ›</button>
    </>);
    const seccionCola = (<>
        {pending.length>0 && (<>
          {SectionLabel({color:C.yellow, style:{ marginTop:20 }, children:<>Cola de trabajo</>})}
          {pending.slice(0,8).map(j=>(
            <div key={j.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", background:C.bg2, borderRadius:C.rSm, marginBottom:6, border:`1px solid ${C.bg4}`, cursor:"pointer" }} onClick={()=>setView("queue")}>
              <div style={{ width:7, height:7, borderRadius:"50%", background:C.yellow, flexShrink:0 }} />
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.fileName}</div>
                <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{j.clientName||"Sin cliente"}{j.deliveryAt?` · ${new Date(j.deliveryAt).toLocaleDateString("es-ES",{day:"2-digit",month:"short"})}`:""}</div>
              </div>
              {j.price&&<span style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800, flexShrink:0 }}>Bs.{Number(j.price).toFixed(0)}</span>}
            </div>
          ))}
          {pending.length>8&&<div style={{ fontSize:"var(--fs-aux)", color:C.t4, textAlign:"center", padding:"6px 0", cursor:"pointer" }} onClick={()=>setView("queue")}>+{pending.length-8} más →</div>}
        </>)}
    </>);
    const statsLeft = (
      <div>
        {borradores.map(d=>(
          <div key={d.k} style={{ display:"flex", alignItems:"center", gap:10, background:C.orangeBg, border:`1px solid ${C.orange}66`, borderRadius:C.r, padding:"12px 12px 12px 16px", marginBottom:12 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:900, textTransform:"uppercase", letterSpacing:.7 }}>Borrador sin terminar</div>
              <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{d.titulo}{d.sub?` · ${d.sub}`:""}</div>
              <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Guardado a las {new Date(d.at).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}{Date.now()-d.at>DIA?` · ${haceDias(d.at)}`:""}</div>
            </div>
            <button onClick={d.borrar} style={{ minHeight:44, padding:"0 12px", background:"transparent", color:C.t3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>Descartar</button>
            <button onClick={d.seguir} style={{ minHeight:44, padding:"0 16px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>Seguir</button>
          </div>
        ))}
        {/* Primero lo urgente: web por atender, atrasados y lo que se entrega hoy */}
        <div className="stats-row-sm" style={{ marginBottom:12, gridTemplateColumns:"repeat(3,1fr)" }}>
          {(() => {
            const hoy = jobs.filter(esParaHoy);
            const atrasados = jobs.filter(esAtrasado);
            return [
              { key:"web",   Icon:Globe,         n:webAtencion,      label:"Web por atender",color:webAtencion?C.orange:C.t3, bg:webAtencion?C.orangeBg:C.bg2, borde:webAtencion?`${C.orange}55`:C.bg4, ir:()=>setView("web") },
              { key:"atr",   Icon:AlertTriangle, n:atrasados.length, label:"Producción atrasada",color:atrasados.length?"#E53212":C.t3, bg:atrasados.length?C.redBg:C.bg2, borde:atrasados.length?"#5C1F14":C.bg4, ir:()=>abrirCola("atrasados") },
              { key:"hoy",   Icon:CalendarClock, n:hoy.length,       label:"Entregar hoy",   color:C.yellow, bg:C.yellowBg, borde:"#4A3F36", ir:()=>abrirCola("hoy") },
            ].map(({ key, Icon, n, label, color, bg, borde, ir }) => (
              <button key={key} onClick={ir} style={{ background:bg, border:`1px solid ${borde}`, borderRadius:C.r, padding:"12px 8px", textAlign:"center", cursor:"pointer", color:"inherit", fontFamily:"inherit", minWidth:0 }}>
                <Icon size={20} color={color} aria-hidden="true" style={{ marginBottom:4 }} />
                <div style={{ fontSize:"var(--fs-h)", fontWeight:900, color:C.t1, lineHeight:1.1 }}>{n}</div>
                <div style={{ fontSize:"var(--fs-aux)", color, fontWeight:700, marginTop:3, lineHeight:1.2 }}>{label}</div>
              </button>
            ));
          })()}
        </div>
        {/* Las etapas en el mismo orden que la cola: En cola → Imprimiendo → Listos → Para entregar */}
        <div className="stats-row-4" style={{ marginBottom:16 }}>
          {(() => { const listosL = done.filter(j=>j.jobType!=="design"), envL = shipping.filter(j=>j.jobType!=="design"); return [
            { status:"pending",  Icon:Hourglass,    label:"En cola",       count:enCola.length,   sub:enCola[0]&&`Sigue: ${enCola[0].fileName}`, color:STATUS.pending.color },
            { status:"printing", Icon:Printer,      label:"Imprimiendo",   count:soloImprimiendo.length, sub:((soloImprimiendo[0]?`${soloImprimiendo[0].fileName} · quedan ${fmtTime(soloImprimiendo[0].remaining)}`:"")+(soloPausados.length?`${soloImprimiendo[0]?" · ":""}${soloPausados.length} en pausa`:""))||null, color:C.green },
            { status:"done",     Icon:CheckCircle2, label:"Listos",        count:listosL.length,  sub:listosL[0]&&listosL[0].fileName, color:STATUS.done.color },
            { status:"shipping", Icon:Truck,        label:"Para entregar", count:envL.length,     sub:envL[0]&&(envL[0].clientName||envL[0].fileName), color:C.purple },
          ]; })().map(({ status, Icon, label, count, sub, color }) => (
            <button key={status} onClick={()=>abrirCola(status)} style={{ textAlign:"left", background:STATUS[status].bg, border:`1px solid ${STATUS[status].border}`, borderRadius:C.r, padding:"16px", cursor:"pointer", color:"inherit", fontFamily:"inherit", minWidth:0 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, fontSize:"var(--fs-aux)", color, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:10 }}><Icon size={16} aria-hidden="true" style={{ flexShrink:0 }} />{label}<ChevronRight size={16} style={{ marginLeft:"auto", opacity:.7, flexShrink:0 }} aria-hidden="true" /></div>
              <div style={{ fontSize:36, fontWeight:900, color:C.t1, lineHeight:1 }}>{count}</div>
              {sub && <div className="w3d-tit-tarjeta" style={{ fontSize:"var(--fs-sec)", color, marginTop:8, lineHeight:1.35 }}>{sub}</div>}
            </button>
          ))}
        </div>
        {/* Lo cobrado: debajo de todas las tarjetas de arriba, antes de las impresoras */}
        <div style={{ background:C.bg2, borderRadius:C.r, padding:"18px 20px", marginBottom:16, border:`1px solid ${C.bg4}`, position:"relative" }}>
          {/* Eye toggle */}
          <button onClick={()=>setShowRevenue(v=>!v)} style={{ position:"absolute", top:14, right:14, background:"rgba(255,255,255,.07)", border:"1px solid rgba(255,255,255,.12)", borderRadius:C.rSm, width:32, height:32, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", zIndex:2 }} aria-label={showRevenue?"Ocultar ingresos":"Mostrar ingresos"} title={showRevenue?"Ocultar":"Mostrar"}>
            {showRevenue
              ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D9CCC4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
              : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#D9CCC4" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="2" y1="2" x2="22" y2="22"></line><path d="M6.71 6.71A10 10 0 0 0 1 12s4 8 11 8a9.9 9.9 0 0 0 5.29-1.51"/><path d="M17.94 17.94A10 10 0 0 0 23 12s-4-8-11-8a9.9 9.9 0 0 0-5.29 1.51"/><circle cx="12" cy="12" r="3"/></svg>
            }
          </button>
          <div style={{ filter:showRevenue?"none":"blur(10px)", userSelect:showRevenue?"auto":"none", transition:"filter .25s", pointerEvents:showRevenue?"auto":"none" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
              <div>
                <div style={{ display:"flex", alignItems:"center", gap:8, fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.9, marginBottom:8 }}><Wallet size={16} aria-hidden="true" />Cobrado este mes</div>
                <div style={{ fontSize:32, fontWeight:900, color:C.t1, letterSpacing:-1 }}>{fmtMoney(cobradoMes)}</div>
                <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2 }}>adelantos + saldos cobrados al entregar</div>
              </div>
              <div style={{ textAlign:"right", paddingRight:40 }}>
                <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:4 }}>Cobrado hoy</div>
                <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.green }}>{fmtMoney(cobradoHoy)}</div>
              </div>
            </div>
            <div style={{ height:1, background:C.bg4, margin:"14px 0" }} />
            <div style={{ display:"flex", gap:20 }}>
              {[["Pedidos este mes",jobs.filter(j=>(j.createdAt||0)>=startOfMonth()).length],["Entregados este mes",jobs.filter(j=>j.status==="shipped"&&(j.shippedAt||0)>=startOfMonth()).length],["Por cobrar",fmtMoney(jobs.reduce((t,j)=>t+porCobrarDe(j),0))]].map(([l,v])=>(
                <div key={l}><div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:2 }}>{l}</div><div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>{v}</div></div>
              ))}
            </div>
          </div>
        </div>
        {!isDesktop && seccionImpresoras}
        {seccionProximas}
        {(listosSinRecoger.length>0||deudores.length>0||mantPendiente.length>0) && (<>
          {SectionLabel({color:C.yellow, dot:C.yellow, children:<>Para hacer seguimiento</>})}
          <div style={{ display:"flex", flexDirection:"column", gap:6, marginBottom:18 }}>
            {[...listosSinRecoger.map(j=>({j, tipo:"recoger"})), ...deudores.map(j=>({j, tipo:"deuda"}))].slice(0, lim("seguimiento")).map(({j, tipo})=>(
              <div key={tipo+j.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 10px 10px 14px", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.rSm }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.fileName}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                    {j.clientName ? <button onClick={()=>abrirCliente(j)} style={{ background:"none", border:"none", padding:0, minHeight:0, minWidth:0, color:C.t2, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer", textDecoration:"underline", textDecorationColor:C.bg5, textUnderlineOffset:3 }}>{j.clientName}</button> : "Sin cliente"}
                    {tipo==="recoger"
                      ? <span style={{ color:C.yellow }}> · listo {haceDias(j.endedAt)}{j.recordadoAt?` · recordado ${haceDias(j.recordadoAt)}`:""}</span>
                      : <span style={{ color:C.yellow }}> · debe {fmtMoney(saldoDe(j))} · entregado {haceDias(j.shippedAt)}</span>}
                  </div>
                </div>
                {tipo==="recoger"
                  ? (j.clientPhone && <button onClick={()=>recordarRecojo(j)} style={{ display:"flex", alignItems:"center", gap:6, background:C.waBg, color:C.wa, border:"1px solid #6B3A12", borderRadius:C.rSm, padding:"0 12px", minHeight:40, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}><MessageCircle size={16} aria-hidden="true" />Recordar</button>)
                  : <button onClick={()=>cobrarDeuda(j)} style={{ display:"flex", alignItems:"center", gap:6, background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, padding:"0 12px", minHeight:40, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", flexShrink:0 }}><Banknote size={16} aria-hidden="true" />Cobrar</button>}
              </div>
            ))}
            {mantPendiente.map(({p,t})=>(
              <div key={p.id+t.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 10px 10px 14px", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.rSm }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{t.nombre}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.yellow }}>{p.name} · mantenimiento cada {t.cada} h</div>
                </div>
                <button onClick={()=>mantHecho(p,t.id)} style={{ minHeight:40, padding:"0 12px", background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>Hecho</button>
              </div>
            ))}
            {VerMas("seguimiento", listosSinRecoger.length+deudores.length)}
          </div>
        </>)}
        {printing.length>0 && (<>
          {SectionLabel({color:C.green, dot:C.green, children:<>Imprimiendo ahora</>})}
          <div className="cards-grid">{printing.map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
        </>)}
        {shipping.length>0 && (<>
          {SectionLabel({color:C.purple, dot:C.purple, children:<>Listos para enviar</>})}
          <div className="cards-grid">{shipping.map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
        </>)}
        {jobs.length===0 && (
          <div style={{ textAlign:"center", padding:"50px 20px" }}>
            <div style={{ fontSize:60, marginBottom:16 }}><Icono e="🖨" size={48} /></div>
            <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, marginBottom:8 }}>Todo listo para empezar</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, lineHeight:1.7, marginBottom:24 }}>Agrega tu primer trabajo tocando el botón <strong style={{ color:C.t1 }}>+ Nuevo</strong> arriba</div>
            <button onClick={()=>abrirNuevoTrabajo()} style={{ padding:"14px 32px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.r, fontSize:"var(--fs-bt)", fontWeight:800, cursor:"pointer", boxShadow:`0 6px 24px rgba(241,132,27,.4)` }}>
              + Agregar primer trabajo
            </button>
          </div>
        )}
        {!isDesktop && seccionCola}
      </div>
    );
    const statsRight = isDesktop && (
      <div style={{ borderLeft:`1px solid ${C.bg4}`, paddingLeft:28 }}>
        {seccionImpresoras}
        {seccionCola}
      </div>
    );
    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1500:isTablet?900:"100%", margin:"0 auto" }}>
        <div className="dash-layout">
          {statsLeft}
          {statsRight}
        </div>
      </div>
    );
  };

  // ─── QUEUE VIEW ───────────────────────────────────────────────────────────
  const QueueView = () => {
    const fPrinter = "all";   // la Cola ya no filtra por máquina (las horas por máquina siguen en Máquinas)
    const fmtWaiting = (createdAt) => {
      if(!createdAt) return "";
      const diff = Date.now()-createdAt;
      const mins = Math.floor(diff/60000);
      const hours = Math.floor(diff/3600000);
      const days = Math.floor(diff/86400000);
      if(days>=1) return `${days}d esperando`;
      if(hours>=1) return `${hours}h esperando`;
      if(mins>=1) return `${mins}min esperando`;
      return "Recién creado";
    };

    const designJobs = jobs.filter(j=>j.jobType==="design");
    const printJobs  = jobs.filter(j=>j.jobType!=="design");
    // Cada chip cuenta exactamente lo que muestra su lista (misma regla en enFiltro)
    const atrasadosQ = jobs.filter(esAtrasado), hoyQ = jobs.filter(esParaHoy);
    // Etapas (pestañas). "listos" junta Listo + Para envío. Las alertas (atrasados / hoy) van aparte.
    const ETAPAS = [
      {key:"all",      label:"Todo",        count:printJobs.filter(j=>j.status!=="shipped").length},
      {key:"pending",  label:"En cola",     count:pending.filter(j=>j.jobType!=="design").length},
      {key:"printing", label:"Imprimiendo", count:[...printing,...paused].filter(j=>j.jobType!=="design").length},
      {key:"done",     label:"Listos",      count:done.filter(j=>j.jobType!=="design").length},
      {key:"shipping", label:"Para entregar", count:shipping.filter(j=>j.jobType!=="design").length},
      {key:"shipped",  label:"Entregados",  count:null},
      {key:"design",   label:"Diseño",      count:designJobs.filter(j=>j.status!=="shipped").length},
      {key:"cancelled",label:"Cancelados",  count:null},
    ];
    const etapaActiva = fStatus==="listos" ? "done" : fStatus;
    const SORT_OPTIONS = [
      {key:"priority", label:"Prioridad"},
      {key:"delivery", label:"Entrega"},
      {key:"created",  label:"Creación"},
      {key:"waiting",  label:"Espera"},
    ];

    // Build filtered + sorted list
    const applySort = (list) => {
      if(queueSort==="delivery") return [...list].sort((a,b)=>(a.deliveryAt||Infinity)-(b.deliveryAt||Infinity));
      if(queueSort==="created")  return [...list].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
      if(queueSort==="waiting")  return [...list].sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
      return list; // priority — already sorted
    };

    const enFiltro = (j) =>
      fStatus==="atrasados" ? esAtrasado(j)                                   // incluye diseños: también se atrasan
      : fStatus==="hoy"     ? esParaHoy(j)
      : fStatus==="design"  ? j.jobType==="design" && j.status!=="shipped"    // los entregados están en "Entregados"
      : fStatus==="all"     ? j.jobType!=="design" && j.status!=="shipped"
      : fStatus==="printing"? j.jobType!=="design" && (j.status==="printing"||j.status==="paused")
      : fStatus==="listos"  ? j.jobType!=="design" && (j.status==="done"||j.status==="shipping")
      : j.status===fStatus && j.jobType!=="design";
    const baseFiltered = jobs.filter(j=>
      (fPrinter==="all"||j.printer===fPrinter) &&
      enFiltro(j) &&
      (!queueSearch||j.fileName?.toLowerCase().includes(queueSearch.toLowerCase())||j.clientName?.toLowerCase().includes(queueSearch.toLowerCase()))
    ).sort((a,b)=>a.status==="pending"&&b.status==="pending"?(a.priority??a.createdAt??0)-(b.priority??b.createdAt??0):0);

    const sortedFiltered = applySort(baseFiltered);
    const claveCola = `cola:${fStatus}:${fPrinter}:${queueSearch}:${queueSort}`;

    const designFilter = (j) => fStatus==="design" ? j.jobType==="design" : j.jobType!=="design";
    const searchFilter = (j) => !queueSearch||j.fileName?.toLowerCase().includes(queueSearch.toLowerCase())||j.clientName?.toLowerCase().includes(queueSearch.toLowerCase());
    const printerFilter = (j) => fPrinter==="all"||j.printer===fPrinter;
    const baseJobFilter = (j) => printerFilter(j) && designFilter(j) && searchFilter(j);
    const isDesignMode = fStatus==="design";
    const KANBAN_GROUPS = [
      {key:"pending",  label:isDesignMode?"Pendiente":"Cola",         color:C.yellow,  dot:C.yellow,  jobs:applySort(pending.filter(baseJobFilter))},
      {key:"printing", label:isDesignMode?"En diseño":"Imprimiendo",  color:isDesignMode?"#E9521E":C.green, dot:isDesignMode?"#E9521E":C.green, jobs:applySort([...printing,...paused].filter(baseJobFilter))},
      {key:"done",     label:isDesignMode?"Diseño listo":"Listo",     color:C.t2,      dot:C.t3,      jobs:applySort(done.filter(baseJobFilter))},
      {key:"shipping", label:isDesignMode?"Enviando":"Envío",         color:C.purple,  dot:C.purple,  jobs:applySort(shipping.filter(baseJobFilter))},
      {key:"shipped",  label:isDesignMode?"Entregado":"Entregados",   color:C.teal,    dot:C.teal,    jobs:applySort(shipped.filter(baseJobFilter))},
    ];

    const quickAction = (job) => {
      const isDes = job.jobType==="design";
      if(job.status==="pending")  return {label:"Iniciar",   fn:()=>startJ(job),           bg:C.orange,  color:"#191513"};
      if(job.status==="printing") return {label:isDes?"Terminado":"Listo", fn:()=>completeJ(job.id), bg:"#E9521E", color:"#191513"};
      if(job.status==="paused")   return {label:"Reanudar",  fn:()=>resumeJ(job.id),       bg:C.orange,  color:"#191513"};
      if(job.status==="done"&&isDes) return {label:"Imprimir", fn:()=>pasarAImpresion(job), bg:C.orange, color:"#191513"};
      if(job.status==="done")     return {label:"Enviar",    fn:()=>toShipJ(job.id),       bg:"#FFF0DE", color:"#191513"};
      if(job.status==="shipping") return {label:"Entregado", fn:()=>shippedJ(job.id,job),  bg:"#FFF7F3", color:"#191513"};
      return null;
    };


    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1500:isTablet?900:"100%", margin:"0 auto" }}>

        {/* ── 1. ETAPAS: en qué parte del proceso está cada trabajo ── */}
        <div role="tablist" aria-label="Etapa" style={{ display:"flex", gap:4, background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:4, marginBottom:12, overflowX:"auto" }}>
          {ETAPAS.map(e=>{ const on = etapaActiva===e.key; return (
            <button key={e.key} role="tab" aria-selected={on} onClick={()=>{ setFStatus(e.key); setSortMode(false); }} style={{ flex:"1 0 auto", display:"flex", alignItems:"center", justifyContent:"center", gap:6, minHeight:44, padding:isMobile?"0 10px":"0 12px", borderRadius:C.rMd, border:"none", cursor:"pointer", whiteSpace:"nowrap", fontSize:isMobile?15:16, fontWeight:on?900:700, background:on?C.orange:"transparent", color:on?"#191513":C.t2 }}>
              {e.label}{e.count>0 && <span style={{ fontSize:"var(--fs-aux)", fontWeight:900, minWidth:22, padding:"1px 6px", borderRadius:C.rPill, background:on?"rgba(25,21,19,.18)":C.bg4, color:on?"#191513":C.t2 }}>{e.count}</span>}
            </button>); })}
        </div>

        {/* ── 2. ALERTAS: solo si hay algo urgente ── */}
        {(atrasadosQ.length>0||hoyQ.length>0||fStatus==="atrasados"||fStatus==="hoy") && (
          <div style={{ display:"flex", gap:8, marginBottom:12, flexWrap:"wrap" }}>
            {[["atrasados",AlertTriangle,"con producción atrasada",atrasadosQ.length,"#E53212",C.redBg,"#5C1F14"],["hoy",CalendarClock,"para entregar hoy",hoyQ.length,C.yellow,C.yellowBg,"#4A3F36"]].filter(([k,,,n])=>n>0||fStatus===k).map(([k,Ic,txt,n,col,bg,bd])=>{ const on=fStatus===k; return (
              <button key={k} onClick={()=>{ setFStatus(on?"all":k); setQueueSort(on?"priority":"delivery"); setSortMode(false); }} aria-pressed={on} style={{ display:"flex", alignItems:"center", gap:8, minHeight:40, padding:"0 14px", borderRadius:C.rPill, cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:on?col:bg, color:on?"#191513":col, border:`1px solid ${on?col:bd}` }}>
                <Ic size={16} aria-hidden="true" />{n} {txt}{on && <X size={15} aria-label="Quitar filtro" />}
              </button>); })}
          </div>
        )}

        {/* ── 3. BUSCAR + VISTA + FILTROS ── */}
        <div style={{ display:"flex", gap:8, marginBottom:10, flexWrap:"nowrap" }}>
          <div style={{ flex:"1 1 160px", minWidth:0, position:"relative" }}>
            <Search size={17} color={C.t3} aria-hidden="true" style={{ position:"absolute", left:13, top:"50%", transform:"translateY(-50%)" }} />
            <input aria-label="Buscar en la cola" style={{ ...inputSt, paddingLeft:40, background:C.bg3, borderColor:queueSearch?C.orange:C.bg5, fontSize:"var(--fs-base)" }} placeholder={isMobile ? "Buscar…" : "Buscar producto o cliente"} value={queueSearch} onChange={e=>setQueueSearch(e.target.value)} />
            {queueSearch && <button onClick={()=>setQueueSearch("")} aria-label="Borrar búsqueda" style={{ position:"absolute", right:6, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:C.t3, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={17} aria-hidden="true" /></button>}
          </div>
          {!isMobile && <div role="radiogroup" aria-label="Cómo ver" style={{ display:"flex", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:3, gap:2, flex:"0 0 auto" }}>
            {[["detail","Tarjetas"],["summary","Lista"],["calendar","Semana"]].map(([k,l])=>(
              <button key={k} role="radio" aria-checked={queueViewMode===k} onClick={()=>{ setQueueViewMode(k); setSortMode(false); }} style={{ flex:1, minHeight:38, padding:"0 12px", borderRadius:C.rXs, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, whiteSpace:"nowrap", background:queueViewMode===k?C.bg5:"transparent", color:queueViewMode===k?C.t1:C.t3 }}>{l}</button>
            ))}
          </div>}
          <button onClick={()=>setVerFiltros(v=>!v)} aria-expanded={verFiltros} aria-label="Vista y orden" title="Vista y orden" style={{ display:"flex", alignItems:"center", gap:6, minHeight:44, minWidth:44, justifyContent:"center", padding:isMobile?"0 10px":"0 14px", borderRadius:C.rSm, cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, whiteSpace:"nowrap", background:verFiltros||queueSort!=="priority"?C.orangeBg:C.bg3, color:verFiltros||queueSort!=="priority"?C.orange:C.t2, border:`1px solid ${verFiltros||queueSort!=="priority"?C.orange+"66":C.bg5}` }}>
            {isMobile ? <SlidersHorizontal size={18} aria-hidden="true" /> : "Ordenar"}{queueSort!=="priority" && <span style={{ fontSize:"var(--fs-aux)", fontWeight:900, background:C.orange, color:"#191513", borderRadius:C.rPill, padding:"0 6px" }}>1</span>}
            {!isMobile && <ChevronDown size={16} aria-hidden="true" style={{ transform:verFiltros?"rotate(180deg)":"none", transition:"transform .2s" }} />}
          </button>
        </div>
        {verFiltros && (
          <div style={{ display:"grid", gridTemplateColumns:isMobile?"1fr":"1fr auto", gap:10, alignItems:"end", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"12px 14px", marginBottom:10 }}>
            {isMobile && <div><div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t3, textTransform:"uppercase", letterSpacing:.6, marginBottom:6 }}>Ver como</div><div role="radiogroup" aria-label="Cómo ver" style={{ display:"flex", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:3, gap:2, flex:"1 1 auto" }}>
            {[["detail","Tarjetas"],["summary","Lista"],["calendar","Semana"]].map(([k,l])=>(
              <button key={k} role="radio" aria-checked={queueViewMode===k} onClick={()=>{ setQueueViewMode(k); setSortMode(false); }} style={{ flex:1, minHeight:38, padding:"0 12px", borderRadius:C.rXs, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, whiteSpace:"nowrap", background:queueViewMode===k?C.bg5:"transparent", color:queueViewMode===k?C.t1:C.t3 }}>{l}</button>
            ))}
          </div></div>}
            <label style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t3, textTransform:"uppercase", letterSpacing:.6 }}>Ordenar por
              <select value={queueSort} onChange={e=>setQueueSort(e.target.value)} style={{ ...inputSt, marginTop:6, fontSize:"var(--fs-base)", textTransform:"none", letterSpacing:0 }}>
                <option value="priority">Orden de impresión</option>
                <option value="delivery">Fecha de entrega (la más próxima primero)</option>
                <option value="waiting">Los que más esperan</option>
                <option value="created">Los más nuevos</option>
              </select>
            </label>
            {queueSort!=="priority" && <button onClick={()=>setQueueSort("priority")} style={{ minHeight:46, padding:"0 14px", background:"transparent", color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>Volver al orden de impresión</button>}
          </div>
        )}
        {!verFiltros && queueSort!=="priority" && (
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:10 }}>
            {queueSort!=="priority" && <>Ordenado por <b style={{ color:C.t1 }}>{({delivery:"fecha de entrega",waiting:"espera",created:"más nuevos"})[queueSort]}</b></>}
          </div>
        )}
        <div style={{ height:6 }} />

        {/* ── CALENDAR VIEW ── */}
        {/* ── CANCELADOS: lo que no se hizo, con lo que pasó con el adelanto ── */}
        {fStatus==="cancelled" && (()=>{
          const l = cancelados.filter(searchFilter);
          if (!l.length) return <Empty icon="🔍" title={queueSearch?"Sin resultados":"Ningún pedido cancelado"} sub={queueSearch?`Nada coincide con "${queueSearch}"`:"Para cancelar uno, abrí el pedido y tocá el tacho"} />;
          return (<><div className="cards-grid">{l.slice(0, lim("cancelados")).map(j => (
            <div key={j.id} style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:16 }}>
              <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>{j.fileName}{Number(j.quantity)>1?` ×${j.quantity}`:""}</div>
              <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2 }}>{[vNom(j.clientName), j.canceladoAt && `cancelado ${new Date(j.canceladoAt).toLocaleDateString("es-ES",{day:"numeric",month:"short"})}`].filter(Boolean).join(" · ")}</div>
              <div style={{ fontSize:"var(--fs-sec)", color:C.t2, marginTop:8 }}>{Number(j.precioAntes)>0?`Era de ${fmtMoney(j.precioAntes)} · `:""}{j.adelantoDevuelto===true?`devolviste ${fmtMoney(j.adelantoAntes)}`:Number(j.deposit)>0?<b style={{ color:C.orange }}>te quedaste {fmtMoney(j.deposit)}</b>:"sin adelanto"}</div>
              <div style={{ display:"flex", gap:8, marginTop:12 }}>
                <button onClick={()=>recuperarCancelado(j)} style={{ flex:1, minHeight:44, display:"flex", alignItems:"center", justifyContent:"center", gap:6, background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}><Undo2 size={16} aria-hidden="true" />Volver a la cola</button>
                <button onClick={()=>setConfirmDel(j.id)} aria-label={`Eliminar ${j.fileName}`} style={{ width:44, minHeight:44, background:C.redBg, color:C.red, border:"1px solid #4A1A10", borderRadius:C.rSm, cursor:"pointer" }}><Icono e="🗑" /></button>
              </div>
            </div>))}</div>{VerMas("cancelados", l.length)}</>);
        })()}
        {fStatus!=="cancelled" && queueViewMode==="calendar" && (()=>{
          const DAYS_ES = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"];
          const MONTHS_ES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];

          // Build week starting on Monday
          const now = new Date();
          const dayOfWeek = now.getDay(); // 0=Sun
          const monday = new Date(now);
          monday.setDate(now.getDate() - (dayOfWeek===0?6:dayOfWeek-1) + queueWeekOffset*7);
          monday.setHours(0,0,0,0);

          const weekDays = Array.from({length:7},(_,i)=>{
            const d = new Date(monday);
            d.setDate(monday.getDate()+i);
            return d;
          });

          const weekStart = weekDays[0].getTime();
          const weekEnd   = weekDays[6].getTime()+86399999;

          const isToday = (d) => {
            const t=new Date();
            return d.getDate()===t.getDate()&&d.getMonth()===t.getMonth()&&d.getFullYear()===t.getFullYear();
          };

          // Month range label for header
          const m0 = weekDays[0], m6 = weekDays[6];
          const weekLabel = m0.getMonth()===m6.getMonth()
            ? `${m0.getDate()}–${m6.getDate()} ${MONTHS_ES[m0.getMonth()]} ${m0.getFullYear()}`
            : `${m0.getDate()} ${MONTHS_ES[m0.getMonth()]} – ${m6.getDate()} ${MONTHS_ES[m6.getMonth()]} ${m6.getFullYear()}`;

          // Jobs per day: deliveryAt falls in that day
          const jobsForDay = (d) => {
            const ds = d.getTime(), de = ds+86399999;
            return jobs.filter(j=>j.deliveryAt&&j.deliveryAt>=ds&&j.deliveryAt<=de&&j.status!=="shipped");
          };

          // Jobs with no deliveryAt but created this week
          const unscheduled = jobs.filter(j=>!j.deliveryAt&&j.createdAt>=weekStart&&j.createdAt<=weekEnd&&j.status!=="shipped");

          // Summary counts for the week
          const weekJobs = jobs.filter(j=>j.deliveryAt&&j.deliveryAt>=weekStart&&j.deliveryAt<=weekEnd);
          const weekRevenue = weekJobs.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
          const overdueCount = jobs.filter(esAtrasado).length;

          return (
            <div>
              {/* Week navigation header */}
              <div style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, padding:"12px 16px", marginBottom:12 }}>
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
                  <button onClick={()=>setQueueWeekOffset(v=>v-1)} style={{ width:36, height:36, borderRadius:C.rSm, background:C.bg3, border:`1px solid ${C.bg5}`, color:C.t1, fontSize:"var(--fs-card)", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:900 }}>‹</button>
                  <div style={{ textAlign:"center" }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>{weekLabel}</div>
                    {queueWeekOffset===0 && <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, marginTop:2 }}>SEMANA ACTUAL</div>}
                    {queueWeekOffset!==0 && <button onClick={()=>setQueueWeekOffset(0)} style={{ fontSize:"var(--fs-aux)", color:C.blue, background:"none", border:"none", cursor:"pointer", fontWeight:700, marginTop:2 }}>Volver a hoy</button>}
                  </div>
                  <button onClick={()=>setQueueWeekOffset(v=>v+1)} style={{ width:36, height:36, borderRadius:C.rSm, background:C.bg3, border:`1px solid ${C.bg5}`, color:C.t1, fontSize:"var(--fs-card)", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", fontWeight:900 }}>›</button>
                </div>
                {/* Week stats */}
                <div style={{ display:"flex", gap:12, justifyContent:"center" }}>
                  <div style={{ textAlign:"center" }}>
                    <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>{weekJobs.length}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700 }}>entregas</div>
                  </div>
                  <div style={{ width:1, background:C.bg5 }} />
                  <div style={{ textAlign:"center" }}>
                    <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.green }}>{weekRevenue>0?`Bs.${weekRevenue.toFixed(0)}`:"-"}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700 }}>esperado</div>
                  </div>
                  {overdueCount>0 && <>
                    <div style={{ width:1, background:C.bg5 }} />
                    <div style={{ textAlign:"center" }}>
                      <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.red }}>{overdueCount}</div>
                      <div style={{ fontSize:"var(--fs-aux)", color:C.red, fontWeight:700 }}>vencidos</div>
                    </div>
                  </>}
                </div>
              </div>

              {/* Day columns grid */}
              <div style={{ display:"grid", gridTemplateColumns:"repeat(7,1fr)", gap:4, marginBottom:12 }}>
                {weekDays.map((d,di)=>{
                  const dayJobs = jobsForDay(d);
                  const today = isToday(d);
                  const isPast = d.getTime()<startOfDay()&&!today;
                  return (
                    <div key={di} style={{ background:today?`${C.orange}11`:C.bg2, borderRadius:C.rSm, border:`1.5px solid ${today?C.orange:C.bg4}`, overflow:"hidden", minHeight:80 }}>
                      {/* Day header */}
                      <div style={{ padding:"6px 4px", textAlign:"center", borderBottom:`1px solid ${today?C.orange+"33":C.bg4}`, background:today?`${C.orange}22`:C.bg3 }}>
                        <div style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:today?C.orange:isPast?C.t4:C.t3, textTransform:"uppercase", letterSpacing:.5 }}>{DAYS_ES[d.getDay()]}</div>
                        <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:today?C.orange:isPast?C.t4:C.t1, marginTop:1 }}>{d.getDate()}</div>
                        {dayJobs.length>0 && <div style={{ fontSize:"var(--fs-aux)", color:today?C.orange:C.t4, fontWeight:700, marginTop:1 }}>{dayJobs.length} pedido{dayJobs.length!==1?"s":""}</div>}
                      </div>
                      {/* Jobs in day */}
                      <div style={{ padding:"4px 3px", display:"flex", flexDirection:"column", gap:3 }}>
                        {dayJobs.length===0 && <div style={{ height:20 }} />}
                        {dayJobs.slice(0,4).map(job=>{
                          const st=STATUS[job.status]||STATUS.pending;
                          const action=quickAction(job);
                          return (
                            <div key={job.id} onClick={()=>{ setQueueViewMode("detail"); goToJob(job.id); }} style={{ background:st.bg, border:`1px solid ${st.border}`, borderRadius:C.rXs, padding:"4px 6px", cursor:"pointer" }}>
                              <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:st.color, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{job.fileName}</div>
                              {job.clientName && <div style={{ fontSize:"var(--fs-aux)", color:C.t4, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{vNom(job.clientName)}</div>}
                              {job.price && <div style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800 }}>Bs.{Number(job.price).toFixed(0)}</div>}
                              <div style={{ display:"flex", alignItems:"center", gap:3, marginTop:2 }}>
                                <div style={{ width:5, height:5, borderRadius:"50%", background:st.dot, flexShrink:0 }} />
                                <span style={{ fontSize:7, color:st.color, fontWeight:700 }}>{st.label}</span>
                              </div>
                            </div>
                          );
                        })}
                        {dayJobs.length>4 && <div style={{ fontSize:"var(--fs-aux)", color:C.t4, textAlign:"center", fontWeight:700 }}>+{dayJobs.length-4} más</div>}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Unscheduled this week */}
              {unscheduled.length>0 && (
                <div style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, overflow:"hidden", marginBottom:12 }}>
                  <div style={{ padding:"10px 14px", background:C.bg3, borderBottom:`1px solid ${C.bg4}`, display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t3, textTransform:"uppercase", letterSpacing:.7 }}>Sin fecha de entrega esta semana</span>
                    <span style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700 }}>{unscheduled.length}</span>
                  </div>
                  {unscheduled.slice(0,5).map((job,i)=>{
                    const st=STATUS[job.status]||STATUS.pending;
                    const action=quickAction(job);
                    return (
                      <div key={job.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", borderBottom:i<Math.min(unscheduled.length,5)-1?`1px solid ${C.bg4}`:"none" }}>
                        <div style={{ width:7, height:7, borderRadius:"50%", background:st.dot, flexShrink:0 }} />
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{job.fileName}</div>
                          <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{job.clientName||"Sin cliente"} · {st.label}</div>
                        </div>
                        {action && <button onClick={action.fn} style={{ padding:"8px 12px", background:action.bg, color:action.color, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>{action.label}</button>}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Overdue */}
              {overdueCount>0 && (
                <div style={{ background:C.redBg, borderRadius:C.r, border:"1px solid #4A1A10", overflow:"hidden", marginBottom:12 }}>
                  <div style={{ padding:"10px 14px", borderBottom:"1px solid #4A1A10", display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.red, textTransform:"uppercase", letterSpacing:.7 }}>Entregas vencidas</span>
                    <span style={{ fontSize:"var(--fs-aux)", color:C.red, fontWeight:700 }}>{overdueCount}</span>
                  </div>
                  {jobs.filter(esAtrasado).map((job,i,arr)=>{
                    const diff=Date.now()-job.deliveryAt;
                    const days=Math.floor(diff/86400000);
                    const hours=Math.floor(diff/3600000);
                    const action=quickAction(job);
                    return (
                      <div key={job.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", borderBottom:i<arr.length-1?"1px solid #4A1A10":"none" }}>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{job.fileName}</div>
                          <div style={{ fontSize:"var(--fs-aux)", color:"#E53212" }}>{job.clientName||"Sin cliente"} · hace {days>0?`${days}d`:`${hours}h`}</div>
                        </div>
                        {action && <button onClick={action.fn} style={{ padding:"8px 12px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>{action.label}</button>}
                      </div>
                    );
                  })}
                </div>
              )}

              {weekJobs.length===0&&unscheduled.length===0&&overdueCount===0 && <Empty icon="📅" title="Semana libre" sub="No hay entregas programadas para esta semana" />}
            </div>
          );
        })()}

        {/* ── SUMMARY VIEW (Kanban) ── */}
        {fStatus!=="cancelled" && queueViewMode==="summary" && (
          <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
            {KANBAN_GROUPS.filter(g=>fStatus==="design"||fStatus==="all"||g.key===fStatus||(fStatus==="listos"&&(g.key==="done"||g.key==="shipping"))||((g.key==="printing"||g.key==="paused")&&(fStatus==="printing"||fStatus==="paused"))).map(group=>(
              group.jobs.length===0 ? null :
              <div key={group.key} style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, overflow:"hidden" }}>
                {/* Group header */}
                <div style={{ display:"flex", alignItems:"center", gap:8, padding:"12px 16px", borderBottom:`1px solid ${C.bg4}`, background:C.bg3 }}>
                  <div style={{ width:8, height:8, borderRadius:"50%", background:group.dot, flexShrink:0 }} />
                  <span style={{ fontSize:"var(--fs-aux)", fontWeight:900, color:group.color, textTransform:"uppercase", letterSpacing:.7 }}>{group.label}</span>
                  <span style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700, marginLeft:"auto" }}>{group.jobs.length} trabajo{group.jobs.length!==1?"s":""}</span>
                </div>
                {/* Compact job rows */}
                {group.jobs.slice(0, lim(`grupo:${group.key}:${fStatus}:${fPrinter}:${queueSearch}`)).map((job,i)=>{
                  const printer = printers.find(x=>x.id===job.printer);
                  const qty = Number(job.quantity)||1;
                  const action = quickAction(job);
                  const waitingStr = group.key==="pending" ? fmtWaiting(job.createdAt) : null;
                  const isLateDelivery = esAtrasado(job);
                  return (
                    <div key={job.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 16px", borderBottom:i<group.jobs.length-1?`1px solid ${C.bg4}`:"none" }}>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                          {isLateDelivery && <span style={{ fontSize:"var(--fs-aux)", color:C.red }}><Icono e="⚠️" size={14} /></span>}
                          <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{job.fileName}</div>
                          {qty>1 && <span style={{ fontSize:"var(--fs-aux)", color:C.purple, fontWeight:800, flexShrink:0 }}>×{qty}</span>}
                        </div>
                        <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                          {job.clientName && <span style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{vNom(job.clientName)}</span>}
                          {printer && <span style={{ fontSize:"var(--fs-aux)", color:C.t4 }}>· {printer.name.replace("Creality ","")}</span>}
                          {waitingStr && <span style={{ fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:700 }}>· {waitingStr}</span>}
                          {job.price && <span style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800, marginLeft:"auto" }}>Bs.{Number(job.price).toFixed(0)}</span>}
                        </div>
                      </div>
                      {action && (
                        <button onClick={action.fn} style={{ padding:"8px 14px", background:action.bg, color:action.color, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", flexShrink:0, whiteSpace:"nowrap" }}>
                          {action.label}
                        </button>
                      )}
                    </div>
                  );
                })}
                {VerMas(`grupo:${group.key}:${fStatus}:${fPrinter}:${queueSearch}`, group.jobs.length)}
              </div>
            ))}
            {KANBAN_GROUPS.every(g=>g.jobs.length===0) && <Empty icon="🔍" title="Nada aquí" sub="Cambia los filtros o agrega un trabajo nuevo" />}
          </div>
        )}

        {/* ── DETAIL VIEW: separado por secciones ── */}
        {fStatus!=="cancelled" && queueViewMode==="detail" && (()=>{
          const pintar = (lista, clave) => { const rendered = new Set(); return (<>
            <div className="cards-grid">{lista.slice(0, lim(clave)).map(j=>{
              if(j.orderId) {
                if(rendered.has(j.orderId)) return null;
                rendered.add(j.orderId);
                return <Fragment key={j.orderId}>{OrderGroup({ orderId:j.orderId, jobs:lista.filter(x=>x.orderId===j.orderId) })}</Fragment>;
              }
              return (
                <div key={j.id}>
                  {j.status==="pending"&&queueSort==="waiting"&&j.createdAt&&<div style={{ fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:700, marginBottom:4, paddingLeft:4 }}>{fmtWaiting(j.createdAt)}</div>}
                  {JobCard({job:j})}
                </div>
              );
            })}</div>{VerMas(clave, lista.length)}</>); };
          const Cabecera = ({ titulo, sub, color, n, extra }) => (
            <div style={{ display:"flex", alignItems:"center", gap:10, margin:"6px 0 12px", flexWrap:"wrap" }}>
              <span style={{ width:10, height:10, borderRadius:"50%", background:color, flexShrink:0 }} />
              <h2 style={{ margin:0, fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{titulo} <span style={{ color:C.t3, fontWeight:800 }}>· {n}</span></h2>
              {sub && <span style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>{sub}</span>}
              <div style={{ flex:1, height:1, background:C.bg4, minWidth:20 }} />
              {extra}
            </div>
          );
          const pendientesVis = pending.filter(j=>j.jobType!=="design"&&(fPrinter==="all"||j.printer===fPrinter));
          const botonOrden = pendientesVis.length>1 && queueSort==="priority" && !queueSearch && (
            <button onClick={()=>setSortMode(v=>!v)} style={{ minHeight:38, padding:"0 14px", borderRadius:C.rPill, border:`1px solid ${sortMode?C.orange:C.bg5}`, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", background:sortMode?C.orange:C.bg3, color:sortMode?"#191513":C.t2 }}>{sortMode?"Listo":"Cambiar orden"}</button>
          );
          if (sortMode) return (<>
            <Cabecera titulo="En cola" sub="El #1 es el próximo en imprimirse. Usá ▲▼." color={C.yellow} n={pendientesVis.length} extra={botonOrden} />
            <div className="cards-grid">{pendientesVis.map((j,i)=><div key={j.id}>{JobCard({job:j, showPriority:true, idx:i, total:pendientesVis.length})}</div>)}</div>
          </>);
          if (sortedFiltered.length===0) return <Empty icon="🔍" title={queueSearch?"Sin resultados":"Nada en esta etapa"} sub={queueSearch?`Nada coincide con "${queueSearch}"`:"Elegí otra etapa arriba o agregá un trabajo con +"} />;
          // "Todo" e "Imprimiendo/Diseño": se muestran por secciones. Lo demás, lista simple.
          if (["all","design"].includes(fStatus)) {
            const des = fStatus==="design";
            const secciones = [
              { k:"pen", titulo:des?"Por empezar":"En cola", sub:queueSort==="priority"?"en orden de impresión":null, color:C.yellow, lista:sortedFiltered.filter(j=>j.status==="pending"), extra:des?null:botonOrden },
              { k:"act", titulo:des?"En diseño":"Imprimiendo ahora", color:C.green, lista:sortedFiltered.filter(j=>["printing","paused"].includes(j.status)) },
              { k:"lis", titulo:des?"Diseño listo":"Listos", sub:des?null:"terminados, falta prepararlos para entregar", color:STATUS.done.dot, lista:sortedFiltered.filter(j=>j.status==="done") },
              { k:"env", titulo:"Para entregar", sub:"preparados, esperando que los recojan o se envíen", color:C.purple, lista:sortedFiltered.filter(j=>j.status==="shipping") },
            ].filter(x=>x.lista.length);
            return secciones.map(x=>(
              <section key={x.k} style={{ marginBottom:22 }}>
                <Cabecera titulo={x.titulo} sub={x.sub} color={x.color} n={x.lista.length} extra={x.extra} />
                {pintar(x.lista, `${claveCola}:${x.k}`)}
              </section>
            ));
          }
          return (<>
            {fStatus==="pending" && <Cabecera titulo="En cola" sub={queueSort==="priority"?"en orden de impresión":null} color={C.yellow} n={sortedFiltered.length} extra={botonOrden} />}
            {pintar(sortedFiltered, claveCola)}
          </>);
        })()}
      </div>
    );
  };

  // ─── SHIPPING VIEW ────────────────────────────────────────────────────────
  const ShippingView = () => {

    const applySearch = (list) => {
      if(!shipSearch.trim()) return list;
      const q = shipSearch.toLowerCase();
      return list.filter(j =>
        j.fileName?.toLowerCase().includes(q) ||
        j.clientName?.toLowerCase().includes(q)
      );
    };

    // Sort both lists by date desc
    // Por entregar = listos en el taller + marcados para envío (lo mismo que cuenta la tarjeta de Inicio)
    const porEntregarL = [...shipping, ...done].filter(j=>j.jobType!=="design");   // un diseño listo pasa a impresión, no a entrega
    const pendingSorted = applySearch([...porEntregarL].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)));
    const deliveredSorted = applySearch([...shipped].sort((a,b)=>(b.shippedAt||b.createdAt||0)-(a.shippedAt||a.createdAt||0)));

    // Group delivered by date
    const groupByDate = (list) => {
      const groups = {};
      list.forEach(j => {
        const d = new Date(j.shippedAt||j.createdAt||0);
        const key = d.toLocaleDateString("es-ES",{weekday:"long",day:"2-digit",month:"long",year:"numeric"});
        if(!groups[key]) groups[key] = [];
        groups[key].push(j);
      });
      return Object.entries(groups);
    };

    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1500:isTablet?900:"100%", margin:"0 auto" }}>

        {/* Stats cards */}
        <div style={{ display:"grid", gridTemplateColumns: isDesktop?"1fr 1fr 1fr":"1fr 1fr", gap:10, marginBottom:14 }}>
          <div onClick={()=>setShipFilter("pending")} style={{ background:STATUS.shipping.bg, border:`2px solid ${shipFilter==="pending"?C.purple:STATUS.shipping.border}`, borderRadius:C.r, padding:"18px", cursor:"pointer", transition:"border-color .15s" }}>
            <div style={{ fontSize:32, fontWeight:900, color:C.t1 }}>{porEntregarL.length}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.purple, fontWeight:800, marginTop:6 }}>Por entregar</div>
            {shipFilter==="pending" && <div style={{ width:28, height:3, background:C.purple, borderRadius:3, marginTop:8 }} />}
          </div>
          <div onClick={()=>setShipFilter("shipped")} style={{ background:STATUS.shipped.bg, border:`2px solid ${shipFilter==="shipped"?C.teal:STATUS.shipped.border}`, borderRadius:C.r, padding:"18px", cursor:"pointer", transition:"border-color .15s" }}>
            <div style={{ fontSize:32, fontWeight:900, color:C.t1 }}>{shipped.length}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.teal, fontWeight:800, marginTop:6 }}>Ya entregados</div>
            {shipFilter==="shipped" && <div style={{ width:28, height:3, background:C.teal, borderRadius:3, marginTop:8 }} />}
          </div>
          {deudores.length>0 && (
          <div onClick={()=>setShipFilter("deben")} style={{ background:C.yellowBg, border:`2px solid ${shipFilter==="deben"?C.yellow:"#4A3F36"}`, borderRadius:C.r, padding:"18px", cursor:"pointer", transition:"border-color .15s" }}>
            <div style={{ fontSize:32, fontWeight:900, color:C.t1 }}>{fmtMoney(deudores.reduce((t,j)=>t+saldoDe(j),0))}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:800, marginTop:6 }}>Te deben · {deudores.length} entrega{deudores.length!==1?"s":""}</div>
            {shipFilter==="deben" && <div style={{ width:28, height:3, background:C.yellow, borderRadius:3, marginTop:8 }} />}
          </div>
          )}
        </div>

        {/* Search bar */}
        <div style={{ position:"relative", marginBottom:14 }}>
          <div style={{ position:"absolute", left:14, top:"50%", transform:"translateY(-50%)", fontSize:"var(--fs-bt)", pointerEvents:"none" }}><Icono e="🔍" size={17} /></div>
          <input
            style={{ width:"100%", background:C.bg2, border:`1.5px solid ${shipSearch?C.orange:C.bg4}`, borderRadius:C.r, padding:"12px 14px 12px 42px", fontSize:"var(--fs-base)", color:C.t1, outline:"none", boxSizing:"border-box", transition:"border-color .15s" }}
            placeholder="Buscar por producto o cliente..."
            value={shipSearch}
            onChange={e=>setShipSearch(e.target.value)}
          />
          {shipSearch && (
            <button onClick={()=>setShipSearch("")} style={{ position:"absolute", right:12, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:C.t3, fontSize:"var(--fs-card)", cursor:"pointer" }}>✕</button>
          )}
        </div>

        {/* Results count when searching */}
        {shipSearch.trim() && (
          <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:10, fontWeight:700 }}>
            {(shipFilter==="pending"?pendingSorted:shipFilter==="deben"?applySearch(deudores):deliveredSorted).length} resultado{(shipFilter==="pending"?pendingSorted:shipFilter==="deben"?applySearch(deudores):deliveredSorted).length!==1?"s":""} para "{shipSearch}"
          </div>
        )}

        {shipFilter==="deben" && (
          applySearch(deudores).length===0
            ? <Empty icon="💰" title="Nadie te debe" sub="Cuando entregues algo sin cobrar el saldo, aparece aquí" />
            : <div className="cards-grid">{applySearch(deudores).map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
        )}
        {/* Pending list */}
        {shipFilter==="pending" && (
          pendingSorted.length===0
            ? <Empty icon="📦" title={shipSearch?"Sin resultados":"No hay envíos pendientes"} sub={shipSearch?`Ningún pedido coincide con "${shipSearch}"`:"Cuando un trabajo esté listo para enviar, aparecerá aquí"} />
            : <div className="cards-grid">{pendingSorted.map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
        )}

        {/* Delivered list — grouped by date */}
        {shipFilter==="shipped" && (
          deliveredSorted.length===0
            ? <Empty icon="🚚" title={shipSearch?"Sin resultados":"Sin entregas aún"} sub={shipSearch?`Ningún pedido coincide con "${shipSearch}"`:"Los trabajos marcados como entregados aparecerán aquí"} />
            : shipSearch.trim()
              ? <><div className="cards-grid">{deliveredSorted.slice(0, lim("envios:"+shipSearch)).map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>{VerMas("envios:"+shipSearch, deliveredSorted.length)}</>
              : <>{groupByDate(deliveredSorted.slice(0, lim("envios"))).map(([dateLabel, dayJobs])=>(
                  <div key={dateLabel} style={{ marginBottom:20 }}>
                    <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
                      <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.teal, textTransform:"capitalize" }}>{dateLabel}</div>
                      <div style={{ flex:1, height:1, background:C.bg4 }} />
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:700 }}>
                        {dayJobs.length} entrega{dayJobs.length!==1?"s":""} · Bs. {dayJobs.reduce((s,j)=>s+Number(j.price||0),0).toFixed(0)}
                      </div>
                    </div>
                    <div className="cards-grid">{dayJobs.map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
                  </div>
                ))}{VerMas("envios", deliveredSorted.length)}</>
        )}
      </div>
    );
  };

  // ─── CLIENTS VIEW ─────────────────────────────────────────────────────────
  const ClientsView = () => {
    if (selectedClient) {
      const c = clients.find(x=>x.key===selectedClient);
      if (!c) return null;
      const wa = c.phone ? `https://wa.me/${c.phone.replace(/\D/g,"")}` : null;
      const totalPending = c.jobs.reduce((s,j)=>s+porCobrarDe(j),0);
      const desde = Math.min(...c.jobs.map(j=>j.createdAt||Date.now()));
      const conteo = {}; c.jobs.forEach(j=>{ const n=(j.fileName||"").replace(/\s*\(copia\)$/,"").trim(); if(n) conteo[n]=(conteo[n]||0)+(Number(j.quantity)||1); });
      const favoritos = Object.entries(conteo).sort((a,b)=>b[1]-a[1]).slice(0,3);
      const debeC = c.jobs.filter(j=>j.status==="shipped"&&j.debe&&saldoDe(j)>0);
      const sinRecogerC = c.jobs.filter(sinRecoger);
      const nuevoPedido = () => abrirNuevoTrabajo({ clientName:c.name, clientPhone:c.phone||"" });
      return (
        <div className="view-pad" style={{ maxWidth:isDesktop?1000:isTablet?700:"100%", margin:"0 auto" }}>
          <button onClick={()=>setSelectedClient(null)} style={{ background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:"10px 16px", fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer", marginBottom:16 }}>← Volver</button>
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"20px", marginBottom:14, border:`1px solid ${C.bg4}` }}>
            <div style={{ display:"flex", alignItems:"center", gap:14, marginBottom:18 }}>
              <div style={{ width:54, height:54, borderRadius:"50%", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-card-l)", fontWeight:900, color:"#191513", flexShrink:0 }}>{initials(c.name)}</div>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1 }}>{vNom(c.name)}</div>
                {c.phone && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2 }}>{vTel(c.phone)}</div>}
              </div>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:isMobile?"1fr 1fr":"repeat(4,1fr)", gap:8, marginBottom:14 }}>
              {[["Sellos",<span style={{ display:"inline-flex", alignItems:"center", gap:6 }}><PuntosSellos n={sellosDeCliente(c.key)} chico />{sellosDeCliente(c.key) % SELLOS.total} de {SELLOS.total}</span>],...(c.zona?[["Zona",c.zona]]:[]),["Pedidos",c.totalJobs],["Gastó en total",fmtMoney(c.totalRevenue)],["Por cobrar",totalPending>0?fmtMoney(totalPending):"Nada",totalPending>0],["Cliente desde",new Date(desde).toLocaleDateString("es-ES",{month:"short",year:"numeric"})]].map(([l,v,alerta])=>(
                <div key={l} style={{ background:alerta?C.yellowBg:C.bg3, borderRadius:C.rSm, padding:"14px 8px", textAlign:"center" }}>
                  <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:alerta?C.yellow:C.t1 }}>{v}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:3, fontWeight:700 }}>{l}</div>
                </div>
              ))}
            </div>
            {(()=>{ const ant = anterioresDe(c); if (!ant.length) return null; const ya = ant.every(p => p.some(j => j.selloAnterior)); return ya
              ? <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:14 }}>🎁 La tarjeta incluye sus {ant.length} pedido{ant.length>1?"s":""} anterior{ant.length>1?"es":""}. <button onClick={()=>contarAnteriores(c,false)} style={{ background:"none", border:"none", color:C.t3, fontSize:"var(--fs-sec)", textDecoration:"underline", cursor:"pointer", padding:0 }}>quitar</button></div>
              : <button onClick={()=>contarAnteriores(c,true)} style={{ width:"100%", minHeight:40, marginBottom:14, background:C.bg3, color:C.orange, border:`1px dashed ${C.orange}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>🎁 Contar sus {ant.length} pedido{ant.length>1?"s":""} anterior{ant.length>1?"es":""} en la tarjeta de sellos</button>; })()}
            {favoritos.length>0 && <div style={{ fontSize:"var(--fs-sec)", color:C.t2, marginBottom:14 }}><b style={{ color:C.t3 }}>Lo que más pide:</b> {favoritos.map(([n,k])=>`${n} ×${k}`).join(" · ")}</div>}
            <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
              <button onClick={nuevoPedido} style={{ flex:1, minWidth:150, display:"flex", alignItems:"center", justifyContent:"center", gap:8, minHeight:46, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}><Plus size={18} aria-hidden="true" />Nuevo pedido</button>
              {wa && <button onClick={()=>window.open(wa,"_blank","noopener,noreferrer")} style={{ flex:1, minWidth:150, display:"flex", alignItems:"center", justifyContent:"center", gap:8, minHeight:46, background:C.waBg, color:C.wa, border:`1px solid #6B3A12`, borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer" }}><MessageCircle size={18} aria-hidden="true" />WhatsApp</button>}
            </div>
          </div>
          {debeC.map(j=>(
            <div key={j.id} style={{ display:"flex", alignItems:"center", gap:10, background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"10px 10px 10px 14px", marginBottom:8 }}>
              <div style={{ flex:1, minWidth:0, fontSize:"var(--fs-sec)", color:C.t1 }}><b>Debe {fmtMoney(saldoDe(j))}</b> · {j.fileName} <span style={{ color:C.t3 }}>(entregado {haceDias(j.shippedAt)})</span></div>
              <button onClick={()=>cobrarDeuda(j)} style={{ display:"flex", alignItems:"center", gap:6, background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, padding:"0 12px", minHeight:40, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", flexShrink:0 }}><Banknote size={16} aria-hidden="true" />Cobrar</button>
            </div>
          ))}
          {sinRecogerC.map(j=>(
            <div key={j.id} style={{ display:"flex", alignItems:"center", gap:10, background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"10px 10px 10px 14px", marginBottom:8 }}>
              <div style={{ flex:1, minWidth:0, fontSize:"var(--fs-sec)", color:C.t1 }}><b>Sin recoger</b> · {j.fileName} <span style={{ color:C.t3 }}>(listo {haceDias(j.endedAt)})</span></div>
              {j.clientPhone && <button onClick={()=>recordarRecojo(j)} style={{ display:"flex", alignItems:"center", gap:6, background:C.waBg, color:C.wa, border:"1px solid #6B3A12", borderRadius:C.rSm, padding:"0 12px", minHeight:40, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}><MessageCircle size={16} aria-hidden="true" />Recordar</button>}
            </div>
          ))}
          {c.active>0 && <div style={{ background:STATUS.pending.bg, border:`1px solid ${STATUS.pending.border}`, borderRadius:C.rSm, padding:"10px 14px", marginBottom:12, fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:700 }}>{c.active} pedido{c.active>1?"s":""} en proceso</div>}
          {SectionLabel({color:C.t3, children:<>Historial de pedidos</>})}
          {[...c.jobs].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).slice(0, lim("cliente:"+c.key)).map(j=><Fragment key={j.id}>{JobCard({job:j, compact:true})}</Fragment>)}
          {VerMas("cliente:"+c.key, c.jobs.length)}
        </div>
      );
    }
    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1500:isTablet?900:"100%", margin:"0 auto" }}>
        <div style={{ display:"grid", gridTemplateColumns: isDesktop?"1fr 1fr 1fr":"1fr 1fr", gap:10, marginBottom:16 }}>
          <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"18px" }}>
            <div style={{ fontSize:30, fontWeight:900, color:C.t1 }}>{clients.length}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:6, fontWeight:700, textTransform:"uppercase", letterSpacing:.7 }}>Clientes</div>
          </div>
          <div style={{ background:"linear-gradient(135deg,#221D1B,#221D1B)", border:"1px solid #372F2C", borderRadius:C.r, padding:"18px" }}>
            <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{fmtMoney(revenue)}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", marginTop:6, fontWeight:700, textTransform:"uppercase", letterSpacing:.7 }}>Total vendido</div>
          </div>
        </div>
        {clients.length===0 ? (
          <Empty icon="👥" title="Sin clientes aún" sub="Agrega el nombre del cliente al crear un trabajo y aparecerá aquí automáticamente" />
        ) : <>
          {paraRecontactar.length>0 && (
            <div style={{ background:C.bg2, border:`1px solid ${C.orange}44`, borderRadius:C.r, padding:"14px 16px", marginBottom:14 }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, fontSize:"var(--fs-base)", fontWeight:900, color:C.orange, marginBottom:4 }}><MessageCircle size={18} aria-hidden="true" />Para recontactar · {paraRecontactar.length}</div>
              <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:8 }}>Te compraron y no piden hace más de 2 meses. Primero los que más gastaron.</div>
              {paraRecontactar.slice(0, lim("recontactar")).map(c=>(
                <div key={c.key} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 0", borderTop:`1px solid ${C.bg4}` }}>
                  <button onClick={()=>setSelectedClient(c.key)} style={{ flex:1, minWidth:0, textAlign:"left", background:"none", border:"none", padding:0, cursor:"pointer", color:"inherit", fontFamily:"inherit" }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{vNom(c.name)}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Último pedido {haceDias(c.lastJob)} · gastó {fmtMoney(c.totalRevenue)}</div>
                  </button>
                  <button onClick={()=>marcarRecontacto(c)} title="Ocultar por 30 días" style={{ minHeight:40, padding:"0 10px", background:"transparent", color:C.t3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer", flexShrink:0 }}>Ahora no</button>
                  <button onClick={()=>recontactar(c)} style={{ display:"flex", alignItems:"center", gap:6, minHeight:40, padding:"0 12px", background:C.waBg, color:C.wa, border:"1px solid #6B3A12", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}><MessageCircle size={16} aria-hidden="true" />Escribir</button>
                </div>
              ))}
              {VerMas("recontactar", paraRecontactar.length)}
            </div>
          )}
          {/* Search bar */}
          <div style={{ position:"relative", marginBottom:12 }}>
            <div style={{ position:"absolute", left:14, top:"50%", transform:"translateY(-50%)", fontSize:"var(--fs-bt)", pointerEvents:"none" }}><Icono e="🔍" size={18} /></div>
            <input
              style={{ ...inputSt, paddingLeft:42, background:C.bg3, borderColor:clientSearch?C.orange:C.bg5 }}
              placeholder="Buscar cliente por nombre o teléfono..."
              value={clientSearch}
              onChange={e=>setClientSearch(e.target.value)}
            />
            {clientSearch && (
              <button onClick={()=>setClientSearch("")} style={{ position:"absolute", right:12, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:C.t3, fontSize:"var(--fs-card)", cursor:"pointer", lineHeight:1 }}>✕</button>
            )}
          </div>
          {(()=>{
            const q = normNombre(clientSearch), qt = clientSearch.replace(/\D/g,"");
            const filtered = clients.filter(c=>normNombre(c.name).includes(q)||(qt.length>=3&&(c.phone||"").replace(/\D/g,"").includes(qt)));
            if(filtered.length===0) return <Empty icon="🔍" title="Sin resultados" sub={`No hay clientes que coincidan con "${clientSearch}"`} />;
            return filtered.map(c => {
              const pend = c.jobs.reduce((s,j)=>s+porCobrarDe(j),0);
              return (
                <div key={c.key} onClick={()=>setSelectedClient(c.key)} style={{ background:C.bg2, borderRadius:C.r, padding:"14px 16px", marginBottom:10, border:`1px solid ${C.bg4}`, cursor:"pointer" }}>
                  <div style={{ display:"flex", alignItems:"center", gap:12 }}>
                    <div style={{ width:48, height:48, borderRadius:"50%", background:`linear-gradient(135deg,${C.orange}88,${C.orangeD}88)`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-bt)", fontWeight:900, color:"#fff", flexShrink:0 }}>{initials(c.name)}</div>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{vNom(c.name)}</div>
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2 }}>{c.phone||"Sin teléfono"} · {c.totalJobs} pedido{c.totalJobs!==1?"s":""}</div>
                    </div>
                    <div style={{ textAlign:"right" }}>
                      <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.green }}>{c.totalRevenue>0?fmtMoney(c.totalRevenue):"—"}</div>
                      {pend>0 ? <div style={{ fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:800, marginTop:2 }}>{fmtMoney(pend)}</div>
                        : c.totalRevenue>0 ? <div style={{ fontSize:"var(--fs-aux)", color:C.green, marginTop:2 }}>Pagado</div>
                        : null}
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2 }}>{fmtDateShort(c.lastJob)}</div>
                    </div>
                  </div>
                </div>
              );
            });
          })()}
        </>}
      </div>
    );
  };

  // ─── GRÁFICA DE INGRESOS (Stats) ─────────────────────────────────────────
  // Día por hora, semana y mes por día, año por mes. Flechas para ir a períodos anteriores;
  // tocar una barra muestra el detalle y deja abrir ese mes o ese día.
  const MESES_G = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const MESES_L = ["Enero","Febrero","Marzo","Abril","Mayo","Junio","Julio","Agosto","Septiembre","Octubre","Noviembre","Diciembre"];
  const DIAS_G = ["Lu","Ma","Mi","Ju","Vi","Sá","Do"];
  const DIAS_L = ["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];
  const rangoGraf = (p, o) => {
    const n = new Date(), dsem = (d) => DIAS_L[(d.getDay()+6)%7];
    if (p === "day") {
      const a = new Date(n.getFullYear(), n.getMonth(), n.getDate()-o);
      return { cortes: Array.from({length:25}, (_,h) => new Date(a.getFullYear(), a.getMonth(), a.getDate(), h).getTime()),
        etiq: (i) => i%3===0 ? `${i}h` : "", largo: (i) => `${i}:00 a ${i+1}:00`,
        nombre: o===0 ? "Hoy" : o===1 ? "Ayer" : `${dsem(a)} ${a.getDate()} ${MESES_G[a.getMonth()]}${a.getFullYear()!==n.getFullYear()?" "+a.getFullYear():""}` };
    }
    if (p === "week") {
      const l = new Date(n.getFullYear(), n.getMonth(), n.getDate()-((n.getDay()+6)%7)-7*o);
      return { cortes: Array.from({length:8}, (_,i) => new Date(l.getFullYear(), l.getMonth(), l.getDate()+i).getTime()),
        etiq: (i) => DIAS_G[i], largo: (i) => { const d = new Date(l.getFullYear(), l.getMonth(), l.getDate()+i); return `${dsem(d)} ${d.getDate()} ${MESES_G[d.getMonth()]}`; },
        nombre: o===0 ? "Esta semana" : o===1 ? "Semana pasada" : `Semana del ${l.getDate()} ${MESES_G[l.getMonth()]}`, abrir: (i) => ({ p:"day", d:new Date(l.getFullYear(), l.getMonth(), l.getDate()+i) }) };
    }
    if (p === "month") {
      const a = new Date(n.getFullYear(), n.getMonth()-o, 1), dias = new Date(a.getFullYear(), a.getMonth()+1, 0).getDate();
      return { cortes: Array.from({length:dias+1}, (_,i) => new Date(a.getFullYear(), a.getMonth(), i+1).getTime()),
        etiq: (i) => (i===0 || (i+1)%5===0) ? String(i+1) : "", largo: (i) => { const d = new Date(a.getFullYear(), a.getMonth(), i+1); return `${dsem(d)} ${i+1} ${MESES_G[a.getMonth()]}`; },
        nombre: `${MESES_L[a.getMonth()]} ${a.getFullYear()}`, abrir: (i) => ({ p:"day", d:new Date(a.getFullYear(), a.getMonth(), i+1) }) };
    }
    const y = n.getFullYear()-o;
    return { cortes: Array.from({length:13}, (_,i) => new Date(y, i, 1).getTime()),
      etiq: (i) => MESES_G[i], largo: (i) => `${MESES_L[i]} ${y}`, nombre: String(y), abrir: (i) => ({ p:"month", o:(n.getFullYear()-y)*12 + n.getMonth() - i }) };
  };
  const valoresGraf = (cortes, m) => cortes.slice(0,-1).map((a,i) => {
    const b = cortes[i+1];
    if (m === "cobrado") return { v: cobradoEntre(a,b), n: jobs.filter(j => j.price && (j.createdAt||0)>=a && (j.createdAt||0)<b).length };
    const js = jobs.filter(j => j.price && (j.createdAt||0)>=a && (j.createdAt||0)<b);
    return { v: js.reduce((t,j) => t + (Number(j.price)||0), 0), n: js.length };
  });
  const GraficaIngresos = () => {
    const { p, o, sel, m } = graf, r = rangoGraf(p, o), vals = valoresGraf(r.cortes, m);
    const total = vals.reduce((t,x) => t+x.v, 0), pedidosT = vals.reduce((t,x) => t+x.n, 0);
    const antes = valoresGraf(rangoGraf(p, o+1).cortes, m).reduce((t,x) => t+x.v, 0);
    const cambio = antes > 0 ? Math.round((total-antes)/antes*100) : null;
    const max = Math.max(...vals.map(x => x.v), 1), ahora = Date.now(), alto = 150;
    const ir = (cambios) => setGraf(g => ({ ...g, sel:null, ...cambios }));
    const abrir = (i) => { const d = r.abrir && r.abrir(i); if (!d) return; if (d.d) ir({ p:"day", o: Math.round((startOfDay() - d.d.getTime())/864e5) }); else ir({ p:d.p, o:d.o }); };
    const pill = (activo) => ({ padding:"7px 12px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-aux)", fontWeight:800, background: activo?C.orange:"transparent", color: activo?"#191513":C.t3 });
    const flecha = (dis) => ({ width:36, height:36, borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:C.bg3, color: dis?C.t4:C.t1, fontSize:"var(--fs-card)", fontWeight:900, cursor: dis?"default":"pointer", opacity: dis?.4:1 });
    const xs = vals[sel];
    return (
      <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"18px 18px 14px", marginBottom:16 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:10, flexWrap:"wrap", marginBottom:12 }}>
          <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:800, textTransform:"uppercase", letterSpacing:.9 }}>Gráfica de ingresos</div>
          <div style={{ display:"flex", gap:2, background:C.bg3, borderRadius:C.rPill, padding:3 }}>
            {[["vendido","Vendido"],["cobrado","Cobrado"]].map(([k,l]) => <button key={k} onClick={()=>ir({ m:k })} style={pill(m===k)}>{l}</button>)}
          </div>
        </div>
        <div style={{ display:"flex", gap:4, background:C.bg3, borderRadius:C.rMd, padding:4, marginBottom:14 }}>
          {[["day","Día"],["week","Semana"],["month","Mes"],["year","Año"]].map(([k,l]) => <button key={k} onClick={()=>ir({ p:k, o:0 })} style={{ ...pill(p===k), flex:1, borderRadius:C.rSm }}>{l}</button>)}
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:14 }}>
          <button aria-label="Período anterior" onClick={()=>ir({ o:o+1 })} style={flecha(false)}>‹</button>
          <div style={{ flex:1, minWidth:0, textAlign:"center" }}>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, fontWeight:700, textTransform: p==="day"&&o>1?"capitalize":undefined }}>{r.nombre}</div>
            <div style={{ fontSize:28, fontWeight:900, color:C.t1, letterSpacing:-.5, lineHeight:1.15 }}>{fmtMoney(total)}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2 }}>
              {pedidosT} pedido{pedidosT!==1?"s":""}
              {cambio!==null && <> · <b style={{ color: cambio>=0?C.green:C.red }}>{cambio>=0?"▲":"▼"} {Math.abs(cambio)}%</b> vs. el anterior</>}
            </div>
          </div>
          <button aria-label="Período siguiente" disabled={o===0} onClick={()=>o>0&&ir({ o:o-1 })} style={flecha(o===0)}>›</button>
        </div>
        <div style={{ position:"relative", height:alto+20, marginTop:22 }}>
          <div style={{ position:"absolute", left:0, right:0, top:0, borderTop:`1px dashed ${C.bg5}` }} />
          <div style={{ position:"absolute", right:0, top:-16, fontSize:"var(--fs-aux)", color:C.t4 }}>{max>1?`máx. ${fmtMoney(max)}`:""}</div>
          <div style={{ position:"absolute", left:0, right:0, bottom:20, borderTop:`1px solid ${C.bg5}` }} />
          <div role="list" style={{ position:"absolute", inset:"0 0 0 0", display:"flex", alignItems:"flex-end", gap: vals.length>20?2:vals.length>10?4:8 }}>
            {vals.map((x,i) => {
              const futuro = r.cortes[i] > ahora, h = x.v>0 ? Math.max(4, x.v/max*alto) : 2, elegida = sel===i;
              return (
                <div key={i} role="listitem" onClick={()=>!futuro&&setGraf(g=>({ ...g, sel: g.sel===i?null:i }))} title={`${r.largo(i)}: ${fmtMoney(x.v)}`}
                  style={{ flex:1, minWidth:0, height:"100%", display:"flex", flexDirection:"column", justifyContent:"flex-end", alignItems:"center", cursor: futuro?"default":"pointer" }}>
                  <div style={{ width:"100%", maxWidth:44, height:h, borderRadius:"4px 4px 0 0", background: x.v>0 ? `linear-gradient(180deg,${C.orange},${C.orangeD})` : C.bg5, opacity: futuro ? .25 : sel===null||elegida ? 1 : .45, outline: elegida?`2px solid ${C.yellow}`:"none", outlineOffset:1 }} />
                  <div style={{ height:20, lineHeight:"20px", fontSize:"var(--fs-aux)", color: elegida?C.t1:C.t3, fontWeight: elegida?800:500, whiteSpace:"nowrap" }}>{r.etiq(i)}</div>
                </div>
              );
            })}
          </div>
        </div>
        <div style={{ minHeight:40, marginTop:8, display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, background: xs?C.bg3:"transparent", borderRadius:C.rSm, padding: xs?"8px 12px":"8px 0" }}>
          {xs ? <>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2 }}><b style={{ color:C.t1, textTransform:"capitalize" }}>{r.largo(sel)}</b> · <b style={{ color:C.orange }}>{fmtMoney(xs.v)}</b> · {xs.n} pedido{xs.n!==1?"s":""}</div>
            {r.abrir && <button onClick={()=>abrir(sel)} style={{ minHeight:32, padding:"0 12px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rXs, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", whiteSpace:"nowrap" }}>Ver {p==="year"?"el mes":"el día"} ›</button>}
          </> : <div style={{ fontSize:"var(--fs-aux)", color:C.t4 }}>{m==="vendido" ? "Vendido: precio de los pedidos tomados en cada momento." : "Cobrado: adelantos el día del pedido y saldos el día que se cobraron."} Tocá una barra para ver el detalle.</div>}
        </div>
      </div>
    );
  };

  // ─── STATS VIEW ───────────────────────────────────────────────────────────
  const StatsView = () => {
    return (
    <div className="view-pad" style={{ maxWidth:isDesktop?1100:isTablet?800:"100%", margin:"0 auto" }}>
      {/* Tab switcher */}
      <div style={{ display:"flex", gap:0, marginBottom:16, background:C.bg3, borderRadius:C.r, padding:6 }}>
        <button onClick={()=>setStatsTab('stats')} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statsTab==='stats'?C.orange:"transparent", color:statsTab==='stats'?"#191513":C.t3, boxShadow:statsTab==='stats'?"0 3px 12px rgba(241,132,27,.35)":undefined }}>Estadísticas</button>
        <button onClick={()=>setStatsTab('zonas')} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statsTab==='zonas'?C.orange:"transparent", color:statsTab==='zonas'?"#191513":C.t3, boxShadow:statsTab==='zonas'?"0 3px 12px rgba(241,132,27,.35)":undefined }}>Zonas</button>
        <button onClick={()=>setStatsTab('maquinas')} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statsTab==='maquinas'?C.orange:"transparent", color:statsTab==='maquinas'?"#191513":C.t3, boxShadow:statsTab==='maquinas'?"0 3px 12px rgba(241,132,27,.35)":undefined }}>Máquinas</button>
        <button onClick={()=>setStatsTab('utility')} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statsTab==='utility'?C.orange:"transparent", color:statsTab==='utility'?"#191513":C.t3, boxShadow:statsTab==='utility'?"0 3px 12px rgba(241,132,27,.35)":undefined }}>Utilidad</button>
      </div>
      {statsTab==='stats' && <><div style={{ display:"flex", gap:6, marginBottom:16, background:C.bg3, borderRadius:C.r, padding:6 }}>
        {[["day","Hoy"],["week","Semana"],["month","Mes"],["year","Año"]].map(([k,l])=>(
          <button key={k} onClick={()=>setStatPeriod(k)} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statPeriod===k?C.orange:"transparent", color:statPeriod===k?"#191513":C.t3, transition:"all .15s", boxShadow:statPeriod===k?`0 3px 12px rgba(241,132,27,.35)`:undefined }}>
            {l}
          </button>
        ))}
      </div>
      <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"20px", marginBottom:12 }}>
        <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:800, textTransform:"uppercase", letterSpacing:.9, marginBottom:8 }}>Vendido — {periodLabels[statPeriod]}</div>
        <div style={{ fontSize:38, fontWeight:900, color:C.t1, letterSpacing:-1, lineHeight:1 }}>{fmtMoney(periodRev)}</div>
        <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:10 }}>{periodJobs.length} pedido{periodJobs.length!==1?"s":""} · <b style={{ color:C.orange }}>Cobrado {fmtMoney(cobradoEntre(periodStart))}</b></div>
      </div>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:16 }}>
        {[["Pedidos",periodJobs.length,"tomados"],["Entregas",shipped.filter(j=>(j.shippedAt||j.createdAt||0)>=periodStart).length,"entregados"]].map(([l,v,s])=>(
          <div key={l} style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"16px" }}>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, marginBottom:8 }}>{l}</div>
            <div style={{ fontSize:28, fontWeight:900, color:C.t1 }}>{v}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:4 }}>{s}</div>
          </div>
        ))}
      </div>
      {GraficaIngresos()}
      {periodByPrinter.length>0 && showDetail && (
        <>
          {SectionLabel({color:C.t3, children:<>Por impresora — {periodLabels[statPeriod]}</>})}
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
            {periodByPrinter.map((p,i)=>(
              <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"14px 0", borderBottom:i<periodByPrinter.length-1?`1px solid ${C.bg4}`:"none" }}>
                <div><div style={{ fontSize:"var(--fs-sec)", fontWeight:700, color:C.t1 }}>{p.name}</div><div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{p.total} trabajo{p.total!==1?"s":""}</div></div>
                <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.green }}>{p.rev>0?fmtMoney(p.rev):"—"}</div>
              </div>
            ))}
          </div>
        </>
      )}
      {topMaterials.length>0 && showDetail && (
        <>
          {SectionLabel({color:C.t3, children:<>Materiales más usados</>})}
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
            {topMaterials.map(([mat,count],i)=>{
              const maxC=topMaterials[0][1];
              return (
                <div key={i} style={{ padding:"12px 0", borderBottom:i<topMaterials.length-1?`1px solid ${C.bg4}`:"none" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", marginBottom:6 }}>
                    <span style={{ fontSize:"var(--fs-sec)", fontWeight:700, color:C.t1 }}>{mat}</span>
                    <span style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>{count} uso{count!==1?"s":""}</span>
                  </div>
                  <div style={{ height:5, background:C.bg4, borderRadius:C.rXs }}>
                    <div style={{ height:"100%", width:`${(count/maxC)*100}%`, background:`linear-gradient(90deg,${C.orange},${C.yellow})`, borderRadius:C.rXs }} />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
      {/* Toggle button for detail */}
      <button onClick={()=>setShowDetail(v=>!v)} style={{ width:"100%", padding:"12px", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.r, color:C.t3, fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer", marginBottom:16, display:"flex", alignItems:"center", justifyContent:"center", gap:8 }}>
        {showDetail ? "▲ Ocultar detalles" : "▼ Ver detalles de ingresos"}
      </button>
      {showDetail && <>
      {/* Job-by-job income detail */}
      {SectionLabel({color:C.t3, children:<>Detalle de ingresos — {periodLabels[statPeriod]}</>})}
      {periodJobs.length===0 ? (
        <div style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, padding:"20px", textAlign:"center", marginBottom:16 }}>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>Sin pedidos en este período</div>
        </div>
      ) : (
        <div style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, marginBottom:16, overflow:"hidden" }}>
          {/* Header */}
          <div style={{ display:"grid", gridTemplateColumns:"1fr auto auto", gap:8, padding:"10px 14px", background:C.bg3, borderBottom:`1px solid ${C.bg4}` }}>
            <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t4, textTransform:"uppercase", letterSpacing:.7 }}>Producto / Cliente</span>
            <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t4, textTransform:"uppercase", letterSpacing:.7, textAlign:"right" }}>Cant.</span>
            <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t4, textTransform:"uppercase", letterSpacing:.7, textAlign:"right", minWidth:80 }}>Total</span>
          </div>
          {[...periodJobs].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map((job,i)=>{
            const qty = Number(job.quantity)||1;
            const total = Number(job.price)||0;
            const dep = Number(job.deposit)||0;
            const pending = porCobrarDe(job);
            const isDesign = job.jobType==="design";
            return (
              <div key={job.id} onClick={()=>goToJob(job.id)} style={{ display:"grid", gridTemplateColumns:"1fr auto auto", gap:8, padding:"12px 14px", borderBottom:i<periodJobs.length-1?`1px solid ${C.bg4}`:"none", cursor:"pointer", alignItems:"center" }}
                onMouseEnter={e=>e.currentTarget.style.background=C.bg3}
                onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                <div style={{ minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:6, marginBottom:2 }}>
                    {isDesign && <span style={{ fontSize:"var(--fs-aux)", background:"#2E1309", color:"#FFF0DE", border:"1px solid #6B2812", borderRadius:C.rPill, padding:"1px 6px", fontWeight:800, flexShrink:0 }}>Diseño</span>}
                    <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{job.fileName}</div>
                  </div>
                  <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                    <span style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{job.clientName||"Sin cliente"}</span>
                    <span style={{ fontSize:"var(--fs-aux)", background:STATUS[job.status]?.bg, color:STATUS[job.status]?.color, borderRadius:C.rPill, padding:"1px 6px", fontWeight:700, flexShrink:0 }}>{STATUS[job.status]?.label}</span>
                  </div>
                  {(job.debe || (dep>0 && job.status!=="shipped")) && (
                    <div style={{ fontSize:"var(--fs-aux)", marginTop:2 }}>
                      {dep>0 && <span style={{ color:"#F1841B" }}>adelanto Bs.{dep.toFixed(2)}</span>}
                      {pending>0 && <span style={{ color:C.yellow, marginLeft:6 }}>cobrar Bs.{pending.toFixed(2)}</span>}
                    </div>
                  )}
                </div>
                <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, textAlign:"right", flexShrink:0 }}>
                  {qty>1?`×${qty}`:"—"}
                </div>
                <div style={{ textAlign:"right", flexShrink:0, minWidth:80 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:job.status==="shipped"?C.green:C.t1 }}>Bs.{total.toFixed(2)}</div>
                  {qty>1&&job.unitPrice&&<div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Bs.{Number(job.unitPrice).toFixed(2)} c/u</div>}
                </div>
              </div>
            );
          })}
          {/* Footer total */}
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"12px 14px", background:C.bg3, borderTop:`1px solid ${C.bg4}` }}>
            <span style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t2 }}>{periodJobs.length} pedido{periodJobs.length!==1?"s":""}</span>
            <span style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.green }}>Total: Bs.{periodJobs.reduce((s,j)=>s+Number(j.price),0).toFixed(2)}</span>
          </div>
        </div>
      )}
      </>}
    </>
    }
    {statsTab==='utility' && <UtilityContent />}
    {statsTab==='maquinas' && UsoMaquinas()}
    {statsTab==='zonas' && ZonasClientes()}
    </div>
  );
  };

  // ─── UTILITY CONTENT ────────────────────────────────────────────────────────
  const UtilityContent = () => {
    // Costo real: filamento + máquina (luz + desgaste) de cada trabajo, y aparte lo que se perdió en fallas
    // Cancelados: suma el adelanto que te quedaste, y su costo solo si la pieza ya estaba impresa
    const jobsWithCost = [...jobs.map(job => { const c = costoDe(job); return {...job, matCost:c.mat, maqCost:c.maq}; }),
      ...cancelados.map(job => { const c = ["done","shipping"].includes(job.canceladoDesde) ? costoDe(job) : { mat:0, maq:0 }; return {...job, matCost:c.mat, maqCost:c.maq}; })];
    const totalRevenue = jobsWithCost.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
    const totalFallas = fallas.reduce((s,f)=>s+(Number(f.costo)||0),0);
    const totalMatCost = jobsWithCost.reduce((s,j)=>s+j.matCost+j.maqCost,0)+totalFallas;
    const totalProfit = totalRevenue-totalMatCost;
    const avgMargin = totalRevenue>0?(totalProfit/totalRevenue)*100:0;
    const periodStart2=getPeriodStart(statPeriod);
    const periodJobs2=jobsWithCost.filter(j=>(j.createdAt||0)>=periodStart2);
    const fallasP = fallas.filter(f=>(f.at||0)>=periodStart2);
    const pRevenue=periodJobs2.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
    const pMat=periodJobs2.reduce((s,j)=>s+j.matCost,0), pMaq=periodJobs2.reduce((s,j)=>s+j.maqCost,0), pFallas=fallasP.reduce((s,f)=>s+(Number(f.costo)||0),0);
    const pMatCost=pMat+pMaq+pFallas;
    const pProfit=pRevenue-pMatCost;
    const pMargin=pRevenue>0?(pProfit/pRevenue)*100:0;
    const bajos = periodJobs2.filter(j=>j.status!=="cancelled" && Number(j.price)>0 && j.jobType!=="design" && !costoDe(j).sinDatos && (Number(j.price)-j.matCost-j.maqCost)/Number(j.price)*100 < (Number(operacion.margenMin)||30)).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    const porMotivo = {}; fallasP.forEach(f=>{ porMotivo[f.motivo]=(porMotivo[f.motivo]||0)+1; });
    const porImpresora = {}; fallasP.forEach(f=>{ const n=printers.find(x=>x.id===f.printer)?.name||"Sin máquina"; porImpresora[n]=(porImpresora[n]||0)+1; });
    const guardarOp = (campo, valor) => { const v = Number(valor); if (isNaN(v) || v<0) return; setDoc(doc(db,"config","operacion"), { ...operacion, [campo]:v }); };
    const usedMaterials=[...new Set(jobs.map(j=>j.material).filter(Boolean))];
    const allMaterials=[...new Set([...MATERIALS,...Object.keys(matCosts),...usedMaterials])];
    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1100:isTablet?800:"100%", margin:"0 auto" }}>
        <div style={{ display:"flex", gap:6, marginBottom:16, background:C.bg3, borderRadius:C.r, padding:6 }}>
          {[["day","Hoy"],["week","Semana"],["month","Mes"],["year","Año"]].map(([k,l])=>(
            <button key={k} onClick={()=>setStatPeriod(k)} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:statPeriod===k?C.orange:"transparent", color:statPeriod===k?"#191513":C.t3, boxShadow:statPeriod===k?`0 3px 12px rgba(241,132,27,.35)`:undefined }}>{l}</button>
          ))}
        </div>
        <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"20px", marginBottom:12 }}>
          <div style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800, textTransform:"uppercase", letterSpacing:.9, marginBottom:8 }}>Utilidad neta — {periodLabels[statPeriod]}</div>
          <div style={{ fontSize:38, fontWeight:900, color:pProfit>=0?C.green:C.red, letterSpacing:-1, lineHeight:1 }}>{fmtMoney(pProfit)}</div>
          <div style={{ display:"flex", gap:16, marginTop:12, flexWrap:"wrap" }}>
            {[["Vendido",fmtMoney(pRevenue),C.t1],["Filamento",`- ${fmtMoney(pMat)}`,C.red],["Máquina",`- ${fmtMoney(pMaq)}`,C.red],...(pFallas>0?[["Fallas",`- ${fmtMoney(pFallas)}`,C.red]]:[]),["Margen",`${pMargin.toFixed(0)}%`,pMargin>=50?C.green:pMargin>=25?C.yellow:C.red]].map(([l,v,c])=>(
              <div key={l}><div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:2 }}>{l}</div><div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:c }}>{v}</div></div>
            ))}
          </div>
        </div>
        {pRevenue>0 && (
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"14px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
            <div style={{ display:"flex", justifyContent:"space-between", fontSize:"var(--fs-aux)", color:C.t3, marginBottom:6 }}>
              <span>Costo ({pRevenue>0?((pMatCost/pRevenue)*100).toFixed(0):0}%)</span>
              <span>Ganancia ({pMargin.toFixed(0)}%)</span>
            </div>
            <div style={{ height:12, background:C.bg4, borderRadius:C.rXs, overflow:"hidden", display:"flex" }}>
              <div style={{ height:"100%", width:`${pRevenue>0?(pMatCost/pRevenue)*100:0}%`, background:`linear-gradient(90deg,#E53212,#E53212)` }} />
              <div style={{ height:"100%", flex:1, background:`linear-gradient(90deg,${C.greenD},${C.green})` }} />
            </div>
          </div>
        )}
        {(()=>{ const sp = periodJobs2.filter(j=>j.status!=="cancelled" && Number(j.price)>0 && costoDe(j).sinPeso).length, sm = periodJobs2.filter(j=>j.status!=="cancelled" && Number(j.price)>0 && costoDe(j).sinMat).length;
          return (sp||sm) ? <div style={{ background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"10px 14px", marginBottom:16, fontSize:"var(--fs-sec)", color:C.yellow, fontWeight:700, lineHeight:1.5 }}>
            {sp>0 && <div>{sp} trabajo{sp>1?"s":""} sin peso: su filamento no se cuenta, la utilidad real es menor.</div>}
            {sm>0 && <div>{sm} trabajo{sm>1?"s":""} de un material sin costo por kg (configuralo abajo).</div>}
          </div> : null; })()}
        {bajos.length>0 && (<>
          {SectionLabel({color:C.yellow, children:<>Con margen bajo ({bajos.length}) · menos de {Number(operacion.margenMin)||30}%</>})}
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
            {bajos.slice(0, lim("bajos")).map((j,i)=>{ const gan = Number(j.price)-j.matCost-j.maqCost; return (
              <div key={j.id} onClick={()=>goToJob(j.id)} style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 0", borderTop:i?`1px solid ${C.bg4}`:"none", cursor:"pointer" }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.fileName}{unidades(j)>1?` ×${unidades(j)}`:""}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Cobraste {fmtMoney(j.price)} · costo {fmtMoney(j.matCost+j.maqCost)} · sugerido {fmtMoney(precioSugerido(j))}</div>
                </div>
                <span style={{ fontSize:"var(--fs-sec)", fontWeight:900, color:gan<0?"#FF8A6B":C.yellow, flexShrink:0 }}>{(gan/Number(j.price)*100).toFixed(0)}%</span>
              </div>); })}
            {VerMas("bajos", bajos.length)}
          </div>
        </>)}
        {fallasP.length>0 && (<>
          {SectionLabel({color:"#FF8A6B", children:<>Fallas · {periodLabels[statPeriod]}</>})}
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"14px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
            <div style={{ display:"flex", gap:20, flexWrap:"wrap", marginBottom:10 }}>
              {[["Fallas",fallasP.length],["Filamento perdido",`${Math.round(fallasP.reduce((s,f)=>s+(Number(f.gramos)||0),0))} g`],["Te costaron",fmtMoney(pFallas)]].map(([l,v])=>(
                <div key={l}><div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{l}</div><div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{v}</div></div>
              ))}
            </div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2, lineHeight:1.7 }}>
              <div><b style={{ color:C.t3 }}>Por motivo:</b> {Object.entries(porMotivo).sort((a,b)=>b[1]-a[1]).map(([m,n])=>`${m} (${n})`).join(" · ")}</div>
              <div><b style={{ color:C.t3 }}>Por máquina:</b> {Object.entries(porImpresora).sort((a,b)=>b[1]-a[1]).map(([m,n])=>`${m} (${n})`).join(" · ")}</div>
            </div>
          </div>
        </>)}
        {SectionLabel({color:C.t3, children:<>Costo de máquina y margen</>})}
        <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
          {[["luzHora","Luz por hora de impresión","Bs","Con ~Bs 225/mes y 4 máquinas sale ~Bs 0.15 por hora"],["desgasteHora","Desgaste por hora","Bs","Lo que pierde la máquina por hora (precio ÷ horas de vida)"],["margenMin","Margen mínimo","%","Debajo de esto el trabajo se marca como precio bajo"]].map(([k,l,u,ayuda],i)=>(
            <div key={k} style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 0", borderTop:i?`1px solid ${C.bg4}`:"none" }}>
              <div style={{ flex:1 }}><div style={{ fontSize:"var(--fs-sec)", fontWeight:700, color:C.t1 }}>{l}</div><div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{ayuda}</div></div>
              <input key={k+":"+operacion[k]} type="number" step="0.01" defaultValue={operacion[k]} onBlur={e=>guardarOp(k,e.target.value)} onKeyDown={e=>{ if(e.key==="Enter") e.currentTarget.blur(); }} aria-label={l} style={{ ...inputSt, width:90, padding:"8px 10px", textAlign:"right" }} />
              <span style={{ fontSize:"var(--fs-sec)", color:C.t3, width:20 }}>{u}</span>
            </div>
          ))}
        </div>
        {SectionLabel({color:C.t3, children:<>Costo por material (Bs. por kg)</>})}
        <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
          {allMaterials.map((mat,i)=>(
            <div key={mat} style={{ display:"flex", alignItems:"center", gap:8, padding:"12px 0", borderBottom:i<allMaterials.length-1?`1px solid ${C.bg4}`:"none" }}>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:"var(--fs-sec)", fontWeight:700, color:C.t1 }}>{mat}</div>
                {matCosts[mat] ? <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Bs. {matCosts[mat]} / kg · Bs. {(matCosts[mat]/1000).toFixed(3)} / g</div>
                  : <div style={{ fontSize:"var(--fs-aux)", color:C.yellow }}>Sin configurar</div>}
              </div>
              {editingCost===mat ? (
                <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                  <input style={{ ...inputSt, width:85, padding:"8px 12px", border:`1.5px solid ${C.orange}` }} type="number" placeholder="121" value={costInput} onChange={e=>setCostInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")saveCost(mat,costInput);if(e.key==="Escape"){setEditingCost(null);setCostInput("");}}} autoFocus />
                  <button onClick={()=>saveCost(mat,costInput)} style={{ padding:"8px 14px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>✓</button>
                  <button onClick={()=>{setEditingCost(null);setCostInput("");}} style={{ padding:"8px 12px", background:C.bg4, color:C.t2, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", cursor:"pointer" }}>✕</button>
                </div>
              ) : (
                <div style={{ display:"flex", gap:6 }}>
                  <button onClick={()=>{setEditingCost(mat);setCostInput(matCosts[mat]||"");}} style={{ padding:"8px 14px", background:matCosts[mat]?C.bg3:C.orangeBg, color:matCosts[mat]?C.t2:C.orange, border:`1px solid ${matCosts[mat]?C.bg5:C.orange}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer" }}>
                    {matCosts[mat]?`Bs. ${matCosts[mat]}`:"+ Agregar"}
                  </button>
                  {matCosts[mat] && <button onClick={()=>deleteCost(mat)} style={{ padding:"8px 10px", background:C.redBg, color:C.red, border:`1px solid #4A1A10`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", cursor:"pointer" }}>×</button>}
                </div>
              )}
            </div>
          ))}
        </div>
        {SectionLabel({color:C.t3, children:<>Resumen histórico</>})}
        <div style={{ background:C.bg2, borderRadius:C.r, padding:"4px 16px", marginBottom:16, border:`1px solid ${C.bg4}` }}>
          {[["Total vendido",fmtMoney(totalRevenue)],["Costos (filamento, máquina y fallas)",`- ${fmtMoney(totalMatCost)}`],["Utilidad neta",fmtMoney(totalProfit)],["Margen promedio",`${avgMargin.toFixed(1)}%`]].map(([l,v],i,arr)=>(
            <div key={i} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"12px 0", borderBottom:i<arr.length-1?`1px solid ${C.bg4}`:"none" }}>
              <span style={{ fontSize:"var(--fs-sec)", color:C.t2 }}>{l}</span>
              <span style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:i===2?totalProfit>=0?C.green:C.red:i===3?avgMargin>=50?C.green:avgMargin>=25?C.yellow:C.red:C.t1 }}>{v}</span>
            </div>
          ))}
        </div>
      </div>
    );
  };

  // Mantenimiento de una máquina: horas impresas y cada tarea con cuánto falta
  const [editMant, setEditMant] = useState(null);   // "pid:tid" del intervalo que se está cambiando
  const [editMantVal, setEditMantVal] = useState("");
  const PanelMant = (p) => {
    const tareas = tareasDe(p), horas = horasDe(p.id), fallasP = fallas.filter(f=>f.printer===p.id);
    return (
      <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"14px 16px", marginTop:-4, marginBottom:16 }}>
        <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", gap:8, marginBottom:10, flexWrap:"wrap" }}>
          <div style={{ fontSize:"var(--fs-sec)", fontWeight:900, color:C.t2, textTransform:"uppercase", letterSpacing:.7 }}>Mantenimiento</div>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}><b style={{ color:C.t1 }}>{Math.round(horas)} h</b> impresas{Number(p.segPuenteDesde) ? <span> · reales desde el {new Date(Number(p.segPuenteDesde)).toLocaleDateString("es-ES",{day:"numeric",month:"short"})}</span> : null}{fallasP.length?` · ${fallasP.length} falla${fallasP.length>1?"s":""}`:""}</div>
        </div>
        {tareas.map(t => {
          const k = p.id+":"+t.id, pct = Math.max(0, Math.min(100, t.uso/(Number(t.cada)||1)*100));
          const color = t.vencida ? "#E53212" : t.pronto ? C.yellow : C.green;
          return (
            <div key={t.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 0", borderTop:`1px solid ${C.bg4}` }}>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{t.nombre}</div>
                <div style={{ display:"flex", alignItems:"center", gap:8, fontSize:"var(--fs-aux)", color:C.t3, marginTop:2, flexWrap:"wrap" }}>
                  {editMant===k ? (
                    <span style={{ display:"inline-flex", gap:6, alignItems:"center" }}>cada
                      <input autoFocus type="number" value={editMantVal} onChange={e=>setEditMantVal(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){ mantCada(p,t.id,editMantVal); setEditMant(null);} if(e.key==="Escape") setEditMant(null); }} style={{ ...inputSt, width:80, padding:"4px 8px", fontSize:"var(--fs-sec)" }} /> h
                      <button onClick={()=>{ mantCada(p,t.id,editMantVal); setEditMant(null); }} style={{ background:C.orange, color:"#191513", border:"none", borderRadius:C.rXs, padding:"4px 10px", fontWeight:900, cursor:"pointer", minHeight:32 }}>OK</button>
                    </span>
                  ) : (
                    <button onClick={()=>{ setEditMant(k); setEditMantVal(String(t.cada)); }} title="Cambiar intervalo" style={{ background:"none", border:"none", padding:0, minHeight:0, minWidth:0, color:C.t3, fontSize:"var(--fs-aux)", cursor:"pointer", textDecoration:"underline", textDecorationColor:C.bg5, textUnderlineOffset:3 }}>cada {t.cada} h</button>
                  )}
                  <span style={{ color, fontWeight:800 }}>{t.vencida ? `toca ahora (pasó ${Math.round(-t.faltan)} h)` : `faltan ${Math.round(t.faltan)} h`}</span>
                  {t.hechoAt && <span>· hecho {haceDias(t.hechoAt)}</span>}
                </div>
                <div style={{ height:5, background:C.bg4, borderRadius:4, marginTop:6, overflow:"hidden" }}><div style={{ height:"100%", width:`${pct}%`, background:color }} /></div>
              </div>
              <button onClick={()=>mantHecho(p,t.id)} style={{ minHeight:40, padding:"0 14px", borderRadius:C.rSm, border:`1px solid ${t.vencida?C.orange:C.bg5}`, background:t.vencida?C.orange:C.bg3, color:t.vencida?"#191513":C.t2, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>Hecho</button>
            </div>
          );
        })}
      </div>
    );
  };

  // ─── PRINTERS VIEW ────────────────────────────────────────────────────────
  const PrintersView = () => (
    <div className="view-pad" style={{ maxWidth:isDesktop?900:isTablet?700:"100%", margin:"0 auto" }}>
      {SectionLabel({color:C.t3, children:<>Tus impresoras</>})}
      {PanelPuente()}
      {printers.map(p=><Fragment key={p.id}>{PrinterCard({p:p, showActions:true})}{PanelMant(p)}</Fragment>)}
      {/* Diagnóstico (antes estaba en el menú lateral): cuánto tardó en abrir y en conectarse */}
      <div style={{ margin:"6px 2px 14px" }}>{TextoArranque()}</div>
      <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", margin:"0 2px 18px", fontSize:"var(--fs-aux)", color:C.t3 }}>
        <span>Historial en este aparato: {historial.docs.length} pedidos entregados{historial.at ? ` · al día de ${new Date(historial.at).toLocaleString("es-ES",{ day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" })}` : ""}. Se actualiza solo una vez por día.</span>
        <button onClick={()=>bajarHistorial(true)} disabled={bajandoHist} style={{ minHeight:34, padding:"0 12px", borderRadius:C.rSm, border:`1px solid ${C.bg5}`, background:C.bg3, color:C.t1, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>{bajandoHist ? "Actualizando…" : "Actualizar ahora"}</button>
      </div>
      <button onClick={()=>{setEditP(null);setPForm(P0);setShowPForm(true);}} style={{ width:"100%", padding:"16px", background:C.bg2, border:`2px dashed ${C.bg5}`, borderRadius:C.r, color:C.t3, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:4 }}>
        + Agregar nueva impresora
      </button>
    </div>
  );


  // ─── CONTROL POR VOZ ──────────────────────────────────────────────────────
  // El navegador pasa la voz a texto; /api/voz se lo manda a Claude con un resumen de los pedidos activos y devuelve
  // qué haría. Nada se guarda sin tocar "Confirmar" (y un pedido nuevo abre el formulario para revisarlo).
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const ESTADO_VOZ = { pending:"en cola", printing:"imprimiendo", paused:"en pausa", done:"listo", shipping:"para envío", shipped:"entregado" };
  const ACCION_VOZ = { listo:"Marcar como listo", entregado:"Marcar como entregado", para_envio:"Pasar a envío", imprimiendo:"Empezar a imprimir", pausado:"Pausar", en_cola:"Volver a la cola" };
  const horaVoz = (t) => t ? new Date(t).toLocaleString("es-BO", { weekday:"short", day:"numeric", month:"short", hour:"2-digit", minute:"2-digit" }) : null;
  const contextoVoz = () => ({
    pedidos: jobs.filter(j => j.status !== "shipped" || Number(j.shippedAt || 0) > Date.now() - 7 * DIA).map(j => ({
      id:j.id, que:j.fileName, cliente:j.clientName || "", tel:j.clientPhone || "", estado:ESTADO_VOZ[j.status] || j.status, cant:unidades(j),
      ...(piezasDe(j) > 1 ? { piezas:piezasDe(j), hechas:hechasDe(j) } : {}),
      // minutos de impresión: por unidad, y lo que falta (null = sin duración cargada)
      min_unidad:Number(j.duration) || null, min_falta: ["printing","paused"].includes(j.status) ? Number(j.remaining) || null : ["pending"].includes(j.status) ? minutosTotales(j) || null : 0,
      material:[j.material, j.color].filter(Boolean).join(" ") || null, gramos:Number(j.weight) ? Number(j.weight) * unidades(j) : null,
      total:Number(j.price) || 0, saldo:saldoDe(j), maquina:printers.find(p => p.id === j.printer)?.name || null, entrega:horaVoz(j.deliveryAt) })),
    catalogo: products.map(p => ({ id:p.id, nombre:p.name, precio:Number(p.price) || 0, min:Number(p.duration) || null })),
    // Cada máquina: estado real (puente) y su plan: lo que imprime y su cola en orden, con hora estimada de inicio y fin
    maquinas: printers.map(p => { const v = vivaDe(p.id); return {
      id:p.id, nombre:p.name, tipo:p.type, conectada:conectadaP(p), estado: v ? v.estado : (conectadaP(p) ? "libre" : "sin conexión"),
      plan: planDe(p).map(b => ({ pedido:b.j ? b.j.id : null, que:b.j ? b.j.fileName : `sin pedido: ${nombreArchivo(b.archivo).nombre}`, desde:horaVoz(b.ini), hasta:b.sinTiempo ? "sin duración" : horaVoz(b.fin) })) }; }),
    margen_entre_impresiones_min: margenImp,
    horario_taller: "lun a vie 9:00-12:15 y 15:00-19:00, sáb 8:30-13:00 (las máquinas pueden seguir imprimiendo de noche, pero para arrancar una impresión tiene que haber alguien)",
  });
  const decirVoz = (t) => { try { const u = new SpeechSynthesisUtterance(t); u.lang = "es-ES"; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch (e) {} };
  const enviarVoz = async (texto) => {
    texto = String(texto || "").trim(); if (!texto) { setVoz(null); return; }
    setVoz({ fase:"pensando", texto });
    if (DEMO) {   // en la demo no hay Claude: una respuesta de ejemplo
      const j = jobs.find(x => x.status === "printing") || jobs[0];
      setVoz({ fase:"propuesta", texto, acciones:[{ tipo:"cambiar_estado", datos:{ cambios:[{ id:j.id, estado:"listo" }] } }] }); return;
    }
    try {
      const idToken = await fbAuth.currentUser?.getIdToken();
      const r = await fetch("/api/voz", { method:"POST", headers:{ "content-type":"application/json" }, body: JSON.stringify({ texto, idToken, contexto: contextoVoz(), historial: charlaVoz.current.slice(-8) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setVoz({ fase:"error", texto, error: d.falta === "clave" ? "Falta conectar Claude: hay que cargar la clave ANTHROPIC_API_KEY en Vercel." : r.status === 401 ? "Solo la cuenta del taller puede usar la voz." : "Claude no respondió. Probá de nuevo." }); return; }
      const acciones = d.acciones || [];
      const resumen = acciones.map(a => a.tipo === "responder" || a.tipo === "preguntar" ? a.datos.texto : a.tipo === "cambiar_estado" ? `Propuse: ${(a.datos.cambios || []).map(c => `${c.estado} ${c.id}`).join(", ")}` : a.tipo === "nuevo_pedido" ? `Propuse anotar: ${a.datos.cantidad || 1} × ${a.datos.producto}` : `Abrí ${JSON.stringify(a.datos)}`).join(" ");
      charlaVoz.current = [...charlaVoz.current, { role:"user", content:texto }, { role:"assistant", content: resumen || "(sin respuesta)" }];
      // Si solo pidió ir a algún lado, se lo lleva y se cierra el panel
      const ir = acciones.find(a => a.tipo === "ir_a");
      if (ir && acciones.length === 1) { const a = irVoz(ir.datos || {}); if (a) { setVoz(null); toast_(`Abriendo ${a}`); return; } }
      setVoz({ fase:"propuesta", texto, acciones: acciones.filter(a => a.tipo !== "ir_a" || !irVoz(a.datos || {})) });
      const resp = acciones.find(a => a.tipo === "responder" || a.tipo === "preguntar"); if (resp) decirVoz(resp.datos.texto);
    } catch (e) { setVoz({ fase:"error", texto, error: navigator.onLine ? "No se pudo hablar con Claude. Probá de nuevo." : "Sin internet." }); }
  };
  const escucharVoz = () => {
    if (!SR) { setVoz({ fase:"escribir", texto:"" }); return; }
    try { recVoz.current?.abort(); } catch (e) {}
    const rec = new SR(); recVoz.current = rec; rec.lang = "es-BO"; rec.interimResults = true; rec.continuous = false;
    let final = "";
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; final = t; setVoz(v => v && v.fase === "escuchando" ? { ...v, texto:t } : v); };
    rec.onerror = (e) => { if (e.error === "not-allowed") setVoz({ fase:"error", texto:"", error:"El navegador no dio permiso al micrófono. Activalo en la configuración del sitio o escribí el pedido." }); };
    rec.onend = () => setVoz(v => { if (v && v.fase === "escuchando") { if (final.trim()) { setTimeout(() => enviarVoz(final), 0); return { ...v, texto:final }; } return { fase:"escribir", texto:"" }; } return v; });
    setVoz({ fase:"escuchando", texto:"" }); rec.start();
  };
  const aplicarEstadoVoz = (j, est) => {
    if (est === "listo") completeJ(j.id);
    else if (est === "entregado") shippedJ(j.id, j);
    else if (est === "para_envio") toShipJ(j.id);
    else if (est === "imprimiendo") { if (j.status === "paused") resumeJ(j.id); else startJ(j); }
    else if (est === "pausado") pauseJ(j.id);
    else if (est === "en_cola") cambiarEstadoJ(j.id, { status:"pending", remaining:minutosTotales(j), runStart:null, startedAt:null }, "Volvió a la cola");
  };
  // "Llevame al pedido de …": ir no cambia nada, así que se hace al toque (sin confirmar)
  const SECCION_VOZ = { inicio:"dashboard", cola:"queue", web:"web", envios:"shipping", clientes:"clients", estadisticas:"stats", productos:"products", maquinas:"printers", planificador:"plan" };
  const irVoz = (d) => {
    const j = d.pedido_id && jobs.find(x => x.id === d.pedido_id), jc = d.cliente_pedido_id && jobs.find(x => x.id === d.cliente_pedido_id);
    if (j) { goToJob(j.id); return `«${j.fileName}»${j.clientName ? ` · ${j.clientName}` : ""}`; }
    if (jc) { abrirCliente(jc); return jc.clientName || "el cliente"; }
    if (d.seccion === "atrasados" || d.seccion === "hoy") { abrirCola(d.seccion); return d.seccion === "hoy" ? "lo de hoy" : "producción atrasada"; }
    if (SECCION_VOZ[d.seccion]) { setView(SECCION_VOZ[d.seccion]); return d.seccion; }
    return null;
  };
  const prefillVoz = (d) => {
    const prod = products.find(p => p.id === d.producto_id), q = Math.max(1, Number(d.cantidad) || 1);
    const unit = Number(d.precio_unitario) || Number(prod?.price) || 0, f = {};
    f.fileName = prod?.name || d.producto || ""; f.quantity = String(q);
    if (d.cliente) f.clientName = d.cliente; if (d.telefono) f.clientPhone = d.telefono;
    if (unit) { f.unitPrice = String(unit); f.price = String(Math.round(unit * q * 100) / 100); }
    if (Number(d.adelanto) > 0) f.deposit = String(d.adelanto);
    if (d.entrega && !isNaN(Date.parse(d.entrega))) f.deliveryAt = Date.parse(d.entrega);
    f.material = d.material || prod?.material || ""; f.color = d.color || prod?.color || "";
    if (prod) { f.weight = prod.weight || ""; f.duration = prod.duration || ""; if (Number(prod.partes) > 1) f.partes = String(prod.partes); }
    if (d.impresora_id && printers.some(p => p.id === d.impresora_id)) f.printer = d.impresora_id;
    f.notes = [d.notas, "Anotado por voz"].filter(Boolean).join(" · ");
    return f;
  };
  const BotonVoz = () => (
    <button onClick={escucharVoz} aria-label="Hablar con el Manager" title="Hablar: «el pedido de Chloe ya está listo»"
      style={{ width:42, height:38, display:"flex", alignItems:"center", justifyContent:"center", background: voz?.fase === "escuchando" ? C.orange : C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, cursor:"pointer", color: voz?.fase === "escuchando" ? "#191513" : C.t1 }}>
      <Mic size={18} aria-hidden="true" />
    </button>
  );
  const PanelVoz = () => {
    if (!voz) return null;
    const cerrar = () => { try { recVoz.current?.abort(); } catch (e) {} try { window.speechSynthesis.cancel(); } catch (e) {} charlaVoz.current = []; setVoz(null); };
    const estados = (voz.acciones || []).filter(a => a.tipo === "cambiar_estado").flatMap(a => a.datos?.cambios || [])
      .map(c => ({ ...c, j: jobs.find(x => x.id === c.id) }));
    const nuevos = (voz.acciones || []).filter(a => a.tipo === "nuevo_pedido");
    const textos = (voz.acciones || []).filter(a => a.tipo === "responder" || a.tipo === "preguntar");
    const confirmar = () => { const l = estados.filter(c => c.j); cerrar(); l.forEach(c => aplicarEstadoVoz(c.j, c.estado)); };
    const btn = (ppal) => ({ minHeight:46, padding:"0 18px", borderRadius:C.rMd, border: ppal ? "none" : `1px solid ${C.bg5}`, background: ppal ? `linear-gradient(135deg,${C.orange},${C.orangeD})` : "transparent", color: ppal ? "#191513" : C.t1, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" });
    return (
      <div onClick={e=>{ if (e.target === e.currentTarget) cerrar(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.8)", zIndex:80, display:"flex", alignItems: isMobile ? "flex-end" : "center", justifyContent:"center", padding: isMobile ? 0 : 20 }}>
        <div role="dialog" aria-modal="true" aria-label="Control por voz" style={{ background:C.bg2, width:"100%", maxWidth:520, borderRadius: isMobile ? "20px 20px 0 0" : C.r, border:`1px solid ${C.bg4}`, padding:"20px 18px calc(env(safe-area-inset-bottom) + 18px)" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:12 }}>
            <span aria-hidden="true" style={{ width:40, height:40, borderRadius:"50%", display:"flex", alignItems:"center", justifyContent:"center", background: voz.fase === "escuchando" ? C.orange : C.bg4, color: voz.fase === "escuchando" ? "#191513" : C.t1, animation: voz.fase === "escuchando" ? "w3dPulso 1.2s infinite" : "none" }}><Mic size={20} /></span>
            <div style={{ flex:1, fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{{ escuchando:"Te escucho…", pensando:"Pensando…", propuesta:"¿Hago esto?", error:"No se pudo", escribir:"Escribí lo que querés hacer" }[voz.fase]}</div>
            <button onClick={cerrar} aria-label="Cerrar" style={{ minWidth:40, minHeight:40, background:"transparent", border:"none", color:C.t3, cursor:"pointer" }}><X size={20} aria-hidden="true" /></button>
          </div>
          {voz.fase === "escribir" ? (
            <form onSubmit={e=>{ e.preventDefault(); enviarVoz(e.currentTarget.elements.t.value); }} style={{ display:"flex", gap:8 }}>
              <input name="t" autoFocus placeholder="ej: el pedido de Chloe ya está listo" style={{ ...inputSt, flex:1 }} />
              <button type="submit" style={btn(true)}>Enviar</button>
            </form>
          ) : (
            <div style={{ fontSize:"var(--fs-base)", color: voz.texto ? C.t1 : C.t3, background:C.bg3, borderRadius:C.rMd, padding:"12px 14px", minHeight:48, fontStyle: voz.texto ? "normal" : "italic" }}>
              {voz.texto ? `«${voz.texto}»` : "Decí, por ejemplo: «el pedido de Chloe ya está listo», «llevame al pedido de Chloe» o «anotá 10 llaveros negros para Juan para el viernes»"}
            </div>
          )}
          {voz.fase === "error" && <div role="alert" style={{ fontSize:"var(--fs-sec)", color:"#FF8A6B", fontWeight:800, marginTop:12 }}>{voz.error}</div>}
          {voz.fase === "propuesta" && (
            <div style={{ marginTop:14, display:"flex", flexDirection:"column", gap:8 }}>
              {textos.map((a, i) => (
                <div key={"t"+i} style={{ fontSize:"var(--fs-base)", color:C.t1, lineHeight:1.45 }}>
                  {a.datos.texto}
                  {a.tipo === "preguntar" && (a.datos.opciones || []).length > 0 && <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:10 }}>
                    {a.datos.opciones.map(o => <button key={o} onClick={()=>enviarVoz(`${voz.texto} — me refiero a: ${o}`)} style={{ minHeight:40, padding:"0 14px", borderRadius:C.rPill, border:`1px solid ${C.orange}66`, background:C.orangeBg, color:C.t1, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>{o}</button>)}
                  </div>}
                </div>
              ))}
              {estados.map((c, i) => (
                <div key={"e"+i} style={{ display:"flex", gap:10, alignItems:"center", background:C.bg3, border:`1px solid ${c.j ? C.bg5 : "#7A2A18"}`, borderRadius:C.rMd, padding:"10px 12px" }}>
                  <CheckCircle2 size={18} color={c.j ? C.orange : C.t4} aria-hidden="true" style={{ flexShrink:0 }} />
                  <div style={{ minWidth:0 }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>{ACCION_VOZ[c.estado] || c.estado}</div>
                    <div style={{ fontSize:"var(--fs-sec)", color:C.t3, overflowWrap:"anywhere" }}>{c.j ? `«${c.j.fileName}»${c.j.clientName ? ` · ${c.j.clientName}` : ""} · ahora ${ESTADO_VOZ[c.j.status] || c.j.status}` : "No encontré ese pedido"}</div>
                  </div>
                </div>
              ))}
              {nuevos.map((a, i) => { const f = prefillVoz(a.datos); return (
                <div key={"n"+i} style={{ background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, padding:"10px 12px" }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>Pedido nuevo</div>
                  <div style={{ fontSize:"var(--fs-sec)", color:C.t2, overflowWrap:"anywhere" }}>{[`${f.quantity} × ${f.fileName}`, f.clientName, f.price ? fmtMoney(Number(f.price)) : "sin precio", f.deliveryAt ? `entrega ${new Date(f.deliveryAt).toLocaleString("es-ES",{ weekday:"short", day:"numeric", hour:"2-digit", minute:"2-digit" })}` : null].filter(Boolean).join(" · ")}</div>
                  <button onClick={()=>{ cerrar(); abrirNuevoTrabajo(f); }} style={{ ...btn(nuevos.length && !estados.length), marginTop:10, width:"100%" }}>Revisar y guardar</button>
                </div>
              ); })}
              {!textos.length && !estados.length && !nuevos.length && <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>No entendí qué hacer. Probá decirlo de otra forma.</div>}
            </div>
          )}
          <div style={{ display:"flex", gap:8, marginTop:16, flexWrap:"wrap" }}>
            {voz.fase === "propuesta" && estados.some(c => c.j) && <button onClick={confirmar} style={{ ...btn(true), flex:"1 1 160px" }}>Confirmar</button>}
            {(voz.fase === "propuesta" || voz.fase === "error") && <button onClick={escucharVoz} style={{ ...btn(!estados.some(c => c.j)), flex:"1 1 140px" }}>{SR ? (textos.length ? "Responder / seguir" : "Hablar de nuevo") : "Escribir de nuevo"}</button>}
            {voz.fase === "escuchando" && <button onClick={()=>{ try { recVoz.current?.stop(); } catch (e) {} }} style={{ ...btn(true), flex:1 }}>Listo, ya dije</button>}
            {voz.fase !== "escribir" && voz.fase !== "pensando" && voz.fase !== "escuchando" && <button onClick={()=>setVoz({ fase:"escribir", texto:"" })} style={{ ...btn(false), flex:"1 1 120px" }}>Escribir</button>}
          </div>
        </div>
      </div>
    );
  };

  // ─── PLANIFICADOR ─────────────────────────────────────────────────────────
  // Una fila por máquina: lo que imprime ahora y, detrás, su cola (pausados primero, después por prioridad),
  // con la hora estimada de fin de cada uno. Es una cuenta seguida: no suma el rato entre que termina una y
  // empezás la siguiente, ni las noches. Si un trabajo terminaría después de la entrega acordada, se marca.
  const margenImp = Math.max(0, Number(operacion.margenImp ?? 10) || 0);
  const planDe = (p) => {
    let t = Date.now(); const out = [];
    const act = pActive(p.id), viva = vivaDe(p.id);
    if (act) { const min = Math.max(1, Number(act.remaining) || 0), fin = t + min * 60000; out.push({ k:act.id, j:act, ini:t, fin, min, tipo:"ahora" }); t = fin + margenImp * 60000; }
    else if (viva && OCUPADA_M.includes(viva.estado)) { const min = Math.max(1, Math.round((Number(viva.faltaSeg) || 0) / 60)), fin = t + min * 60000; out.push({ k:"viva"+p.id, archivo:viva.archivo || "sin nombre", ini:t, fin, min, tipo:"sinpedido", viva }); t = fin + margenImp * 60000; }
    const cola = jobs.filter(j => j.printer === p.id && (j.status === "pending" || j.status === "paused") && j.jobType !== "design")
      .sort((a,b) => (a.status === "paused" ? 0 : 1) - (b.status === "paused" ? 0 : 1) || (a.priority ?? a.createdAt ?? 0) - (b.priority ?? b.createdAt ?? 0));
    let incierto = false;
    cola.forEach(j => {
      const min = j.status === "paused" ? (Number(j.remaining) || minutosTotales(j)) : porTandas(j) ? Math.round((piezasDe(j) - hechasDe(j)) * minPieza(j)) : minutosTotales(j);
      // Sin tiempo cargado: no se inventa una duración. Se dibuja una marca chica rayada y se pide completarla.
      const fin = t + (min || 15) * 60000;
      // provisional: empieza después de algo sin duración, así que su hora no es real (se muestra con ≈ y borde punteado)
      out.push({ k:j.id, j, ini:t, fin, min, tipo: j.status === "paused" ? "pausa" : "cola", sinTiempo: !min, provisional: incierto }); t = fin + margenImp * 60000;
      if (!min) incierto = true;
    });
    return out;
  };
  // ¿La máquina está conectada? Con el puente andando lo dice la impresora; si no, lo que diga la ficha de la máquina.
  const conectadaP = (p) => maqDe(p.id) && puenteVivo ? !!vivaDe(p.id) : !!p.connected;
  // Capacidad de las próximas 24 h, por tipo (FDM y resina no se reemplazan entre sí). Solo cuentan las máquinas conectadas.
  // Los trabajos sin duración no suman horas: se avisa que el cálculo es parcial y cuántos datos faltan.
  const resumenCapacidad = () => {
    const ahoraT = Date.now(), finT = ahoraT + 24 * 3600000;
    const tipos = {};
    printers.forEach(p => {
      const tipo = /resina|resin|ld-?00/i.test(`${p.type} ${p.name}`) ? "Resina" : "FDM";
      const t = tipos[tipo] = tipos[tipo] || { tipo, horas:0, maquinas:0, libres:[], sinConexion:[], trabajos:0, sinDur:0, pausadas:0 };
      const bl = planDe(p), conectada = conectadaP(p);
      bl.forEach(b => { if (b.j) t.trabajos++; if (b.sinTiempo) { t.sinDur++; return; } t.horas += Math.max(0, Math.min(b.fin, finT) - Math.max(b.ini, ahoraT)) / 3600000; });
      if (!conectada) { t.sinConexion.push(p); return; }
      t.maquinas++;
      const viva = vivaDe(p.id), ocupada = bl.some(b => b.tipo === "ahora" || b.tipo === "sinpedido") || (viva && ["imprimiendo","preparando","pausada"].includes(viva.estado));
      if (viva && viva.estado === "pausada") t.pausadas++;
      if (!ocupada) t.libres.push({ p, cola: bl.length });
    });
    const lista = Object.values(tipos).map(t => ({ ...t, capacidad: t.maquinas * 24, pct: t.maquinas ? Math.min(100, Math.round(t.horas / (t.maquinas * 24) * 100)) : 0 }));
    const trabajos = lista.reduce((a,t) => a + t.trabajos, 0), sinDur = lista.reduce((a,t) => a + t.sinDur, 0);
    return { lista, sinDur, trabajos, conDatos: trabajos ? Math.round((trabajos - sinDur) / trabajos * 100) : 100,
      libres: lista.flatMap(t => t.libres), sinConexion: lista.flatMap(t => t.sinConexion) };
  };
  const BarraCapacidad = () => {
    if (!printers.length) return null;
    const r = resumenCapacidad(), abierto = verDisp || !isMobile;
    return (
      <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"12px 14px", margin:"10px 0" }}>
        <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t3, textTransform:"uppercase", letterSpacing:.7 }}>Capacidad próximas 24 h</div>
        {r.lista.filter(t => t.maquinas || t.trabajos).map(t => (
          <div key={t.tipo} style={{ marginTop:8 }}>
            <div style={{ display:"flex", alignItems:"baseline", gap:8, flexWrap:"wrap" }}>
              <span style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>{r.lista.length>1 ? `${t.tipo} · ` : ""}{t.maquinas ? `Ocupación estimada ${t.pct}%` : "Sin máquinas conectadas"}</span>
              {t.maquinas > 0 && <span style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>{Math.round(t.horas)} h programadas de {t.capacidad} h · {t.maquinas} conectada{t.maquinas===1?"":"s"}{t.pausadas?` (${t.pausadas} en pausa)`:""}</span>}
            </div>
            {t.maquinas > 0 && <div aria-hidden="true" style={{ height:6, background:C.bg4, borderRadius:4, marginTop:6 }}><div style={{ height:"100%", width:`${t.pct}%`, background:`linear-gradient(90deg,${C.orangeD},${C.orange})`, borderRadius:4 }} /></div>}
          </div>
        ))}
        {r.sinDur > 0 && (
          <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", marginTop:10, fontSize:"var(--fs-sec)", color:C.orange, fontWeight:800 }}>
            <span>Cálculo parcial · {r.sinDur} trabajo{r.sinDur===1?"":"s"} sin duración ({r.conDatos}% con datos)</span>
            <button onClick={()=>{ setPlanModo("agenda"); setView("plan"); }} style={{ minHeight:36, padding:"0 12px", borderRadius:C.rSm, border:`1px solid ${C.orange}66`, background:C.orangeBg, color:C.orange, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer" }}>Completar tiempos</button>
          </div>
        )}
        {isMobile && <button onClick={()=>setVerDisp(v=>!v)} aria-expanded={abierto} style={{ display:"flex", alignItems:"center", gap:6, marginTop:10, minHeight:36, padding:0, background:"transparent", border:"none", color:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", textAlign:"left" }}>
          {r.libres.length ? `${r.libres.length} libre${r.libres.length===1?"":"s"}` : "Ninguna libre"}{r.sinConexion.length ? ` · ${r.sinConexion.length} sin conexión` : ""} · Ver disponibilidad <ChevronDown size={16} aria-hidden="true" style={{ transform: abierto ? "rotate(180deg)" : "none", flexShrink:0 }} />
        </button>}
        {abierto && <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap", marginTop:10 }}>
          <span style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:r.libres.length ? C.orange : C.t3 }}>{r.libres.length ? "Libres ahora:" : "No hay máquinas libres"}</span>
          {r.libres.map(({ p, cola }) => (
            <button key={p.id} onClick={()=>{ setFStatus("pending"); setFPrinter(p.id); setQueueSearch(""); setView("queue"); }} title={`Ver la cola de ${p.name}`}
              style={{ minHeight:36, padding:"0 12px", borderRadius:C.rPill, border:`1px solid ${C.orange}66`, background:C.orangeBg, color:C.t1, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>
              {p.name}<span style={{ color:C.t3, fontWeight:600 }}> · {cola ? `${cola} en su cola` : "sin cola"}</span>
            </button>
          ))}
          {r.sinConexion.map(p => <span key={p.id} style={{ minHeight:36, display:"inline-flex", alignItems:"center", padding:"0 12px", borderRadius:C.rPill, border:`1px solid ${C.bg5}`, color:C.t3, fontSize:"var(--fs-sec)", fontWeight:700 }}>{p.name} · sin conexión</span>)}
        </div>}
      </div>
    );
  };
  const PlanificadorView = () => {
    const ahoraT = Date.now(), rango = planHoras * 3600000, finT = ahoraT + rango;
    const filas = printers.map(p => ({ p, bloques: planDe(p) }));
    const sinMaquina = jobs.filter(j => (j.status === "pending" || j.status === "paused") && j.jobType !== "design" && !printers.some(p => p.id === j.printer));
    const pasos = planHoras <= 12 ? 2 : planHoras <= 24 ? 3 : 12, marcas = [];
    { const d = new Date(ahoraT); d.setMinutes(0,0,0); d.setHours(d.getHours() + 1); while (d.getTime() < finT) { if (d.getHours() % pasos === 0) marcas.push(d.getTime()); d.setHours(d.getHours() + 1); } }
    const pos = (t) => Math.max(0, Math.min(100, (t - ahoraT) / rango * 100));
    const hora = (t) => { const d = new Date(t), hoy = new Date(); const mismo = d.toDateString() === hoy.toDateString();
      return (mismo ? "" : d.toLocaleDateString("es-ES",{ weekday:"short", day:"numeric" }).replace(".","") + " ") + d.toLocaleTimeString("es-ES",{ hour:"2-digit", minute:"2-digit" }); };
    const tarde = (b) => b.j && b.j.deliveryAt && !b.sinTiempo && b.fin > b.j.deliveryAt;
    const rayado = { background:`repeating-linear-gradient(135deg, ${C.bg3} 0 6px, ${C.bg4} 6px 12px)`, color:C.t2, border:`1px dashed ${C.t4}` };
    const sinTiempoL = filas.flatMap(f => f.bloques.filter(b => b.sinTiempo).map(b => ({ ...b, p:f.p })));
    const ponerDuracion = (j, v) => { const n = Math.round(Number(v)); if (n > 0) { updateDoc(doc(db,"jobs",j.id), { duration:n, remaining:n * unidades(j) }); toast_(`Duración guardada: ${fmtTime(n)} por unidad`); } };
    const InputDuracion = (j) => (
      <span style={{ display:"inline-flex", gap:6, alignItems:"center" }} onClick={e=>e.stopPropagation()}>
        <input type="number" inputMode="numeric" min="1" placeholder="min" aria-label={`Duración de ${j.fileName} en minutos por unidad`} onKeyDown={e=>{ if(e.key==="Enter") ponerDuracion(j, e.currentTarget.value); }}
          style={{ ...inputSt, width:84, padding:"8px 10px", fontSize:"var(--fs-sec)" }} />
        <button onClick={e=>ponerDuracion(j, e.currentTarget.previousSibling.value)} style={{ minHeight:40, padding:"0 12px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer" }}>Guardar</button>
      </span>
    );
    const estilo = (b) => b.sinTiempo ? rayado : b.tipo === "ahora" ? { background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none" }
      : b.tipo === "sinpedido" ? { background:C.orangeBg, color:C.orange, border:`2px dashed ${C.orange}` }
      : b.tipo === "pausa" ? { background:C.bg3, color:C.t1, border:`2px solid #E9521E` }
      : { background:C.bg4, color:C.t1, border:`1px solid ${C.bg5}` };
    const sel = filas.flatMap(f => f.bloques.map(b => ({ ...b, p:f.p }))).find(b => b.k === planSel);
    const ANCHO_NOMBRE = isMobile ? 112 : 170;
    const modo = planModo || (isMobile ? "agenda" : "linea");
    const soloHora = (t) => new Date(t).toLocaleTimeString("es-ES",{ hour:"2-digit", minute:"2-digit" });
    // Agenda (celu): una tarjeta por máquina con sus trabajos uno debajo del otro, sin recortar nombres
    const Agenda = () => (
      <div style={{ display:"flex", flexDirection:"column", gap:12 }}>
        {filas.map(({ p, bloques }) => {
          const ultimo = bloques[bloques.length-1], viva = vivaDe(p.id), est = viva ? (ESTADO_M[viva.estado] || ESTADO_M.libre) : null;
          return (
            <div key={p.id} style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"14px 14px 8px" }}>
              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8 }}>
                <span aria-hidden="true" style={{ width:10, height:10, borderRadius:"50%", background: est ? est.c : C.t4, flexShrink:0 }} />
                <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, flex:1, minWidth:0, lineHeight:1.25 }}>{p.name}</div>
              </div>
              {!bloques.length && <div style={{ fontSize:"var(--fs-base)", color:C.t3, padding:"4px 0 8px" }}>Sin trabajos asignados · {conectadaP(p) ? "libre ahora" : "sin conexión"}</div>}
              {bloques.map(b => (
                <button key={b.k} onClick={()=>setPlanSel(planSel===b.k?null:b.k)} aria-pressed={planSel===b.k}
                  style={{ width:"100%", display:"flex", gap:12, alignItems:"flex-start", textAlign:"left", padding:"10px 0", background:"transparent", border:"none", borderTop:`1px solid ${C.bg4}`, cursor:"pointer", color:C.t1 }}>
                  <div style={{ width:104, flexShrink:0, fontSize:"var(--fs-sec)", fontWeight:800, color: b.tipo==="ahora" ? C.orange : b.provisional ? C.t3 : C.t2, lineHeight:1.35 }}>{b.provisional ? <>Inicio por confirmar<div style={{ fontWeight:600, fontSize:"var(--fs-aux)" }}>≈{soloHora(b.ini)}{b.sinTiempo ? "" : ` – ≈${soloHora(b.fin)}`}</div></> : <>{soloHora(b.ini)} – {b.sinTiempo ? "?" : soloHora(b.fin)}</>}{new Date(b.fin).toDateString()!==new Date().toDateString() && <div style={{ fontSize:"var(--fs-base)", color:C.t3, fontWeight:700, textTransform:"capitalize" }}>{new Date(b.fin).toLocaleDateString("es-ES",{ weekday:"short", day:"numeric" }).replace(".","")}</div>}</div>
                  <div style={{ flex:1, minWidth:0, borderLeft:`3px ${b.provisional||b.sinTiempo?"dashed":"solid"} ${b.tipo==="ahora"?C.orange:b.tipo==="pausa"?"#E9521E":b.tipo==="sinpedido"?C.orange:b.provisional||b.sinTiempo?C.t4:C.bg5}`, paddingLeft:10 }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:800, lineHeight:1.3, overflowWrap:"anywhere" }}>{b.j ? b.j.fileName : `Sin pedido · ${nombreArchivo(b.archivo).nombre}`}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2 }}>{[b.j?.clientName, b.tipo==="ahora"?"imprimiendo":b.tipo==="pausa"?"en pausa":b.tipo==="sinpedido"?"sin pedido vinculado":"en cola", b.sinTiempo ? null : fmtTime(b.min), !b.j ? nombreArchivo(b.archivo).meta || null : null].filter(Boolean).join(" · ")}</div>
                    {b.sinTiempo && <div style={{ marginTop:6 }}><div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, marginBottom:4 }}>Falta la duración: ¿cuántos minutos por unidad?</div>{InputDuracion(b.j)}</div>}
                    {tarde(b) && <div style={{ fontSize:"var(--fs-base)", color:"#FF8A6B", fontWeight:800, marginTop:2 }}>No llega a la entrega ({hora(b.j.deliveryAt)})</div>}
                  </div>
                </button>
              ))}
              {ultimo && <div style={{ display:"flex", gap:12, padding:"10px 0 6px", borderTop:`1px solid ${C.bg4}` }}>
                <div style={{ width:104, flexShrink:0, fontSize:"var(--fs-sec)", fontWeight:800, color:C.t2 }}>{ultimo.provisional || ultimo.sinTiempo ? "≈" : ""}{soloHora(ultimo.fin)}</div>
                <div style={{ fontSize:"var(--fs-base)", color:C.t2, fontWeight:700, paddingLeft:13 }}>Disponible{ultimo.provisional || ultimo.sinTiempo ? " (hora por confirmar)" : ""}</div>
              </div>}
            </div>
          );
        })}
      </div>
    );
    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1500:"100%", margin:"0 auto" }}>
        <div style={{ display:"flex", alignItems:"flex-end", justifyContent:"space-between", gap:12, flexWrap:"wrap", marginBottom:6 }}>
          <div>
            <div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.t1 }}>Planificador</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2, maxWidth:620 }}>Lo que imprime cada máquina y lo que le sigue en su cola, con la hora estimada de fin. Suma el margen entre impresiones; no cuenta las noches.</div>
          </div>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <div role="group" aria-label="Cómo verlo" style={{ display:"flex", gap:2, background:C.bg3, borderRadius:C.rPill, padding:3 }}>
            {[["agenda","Agenda"],["linea","Línea de tiempo"]].map(([k,l]) => <button key={k} onClick={()=>setPlanModo(k)} aria-pressed={modo===k} style={{ minHeight:36, padding:"0 14px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-base)", fontWeight:800, background:modo===k?C.orange:"transparent", color:modo===k?"#191513":C.t3 }}>{l}</button>)}
          </div>
          {modo==="linea" && <div role="group" aria-label="Cuánto tiempo mostrar" style={{ display:"flex", gap:2, background:C.bg3, borderRadius:C.rPill, padding:3 }}>
            {[[12,"12 h"],[24,"24 h"],[72,"3 días"]].map(([h,l]) => <button key={h} onClick={()=>setPlanHoras(h)} aria-pressed={planHoras===h} style={{ minHeight:36, padding:"0 14px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:planHoras===h?C.orange:"transparent", color:planHoras===h?"#191513":C.t3 }}>{l}</button>)}
          </div>}
          </div>
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", marginTop:12, fontSize:"var(--fs-sec)", color:C.t2 }}>
          <label htmlFor="margen-imp">Margen entre impresiones (sacar pieza, limpiar cama):</label>
          <input id="margen-imp" type="number" inputMode="numeric" min="0" max="120" defaultValue={margenImp} key={margenImp}
            onBlur={e=>{ const v = Math.max(0, Math.round(Number(e.target.value)||0)); if (v !== margenImp) { setDoc(doc(db,"config","operacion"), { ...operacion, margenImp:v }); toast_(`Margen: ${v} min`); } }}
            onKeyDown={e=>{ if(e.key==="Enter") e.currentTarget.blur(); }}
            style={{ ...inputSt, width:80, padding:"8px 10px", fontSize:"var(--fs-sec)" }} />
          <span>min</span>
        </div>
        {BarraCapacidad()}
        {sinTiempoL.length > 0 && (
          <details style={{ marginTop:12, background:C.orangeBg, border:`1px solid ${C.orange}66`, borderRadius:C.r, padding:"10px 14px" }}>
            <summary style={{ cursor:"pointer", listStyle:"none", display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", minHeight:40 }}>
              <span style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>⚠️ {sinTiempoL.length} trabajo{sinTiempoL.length>1?"s":""} sin duración</span>
              <span style={{ fontSize:"var(--fs-sec)", color:C.t2 }}>Los horarios que siguen pueden variar.</span>
              <span style={{ marginLeft:"auto", fontSize:"var(--fs-sec)", fontWeight:900, color:C.orange, display:"inline-flex", alignItems:"center", gap:4 }}>Completar tiempos <ChevronDown size={16} aria-hidden="true" /></span>
            </summary>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2, marginTop:6 }}>Minutos por unidad. Al guardar, la agenda se recalcula.</div>
            <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:10, maxHeight:420, overflowY:"auto" }}>
              {sinTiempoL.map(b => (
                <div key={b.k} style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
                  <div style={{ flex:"1 1 180px", minWidth:0 }}>
                    <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1, overflowWrap:"anywhere" }}>{b.j.fileName}{unidades(b.j)>1?` ×${unidades(b.j)}`:""}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{b.p.name}{b.j.clientName?` · ${b.j.clientName}`:""}</div>
                  </div>
                  {InputDuracion(b.j)}
                </div>
              ))}
            </div>
          </details>
        )}
        {modo==="agenda" ? <div style={{ marginTop:12 }}>{Agenda()}</div> : <>
        <div style={{ display:"flex", gap:14, flexWrap:"wrap", fontSize:"var(--fs-aux)", color:C.t3, margin:"10px 0 12px" }}>
          {[["ahora","Imprimiendo"],["cola","En cola"],["pausa","En pausa"],["sinpedido","Sin pedido vinculado"]].map(([t,l]) => <span key={t} style={{ display:"inline-flex", alignItems:"center", gap:6 }}><span aria-hidden="true" style={{ width:16, height:10, borderRadius:3, ...estilo({ tipo:t }) }} />{l}</span>)}
          <span style={{ display:"inline-flex", alignItems:"center", gap:6 }}><span aria-hidden="true" style={{ width:16, height:10, borderRadius:3, background:C.bg4, border:`1px dashed ${C.t4}`, opacity:.75 }} />≈ Hora por confirmar</span>
          <span style={{ display:"inline-flex", alignItems:"center", gap:6 }}><span aria-hidden="true" style={{ width:16, height:10, borderRadius:3, background:C.bg4, boxShadow:`inset 0 -3px 0 ${C.red}` }} />No llega a la entrega</span>
        </div>
        <div style={{ overflowX:"auto", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"10px 12px 14px" }}>
          <div style={{ minWidth: isMobile ? 640 : 0 }}>
            <div style={{ display:"flex", height:22, marginBottom:4 }}>
              <div style={{ width:ANCHO_NOMBRE, flexShrink:0, fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800 }}>Ahora {new Date(ahoraT).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}</div>
              <div style={{ position:"relative", flex:1 }}>
                {marcas.map(t => { const d = new Date(t); return <span key={t} style={{ position:"absolute", left:`${pos(t)}%`, transform:"translateX(-50%)", fontSize:"var(--fs-aux)", color: d.getHours()===0 ? C.t1 : C.t4, fontWeight: d.getHours()===0 ? 800 : 500, whiteSpace:"nowrap" }}>{d.getHours()===0 ? d.toLocaleDateString("es-ES",{weekday:"short",day:"numeric"}).replace(".","") : `${d.getHours()}h`}</span>; })}
              </div>
            </div>
            {filas.map(({ p, bloques }) => {
              const ultimo = bloques[bloques.length-1], fuera = bloques.filter(b => b.ini >= finT).length;
              return (
                <div key={p.id} style={{ display:"flex", alignItems:"center", minHeight:58, borderTop:`1px solid ${C.bg4}` }}>
                  <div style={{ width:ANCHO_NOMBRE, flexShrink:0, paddingRight:10, minWidth:0 }}>
                    <div title={p.name} style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.name}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color: !conectadaP(p) ? C.t4 : ultimo ? C.t3 : C.green, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{!conectadaP(p) ? "Sin conexión" : ultimo ? `Libre ${ultimo.provisional||ultimo.sinTiempo?"≈":""}${hora(ultimo.fin)}` : "Libre ahora"}</div>
                  </div>
                  <div style={{ position:"relative", flex:1, height:42 }}>
                    {marcas.map(t => <div key={t} aria-hidden="true" style={{ position:"absolute", left:`${pos(t)}%`, top:-8, bottom:-8, width:1, background: new Date(t).getHours()===0 ? C.bg5 : C.bg3 }} />)}
                    {bloques.filter(b => b.ini < finT).map(b => {
                      const izq = pos(b.ini), ancho = Math.max(1.2, pos(b.fin) - izq), nombre = b.j ? b.j.fileName : `Sin pedido · ${nombreArchivo(b.archivo).nombre}`;
                      return (
                        <button key={b.k} onClick={()=>setPlanSel(planSel===b.k?null:b.k)} aria-pressed={planSel===b.k}
                          title={`${nombre}${b.j?.clientName?` · ${b.j.clientName}`:""} · ${hora(b.ini)} → ${hora(b.fin)}`}
                          style={{ position:"absolute", left:`${izq}%`, width:`calc(${ancho}% - 3px)`, top:2, bottom:2, borderRadius:C.rXs||6, padding:"0 8px", textAlign:"left", cursor:"pointer", overflow:"hidden", whiteSpace:"nowrap", textOverflow:"ellipsis", fontSize:"var(--fs-aux)", fontWeight:800, lineHeight:"16px", display:"flex", flexDirection:"column", justifyContent:"center",
                            ...estilo(b), ...(b.provisional && !b.sinTiempo ? { border:`1px dashed ${C.t4}`, opacity:.75 } : {}), ...(tarde(b) ? { boxShadow:`inset 0 -3px 0 ${C.red}` } : {}), outline: planSel===b.k ? `2px solid ${C.t1}` : "none", outlineOffset:1 }}>
                          <span style={{ overflow:"hidden", textOverflow:"ellipsis" }}>{nombre}</span>
                          {ancho > 9 && <span style={{ fontWeight:600, opacity:.8, overflow:"hidden", textOverflow:"ellipsis" }}>{b.sinTiempo ? "sin duración" : `${fmtTime(b.min)} · hasta ${b.provisional?"≈":""}${hora(b.fin)}`}</span>}
                        </button>
                      );
                    })}
                    {fuera > 0 && <span style={{ position:"absolute", right:4, top:"50%", transform:"translateY(-50%)", fontSize:"var(--fs-aux)", fontWeight:800, color:C.t2, background:C.bg2, padding:"2px 6px", borderRadius:C.rPill }}>+{fuera} después</span>}
                    {!bloques.length && <span style={{ position:"absolute", left:8, top:"50%", transform:"translateY(-50%)", fontSize:"var(--fs-aux)", color:C.t4 }}>Sin trabajos asignados</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
        </>}
        {sel && (
          <div style={{ marginTop:12, background:C.bg2, border:`1px solid ${tarde(sel)?"#7A2A18":C.bg5}`, borderRadius:C.r, padding:"14px 16px", display:"flex", gap:14, alignItems:"center", flexWrap:"wrap" }}>
            <div style={{ flex:"1 1 260px", minWidth:0 }}>
              <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.7 }}>{sel.p.name} · {sel.tipo==="ahora"?"imprimiendo":sel.tipo==="pausa"?"en pausa":sel.tipo==="sinpedido"?"sin pedido vinculado":"en cola"}</div>
              <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, marginTop:2, overflowWrap:"anywhere" }}>{sel.j ? sel.j.fileName : nombreArchivo(sel.archivo).nombre}</div>
              <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2 }}>{[sel.j?.clientName, sel.sinTiempo ? `desde ${sel.provisional?"≈":""}${hora(sel.ini)} · sin duración cargada` : sel.provisional ? `inicio por confirmar (≈${hora(sel.ini)} → ≈${hora(sel.fin)}) · ${fmtTime(sel.min)}` : `${hora(sel.ini)} → ${hora(sel.fin)} · ${fmtTime(sel.min)}`, !sel.j ? nombreArchivo(sel.archivo).meta || null : null].filter(Boolean).join(" · ")}</div>
              {!sel.j && <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:2, overflowWrap:"anywhere" }}>Archivo: {sel.archivo}</div>}
              {sel.sinTiempo && <div style={{ marginTop:8 }}>{InputDuracion(sel.j)}</div>}
              {tarde(sel) && <div style={{ fontSize:"var(--fs-sec)", color:"#FF8A6B", fontWeight:800, marginTop:6 }}>Terminaría después de la entrega acordada ({hora(sel.j.deliveryAt)}). Subilo en la cola o pasalo a otra máquina.</div>}
            </div>
            {sel.j && !sel.sinTiempo && <button onClick={()=>goToJob(sel.j.id)} style={{ minHeight:44, padding:"0 16px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>Ver trabajo</button>}
            {sel.tipo==="sinpedido" && <button onClick={()=>setAsignarM({ m:sel.viva, pid:sel.p.id })} style={{ minHeight:44, padding:"0 16px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>Vincular pedido</button>}
          </div>
        )}
        {sinMaquina.length > 0 && (<>
          {SectionLabel({color:C.yellow, children:<>Sin máquina asignada ({sinMaquina.length})</>})}
          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
            {sinMaquina.slice(0,10).map(j => <button key={j.id} onClick={()=>goToJob(j.id)} style={{ display:"flex", justifyContent:"space-between", gap:10, padding:"10px 12px", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.rSm, color:C.t1, cursor:"pointer", textAlign:"left", fontSize:"var(--fs-base)", fontWeight:800 }}><span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.fileName}</span><span style={{ fontSize:"var(--fs-aux)", color:C.t3, flexShrink:0 }}>{fmtTime(minutosTotales(j))}</span></button>)}
          </div>
        </>)}
      </div>
    );
  };

  // ─── PRODUCTS VIEW ───────────────────────────────────────────────────────
  const ProductsView = () => {
    const stockItems = Object.values(stock).filter(s=>s.qty>0).sort((a,b)=>b.qty-a.qty);
    const totalStock = stockItems.reduce((s,i)=>s+i.qty,0);

    return (
      <div className="view-pad" style={{ maxWidth:isDesktop?1400:isTablet?900:"100%", margin:"0 auto" }}>
        {/* Sub-tab switcher */}
        <div style={{ display:"flex", gap:0, marginBottom:16, background:C.bg3, borderRadius:C.r, padding:6 }}>
          <button onClick={()=>setProdTab("catalogo")} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:prodTab==="catalogo"?C.orange:"transparent", color:prodTab==="catalogo"?"#191513":C.t3, boxShadow:prodTab==="catalogo"?"0 3px 12px rgba(241,132,27,.35)":undefined }}>
            Catálogo{products.length>0 && <span style={{ marginLeft:6, fontSize:"var(--fs-aux)", opacity:.85 }}>{products.length}</span>}
          </button>
          <button onClick={()=>setProdTab("stock")} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:prodTab==="stock"?C.orange:"transparent", color:prodTab==="stock"?"#191513":C.t3, boxShadow:prodTab==="stock"?"0 3px 12px rgba(241,132,27,.35)":undefined, position:"relative" }}>
            Stock
            {totalStock>0 && <span style={{ marginLeft:6, background:prodTab==="stock"?"rgba(25,21,19,.25)":C.orange, color:"#191513", borderRadius:C.rPill, padding:"1px 8px", fontSize:"var(--fs-aux)", fontWeight:900 }}>{totalStock}</span>}
          </button>
        </div>

        {/* ── CATÁLOGO ── */}
        {prodTab==="catalogo" && <>
          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Toca <strong style={{ color:C.orange }}>+ Cola</strong> o <strong style={{ color:C.green }}>+ Stock</strong></div>
            <button onClick={()=>{ setEditProduct(null); setProdForm({ name:"", price:"", duration:"", weight:"", material:"", color:"", notes:"", category:"" }); setShowProductForm(true); }} style={{ background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, padding:"10px 16px", fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", boxShadow:`0 3px 14px rgba(241,132,27,.4)` }}>+ Nuevo</button>
          </div>
          {/* Search bar */}
          <div style={{ position:"relative", marginBottom:12 }}>
            <div style={{ position:"absolute", left:14, top:"50%", transform:"translateY(-50%)", fontSize:"var(--fs-bt)", pointerEvents:"none" }}><Icono e="🔍" size={17} /></div>
            <input style={{ ...inputSt, paddingLeft:42, background:C.bg3, borderColor:prodSearch?C.orange:C.bg5 }} placeholder="Buscar producto..." value={prodSearch} onChange={e=>setProdSearch(e.target.value)} />
            {prodSearch && <button onClick={()=>setProdSearch("")} style={{ position:"absolute", right:12, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:C.t3, fontSize:"var(--fs-card)", cursor:"pointer", lineHeight:1 }}>✕</button>}
          </div>
          {/* Category filter chips */}
          {(()=>{
            const cats = ["all", ...Array.from(new Set(products.map(p=>p.category).filter(Boolean))).sort()];
            if(cats.length<=1) return null;
            return (
              <div style={{ display:"flex", gap:6, overflowX:"auto", paddingBottom:4, marginBottom:12 }}>
                {cats.map(cat=>(
                  <button key={cat} onClick={()=>setProdCatFilter(cat)} style={{ padding:"8px 14px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-aux)", fontWeight:800, whiteSpace:"nowrap", flexShrink:0, background:prodCatFilter===cat?C.orange:C.bg3, color:prodCatFilter===cat?"#191513":C.t3, boxShadow:prodCatFilter===cat?"0 3px 12px rgba(241,132,27,.35)":undefined }}>
                    {cat==="all"?"Todos":cat}
                    {cat!=="all" && <span style={{ marginLeft:6, fontSize:"var(--fs-aux)", opacity:.8 }}>{products.filter(p=>p.category===cat).length}</span>}
                  </button>
                ))}
              </div>
            );
          })()}
          {products.length===0 ? (
            <Empty icon="📦" title="Sin productos aún" sub="Agrega tus productos más frecuentes para añadirlos a la cola en un toque" />
          ) : products.filter(p=>(prodCatFilter==="all"||p.category===prodCatFilter)&&(!prodSearch||p.name.toLowerCase().includes(prodSearch.toLowerCase()))).length===0 ? (
            <Empty icon="🔍" title="Sin resultados" sub={`Ningún producto coincide con "${prodSearch}"`} />
          ) : (
            <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
              {products.filter(p=>(prodCatFilter==="all"||p.category===prodCatFilter)&&(!prodSearch||p.name.toLowerCase().includes(prodSearch.toLowerCase()))).map(prod => {
                const stockQty = stock[prod.id]?.qty||0;
                return (
                  <div key={prod.id} style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, overflow:"hidden" }}>
                    <div style={{ display:"flex", alignItems:"stretch" }}>
                      <div style={{ width:4, background:C.orange, flexShrink:0 }} />
                      <div style={{ flex:1, padding:"14px 14px 14px 16px", minWidth:0 }}>
                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8, marginBottom:6 }}>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{prod.name}</div>
                            <div style={{ display:"flex", gap:6, marginTop:4, flexWrap:"wrap", alignItems:"center" }}>
                              {prod.material && <span style={{ fontSize:"var(--fs-aux)", background:C.bg4, color:C.t3, borderRadius:C.rPill, padding:"2px 8px", fontWeight:600 }}>{prod.material}</span>}
                              {prod.color    && <span style={{ fontSize:"var(--fs-aux)", background:C.bg4, color:C.t3, borderRadius:C.rPill, padding:"2px 8px", fontWeight:600 }}>{prod.color}</span>}
                              {prod.duration>0 && <span style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:600 }}><Icono e="⏱" size={14} style={{marginRight:3}} />{Number(prod.duration)>=60?`${Math.floor(Number(prod.duration)/60)}h${Number(prod.duration)%60>0?" "+Number(prod.duration)%60+"m":""}`:prod.duration+"min"}</span>}
                              {prod.weight>0  && <span style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:600 }}><Icono e="⚖" size={14} style={{marginRight:3}} />{prod.weight}g</span>}
                            </div>
                            {(()=>{ const r = realDeProducto(prod); if (!r) return null;
                              const difT = Math.abs(r.min - (Number(prod.duration)||0)) >= Math.max(3, (Number(prod.duration)||0)*0.1);
                              const difG = r.g && Math.abs(r.g - (Number(prod.weight)||0)) >= Math.max(2, (Number(prod.weight)||0)*0.1);
                              return (
                                <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap", marginTop:6, fontSize:"var(--fs-aux)", color:difT||difG?C.orange:C.t3, fontWeight:700 }}>
                                  <span>Real: {fmtTime(r.min)}{r.g?` · ${Math.round(r.g)} g`:""} por unidad <span style={{ color:C.t4, fontWeight:600 }}>({r.veces} {r.veces===1?"vez":"veces"})</span></span>
                                  {(difT||difG) && <button onClick={()=>usarReales(prod, r)} style={{ minHeight:32, padding:"0 10px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rXs, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer" }}>Usar estos</button>}
                                </div>
                              ); })()}
                          </div>
                          <div style={{ textAlign:"right", flexShrink:0 }}>
                            {prod.price && <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.green }}>{Number(prod.price)>0?"Bs. "+Number(prod.price).toFixed(2):""}</div>}
                            {stockQty>0 && <div style={{ fontSize:"var(--fs-aux)", color:C.purple, fontWeight:800, marginTop:2 }}>{stockQty} en stock</div>}
                          </div>
                        </div>
                        {/* Action buttons */}
                        <div style={{ display:"flex", gap:6 }}>
                          <button onClick={()=>quickAddProduct(prod)} style={{ flex:1, padding:"10px 0", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", boxShadow:`0 3px 10px rgba(241,132,27,.35)` }}>+ Cola</button>
                          <button onClick={()=>addToStock(prod)} style={{ flex:1, padding:"10px 0", background:`linear-gradient(135deg,${C.green},${C.greenD})`, color:"#000", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", boxShadow:`0 3px 10px rgba(241,132,27,.25)` }}>+ Stock</button>
                        </div>
                      </div>
                      <div style={{ display:"flex", flexDirection:"column", borderLeft:`1px solid ${C.bg4}` }}>
                        <button onClick={()=>{ setEditProduct(prod); setProdForm({ name:prod.name, price:prod.price||"", duration:prod.duration||"", weight:prod.weight||"", material:prod.material||"", color:prod.color||"", notes:prod.notes||"", category:prod.category||"", partes:prod.partes||"" }); setShowProductForm(true); }} style={{ flex:1, padding:"0 12px", background:C.bg3, border:"none", borderBottom:`1px solid ${C.bg4}`, cursor:"pointer", fontSize:"var(--fs-sec)", color:C.t2 }}><Icono e="✏️" /></button>
                        <button onClick={()=>deleteProduct(prod.id)} style={{ flex:1, padding:"0 12px", background:C.redBg, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", color:C.red }}><Icono e="🗑" /></button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>}

        {/* ── STOCK ── */}
        {prodTab==="stock" && <>
          {stockItems.length===0 ? (
            <Empty icon="🗃" title="Sin stock" sub="Ve al Catálogo y toca + Stock para registrar unidades impresas listas para entregar" />
          ) : (
            <>
              <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"14px 16px", marginBottom:16, display:"flex", gap:20 }}>
                <div><div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, textTransform:"uppercase", letterSpacing:.7 }}>Productos</div><div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.t1 }}>{stockItems.length}</div></div>
                <div><div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, textTransform:"uppercase", letterSpacing:.7 }}>Unidades</div><div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.purple }}>{totalStock}</div></div>
                <div><div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, textTransform:"uppercase", letterSpacing:.7 }}>Valor aprox.</div><div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.green }}>Bs.{stockItems.reduce((s,i)=>{ const p=products.find(x=>x.id===i.productId); return s+(p?Number(p.price||0)*i.qty:0); },0).toFixed(0)}</div></div>
              </div>
              <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                {stockItems.map(item => {
                  const prod = products.find(p=>p.id===item.productId);
                  return (
                    <div key={item.productId} style={{ background:C.bg2, borderRadius:C.r, border:`1px solid ${C.bg4}`, overflow:"hidden", display:"flex", alignItems:"stretch" }}>
                      <div style={{ width:4, background:C.purple, flexShrink:0 }} />
                      <div style={{ flex:1, padding:"14px 14px 14px 16px", display:"flex", alignItems:"center", gap:12, minWidth:0 }}>
                        <div style={{ flex:1, minWidth:0 }}>
                          <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{item.name}</div>
                          <div style={{ display:"flex", gap:6, marginTop:4, flexWrap:"wrap" }}>
                            {item.material && <span style={{ fontSize:"var(--fs-aux)", background:C.bg4, color:C.t3, borderRadius:C.rPill, padding:"2px 8px", fontWeight:600 }}>{item.material}</span>}
                            {item.color    && <span style={{ fontSize:"var(--fs-aux)", background:C.bg4, color:C.t3, borderRadius:C.rPill, padding:"2px 8px", fontWeight:600 }}>{item.color}</span>}
                            {prod?.price && <span style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800 }}>Bs. {Number(prod.price).toFixed(2)}</span>}
                          </div>
                        </div>
                        <div style={{ textAlign:"right", flexShrink:0 }}>
                          {/* Quantity control */}
                          <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:8, justifyContent:"flex-end" }}>
                            <button onClick={()=>removeFromStock(item.productId,item.qty)} style={{ width:28, height:28, borderRadius:C.rXs, background:C.bg4, border:`1px solid ${C.bg5}`, color:C.t1, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", lineHeight:1 }}>−</button>
                            <div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.purple, minWidth:28, textAlign:"center" }}>{item.qty}</div>
                            <button onClick={()=>prod&&addToStock(prod)} style={{ width:28, height:28, borderRadius:C.rXs, background:C.bg4, border:`1px solid ${C.bg5}`, color:C.t1, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", lineHeight:1 }}>+</button>
                          </div>
                          <button onClick={()=>prod&&quickAddFromStock(item.productId)} style={{ padding:"8px 12px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", boxShadow:`0 3px 10px rgba(241,132,27,.35)`, whiteSpace:"nowrap" }}>→ Cola</button>
                          <button onClick={()=>sellFromStock(item.productId)} style={{ padding:"8px 12px", background:`linear-gradient(135deg,${C.green},${C.greenD})`, color:"#000", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer", boxShadow:`0 3px 10px rgba(241,132,27,.25)`, whiteSpace:"nowrap" }}>Vender</button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>}
      </div>
    );
  };


  // ─── ORDER GROUP ─────────────────────────────────────────────────────────
  const OrderGroup = ({ orderId, jobs: groupJobs }) => {
    // Se guarda arriba (no dentro del grupo): así sigue cerrado aunque la pantalla se actualice sola
    const collapsed = gruposCerrados.has(orderId);
    const setCollapsed = () => setGruposCerrados(prev => { const n = new Set(prev); n.has(orderId) ? n.delete(orderId) : n.add(orderId); try { localStorage.setItem("w3d-grupos-cerrados", JSON.stringify([...n])); } catch (e) {} return n; });
    const clientName = groupJobs[0]?.clientName || "";
    const total = groupJobs.filter(j=>j.price).reduce((s,j)=>s+Number(j.price),0);
    const allDone = groupJobs.every(j=>j.status==="shipped");
    const anyActive = groupJobs.some(j=>["printing","paused"].includes(j.status));
    const statusCounts = groupJobs.reduce((acc,j)=>{ acc[j.status]=(acc[j.status]||0)+1; return acc; },{});
    return (
      <div style={{ marginBottom:14 }}>
        {/* Group header */}
        <div onClick={()=>setCollapsed(v=>!v)} style={{ background:C.bg3, borderRadius:`${C.r}px ${C.r}px ${collapsed?C.r:0}px ${collapsed?C.r:0}px`, border:`1px solid ${anyActive?STATUS.printing.border:C.bg5}`, padding:"12px 16px", display:"flex", alignItems:"center", gap:10, cursor:"pointer", borderBottom:collapsed?undefined:`1px solid ${C.bg5}` }}>
          <div style={{ width:7, height:7, borderRadius:"50%", background:anyActive?C.green:allDone?C.teal:C.orange, boxShadow:anyActive?`0 0 6px ${C.green}`:undefined, flexShrink:0 }} />
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:"var(--fs-sec)", fontWeight:900, color:C.t1 }}>Pedido múltiple{clientName?` · ${clientName}`:""}</div>
            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:2, display:"flex", gap:8, flexWrap:"wrap" }}>
              <span>{groupJobs.length} producto{groupJobs.length!==1?"s":""}</span>
              {Object.entries(statusCounts).map(([s,n])=>(
                <span key={s} style={{ color:STATUS[s]?.color }}>{STATUS[s]?.label}: {n}</span>
              ))}
            </div>
          </div>
          {total>0 && <span style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.green, flexShrink:0 }}>Bs.{total.toFixed(2)}</span>}
          <span style={{ fontSize:"var(--fs-base)", color:C.t3, flexShrink:0 }}>{collapsed?"▼":"▲"}</span>
        </div>
        {!collapsed && (
          <div style={{ borderRadius:`0 0 ${C.r}px ${C.r}px`, border:`1px solid ${C.bg5}`, borderTop:"none", overflow:"hidden" }}>
            {groupJobs.map((job,i)=>(
              <div key={job.id} style={{ borderBottom:i<groupJobs.length-1?`1px solid ${C.bg4}`:"none" }}>
                {JobCard({job:job, compact:false})}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  // ─── KIOSK VIEW ──────────────────────────────────────────────────────────
  // ── Calendario del kiosco: entregas de la semana, una columna por día ──
  const CalendarioKiosco = () => {
    const lunes = new Date(); lunes.setHours(0,0,0,0); lunes.setDate(lunes.getDate() - ((lunes.getDay()+6)%7) + kioskSemana*7);
    const dias = Array.from({length:7}, (_,i) => { const d = new Date(lunes); d.setDate(lunes.getDate()+i); return d; });
    const NOM = ["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"], MES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
    const hoy0 = startOfDay(), ini = dias[0].getTime(), fin = ini + 7*DIA;
    const delDia = (d) => { const a = d.getTime(), b = a + DIA; return jobs.filter(j => j.deliveryAt && j.deliveryAt >= a && j.deliveryAt < b).sort((x,y) => x.deliveryAt - y.deliveryAt); };
    const deLaSemana = jobs.filter(j => j.deliveryAt && j.deliveryAt >= ini && j.deliveryAt < fin);
    const atrasadosAntes = kioskSemana === 0 ? jobs.filter(j => esAtrasado(j) && j.deliveryAt < ini).sort((x,y)=>x.deliveryAt-y.deliveryAt) : [];
    const sinFecha = jobs.filter(j => ["pending","printing","paused"].includes(j.status) && !j.deliveryAt).length;
    const rango = dias[0].getMonth() === dias[6].getMonth()
      ? `${dias[0].getDate()} – ${dias[6].getDate()} ${MES[dias[6].getMonth()]}`
      : `${dias[0].getDate()} ${MES[dias[0].getMonth()]} – ${dias[6].getDate()} ${MES[dias[6].getMonth()]}`;
    const hora = (ts) => new Date(ts).toLocaleTimeString("es-ES", { hour:"2-digit", minute:"2-digit" });
    const flecha = { width:52, height:52, display:"flex", alignItems:"center", justifyContent:"center", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, color:C.t1, cursor:"pointer" };
    const Item = (j, chico) => {
      const st = STATUS[j.status] || STATUS.pending, tarde = esAtrasado(j), entregado = j.status === "shipped";
      return (
        <button key={j.id} onClick={()=>setKioskSel(j.id)} style={{ display:"block", width:"100%", textAlign:"left", background:tarde?C.redBg:C.bg3, border:`1px solid ${tarde?"#5C1F14":C.bg5}`, borderLeft:`5px solid ${tarde?"#E53212":st.dot}`, borderRadius:C.rSm, padding:"10px 10px 10px 12px", marginBottom:8, cursor:"pointer", color:"inherit", fontFamily:"inherit", opacity:entregado?.5:1 }}>
          <div style={{ fontSize:chico?16:19, fontWeight:900, color:tarde?"#FF8A6B":C.orange, fontVariantNumeric:"tabular-nums" }}>{chico ? new Date(j.deliveryAt).toLocaleDateString("es-ES",{day:"2-digit",month:"short"}) : hora(j.deliveryAt)}</div>
          <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1, marginTop:4, lineHeight:1.25, display:"-webkit-box", WebkitLineClamp:2, WebkitBoxOrient:"vertical", overflow:"hidden", overflowWrap:"anywhere", textDecoration:entregado?"line-through":"none" }}>{j.fileName}{piezasDe(j)>1 && (Number(j.quantity)>1 || hechasDe(j)>0) && <span style={{ color:C.purple }}> {hechasDe(j)>0 ? txtHechas(j) : `×${j.quantity}`}</span>}</div>
          {j.clientName && <div style={{ fontSize:"var(--fs-base)", color:C.t2, marginTop:2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.clientName}</div>}
          <div style={{ display:"flex", alignItems:"center", gap:6, marginTop:6, fontSize:"var(--fs-sec)", fontWeight:800, color:entregado?C.teal:tarde?"#FF8A6B":st.color }}>
            {entregado ? <CheckCircle2 size={15} aria-hidden="true" /> : <span style={{ width:8, height:8, borderRadius:"50%", background:tarde?"#E53212":st.dot, flexShrink:0 }} />}
            <span style={{ lineHeight:1.2 }}>{tarde?"Atrasado":st.label}{j.status==="printing"?` ${avanceJob(j)}%`:""}</span>
          </div>
          {j.status==="printing" && <div style={{ height:6, background:C.bg5, borderRadius:4, marginTop:6, overflow:"hidden" }}><div style={{ height:"100%", width:`${avanceJob(j)}%`, background:C.green }} /></div>}
        </button>
      );
    };
    return (
      <div style={{ padding:"16px" }}>
        <div style={{ display:"flex", alignItems:"center", gap:12, marginBottom:14, flexWrap:"wrap" }}>
          <button onClick={()=>setKioskSemana(v=>v-1)} aria-label="Semana anterior" style={flecha}><ChevronLeft size={26} aria-hidden="true" /></button>
          <div style={{ minWidth:180 }}>
            <div style={{ fontSize:"var(--fs-h)", fontWeight:900, color:C.t1 }}>{rango}</div>
            <div style={{ fontSize:"var(--fs-base)", color:C.t3, fontWeight:700 }}>{kioskSemana===0?"Esta semana":kioskSemana===1?"Semana que viene":kioskSemana===-1?"Semana pasada":""} · {deLaSemana.filter(j=>j.status!=="shipped").length} por entregar · {deLaSemana.filter(j=>j.status==="shipped").length} entregados</div>
          </div>
          <button onClick={()=>setKioskSemana(v=>v+1)} aria-label="Semana siguiente" style={flecha}><ChevronRight size={26} aria-hidden="true" /></button>
          {kioskSemana!==0 && <button onClick={()=>setKioskSemana(0)} style={{ ...flecha, width:"auto", padding:"0 18px", fontSize:"var(--fs-bt)", fontWeight:900, color:C.orange }}>Hoy</button>}
          {sinFecha>0 && <div style={{ marginLeft:"auto", fontSize:"var(--fs-base)", color:C.t3, fontWeight:700 }}>{sinFecha} en cola sin fecha de entrega</div>}
        </div>
        {atrasadosAntes.length>0 && (
          <div style={{ background:C.redBg, border:"1px solid #5C1F14", borderRadius:C.r, padding:"12px 14px", marginBottom:14 }}>
            <div style={{ display:"flex", alignItems:"center", gap:8, fontSize:"var(--fs-bt)", fontWeight:900, color:"#FF8A6B", marginBottom:10 }}><AlertTriangle size={18} aria-hidden="true" />Atrasados de antes · {atrasadosAntes.length}</div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(220px,1fr))", gap:8 }}>{atrasadosAntes.map(j=>Item(j, true))}</div>
          </div>
        )}
        {w < 1000 ? (
          // Vertical (iPad parado, celu): la semana como agenda, un día por fila
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {dias.map((d,i)=>{
              const t = d.getTime(), esHoy = t === hoy0, pasado = t < hoy0, lista = delDia(d);
              return (
                <section key={i} aria-label={`${NOM[i]} ${d.getDate()}`} style={{ display:"flex", gap:12, background:esHoy?`${C.orange}14`:C.bg2, border:`${esHoy?2:1}px solid ${esHoy?C.orange:C.bg4}`, borderRadius:C.r, padding:12, opacity:pasado&&!lista.some(esAtrasado)?.7:1 }}>
                  <div style={{ width:62, flexShrink:0, textAlign:"center", paddingTop:4 }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:esHoy?C.orange:C.t2, textTransform:"uppercase" }}>{NOM[i]}</div>
                    <div style={{ fontSize:32, fontWeight:900, color:esHoy?C.orange:C.t1, lineHeight:1.05 }}>{d.getDate()}</div>
                    {esHoy && <div style={{ fontSize:"var(--fs-aux)", fontWeight:900, color:"#191513", background:C.orange, borderRadius:C.rPill, padding:"1px 6px", marginTop:4 }}>HOY</div>}
                  </div>
                  <div style={{ flex:1, minWidth:0, display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(200px,1fr))", gap:8, alignContent:"start" }}>
                    {lista.length ? lista.map(j=>Item(j)) : <div style={{ color:C.t4, fontSize:"var(--fs-bt)", alignSelf:"center", padding:"14px 0" }}>Sin entregas</div>}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
        <div style={{ overflowX:"auto", paddingBottom:6 }}>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(7,minmax(130px,1fr))", gap:10 }}>
            {dias.map((d,i)=>{
              const t = d.getTime(), esHoy = t === hoy0, pasado = t < hoy0, lista = delDia(d);
              return (
                <section key={i} aria-label={`${NOM[i]} ${d.getDate()}`} style={{ background:esHoy?`${C.orange}14`:C.bg2, border:`${esHoy?2:1}px solid ${esHoy?C.orange:C.bg4}`, borderRadius:C.r, minHeight:"calc(100vh - 230px)", display:"flex", flexDirection:"column", opacity:pasado&&!lista.some(esAtrasado)?.7:1 }}>
                  <div style={{ padding:"12px 12px 10px", borderBottom:`1px solid ${esHoy?C.orange+"55":C.bg4}`, display:"flex", alignItems:"baseline", gap:8 }}>
                    <span style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:esHoy?C.orange:C.t2, textTransform:"uppercase" }}>{NOM[i]}</span>
                    <span style={{ fontSize:28, fontWeight:900, color:esHoy?C.orange:C.t1, lineHeight:1 }}>{d.getDate()}</span>
                    {esHoy && <span style={{ marginLeft:"auto", fontSize:"var(--fs-aux)", fontWeight:900, color:"#191513", background:C.orange, borderRadius:C.rPill, padding:"2px 8px" }}>HOY</span>}
                    {!esHoy && lista.length>0 && <span style={{ marginLeft:"auto", fontSize:"var(--fs-sec)", fontWeight:800, color:C.t3 }}>{lista.length}</span>}
                  </div>
                  <div style={{ padding:10, flex:1 }}>
                    {lista.length ? lista.map(j=>Item(j)) : <div style={{ textAlign:"center", color:C.t4, fontSize:"var(--fs-base)", paddingTop:20 }}>—</div>}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
        )}
      </div>
    );
  };

  // Detalle de un trabajo tocado en el calendario del kiosco, con su acción principal
  const DetalleKiosco = () => {
    const j = kioskSel && jobs.find(x=>x.id===kioskSel);
    if (!j) return null;
    const st = STATUS[j.status] || STATUS.pending, p = printers.find(x=>x.id===j.printer);
    const cerrar = () => setKioskSel(null);
    const hacer = (fn) => () => { cerrar(); fn(); };
    const accion = j.status==="pending" ? { l:j.jobType==="design"?"Empezar diseño":"Iniciar impresión", f:()=>startJ(j), I:Play }
      : j.status==="printing" ? { l:"Terminado", f:()=>completeJ(j.id), I:CheckCircle2 }
      : j.status==="paused" ? { l:"Reanudar", f:()=>resumeJ(j.id), I:Play }
      : j.status==="done" && j.jobType==="design" ? { l:"Pasar a impresión", f:()=>pasarAImpresion(j), I:Printer }
      : j.status==="done" ? { l:"Para envío", f:()=>toShipJ(j.id), I:PackageOpen }
      : j.status==="shipping" ? { l:"Entregado", f:()=>shippedJ(j.id,j), I:Truck }
      : j.debe ? { l:`Cobrar ${fmtMoney(saldoDe(j))}`, f:()=>cobrarDeuda(j), I:Banknote } : null;
    const fila = (l, v) => v ? <div style={{ display:"flex", justifyContent:"space-between", gap:12, padding:"10px 0", borderBottom:`1px solid ${C.bg4}`, fontSize:"var(--fs-bt)" }}><span style={{ color:C.t3 }}>{l}</span><span style={{ color:C.t1, fontWeight:800, textAlign:"right" }}>{v}</span></div> : null;
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) cerrar(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:60, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="kiosco-det" style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"22px", width:"100%", maxWidth:480 }}>
          <div style={{ display:"flex", alignItems:"flex-start", gap:12 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div id="kiosco-det" style={{ fontSize:"var(--fs-h)", fontWeight:900, color:C.t1, lineHeight:1.2 }}>{j.fileName}{piezasDe(j)>1 && (Number(j.quantity)>1 || hechasDe(j)>0) && <span style={{ color:C.purple }}> {hechasDe(j)>0 ? txtHechas(j) : `×${j.quantity}`}</span>}</div>
              <div style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:st.color, marginTop:6 }}>{st.label}{esAtrasado(j)?" · atrasado":""}</div>
            </div>
            <button onClick={cerrar} aria-label="Cerrar" style={{ width:48, height:48, display:"flex", alignItems:"center", justifyContent:"center", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, color:C.t1, cursor:"pointer", flexShrink:0 }}><X size={22} aria-hidden="true" /></button>
          </div>
          {j.status==="printing" && <div style={{ marginTop:14 }}><div style={{ display:"flex", justifyContent:"space-between", fontSize:"var(--fs-bt)", fontWeight:800 }}><span style={{ color:C.green }}>{avanceJob(j)}%</span><span style={{ color:C.t1 }}>quedan {fmtTime(j.remaining)}</span></div><div style={{ height:10, background:C.bg4, borderRadius:C.rXs, marginTop:6, overflow:"hidden" }}><div style={{ height:"100%", width:`${avanceJob(j)}%`, background:C.green }} /></div></div>}
          <div style={{ marginTop:12 }}>
            {fila("Entrega", j.deliveryAt && new Date(j.deliveryAt).toLocaleDateString("es-ES",{weekday:"long",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}))}
            {fila("Cliente", j.clientName)}
            {fila("Teléfono", j.clientPhone)}
            {fila("Impresora", j.jobType!=="design" && p?.name)}
            {fila("Material", [j.material, j.color].filter(Boolean).join(" · "))}
            {fila("Por cobrar", porCobrarDe(j)>0 && fmtMoney(porCobrarDe(j)))}
          </div>
          {j.notes && <div style={{ fontSize:"var(--fs-base)", color:C.t2, background:C.bg3, borderLeft:`3px solid ${C.orange}`, borderRadius:C.rSm, padding:"10px 12px", marginTop:12, whiteSpace:"pre-wrap" }}>{vNota(j.notes)}</div>}
          {accion && <button onClick={hacer(accion.f)} style={{ width:"100%", marginTop:16, minHeight:64, display:"flex", alignItems:"center", justifyContent:"center", gap:10, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rMd, fontSize:"var(--fs-card-l)", fontWeight:900, cursor:"pointer" }}><accion.I size={24} aria-hidden="true" />{accion.l}</button>}
        </div>
      </div>
    );
  };

  // Aviso cuando la pantalla no recibe datos nuevos (con internet). Botón para recargar a mano.
  const AvisoDesactualizado = (grande) => cuotaAgotada ? (
    <div role="alert" style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:12, flexWrap:"wrap", background:C.redBg||C.yellowBg, borderBottom:"1px solid #4A3F36", color:C.t1, fontSize:grande?17:15, fontWeight:800, padding:grande?"12px 20px":"8px 16px", textAlign:"center" }}>
      <AlertTriangle size={grande?20:16} color={C.red} aria-hidden="true" />
      Se acabó la cuota gratis de Firestore de hoy: el Manager no puede leer ni guardar hasta las {new Date(cuotaAgotada).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}. Lo que ves es de las {new Date(sinDiaDesde).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}.
    </div>
  ) : (
    <div role="alert" style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:12, flexWrap:"wrap", background:C.yellowBg, borderBottom:"1px solid #4A3F36", color:C.t1, fontSize:grande?17:15, fontWeight:800, padding:grande?"12px 20px":"8px 14px", textAlign:"center" }}>
      <AlertTriangle size={grande?20:16} color={C.yellow} aria-hidden="true" />
      Reconectando… lo que ves puede no estar actualizado (desde las {new Date(sinDiaDesde).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})})
      <button onClick={()=>window.location.reload()} style={{ minHeight:grande?48:36, padding:"0 16px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:grande?17:15, fontWeight:900, cursor:"pointer" }}>Actualizar ahora</button>
    </div>
  );

  // ── Avisos de las impresoras conectadas (arriba de cada pantalla y en el kiosco) ──
  // Posponer un aviso (15 min, 1 h, hasta mañana): vuelve solo a esa hora. "Ocultar" lo saca hasta que cambie algo.
  const [pospuestosM, setPospuestosM] = useState(() => { try { return JSON.parse(localStorage.getItem("w3d-avisos-pospuestos") || "{}"); } catch (e) { return {}; } });
  const posponerM = (k, hasta) => {
    const n = { ...pospuestosM, [k]: hasta };
    Object.keys(n).forEach(x => { if (n[x] < Date.now()) delete n[x]; });
    setPospuestosM(n); try { localStorage.setItem("w3d-avisos-pospuestos", JSON.stringify(n)); } catch (e) {}
  };
  const mananaALas8 = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.getTime(); };
  const [showAvisos, setShowAvisos] = useState(false);
  const [ignoradosM, setIgnoradosM] = useState(() => { try { return JSON.parse(localStorage.getItem("w3d-maq-ignorados") || "{}"); } catch (e) { return {}; } });
  // Si una máquina ya no marca la falla que se había ocultado, se olvida: si vuelve a pasar, se avisa de nuevo
  useEffect(() => {
    const viejas = Object.keys(ignoradosM).filter(k => { const m = k.match(/^(.+):falla:(\d+)$/); if (!m) return false; const q = maquinas.find(x => x.id === m[1]); return q && String(q.error || 0) !== m[2]; });
    if (!viejas.length) return;
    const n = { ...ignoradosM }; viejas.forEach(k => delete n[k]);
    setIgnoradosM(n); try { localStorage.setItem("w3d-maq-ignorados", JSON.stringify(n)); } catch (e) {}
  }, [maquinas]);   // eslint-disable-line react-hooks/exhaustive-deps
  const ignorarM = (k) => {
    const n = { ...ignoradosM, [k]: Date.now() };
    Object.keys(n).forEach(x => { if (Date.now() - n[x] > 3 * DIA && !/:falla:/.test(x)) delete n[x]; });
    setIgnoradosM(n); try { localStorage.setItem("w3d-maq-ignorados", JSON.stringify(n)); } catch (e) {}
  };
  const [asignarM, setAsignarM] = useState(null);   // { m, pid }: elegir qué pedido está imprimiendo esa máquina
  const [asignarBusca, setAsignarBusca] = useState("");
  useEffect(() => { setAsignarBusca(""); }, [asignarM]);
  const [placa, setPlaca] = useState(null);         // { j, ok(n) }: cuántas piezas van en esta impresión (pedidos de varias unidades)
  const [placaN, setPlacaN] = useState(1);
  useEffect(() => { if (placa) { const j = placa.j, falta = piezasDe(j) - hechasDe(j); setPlacaN(Math.max(1, Math.min(falta, Number(j.porPlaca) || 1))); } }, [placa]);
  const [verInstalarPuente, setVerInstalarPuente] = useState(false);
  // ── Cámara en vivo: el puente manda cuadros por un canal de Supabase con nombre secreto (sale de la clave) ──
  const [camVer, setCamVer] = useState(null);       // id de la máquina que se está mirando
  const [camImg, setCamImg] = useState(null);       // { src, at } | { error }
  const [camPausa, setCamPausa] = useState(false);  // se corta sola a los 3 min para no gastar datos
  const [camTema, setCamTema] = useState(null);
  useEffect(() => {
    const k = puenteCfg?.clave; if (!k || !window.crypto?.subtle) return;
    crypto.subtle.digest("SHA-256", new TextEncoder().encode(k)).then(b => setCamTema("w3d-cam-" + Array.from(new Uint8Array(b)).map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,24)));
  }, [puenteCfg?.clave]);
  useEffect(() => {
    if (!camVer || camPausa) return;
    if (DEMO) { setCamImg({ src:`data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="100%" height="100%" fill="#221D1B"/><text x="50%" y="50%" fill="#F1841B" font-family="sans-serif" font-size="28" text-anchor="middle">Cámara de demo</text></svg>')}`, at:Date.now() }); return; }
    if (!camTema) return;
    setCamImg(null);
    let vivo = true, intervalo; const partes = {};
    const ch = sb.channel(camTema, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "cuadro" }, ({ payload: p }) => {
      if (!vivo || !p || p.maq !== camVer) return;
      if (p.error) { setCamImg(c => c?.src ? c : { error: p.error }); return; }
      (partes[p.cid] = partes[p.cid] || [])[p.i] = p.d;
      if (partes[p.cid].filter(Boolean).length === p.n) {
        const b64 = partes[p.cid].join("");
        Object.keys(partes).forEach(k => { if (Number(k) <= p.cid) delete partes[k]; });
        if (p.tipo === "mp4") mp4AImagen(b64).then(src => { if (vivo && src) setCamImg({ src, at: Date.now() }); else if (vivo && !src) setCamImg(c => c?.src ? c : { error: "este navegador no pudo mostrar la imagen" }); });
        else setCamImg({ src: "data:image/jpeg;base64," + b64, at: Date.now() });
      }
    });
    const pedir = () => ch.send({ type:"broadcast", event:"pedir", payload:{ maq: camVer } });
    ch.subscribe(st => { if (st === "SUBSCRIBED" && vivo) { pedir(); intervalo = setInterval(pedir, 4000); } });
    const corte = setTimeout(() => setCamPausa(true), 3 * 60000);
    return () => { vivo = false; clearInterval(intervalo); clearTimeout(corte); sb.removeChannel(ch); };
  }, [camVer, camTema, camPausa]);
  const abrirCamara = (maqId) => { setCamPausa(false); setCamImg(null); setCamVer(maqId); };
  const cerrarCamara = () => { setCamVer(null); setCamImg(null); setCamPausa(false); };
  const nombreImp = (pid, m) => printers.find(p=>p.id===pid)?.name || m?.nombre || m?.modelo || "impresora";
  const avisosMaq = () => {
    if (!puenteVivo) return [];
    const out = [];
    maquinas.forEach(m => {
      if (m.estado === "apagada") return;
      const pid = pidDeMaq(m), nom = nombreImp(pid, m), clave = (t) => `${m.id}:${t}:${m.cambioAt || m.inicio || m.archivo || ""}`;
      const enMgr = pid ? jobs.filter(j => j.printer === pid && j.status === "printing") : [];
      // Las fallas se ocultan por código y máquina (antes la clave cambiaba con cada cambio de estado y el aviso volvía).
      // Cuando la máquina deja de marcar esa falla, se borra la marca de "oculto" (ver efecto de abajo).
      const pushFalla = (cod, a) => { const k = `${m.id}:falla:${cod}`; if (!ignoradosM[k] && !((pospuestosM[k] || 0) > Date.now())) out.push({ ...a, k, maq: nom, tipo:"maquina", ignorar: () => ignorarM(k), posponer: (h) => posponerM(k, h) }); };
      const push = (t, a) => { const k = clave(t); if (!ignoradosM[k] && !((pospuestosM[k] || 0) > Date.now())) out.push({ ...a, k, maq: nom, tipo:"maquina", ignorar: () => ignorarM(k), posponer: (h) => posponerM(k, h) }); };
      if (!pid) {
        push("nueva", { tono:"info", titulo:`Encontré una ${m.modelo || m.nombre} en el wifi`, texto:"Decime cuál de tus impresoras es para mostrar su estado real.", acciones:[{ t:"Elegir", principal:true, fn:()=>{ setKioskMode(false); setView("printers"); } }] });
        return;
      }
      if ((m.estado === "imprimiendo" || m.estado === "preparando") && !enMgr.length)
        push("sinpedido", { tono:"aviso", titulo:`La ${nom} está imprimiendo${m.archivo ? ` «${nombreArchivo(m.archivo).nombre}»` : ""}`, texto:"En el Manager no hay nada imprimiendo ahí. ¿Qué pedido es?", acciones:[{ t:"Elegir pedido", principal:true, fn:()=>setAsignarM({ m, pid }) }] });
      if (m.estado === "pausada")
        push("pausada", { tono:"alerta", corto:`${nom} · En pausa`, sub:"Revisá filamento o atasco", titulo:`La ${nom} está en pausa`, texto: enMgr[0] ? `«${enMgr[0].fileName}» quedó en pausa en la máquina. Revisá filamento o atasco.` : "Revisá la impresora (filamento, atasco)." });
      if (m.estado === "cancelada" && enMgr.length)
        push("cancelada", { tono:"alerta", corto:`${nom} · Impresión cancelada`, sub:"Anotá la falla o volvé a la cola", titulo:`Se canceló la impresión en la ${nom}`, texto:`«${enMgr[0].fileName}» dejó de imprimir.`, acciones:[
          { t:"Anotar falla", principal:true, fn:()=>abrirFalla(enMgr[0]) },
          { t:"Volver a la cola", fn:()=>cambiarEstadoJ(enMgr[0].id, { status:"pending", remaining:minutosTotales(enMgr[0]), runStart:null, startedAt:null }, "Volvió a la cola") } ] });
      if (m.estado === "terminada" && enMgr.length && Date.now() - Number(m.cambioAt || 0) > 90000)
        push("termino", { tono:"aviso", titulo:`La ${nom} terminó`, texto:`«${enMgr[0].fileName}» sigue como imprimiendo en el Manager.`, acciones:[{ t:"Marcar listo", principal:true, fn:()=>enMgr.forEach(j=>completeJ(j.id)) }] });
      if (m.error) pushFalla(m.error, { tono:"alerta", corto:`${nom} · Error ${m.error}`, sub:"Revisar impresora", titulo:`La ${nom} marca un error`, texto:`Código ${m.error}. Mirá la pantalla de la impresora.` });
    });
    // Impresiones que el puente cerró solo en las últimas 12 h y nadie revisó todavía: confirmar, anotar falla o arrancar la siguiente
    jobs.filter(j => j.status === "done" && j.finImpresora && Number(j.finAuto) > Date.now() - 12 * 3600000 && !j.revisadoAt).forEach(j => {
      const p = printers.find(x => x.id === j.printer), nom = p?.name || "la impresora", k = `${j.id}:termino:${j.finAuto}`;
      if (ignoradosM[k] || (pospuestosM[k] || 0) > Date.now()) return;
      const sig = jobs.filter(x => x.printer === j.printer && x.status === "pending" && x.jobType !== "design").sort((a,b) => (a.priority ?? a.createdAt ?? 0) - (b.priority ?? b.createdAt ?? 0))[0];
      const ocupada = vivaDe(j.printer) && OCUPADA_M.includes(vivaDe(j.printer).estado);
      out.push({ k, maq: nom, tipo:"maquina", tono:"aviso", corto:`${nom} · Terminó`, sub:"¿Salió bien?",
        titulo:`Terminó «${j.fileName}» en la ${nom}`, texto:`Hace ${fmtTime(Math.max(1, Math.round((Date.now() - Number(j.finAuto)) / 60000)))}. ¿Salió bien?`,
        acciones:[
          { t:"Salió bien", principal:true, fn:()=>updateDoc(doc(db,"jobs",j.id), { revisadoAt: Date.now() }) },
          { t:"Falló", fn:()=>{ updateDoc(doc(db,"jobs",j.id), { revisadoAt: Date.now() }); abrirFalla(j); } },
          ...(sig && !ocupada ? [{ t:`Siguiente: ${sig.fileName.length > 22 ? sig.fileName.slice(0,21) + "…" : sig.fileName}`, fn:()=>{ updateDoc(doc(db,"jobs",j.id), { revisadoAt: Date.now() }); startJ(sig); } }] : []),
        ],
        ignorar: () => ignorarM(k), posponer: (h) => posponerM(k, h) });
    });
    return out;
  };
  // Todos los avisos: los de las máquinas + pedidos atrasados. Van a la campana; a la vista solo quedan los críticos.
  const todosAvisos = () => {
    const out = avisosMaq();
    const atr = jobs.filter(esAtrasado), k = `atrasados:${atr.map(j=>j.id).sort().join(",")}`;
    if (atr.length && !ignoradosM[k] && !((pospuestosM.atrasados || 0) > Date.now()))
      out.push({ k, maq:"Pedidos", tipo:"pedidos", tono:"aviso", titulo:`Producción atrasada: ${atr.length} pedido${atr.length>1?"s":""}`, corto:`Producción atrasada · ${atr.length}`,
        texto: atr.slice(0,3).map(j=>j.fileName).join(" · ") + (atr.length>3 ? ` y ${atr.length-3} más` : ""),
        acciones:[{ t:"Ver", principal:true, fn:()=>{ setShowAvisos(false); abrirCola("atrasados"); } }],
        ignorar: () => ignorarM(k), posponer: (h) => posponerM("atrasados", h) });
    // Impresiones programadas: no arrancó, falta confirmar la cama libre o no se sabe si arrancó
    programadas.forEach(x => {
      const m = maquinas.find(q => q.id === x.maquina), nom = nombreImp(x.printer, m), arch = nombreArchivo(x.archivo).nombre || x.archivo;
      const meter = (k, a) => { if (ignoradosM[k] || (pospuestosM[k] || 0) > Date.now()) return; out.push({ ...a, k, maq: nom, tipo:"maquina", ignorar: () => ignorarM(k), posponer: (h) => posponerM(k, h) }); };
      if (["salteada","fallo"].includes(x.estado) && Date.now() - Number(x.resultadoAt) < DIA)
        meter(`prog:${x.id}:${x.estado}`, { tono:"alerta", corto:`${nom} · No arrancó la programada`, sub: x.motivo || "", titulo:`No arrancó «${arch}» en la ${nom}`,
          texto:`Estaba programada para ${hhmmProg(x.hora).includes(" ") ? "" : "las "}${hhmmProg(x.hora)}: ${x.motivo || "no se pudo"}.`,
          acciones:[{ t:"Programar de nuevo", principal:true, fn:()=>{ ignorarM(`prog:${x.id}:${x.estado}`); setShowAvisos(false); abrirProgramar({ maqId:x.maquina, pid:x.printer, ruta:x.ruta, jobId:x.jobId || null }); } }] });
      else if (esperaCama(x, m))
        meter(`prog:${x.id}:cama:${m.ultimaFin}`, { tono:"aviso", corto:`${nom} · Retirá la pieza`, sub:`Para la de ${hhmmProg(x.hora)}`, titulo:`Retirá la pieza de la ${nom}`,
          texto:`${hhmmProg(x.hora).includes(" ") ? "El " + hhmmProg(x.hora) : "A las " + hhmmProg(x.hora)} arranca «${arch}». Confirmá que la cama quedó libre; si no, no arranca.`,
          acciones:[{ t:"Ya está libre", principal:true, fn:()=>camaLibreProg(x) }] });
      else if (x.estado === "arrancando" && Date.now() - Number(x.arrancoAt) > 5 * 60000)
        meter(`prog:${x.id}:duda`, { tono:"alerta", corto:`${nom} · ¿Arrancó la programada?`, sub:"Mirá la impresora", titulo:`¿Arrancó «${arch}» en la ${nom}?`,
          texto:"El puente le dio la orden pero no contó cómo le fue (¿se apagó la PC?). Mirá la impresora.",
          acciones:[{ t:"Sí, arrancó", principal:true, fn:()=>updateDoc(doc(db,"programadas",x.id), { estado:"imprimiendo", resultadoAt:Date.now(), motivo:"confirmado a mano" }) },
                    { t:"No arrancó", fn:()=>{ ignorarM(`prog:${x.id}:fallo`); updateDoc(doc(db,"programadas",x.id), { estado:"fallo", resultadoAt:Date.now(), motivo:"no arrancó (marcado a mano)" }); } }] });
    });
    const orden = { alerta:0, aviso:1, info:2 };
    return out.sort((a,b) => orden[a.tono] - orden[b.tono]);
  };
  const TONOS_AV = { alerta:{ bg:C.redBg, borde:"#7A2A18", c:"#FF8A6B" }, aviso:{ bg:C.orangeBg, borde:`${C.orange}66`, c:C.orange }, info:{ bg:C.bg2, borde:C.bg5, c:C.t2 } };
  const BotonesPosponer = (a, cerrar) => (
    <div style={{ display:"flex", alignItems:"center", gap:6, flexWrap:"wrap", marginTop:10 }}>
      <span style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700 }}>Posponer:</span>
      {[["15 min", 15*60000], ["1 h", 3600000], ["Mañana", null]].map(([t, ms]) => (
        <button key={t} onClick={()=>{ a.posponer(ms ? Date.now()+ms : mananaALas8()); if (cerrar) cerrar(); }} style={{ minHeight:32, padding:"0 10px", background:"transparent", color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rPill, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer" }}>{t}</button>
      ))}
      <button onClick={a.ignorar} style={{ minHeight:32, padding:"0 10px", background:"transparent", color:C.t3, border:"none", fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer", textDecoration:"underline", textUnderlineOffset:3 }}>Ocultar</button>
    </div>
  );
  // Campana del encabezado
  const CampanaAvisos = () => {
    const lista = todosAvisos(), n = lista.length, hayAlerta = lista.some(a => a.tono === "alerta");
    return (
      <button onClick={()=>setShowAvisos(v=>!v)} aria-label={n ? `Avisos: ${n}` : "Avisos: ninguno"} aria-expanded={showAvisos} title="Avisos"
        style={{ position:"relative", width:42, height:38, display:"flex", alignItems:"center", justifyContent:"center", background: showAvisos ? C.bg4 : C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, cursor:"pointer", color:C.t1 }}>
        <Bell size={18} aria-hidden="true" />
        {n > 0 && <span aria-hidden="true" style={{ position:"absolute", top:-6, right:-6, minWidth:20, height:20, padding:"0 5px", borderRadius:10, background: hayAlerta ? C.red : C.orange, color: hayAlerta ? "#FFF7F3" : "#191513", fontSize:"var(--fs-aux)", fontWeight:900, display:"flex", alignItems:"center", justifyContent:"center", border:`2px solid ${C.bg0}` }}>{n}</span>}
      </button>
    );
  };
  // Panel desplegable: todos los avisos, agrupados por máquina
  const PanelAvisos = () => {
    if (!showAvisos) return null;
    const lista = todosAvisos(), grupos = [];
    lista.forEach(a => { let g = grupos.find(x => x.maq === a.maq); if (!g) grupos.push(g = { maq:a.maq, items:[] }); g.items.push(a); });
    const cerrar = () => setShowAvisos(false);
    return (
      <div onClick={e=>{ if (e.target === e.currentTarget) cerrar(); }} style={{ position:"fixed", inset:0, top:"var(--w3d-cab, 66px)", zIndex:45, background: isMobile ? "rgba(0,0,0,.6)" : "transparent" }}>
        <div role="dialog" aria-label="Avisos" style={{ position:"absolute", top:8, right: isMobile ? 8 : 18, left: isMobile ? 8 : "auto", width: isMobile ? "auto" : 420, maxHeight:"75vh", overflowY:"auto", background:C.bg2, border:`1px solid ${C.bg5}`, borderRadius:C.r, boxShadow:"0 16px 48px rgba(0,0,0,.55)", padding:"14px 14px 6px" }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:10 }}>
            <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>Avisos</div>
            <button onClick={cerrar} aria-label="Cerrar avisos" style={{ minHeight:36, minWidth:36, background:"transparent", border:"none", color:C.t3, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={18} aria-hidden="true" /></button>
          </div>
          {!lista.length && <div style={{ fontSize:"var(--fs-base)", color:C.t3, padding:"10px 0 16px" }}>Nada pendiente. Las máquinas están en orden.</div>}
          {grupos.map(g => (
            <div key={g.maq} style={{ marginBottom:10 }}>
              <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.t3, textTransform:"uppercase", letterSpacing:.8, margin:"4px 2px 6px" }}>{g.maq}</div>
              {g.items.map(a => { const t = TONOS_AV[a.tono]; return (
                <div key={a.k} style={{ background:t.bg, border:`1px solid ${t.borde}`, borderRadius:C.rMd, padding:"12px 12px 10px", marginBottom:8 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1 }}>{a.titulo}</div>
                  <div style={{ fontSize:"var(--fs-sec)", color:C.t2, marginTop:2, overflowWrap:"anywhere" }}>{a.texto}</div>
                  {(a.acciones||[]).length > 0 && <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:10 }}>
                    {a.acciones.map(b => <button key={b.t} onClick={()=>{ b.fn(); }} style={{ minHeight:40, padding:"0 14px", background:b.principal?C.orange:"transparent", color:b.principal?"#191513":C.t1, border:b.principal?"none":`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer" }}>{b.t}</button>)}
                  </div>}
                  {BotonesPosponer(a)}
                </div>
              ); })}
            </div>
          ))}
        </div>
      </div>
    );
  };
  // A la vista, arriba de cada pantalla: solo los críticos (pausa, cancelada, error), en una línea cada uno
  const AvisosCriticos = () => {
    const lista = todosAvisos().filter(a => a.tono === "alerta");
    if (!lista.length) return null;
    return (
      <div className="view-pad" style={{ paddingBottom:0, display:"flex", flexDirection:"column", gap:8 }}>
        {lista.map(a => { const t = TONOS_AV.alerta, ppal = (a.acciones||[]).find(b=>b.principal); return (
          <div key={a.k} role="alert" style={{ display:"flex", alignItems:"center", gap:10, flexWrap: isMobile ? "wrap" : "nowrap", background:t.bg, border:`1px solid ${t.borde}`, borderLeft:`4px solid ${C.red}`, borderRadius:C.rMd, padding:"8px 10px 8px 12px" }}>
            <AlertTriangle size={18} color={t.c} aria-hidden="true" style={{ flexShrink:0 }} />
            <div style={{ flex:1, minWidth: isMobile ? "calc(100% - 40px)" : 0 }}>
              <div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.t1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{isMobile && a.corto ? a.corto : a.titulo}</div>
              <div style={{ fontSize:"var(--fs-aux)", color:C.t2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{isMobile && a.sub ? a.sub : a.texto}</div>
            </div>
            {ppal && <button onClick={ppal.fn} style={{ minHeight:36, padding:"0 12px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer", flexShrink:0 }}>{ppal.t}</button>}
            {isMobile && <div style={{ flexBasis:"100%", height:0 }} />}
            <button onClick={()=>a.posponer(Date.now()+3600000)} title="Posponer 1 hora" style={{ marginLeft: isMobile ? 28 : 0, minHeight:36, padding:"0 10px", background:"transparent", color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>Posponer 1 h</button>
            <button onClick={()=>setShowAvisos(true)} aria-label="Ver todos los avisos" style={{ minHeight:36, padding:"0 8px", background:"transparent", color:C.t2, border:"none", cursor:"pointer", flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center", gap:2, fontSize:"var(--fs-aux)", fontWeight:800 }}>Ver detalle<ChevronRight size={16} aria-hidden="true" /></button>
          </div>
        ); })}
      </div>
    );
  };
  const AvisosMaquinas = (grande) => {
    const lista = avisosMaq();
    if (!lista.length) return null;
    const tonos = { alerta:{ bg:C.redBg, borde:"#7A2A18", c:"#FF8A6B" }, aviso:{ bg:C.orangeBg, borde:`${C.orange}66`, c:C.orange }, info:{ bg:C.bg2, borde:C.bg5, c:C.t2 } };
    return (
      <div style={{ display:"flex", flexDirection:"column", gap:10, padding: grande ? "14px 24px 0" : 0, marginBottom: grande ? 0 : 14 }}>
        {lista.map(a => { const t = tonos[a.tono]; return (
          <div key={a.k} role="status" style={{ display:"flex", alignItems:"center", gap:12, flexWrap:"wrap", background:t.bg, border:`1px solid ${t.borde}`, borderRadius:C.r, padding: grande ? "14px 16px" : "12px 14px" }}>
            <Printer size={grande?26:20} color={t.c} aria-hidden="true" style={{ flexShrink:0 }} />
            <div style={{ flex:"1 1 220px", minWidth:0 }}>
              <div style={{ fontSize:grande?19:16, fontWeight:900, color:C.t1 }}>{a.titulo}</div>
              <div style={{ fontSize:grande?16:15, color:C.t2, marginTop:2 }}>{a.texto}</div>
            </div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
              {(a.acciones||[]).map(b => (
                <button key={b.t} onClick={b.fn} style={{ minHeight:44, padding:"0 16px", background:b.principal?C.orange:"transparent", color:b.principal?"#191513":C.t1, border:b.principal?"none":`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>{b.t}</button>
              ))}
              <button onClick={a.ignorar} aria-label="Ocultar este aviso" style={{ minHeight:44, minWidth:44, background:"transparent", color:C.t3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={18} aria-hidden="true" /></button>
            </div>
          </div>
        ); })}
      </div>
    );
  };
  // Elegir qué pedido está imprimiendo una máquina: primero los que se parecen al nombre del archivo
  const ModalAsignarM = () => {
    if (!asignarM) return null;
    const { m, pid } = asignarM, nom = nombreImp(pid, m), tipoDe = (j) => printers.find(p=>p.id===j.printer)?.type || "FDM";
    const cands = jobs.filter(j => ["pending","paused"].includes(j.status) && j.jobType !== "design" && tipoDe(j) !== "Resina")
      .map(j => ({ j, s: parecido(j.fileName, m.archivo) + (j.printer === pid ? .3 : 0) + (j.status === "paused" ? .2 : 0) }))
      .sort((a,b) => b.s - a.s || (Number(a.j.priority||a.j.createdAt) - Number(b.j.priority||b.j.createdAt)));
    // Antes se mostraban solo 10: ahora están todos, con buscador (los más parecidos al archivo, arriba)
    const bq = normNombre(asignarBusca);
    const lista = bq ? cands.filter(({ j }) => normNombre(`${j.fileName} ${j.clientName||""}`).includes(bq)) : cands;
    const asignar = (j) => {
      const t = Date.now(), ini = Number(m.inicio) > 0 && Number(m.inicio) < t ? Number(m.inicio) : t;
      if (piezasDe(j) > 1 && !(j.status === "paused" && j.pausaManual)) {   // varias piezas: cuántas van en esta placa
        setAsignarM(null);
        setPlaca({ j, ok:(n)=>{ if (j.printer !== pid) updateDoc(doc(db,"jobs",j.id), { printer: pid }); cambiarEstadoJ(j.id, { status:"printing", startedAt: j.startedAt || ini, ...placaCambios(j, n, ini) }, `«${j.fileName}»: ${n} de ${piezasDe(j)} en la ${nom}`); } });
        return;
      }
      if (j.printer !== pid) updateDoc(doc(db,"jobs",j.id), { printer: pid });
      cambiarEstadoJ(j.id, { status:"printing", startedAt: j.startedAt || ini, runStart: ini, remaining: j.status === "paused" ? (Number(j.remaining) || minutosTotales(j)) : minutosTotales(j) }, `«${j.fileName}» imprimiendo en la ${nom}`);
      setAsignarM(null);
    };
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) setAsignarM(null); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="asignar-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:480, border:`1px solid ${C.bg4}`, maxHeight:"92vh", overflowY:"auto" }}>
          <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>{nom}</div>
          <div id="asignar-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>¿Qué pedido está imprimiendo?</div>
          {m.archivo && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:4, overflowWrap:"anywhere" }} title={m.archivo}>En la impresora: <b style={{ color:C.t1 }}>{nombreArchivo(m.archivo).nombre}</b>{nombreArchivo(m.archivo).meta?` · ${nombreArchivo(m.archivo).meta}`:""}{m.progreso!=null?` · ${m.progreso}%`:""}</div>}
          {cands.length > 6 && <input type="search" value={asignarBusca} onChange={e=>setAsignarBusca(e.target.value)} placeholder={`Buscar entre los ${cands.length} pedidos (trabajo o cliente)`} aria-label="Buscar pedido"
            style={{ width:"100%", marginTop:14, minHeight:44, padding:"0 14px", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, color:C.t1, fontSize:"var(--fs-base)" }} />}
          <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:12 }}>
            {cands.length === 0 && <div style={{ fontSize:"var(--fs-base)", color:C.t3, padding:"12px 0" }}>No hay pedidos en cola. Anotalo primero y después elegilo acá.</div>}
            {cands.length > 0 && lista.length === 0 && <div style={{ fontSize:"var(--fs-base)", color:C.t3, padding:"12px 0" }}>Ningún pedido en cola coincide con «{asignarBusca}».</div>}
            {lista.map(({ j }) => (
              <button key={j.id} onClick={()=>asignar(j)} style={{ display:"flex", alignItems:"center", gap:10, textAlign:"left", padding:"12px 14px", minHeight:56, background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, cursor:"pointer", color:C.t1 }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:800, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{j.fileName}{unidades(j)>1?` ×${unidades(j)}`:""}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{[j.clientName, piezasDe(j)>1&&hechasDe(j)>0 ? txtHechas(j) : j.status==="paused"?"en pausa":"en cola", j.printer!==pid ? `estaba en ${printers.find(p=>p.id===j.printer)?.name||"otra"}` : null].filter(Boolean).join(" · ")}</div>
                </div>
                <Play size={18} color={C.green} aria-hidden="true" />
              </button>
            ))}
          </div>
          <button onClick={()=>setAsignarM(null)} style={{ width:"100%", marginTop:12, minHeight:44, background:"transparent", border:"none", color:C.t3, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Cancelar</button>
        </div>
      </div>
    );
  };
  // ── Impresiones programadas ──
  // Elegís máquina, un archivo que ya está guardado en ella, el pedido (opcional) y la hora. A esa hora el puente de la PC
  // pregunta si sigue en pie y si la máquina está libre, sin error y con la cama confirmada libre; recién ahí la arranca.
  const progDeMaq = (maqId) => programadas.filter(x => x.maquina === maqId && ["pendiente","arrancando"].includes(x.estado)).sort((a,b) => Number(a.hora) - Number(b.hora));
  const hhmmProg = (t) => {
    const d = new Date(Number(t)), hoy = new Date(), man = new Date(hoy.getTime() + DIA);
    const dia = d.toDateString() === hoy.toDateString() ? "" : d.toDateString() === man.toDateString() ? "mañana " : d.toLocaleDateString("es-ES", { weekday:"short", day:"numeric" }).replace(".", "") + " ";
    return dia + d.toLocaleTimeString("es-ES", { hour:"2-digit", minute:"2-digit" });
  };
  // Terminó otra impresión después de que confirmaste la cama libre: hay que volver a confirmarla (si no, no arranca)
  const esperaCama = (x, m) => x.estado === "pendiente" && !!m && Number(m.ultimaFin) > Number(x.camaOk || 0) && !OCUPADA_M.includes(m.estado);
  const cancelarProg = (x) => updateDoc(doc(db,"programadas",x.id), { estado:"cancelada", canceladaAt: Date.now() }).then(() => toast_("Impresión programada cancelada"));
  const camaLibreProg = (x) => updateDoc(doc(db,"programadas",x.id), { camaOk: Date.now() }).then(() => toast_(`Listo: arranca ${hhmmProg(x.hora).includes(" ") ? "" : "a las "}${hhmmProg(x.hora)}`));
  const [progM, setProgM] = useState(null);   // { maqId, pid, ruta, jobId, n, cuando, cama, busca, manual }
  const aLocalDT = (t) => { const d = new Date(t), z = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`; };
  const abrirProgramar = (o) => {
    const t = Math.ceil((Date.now() + 60 * 60000) / (5 * 60000)) * 5 * 60000;   // en 1 h, redondeado a 5 min
    setProgM({ maqId:o.maqId, pid:o.pid, ruta:o.ruta || "", jobId:o.jobId, n:null, cuando:t, cama:false, busca:"", manual:"" });
  };
  const ModalProgramar = () => {
    if (!progM) return null;
    const set = (c) => setProgM(v => ({ ...v, ...c })), cerrar = () => setProgM(null);
    const conPid = maquinas.filter(m => pidDeMaq(m));
    const m = maquinas.find(x => x.id === progM.maqId), pid = (m && pidDeMaq(m)) || progM.pid, nom = nombreImp(pid, m);
    const archivos = Array.isArray(m?.archivos) ? m.archivos : [];
    const bq = normNombre(progM.busca), lista = bq ? archivos.filter(a => normNombre(a.n).includes(bq)) : archivos;
    const manual = progM.manual.trim(), elegido = archivos.find(a => a.p === progM.ruta) || (manual ? { n: manual, p: manual } : null);
    const tipoDe = (j) => printers.find(p=>p.id===j.printer)?.type || "FDM";
    const cands = jobs.filter(j => ["pending","paused"].includes(j.status) && j.jobType !== "design" && tipoDe(j) !== "Resina")
      .map(j => ({ j, s: elegido ? parecido(j.fileName, elegido.n) + (j.printer === pid ? .1 : 0) : (j.printer === pid ? .1 : 0) }))
      .sort((a,b) => b.s - a.s || (Number(a.j.priority||a.j.createdAt) - Number(b.j.priority||b.j.createdAt)));
    // Si no elegiste pedido, se sugiere el que más se parece al archivo
    const sug = progM.jobId === undefined && elegido && cands[0] && cands[0].s >= .5 ? cands[0].j : null;
    const j = progM.jobId ? jobs.find(x => x.id === progM.jobId) : sug;
    const piezas = j ? piezasDe(j) : 1, faltan = j ? piezas - hechasDe(j) : 1;
    const n = Math.max(1, Math.min(faltan, Number(progM.n) || Number(j?.porPlaca) || 1));
    const ocupada = m && OCUPADA_M.includes(m.estado), finActual = ocupada && Number(m.faltaSeg) > 0 ? Date.now() + Number(m.faltaSeg) * 1000 : null;
    const cuando = Number(progM.cuando) || 0;
    const otras = m ? progDeMaq(m.id) : [];
    const durSeg = Number(elegido?.s) || (j ? minPieza(j) * n * 60 : 0);
    let error = null;
    if (!m) error = "Elegí la máquina.";
    else if (m.estado === "apagada") error = "Esa máquina está apagada o sin conexión.";
    else if (!elegido) error = "Elegí el archivo que va a imprimir.";
    else if (!(cuando > Date.now() + 2 * 60000)) error = "Elegí una hora de acá a por lo menos 3 minutos.";
    else if (finActual && cuando < finActual) error = `A esa hora todavía está imprimiendo (termina ${hhmmProg(finActual).includes(" ") ? "" : "a las "}${hhmmProg(finActual)}).`;
    const listo = !error && progM.cama;
    const pedirLista = () => updateDoc(doc(db,"config","puente"), { pedirListas: Date.now() }).then(() => toast_("Pedido: la lista llega en 2 o 3 minutos"));
    const guardar = async () => {
      if (!listo) return;
      const ahora = Date.now();
      await addDoc(collection(db,"programadas"), {
        maquina: m.id, printer: pid || null, archivo: elegido.n, ruta: elegido.p, hora: cuando, camaOk: ahora, estado: "pendiente", creado: ahora,
        jobId: j ? j.id : null, pedido: j ? j.fileName : null, cliente: j?.clientName || null, porPlaca: j && piezas > 1 ? n : null, duracionSeg: durSeg ? Math.round(durSeg) : null,
      });
      toast_(`Programada: ${hhmmProg(cuando)} en la ${nom}`); cerrar();
    };
    const chip = (t, ms) => <button key={t} onClick={()=>set({ cuando: ms })} style={{ minHeight:36, padding:"0 12px", borderRadius:C.rPill, border:`1px solid ${Math.abs(cuando-ms)<60000?C.orange:C.bg5}`, background:Math.abs(cuando-ms)<60000?C.orangeBg:"transparent", color:Math.abs(cuando-ms)<60000?C.orange:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>{t}</button>;
    const redondo = (ms) => Math.ceil((Date.now() + ms) / (5 * 60000)) * 5 * 60000;
    const manana = (h) => { const d = new Date(Date.now() + DIA); d.setHours(h, 0, 0, 0); return d.getTime(); };
    const titulo = { fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, margin:"16px 0 8px" };
    const campo = { width:"100%", minHeight:44, padding:"0 12px", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, color:C.t1, fontSize:"var(--fs-base)" };
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) cerrar(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="prog-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"20px 18px", width:"100%", maxWidth:520, border:`1px solid ${C.bg4}`, maxHeight:"94vh", overflowY:"auto" }}>
          <div style={{ display:"flex", alignItems:"flex-start", gap:10 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>Programar impresión</div>
              <div id="prog-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>¿Qué imprime y a qué hora?</div>
            </div>
            <button onClick={cerrar} aria-label="Cerrar" style={{ minHeight:40, minWidth:40, background:"transparent", border:"none", color:C.t3, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={20} aria-hidden="true" /></button>
          </div>

          <div style={titulo}>Máquina</div>
          <select value={progM.maqId || ""} onChange={e=>set({ maqId:e.target.value, ruta:"", busca:"", manual:"" })} aria-label="Máquina" style={{ ...campo, fontWeight:800 }}>
            {!m && <option value="">Elegí…</option>}
            {conPid.map(x => <option key={x.id} value={x.id}>{nombreImp(pidDeMaq(x), x)} · {(ESTADO_M[x.estado] || ESTADO_M.libre).t}</option>)}
          </select>
          {m && ocupada && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:6 }}>Ahora está {(ESTADO_M[m.estado]||{}).t?.toLowerCase()}{finActual ? `; termina ${hhmmProg(finActual).includes(" ") ? "" : "a las "}${hhmmProg(finActual)}` : ""}. Cuando termine te aviso para que retires la pieza y lo confirmes: sin eso no arranca.</div>}
          {otras.length > 0 && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:6 }}>Ya programada en esta máquina: {otras.map(x => `${hhmmProg(x.hora)} «${nombreArchivo(x.archivo).nombre || x.archivo}»`).join(" · ")}</div>}

          <div style={{ ...titulo, display:"flex", alignItems:"center", justifyContent:"space-between", gap:8 }}>
            <span>Archivo guardado en la impresora</span>
            {m && <button onClick={pedirLista} style={{ minHeight:32, padding:"0 10px", background:"transparent", border:`1px solid ${C.bg5}`, borderRadius:C.rPill, color:C.t2, fontSize:"var(--fs-aux)", fontWeight:800, cursor:"pointer", textTransform:"none", letterSpacing:0 }}>Actualizar lista</button>}
          </div>
          {archivos.length > 6 && <input type="search" value={progM.busca} onChange={e=>set({ busca:e.target.value })} placeholder={`Buscar entre los ${archivos.length} archivos`} aria-label="Buscar archivo" style={{ ...campo, marginBottom:8 }} />}
          {archivos.length > 0 ? (
            <div role="radiogroup" aria-label="Archivo" style={{ display:"flex", flexDirection:"column", gap:6, maxHeight:300, overflowY:"auto" }}>
              {lista.map(a => { const sel = progM.ruta === a.p && !manual, na = nombreArchivo(a.n); return (
                <button key={a.p} role="radio" aria-checked={sel} onClick={()=>set({ ruta:a.p, manual:"" })} style={{ display:"flex", alignItems:"center", gap:10, textAlign:"left", padding:"8px 12px 8px 8px", minHeight:50, background: sel ? C.orangeBg : C.bg3, border:`1px solid ${sel ? C.orange : C.bg5}`, borderRadius:C.rMd, cursor:"pointer", color:C.t1 }}>
                  <Miniatura k={a.m} size={56} />
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:"var(--fs-base)", fontWeight:800, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }} title={a.n}>{na.nombre || a.n}</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{[a.s ? String(na.meta||"").split(" · ").filter(x => !/\d\s*(h|min)\b/.test(x)).join(" · ") : na.meta, a.s ? fmtTime(Math.round(a.s / 60)) : null, a.g ? `${Math.round(a.g)} g` : null, a.t ? new Date(a.t).toLocaleDateString("es-ES", { day:"numeric", month:"short" }) : null].filter(Boolean).join(" · ") || a.n}</div>
                  </div>
                  {sel && <CheckCircle2 size={18} color={C.orange} aria-hidden="true" />}
                </button>
              ); })}
              {!lista.length && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, padding:"6px 2px" }}>Ningún archivo coincide con «{progM.busca}».</div>}
            </div>
          ) : (
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, lineHeight:1.5 }}>{m ? "Todavía no llegó la lista de archivos de esta impresora (el puente la manda cada 10 minutos). Tocá «Actualizar lista» o escribí el nombre exacto del archivo:" : "Elegí la máquina."}</div>
          )}
          {m && <input value={progM.manual} onChange={e=>set({ manual:e.target.value })} placeholder={archivos.length ? "…o escribí el nombre exacto (como figura en la impresora)" : "Nombre del archivo, ej. llavero_PLA_1h20m.gcode"} aria-label="Nombre del archivo" style={{ ...campo, marginTop:8, fontSize:"var(--fs-sec)" }} />}

          <div style={titulo}>Pedido</div>
          <select value={j ? j.id : ""} onChange={e=>set({ jobId: e.target.value || null, n:null })} aria-label="Pedido" style={campo}>
            <option value="">Sin pedido (solo imprimir)</option>
            {cands.map(({ j: x }) => <option key={x.id} value={x.id}>{x.fileName}{unidades(x)>1?` ×${unidades(x)}`:""}{x.clientName ? ` · ${x.clientName}` : ""}{x.status==="paused"?" · en pausa":""}</option>)}
          </select>
          {sug && <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:4 }}>Sugerido por el nombre del archivo. Cuando arranque, el pedido pasa a «imprimiendo» en esta máquina.</div>}
          {j && piezas > 1 && (
            <div style={{ display:"flex", alignItems:"center", gap:10, marginTop:10, flexWrap:"wrap" }}>
              <span style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:700 }}>¿Cuántas van en esta impresión?</span>
              <input type="number" inputMode="numeric" min={1} max={faltan} value={progM.n ?? n} onChange={e=>set({ n:e.target.value })} aria-label="Piezas en esta impresión" style={{ ...campo, width:84, textAlign:"center", fontWeight:900 }} />
              <span style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>de {faltan} que faltan</span>
            </div>
          )}

          <div style={titulo}>Hora</div>
          <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginBottom:8 }}>
            {chip("En 30 min", redondo(30*60000))}{chip("En 1 h", redondo(60*60000))}{chip("En 2 h", redondo(120*60000))}{chip("Mañana 7:00", manana(7))}{chip("Mañana 8:00", manana(8))}
          </div>
          <input type="datetime-local" value={cuando ? aLocalDT(cuando) : ""} onChange={e=>{ const t = new Date(e.target.value).getTime(); if (Number.isFinite(t)) set({ cuando:t }); }} aria-label="Fecha y hora" style={{ ...campo, colorScheme:"dark" }} />
          {cuando > 0 && durSeg > 0 && !error && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:6 }}>Dura unos {fmtTime(Math.round(durSeg/60))}: terminaría {hhmmProg(cuando + durSeg*1000).includes(" ") ? "" : "a las "}{hhmmProg(cuando + durSeg*1000)}.</div>}

          <label style={{ display:"flex", alignItems:"flex-start", gap:10, marginTop:16, padding:"12px", background:C.bg3, border:`1px solid ${progM.cama ? C.orange : C.bg5}`, borderRadius:C.rMd, cursor:"pointer" }}>
            <input type="checkbox" checked={progM.cama} onChange={e=>set({ cama:e.target.checked })} style={{ width:22, height:22, marginTop:1, accentColor:C.orange, flexShrink:0 }} />
            <span style={{ fontSize:"var(--fs-sec)", color:C.t1, lineHeight:1.45 }}>{ocupada ? "Voy a retirar la pieza que está imprimiendo antes de esa hora, y tiene filamento suficiente." : "La cama está libre y limpia, y tiene filamento suficiente."}</span>
          </label>
          {error && <div role="alert" style={{ fontSize:"var(--fs-sec)", color:"#FF8A6B", fontWeight:700, marginTop:10 }}>{error}</div>}
          <button onClick={guardar} disabled={!listo} style={{ width:"100%", marginTop:14, minHeight:52, background: listo ? `linear-gradient(135deg,${C.orange},${C.orangeD})` : C.bg4, color: listo ? "#191513" : C.t4, border:"none", borderRadius:C.rMd, fontSize:"var(--fs-bt)", fontWeight:900, cursor: listo ? "pointer" : "not-allowed" }}>
            {cuando > 0 && !error ? `Programar ${hhmmProg(cuando).includes(" ") ? "" : "a las "}${hhmmProg(cuando)}` : "Programar"}
          </button>
          <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:10, lineHeight:1.5 }}>A esa hora el puente de la PC revisa que la máquina esté libre y sin error. Si algo no cuadra, no arranca y te avisa por Telegram. La PC del taller tiene que estar prendida.</div>
        </div>
      </div>
    );
  };
  const ModalPlaca = () => {
    if (!placa) return null;
    const j = placa.j, u = piezasDe(j), h = hechasDe(j), falta = u - h, n = Math.max(1, Math.min(falta, Number(placaN) || 1));
    const dur = minPieza(j), cerrar = () => setPlaca(null), pt = partesDe(j);
    const rapidas = [...new Set([1, Number(j.porPlaca) || 0, falta].filter(x => x >= 1 && x <= falta))].sort((a,b)=>a-b);
    const btnPaso = { width:56, height:56, borderRadius:C.rMd, border:`1px solid ${C.bg5}`, background:C.bg3, color:C.t1, fontSize:26, fontWeight:900, cursor:"pointer" };
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) cerrar(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:75, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="placa-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:440, border:`1px solid ${C.bg4}` }}>
          <div style={{ fontSize:"var(--fs-aux)", color:C.orange, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>{j.fileName}</div>
          <div id="placa-titulo" style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1 }}>¿Cuántas van en esta impresión?</div>
          <div style={{ fontSize:"var(--fs-base)", color:C.t3, marginTop:6 }}>{pt>1 ? <>{unidades(j)>1?<>{unidades(j)} × </>:null}{pt} partes = <b style={{ color:C.t1 }}>{u} piezas</b></> : <>Pedido de <b style={{ color:C.t1 }}>{u}</b></>}{h>0 ? <> · ya hechas <b style={{ color:C.t1 }}>{h}</b></> : null} · faltan <b style={{ color:C.orange }}>{falta}</b></div>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:16, margin:"20px 0 14px" }}>
            <button aria-label="Una menos" onClick={()=>setPlacaN(Math.max(1, n-1))} style={btnPaso}>−</button>
            <input type="number" inputMode="numeric" min={1} max={falta} value={placaN} aria-label="Piezas en esta impresión" onChange={e=>setPlacaN(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter"){ placa.ok(n); cerrar(); } }}
              style={{ width:96, height:64, textAlign:"center", fontSize:34, fontWeight:900, color:C.t1, background:C.bg3, border:`2px solid ${C.orange}`, borderRadius:C.rMd }} />
            <button aria-label="Una más" onClick={()=>setPlacaN(Math.min(falta, n+1))} style={btnPaso}>+</button>
          </div>
          {rapidas.length > 1 && <div style={{ display:"flex", gap:8, justifyContent:"center", flexWrap:"wrap", marginBottom:14 }}>
            {rapidas.map(x => <button key={x} onClick={()=>setPlacaN(x)} style={{ minHeight:36, padding:"0 14px", borderRadius:C.rPill, border:`1px solid ${x===n?C.orange:C.bg5}`, background:x===n?C.orangeBg:"transparent", color:x===n?C.orange:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>{x===falta && x>1 ? `Todas (${x})` : x===Number(j.porPlaca) && x>1 ? `${x} (como la anterior)` : x}</button>)}
          </div>}
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, textAlign:"center", marginBottom:14 }}>
            {n < falta ? `Cuando termine quedan ${falta-n} y el pedido sigue en cola, no pasa a listo.` : "Cuando termine, el pedido queda listo para entregar."}{dur>0 ? ` Unos ${fmtTime(Math.round(n*dur))}.` : ""}
          </div>
          <button onClick={()=>{ placa.ok(n); cerrar(); }} style={{ width:"100%", minHeight:52, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rMd, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" }}>Imprimir {n} {n===1?"pieza":"piezas"}</button>
          <button onClick={cerrar} style={{ width:"100%", marginTop:8, minHeight:44, background:"transparent", border:"none", color:C.t3, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Cancelar</button>
        </div>
      </div>
    );
  };
  const ModalCuantas = () => {
    if (!cuantas) return null;
    const j = jobs.find(x => x.id === cuantas.j.id) || cuantas.j, u = piezasDe(j), h = hechasDe(j);
    return <CuantasVan key={j.id} j={j} u={u} h={h} listo={!!cuantas.listo} sugerido={cuantas.listo ? (porTandas(j) ? Math.min(u, h + Number(j.porPlaca)) : u) : h}
      partes={partesDe(j)} onGuardar={(n)=>{ setCuantas(null); guardarHechas(j, n); }} onCerrar={()=>setCuantas(null)} />;
  };
  const VisorCamara = () => {
    if (!camVer) return null;
    const m = maquinas.find(x => x.id === camVer), pid = m ? pidDeMaq(m) : null, nom = nombreImp(pid, m), e = m ? (ESTADO_M[m.estado] || ESTADO_M.libre) : null;
    const viejo = camImg?.at && Date.now() - camImg.at > 15000;
    return (
      <div onClick={ev=>{ if(ev.target===ev.currentTarget) cerrarCamara(); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.92)", zIndex:80, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="cam-titulo" style={{ width:"100%", maxWidth:960, background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, overflow:"hidden" }}>
          <div style={{ display:"flex", alignItems:"center", gap:10, padding:"12px 14px" }}>
            <Video size={20} color={C.orange} aria-hidden="true" />
            <div style={{ flex:1, minWidth:0 }}>
              <div id="cam-titulo" style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>{nom}</div>
              {m && <div style={{ fontSize:"var(--fs-aux)", color:e.c, fontWeight:800 }}>{e.t}{m.estado==="imprimiendo"&&m.progreso!=null?` ${m.progreso}%`:""}{m.archivo && OCUPADA_M.includes(m.estado) ? <span style={{ color:C.t3, fontWeight:600 }}> · «{m.archivo}»</span> : null}</div>}
            </div>
            <button onClick={cerrarCamara} aria-label="Cerrar cámara" style={{ minHeight:44, minWidth:44, background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center" }}><X size={20} aria-hidden="true" /></button>
          </div>
          <div style={{ background:"#000", aspectRatio:"16 / 9", display:"flex", alignItems:"center", justifyContent:"center", position:"relative" }}>
            {camImg?.src ? <img src={camImg.src} alt={`Cámara de ${nom}`} style={{ width:"100%", height:"100%", objectFit:"contain", opacity: camPausa||viejo ? .5 : 1 }} />
              : <div style={{ color:C.t3, fontSize:"var(--fs-base)", padding:20, textAlign:"center" }}>{camImg?.error ? (camImg.error.includes("navegador") ? "Llegan imágenes pero este navegador no las puede mostrar. Actualizá el iPad/celu o probá desde Chrome." : "Esta impresora no está dando imagen.") : camPausa ? "En pausa" : "Conectando con la cámara…"}</div>}
            {camPausa && <button onClick={()=>setCamPausa(false)} style={{ position:"absolute", minHeight:48, padding:"0 22px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" }}>Seguir mirando</button>}
          </div>
          <div style={{ padding:"10px 14px", fontSize:"var(--fs-aux)", color:C.t3 }}>
            {camPausa ? "Se pausó sola a los 3 minutos para no gastar datos." : camImg?.src ? (viejo ? "No llegan imágenes nuevas: ¿está prendida la PC (o el celu) del taller?" : "En vivo · una imagen cada 2 segundos, desde el puente del taller") : "Si en 15 segundos no aparece nada, revisá que el puente esté andando."}
          </div>
        </div>
      </div>
    );
  };
  // Panel en Impresoras: estado del puente, qué máquina es cada impresora y cómo instalarlo
  const copiar = (t, msg) => { try { navigator.clipboard.writeText(t).then(()=>toast_(msg || "Copiado"), ()=>toast_("No pude copiar: seleccionalo a mano","err")); } catch (e) { toast_("No pude copiar: seleccionalo a mano","err"); } };
  const crearClavePuente = () => {
    const a = new Uint8Array(18); crypto.getRandomValues(a);
    const clave = Array.from(a, b => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
    setDoc(doc(db,"config","puente"), { ...(puenteCfg||{}), clave, creadaAt: Date.now() }).then(()=>toast_("Clave creada"));
  };
  const vincularMaq = async (maqId, pid) => {
    await Promise.all(printers.filter(p => p.maquina === maqId && p.id !== pid).map(p => updateDoc(doc(db,"printers",p.id), { maquina: null })));
    if (pid) await updateDoc(doc(db,"printers",pid), { maquina: maqId });
    toast_(pid ? `Listo: es la ${printers.find(p=>p.id===pid)?.name}` : "Desvinculada");
  };
  const haceTxt = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "recién" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m/60)} h` : haceDias(t); };
  const PanelPuente = () => {
    const activo = puenteCfg?.activo, sinInstalar = !puenteAt;
    const estado = sinInstalar ? { c:C.t3, t:"Todavía no instalaste el puente: el Manager calcula el fin de cada impresión por tiempo." }
      : puenteVivo ? { c:C.green, t: activo === "celu" ? `El celular está leyendo las impresoras (la PC no responde) · ${haceTxt(puenteAt)}` : `La PC está leyendo las impresoras · ${haceTxt(puenteAt)}${Date.now()-Number(puenteCfg?.latidoCelu||0) < 10*60000 ? " · celular de respaldo listo" : ""}` }
      : { c:C.yellow, t:`El puente no responde desde ${haceTxt(puenteAt).replace("hace ","hace ")}: mientras tanto se calcula por tiempo. ¿La PC y el celular están apagados?` };
    const fdm = printers.filter(p => p.type !== "Resina");
    const base = typeof window !== "undefined" ? window.location.origin : "https://world3dcuentas.vercel.app";
    // Con la clave adentro: se copia y se pega una sola línea
    const k = puenteCfg?.clave || "";
    const cmdPc = `$env:W3D_CLAVE='${k}'; irm ${base}/puente/instalar.ps1 | iex`, cmdCelu = `curl -fsSL ${base}/puente/instalar-celu.sh | W3D_CLAVE=${k} bash`;
    const bloque = (titulo, cmd) => (
      <div style={{ marginTop:10 }}>
        <div style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:800, marginBottom:6 }}>{titulo}</div>
        <div style={{ display:"flex", gap:8, alignItems:"stretch" }}>
          <code style={{ flex:1, minWidth:0, background:C.bg0, border:`1px solid ${C.bg4}`, borderRadius:C.rSm, padding:"10px 12px", fontSize:"var(--fs-sec)", color:C.t1, overflowX:"auto", whiteSpace:"nowrap" }}>{cmd}</code>
          <button onClick={()=>copiar(cmd)} style={{ minHeight:44, padding:"0 14px", background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>Copiar</button>
        </div>
      </div>
    );
    return (
      <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"16px", marginBottom:16 }}>
        <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>Conexión con las impresoras</div>
        <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:6 }}>
          <span style={{ width:8, height:8, borderRadius:"50%", background:estado.c, flexShrink:0 }} />
          <span style={{ fontSize:"var(--fs-sec)", color:C.t2 }}>{estado.t}</span>
        </div>
        {maquinas.length > 0 && (
          <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:14 }}>
            {maquinas.map(m => { const pid = pidDeMaq(m), e = ESTADO_M[m.estado] || ESTADO_M.libre; return (
              <div key={m.id} style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", background:C.bg3, border:`1px solid ${pid?C.bg5:C.orange+"66"}`, borderRadius:C.rMd, padding:"10px 12px" }}>
                <div style={{ flex:"1 1 200px", minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{m.modelo || m.nombre} <span style={{ color:C.t4, fontWeight:600, fontSize:"var(--fs-aux)" }}>· {m.nombre !== m.modelo ? `${m.nombre} · ` : ""}{m.ip}</span></div>
                  <div style={{ fontSize:"var(--fs-aux)", color:e.c, fontWeight:800 }}>{e.t}{m.estado==="imprimiendo"&&m.progreso!=null?` ${m.progreso}%`:""}{m.archivo && OCUPADA_M.concat("terminada").includes(m.estado) ? <span style={{ color:C.t3, fontWeight:600 }}> · «{m.archivo}»</span> : null}</div>
                </div>
                <label style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-sec)", color:C.t3 }}>Es la
                  <select value={pid || ""} onChange={e=>vincularMaq(m.id, e.target.value || null)} style={{ minHeight:44, background:C.bg2, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:"0 10px", fontSize:"var(--fs-base)", fontWeight:700 }}>
                    <option value="">¿Cuál es?</option>
                    {fdm.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
              </div>
            ); })}
            {maquinas.some(m => !pidDeMaq(m)) && <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Si tenés dos iguales y no sabés cuál es cuál, fijate qué archivo está imprimiendo cada una.</div>}
          </div>
        )}
        <button onClick={()=>setVerInstalarPuente(v=>!v)} aria-expanded={verInstalarPuente} style={{ display:"flex", alignItems:"center", gap:6, marginTop:12, minHeight:44, padding:0, background:"none", border:"none", color:C.orange, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer" }}>
          {verInstalarPuente ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}{sinInstalar ? "Instalar el puente" : "Instalar en otro aparato"}
        </button>
        {verInstalarPuente && (
          <div style={{ borderTop:`1px solid ${C.bg4}`, paddingTop:12, marginTop:4 }}>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2, lineHeight:1.6 }}>El puente es un programita que queda prendido en la PC del taller (principal) y en un celular Android (respaldo). Lee las impresoras por el wifi y avisa acá. La de resina no tiene wifi: esa sigue a mano.</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:800, margin:"12px 0 6px" }}>1. Clave del puente</div>
            {puenteCfg?.clave ? (
              <div style={{ display:"flex", gap:8 }}>
                <code style={{ flex:1, background:C.bg0, border:`1px solid ${C.bg4}`, borderRadius:C.rSm, padding:"10px 12px", fontSize:"var(--fs-base)", color:C.t1, letterSpacing:1 }}>{puenteCfg.clave}</code>
                <button onClick={()=>copiar(puenteCfg.clave, "Clave copiada")} style={{ minHeight:44, padding:"0 14px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:900, cursor:"pointer" }}>Copiar</button>
              </div>
            ) : <button onClick={crearClavePuente} style={{ minHeight:44, padding:"0 16px", background:C.orange, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>Crear clave</button>}
            {puenteCfg?.clave && bloque("2. En la PC (Windows): tocá Inicio, escribí PowerShell, abrilo y pegá esto (clic derecho pega). Ya trae la clave.", cmdPc)}
            <div style={{ fontSize:"var(--fs-sec)", color:C.t2, fontWeight:800, margin:"14px 0 4px" }}>3. En el celular Android</div>
            <ol style={{ margin:"0 0 0 18px", padding:0, fontSize:"var(--fs-sec)", color:C.t2, lineHeight:1.7 }}>
              <li>Instalá <b>Termux</b> y <b>Termux:Boot</b> desde F-Droid (f-droid.org). La de Play Store no sirve.</li>
              <li>Abrí Termux:Boot una vez (así arranca solo al prender el celu).</li>
              <li>Abrí Termux y pegá el comando de abajo (ya trae la clave).</li>
              <li>Ajustes → Batería → Termux → <b>Sin restricciones</b>, y dejá el celu enchufado en el wifi del taller.</li>
            </ol>
            {puenteCfg?.clave && bloque("Comando para Termux:", cmdCelu)}
          </div>
        )}
      </div>
    );
  };

  // Kiosco: se recarga solo una vez por madrugada (entre 4 y 5) para arrancar el día con todo fresco
  useEffect(() => {
    if (!kioskMode || DEMO) return;
    const t = setInterval(() => {
      const h = new Date().getHours();
      let ultima = 0; try { ultima = Number(localStorage.getItem("w3d-kiosco-recarga")) || 0; } catch (e) {}
      if (h === 4 && Date.now() - ultima > 20 * 3600000 && !showFormRef.current && !grabandoConsulta()) {
        try { localStorage.setItem("w3d-kiosco-recarga", String(Date.now())); } catch (e) {}
        window.location.reload();
      }
    }, 5 * 60000);
    return () => clearInterval(t);
  }, [kioskMode]);

  const KioskView = () => {
    return (
      <div style={{ fontFamily:FUENTE_TEXTO, background:C.bg0, minHeight:"100vh", color:C.t1 }}>
        {!DEMO && !alDia && Date.now()-sinDiaDesde > 20000 && AvisoDesactualizado(true)}
        {AvisosMaquinas(true)}
        {/* Kiosk Header */}
        <div style={{ background:C.bg0, borderBottom:`1px solid ${C.bg4}`, padding:"16px 24px", display:"flex", alignItems:"center", justifyContent:"space-between", position:"sticky", top:0, zIndex:10 }}>
          <div style={{ display:"flex", alignItems:"center", gap:14 }}>
            <img src={ISOTIPO} alt="" style={{ width:36, height:44, objectFit:"contain" }} />
            <div>
              <div className="w3d-titulo" style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, letterSpacing:1 }}>WORLD<span style={{ color:C.orange }}>3D</span></div>
              <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:1 }}>
                {printing.length>0 && <span style={{ color:C.green, fontWeight:700 }}>{printing.length} imprimiendo · </span>}
                {pending.length>0 && <span style={{ color:C.yellow, fontWeight:700 }}>{pending.length} en cola · </span>}
                {paused.length>0 && <span style={{ color:C.red, fontWeight:700 }}>{paused.length} pausado · </span>}
                {done.length>0 && <span style={{ color:C.t3 }}>{done.length} listos</span>}
              </div>
              <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-aux)", fontWeight:800, marginTop:2, color:alDia||DEMO?C.green:C.yellow }}>
                <span style={{ width:8, height:8, borderRadius:"50%", background:alDia||DEMO?C.green:C.yellow }} />{alDia||DEMO?"En vivo":"Reconectando…"}
              </div>
            </div>
          </div>
          <div role="tablist" aria-label="Vista del kiosco" style={{ display:"flex", background:C.bg2, border:`1px solid ${C.bg5}`, borderRadius:C.rPill, padding:4, gap:4 }}>
            {[["tablero","Pedidos",ListOrdered],["calendario","Calendario",CalendarDays]].map(([k,l,Ic])=>(
              <button key={k} role="tab" aria-selected={kioskVista===k} onClick={()=>{ setKioskVista(k); setKioskSemana(0); }} style={{ display:"flex", alignItems:"center", gap:8, minHeight:44, padding:"0 18px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-bt)", fontWeight:900, background:kioskVista===k?C.orange:"transparent", color:kioskVista===k?"#191513":C.t2 }}><Ic size={18} aria-hidden="true" />{l}</button>
            ))}
          </div>
          <button onClick={()=>setKioskMode(false)} style={{ minHeight:44, background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:"0 18px", color:C.t3, fontSize:"var(--fs-sec)", fontWeight:700, cursor:"pointer" }}>
            <X size={16} aria-hidden="true" style={{ verticalAlign:"-3px", marginRight:6 }} />Salir del kiosco
          </button>
        </div>
        {/* Cámaras de todas las máquinas conectadas, siempre a mano (no solo de las que están imprimiendo) */}
        {(() => {
          const conCam = puenteVivo ? maquinas.filter(m => m.camara && m.estado !== "apagada") : [];
          if (!conCam.length || !(camTema || DEMO)) return null;
          return (
            <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", padding:"12px 24px 0" }}>
              <span style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-base)", fontWeight:800, color:C.t3 }}><Video size={18} color={C.orange} aria-hidden="true" />Cámaras</span>
              {conCam.map(m => { const e = ESTADO_M[m.estado] || ESTADO_M.libre; return (
                <button key={m.id} onClick={()=>abrirCamara(m.id)} style={{ display:"flex", alignItems:"center", gap:8, minHeight:48, padding:"0 16px", background:C.bg2, border:`1px solid ${C.bg5}`, borderRadius:C.rPill, color:C.t1, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer" }}>
                  <span style={{ width:8, height:8, borderRadius:"50%", background:e.c }} />{nombreImp(pidDeMaq(m), m)}
                  {m.estado==="imprimiendo" && m.progreso!=null && <span style={{ color:C.t3, fontWeight:700 }}>{m.progreso}%</span>}
                </button>
              ); })}
            </div>
          );
        })()}

        {kioskVista==="calendario" && CalendarioKiosco()}
        {/* Una columna por máquina: lo que imprime ahora en grande, lo que sigue abajo */}
        {/* ── TABLERO: todos los pedidos por etapa, en tarjetas grandes (sin agrupar por máquina) ── */}
        {kioskVista==="tablero" && (() => {
          const porPrioridad = (x,y)=>(x.priority??x.createdAt??0)-(y.priority??y.createdAt??0);
          const porEntrega = (x,y)=>(x.deliveryAt||9e15)-(y.deliveryAt||9e15) || (x.endedAt||0)-(y.endedAt||0);
          const ETAPAS_K = [
            { k:"cola",  titulo:"En cola",       color:C.yellow, icono:Hourglass,    lista:[...pending].sort(porPrioridad) },
            { k:"imp",   titulo:"Imprimiendo",   color:C.green,  icono:Printer,      lista:[...printing, ...paused].sort((a,b)=>(a.status==="paused")-(b.status==="paused")||avanceJob(b)-avanceJob(a)) },
            { k:"lis",   titulo:"Listos",        color:STATUS.done.dot, icono:CheckCircle2, lista:[...done].sort(porEntrega) },
            { k:"env",   titulo:"Para entregar", color:C.purple, icono:Truck,        lista:[...shipping].sort(porEntrega) },
          ];
          const horizontal = w >= 1000;
          const BotonGrande = ({ onClick, children, bg, color="#191513", borde }) => (
            <button onClick={e=>{ e.stopPropagation(); onClick(); }} style={{ flex:1, display:"flex", alignItems:"center", justifyContent:"center", gap:10, minHeight:60, background:bg, color, border:borde||"none", borderRadius:C.rMd, fontSize:"var(--fs-card)", fontWeight:900, cursor:"pointer", padding:"0 12px" }}>{children}</button>
          );
          const entregaTxt = (j) => {
            if (!j.deliveryAt) return null;
            const d = new Date(j.deliveryAt), hoy = startOfDay(), dia = new Date(d).setHours(0,0,0,0);
            const hora = d.toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"});
            const tarde = j.status!=="shipped" && j.deliveryAt < Date.now() && ["pending","printing","paused","done","shipping"].includes(j.status);
            const txt = dia===hoy ? `Hoy ${hora}` : dia===hoy+DIA ? `Mañana ${hora}` : d.toLocaleDateString("es-ES",{weekday:"short",day:"numeric",month:"short"})+` ${hora}`;
            return { txt: tarde ? `Atrasado · ${txt}` : txt, tarde, hoy: dia===hoy };
          };
          const Tarjeta = (j, etapa) => {
            const qty = Number(j.quantity)||1, imp = j.status==="printing", pau = j.status==="paused";
            const pct = (imp||pau) ? avanceJob(j) : 0, ent = entregaTxt(j);
            const maq = j.jobType==="design" ? "Diseño" : printers.find(p=>p.id===j.printer)?.name;
            const tiempo = j.status==="pending" && j.duration>0 ? fmtTime(minutosTotales(j)) : null;
            return (
              <article key={j.id} onClick={()=>setKioskSel(j.id)} style={{ background:C.bg2, border:`1.5px solid ${ent?.tarde?"#5C1F14":imp?STATUS.printing.border:pau?STATUS.paused.border:C.bg4}`, borderLeft:`6px solid ${ent?.tarde?"#E53212":etapa.color}`, borderRadius:C.r, padding:"16px 16px 14px", marginBottom:12, cursor:"pointer" }}>
                <div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.t1, lineHeight:1.2, overflowWrap:"anywhere" }}>{j.fileName}{qty>1 && <span style={{ color:C.purple }}> ×{qty}</span>}</div>
                {j.clientName && <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-card)", fontWeight:700, color:C.t2, marginTop:6 }}><User size={17} aria-hidden="true" />{j.clientName}</div>}
                <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10 }}>
                  {[j.material, j.color, maq, tiempo].filter(Boolean).map((t,i)=><span key={i} style={{ fontSize:"var(--fs-base)", fontWeight:700, color:C.t2, background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rPill, padding:"3px 10px" }}>{t}</span>)}
                  {ent && <span style={{ display:"inline-flex", alignItems:"center", gap:6, fontSize:"var(--fs-base)", fontWeight:900, color:ent.tarde?"#191513":ent.hoy?"#191513":C.t1, background:ent.tarde?"#E53212":ent.hoy?C.yellow:C.bg4, borderRadius:C.rPill, padding:"3px 10px" }}><CalendarClock size={14} aria-hidden="true" />{ent.txt}</span>}
                  {sinRecoger(j) && <span style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.yellow, background:C.yellowBg, borderRadius:C.rPill, padding:"3px 10px" }}>Listo {haceDias(j.endedAt)} · sin recoger</span>}
                </div>
                {(imp||pau) && (<>
                  <div style={{ display:"flex", alignItems:"baseline", justifyContent:"space-between", marginTop:14 }}>
                    <span style={{ fontSize:42, fontWeight:900, color:imp&&j.vivo?.estado!=="pausada"?C.green:"#E53212", lineHeight:1, fontVariantNumeric:"tabular-nums" }}>{pau ? "Pausado" : j.vivo?.estado==="pausada" ? "En pausa" : `${pct}%`}</span>
                    <span style={{ display:"inline-flex", alignItems:"center", gap:6, fontSize:"var(--fs-card-l)", fontWeight:800, color:C.t1, fontVariantNumeric:"tabular-nums" }}><Clock size={18} aria-hidden="true" />{j.duration>0 ? fmtTime(j.remaining) : "sin tiempo"}</span>
                  </div>
                  <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Avance de ${j.fileName}`} style={{ height:12, background:C.bg4, borderRadius:C.rSm, marginTop:8, overflow:"hidden" }}>
                    <div style={{ height:"100%", width:`${pct}%`, background:imp?`linear-gradient(90deg,${C.greenD},${C.green})`:"#E53212", borderRadius:C.rSm, transition:"width 1s" }} />
                  </div>
                  {j.vivo && <div style={{ display:"flex", alignItems:"center", gap:6, fontSize:"var(--fs-base)", color:C.t3, marginTop:8 }}><span style={{ width:8, height:8, borderRadius:"50%", background:(ESTADO_M[j.vivo.estado]||ESTADO_M.libre).c }} />En vivo desde la impresora{j.vivo.capas ? ` · capa ${j.vivo.capa||0} de ${j.vivo.capas}` : ""}
                    {j.vivo.camara && (camTema || DEMO) && <button onClick={ev=>{ ev.stopPropagation(); abrirCamara(j.vivo.id); }} style={{ marginLeft:"auto", minHeight:44, padding:"0 14px", background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer", display:"flex", alignItems:"center", gap:6 }}><Video size={18} color={C.orange} aria-hidden="true" />Cámara</button>}</div>}
                </>)}
                <div style={{ display:"flex", flexWrap:"wrap", gap:10, marginTop:14 }}>
                  {j.status==="pending" && <BotonGrande onClick={()=>startJ(j)} bg={C.greenD}><Play size={22} aria-hidden="true" />{j.jobType==="design"?"Empezar diseño":"Iniciar impresión"}</BotonGrande>}
                  {imp && <div style={{ flex:"1 1 100%", display:"flex" }}><BotonGrande onClick={()=>completeJ(j.id)} bg={C.blueD}><CheckCircle2 size={22} aria-hidden="true" />Terminado</BotonGrande></div>}
                  {pau && <div style={{ flex:"1 1 100%", display:"flex" }}><BotonGrande onClick={()=>resumeJ(j.id)} bg={C.greenD}><Play size={22} aria-hidden="true" />Reanudar</BotonGrande></div>}
                  {imp && <button onClick={e=>{ e.stopPropagation(); pauseJ(j.id); }} style={{ flex:1, minHeight:52, display:"flex", alignItems:"center", justifyContent:"center", gap:8, background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rMd, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" }}><Pause size={20} aria-hidden="true" />Pausar</button>}
                  {(imp||pau) && j.jobType!=="design" && <button onClick={e=>{ e.stopPropagation(); abrirFalla(j); }} style={{ flex:1, minHeight:52, padding:"0 10px", background:C.redBg, color:"#FF8A6B", border:"1px solid #5C1F14", borderRadius:C.rMd, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" }}>Falló</button>}
                  {j.status==="done" && j.jobType==="design" && <BotonGrande onClick={()=>pasarAImpresion(j)} bg={C.orange}><Printer size={22} aria-hidden="true" />Pasar a impresión</BotonGrande>}
                  {j.status==="done" && j.jobType!=="design" && <BotonGrande onClick={()=>toShipJ(j.id)} bg={C.purpleBg} color={C.purple} borde="1px solid #4A3F36"><PackageOpen size={22} aria-hidden="true" />Para entregar</BotonGrande>}
                  {j.status==="shipping" && <BotonGrande onClick={()=>shippedJ(j.id,j)} bg={C.orange}><Truck size={22} aria-hidden="true" />Entregado{porCobrarDe(j)>0?` · cobrar ${fmtMoney(porCobrarDe(j))}`:""}</BotonGrande>}
                </div>
              </article>
            );
          };
          const Columna = (et) => (
            <section key={et.k} aria-label={et.titulo} style={horizontal ? { display:"flex", flexDirection:"column", minWidth:0, background:C.bg1, border:`1px solid ${C.bg4}`, borderRadius:C.r, maxHeight:"calc(100vh - 110px)" } : { marginBottom:22 }}>
              <div style={{ display:"flex", alignItems:"center", gap:10, padding:horizontal?"14px 16px":"4px 2px 12px", borderBottom:horizontal?`1px solid ${C.bg4}`:"none", flexShrink:0 }}>
                <et.icono size={22} color={et.color} aria-hidden="true" />
                <h2 style={{ margin:0, fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1 }}>{et.titulo}</h2>
                <span style={{ marginLeft:"auto", minWidth:34, textAlign:"center", fontSize:"var(--fs-card)", fontWeight:900, color:"#191513", background:et.color, borderRadius:C.rPill, padding:"2px 10px" }}>{et.lista.length}</span>
              </div>
              <div style={horizontal ? { padding:12, overflowY:"auto", flex:1 } : { display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(300px,1fr))", gap:12 }}>
                {et.lista.length ? et.lista.map(j=>horizontal ? Tarjeta(j, et) : <div key={j.id}>{Tarjeta(j, et)}</div>) : <div style={{ textAlign:"center", color:C.t4, fontSize:"var(--fs-bt)", padding:"28px 0" }}>Nada por aquí</div>}
              </div>
            </section>
          );
          return (
            <div style={{ padding:"16px", ...(horizontal ? { display:"grid", gridTemplateColumns:"repeat(4,minmax(0,1fr))", gap:14, alignItems:"start" } : {}) }}>
              {ETAPAS_K.map(Columna)}
            </div>
          );
        })()}

      </div>
    );
  };


  // Pedidos web que necesitan una mano: confirmar pago o pasar a la cola
  const webAtencion = pedidos.filter(p => (p.estado === "enviado" && !cotizadaWeb(p)) || p.estado === "pago confirmado").length;

  // Navegación: 4 principales + "Más" en el celu (máx. 5 abajo); en iPad/compu la barra lateral muestra todas
  const TABS = [
    { key:"dashboard",     Icon:Home,        label:"Inicio" },
    // Cola: solo lo que espera turno o quedó en pausa (lo que se está imprimiendo no cuenta: ya está en marcha)
    // El número es el mismo que la tarjeta "En cola" de Inicio (lo que espera turno; lo pausado cuenta en "Imprimiendo")
    { key:"queue",         Icon:ListOrdered, label:"Cola",      badge:enCola.length||null },
    { key:"web",           Icon:Globe,       label:isDesktop?"Pedidos web":"Web",       badge:webAtencion||null, urgente:true },
    { key:"shipping_view", Icon:Truck,       label:"Envíos",    badge:shipping.length||null },
    { key:"consultas",     Icon:NotebookPen, label:"Consultas", badge:consultas.filter(c=>c.estado==="pendiente").length||null, extra:true },
    { key:"clients",       Icon:Users,       label:"Clientes",  extra:true },
    { key:"stats",         Icon:BarChart3,   label:"Estadísticas",     extra:true },
    { key:"products",      Icon:Package,     label:"Productos", extra:true },
    { key:"printers",      Icon:Printer,     label:"Máquinas",  extra:true },
    { key:"plan",          Icon:CalendarDays, label:"Planificador", extra:true },
  ];
  const irA = (key) => { setView(key); setShowMas(false); if(key!=="clients")setSelectedClient(null); if(key!=="queue")setSortMode(false); };
  const Insignia = ({ n, urgente }) => !n ? null : (
    <span aria-hidden="true" style={{ position:"absolute", top:-6, right:-10, background:urgente?C.red:C.orange, color:urgente?"#fff":"#191513", fontSize:"var(--fs-aux)", fontWeight:900, borderRadius:C.rSm, padding:"0 6px", minWidth:18, height:18, lineHeight:"18px", textAlign:"center", boxShadow:`0 0 0 2px ${C.bg0}` }}>{n}</span>
  );

  // Solo se arma la pantalla que estás viendo (antes se armaban las 7 en cada actualización del reloj)
  const views = {
    web: () => <WebView privado={privado} pedidos={pedidos} cargando={pedidosCargando} error={pedidosError} recargar={recargarPedidos} jobs={jobs} printers={printers}
                  pasarACola={pasarACola} anotarDesdeWeb={anotarDesdeWeb} relacionarConTrabajo={relacionarConTrabajo} esCotizacionWeb={esCotizacionWeb}
                  cotizadas={cotizadasWeb} pasarPrecio={pasarPrecioWeb} aceptarCotizacion={aceptarCotizacion} cancelarConTrabajos={abrirCancelarWeb}
                  cambiarEstado={cambiarEstadoWeb} goToJob={goToJob} sesion={sesion} salir={salir} />,
    dashboard:     DashboardView,
    queue:         QueueView,
    shipping_view: ShippingView,
    clients:       ClientsView,
    stats:         StatsView,
    products:      ProductsView,
    printers:      PrintersView,
    plan:          PlanificadorView,
    consultas: () => <ConsultasView db={db} getToken={() => fbAuth.currentUser?.getIdToken()} consultas={consultas} isMobile={isMobile} privado={privado}
                  catalogo={products} colores={todosColores} materiales={MATERIALS} abrirPedido={abrirDesdeConsulta} toast={toast_} jobs={jobs} goToJob={goToJob} />,
  };

  const aImprimir = editJob?.jobType==="design" && form.jobType==="print";   // un diseño que está pasando a impresión
  const overlayStyle = { position:"fixed", inset:0, background:"rgba(0,0,0,.88)", zIndex:50, display:"flex", alignItems: isMobile?"flex-end":"center", justifyContent:"center" };
  const sheetStyle   = { background:C.bg2, width:"100%", maxWidth: isMobile?430:isDesktop?720:580, margin:"0 auto", borderRadius: isMobile?"24px 24px 0 0":C.r, padding:"24px 18px 32px", maxHeight:"94vh", overflowY:"auto", outline:"none", border:`1px solid ${C.bg4}`, ...(isMobile?{borderBottom:"none"}:{}) };
  const handleStyle  = { width:40, height:4, background:C.bg5, borderRadius:4, margin:"0 auto 20px" };

  // Formulario de trabajo en 3 bloques plegables (Datos del pedido · Producción · Pago). En el celu arranca abierto
  // solo el primero; cerrados muestran un resumen, y si falta el precio lo avisan.
  const [bloquesF, setBloquesF] = useState({ pedido:true, produccion:true, pago:true });
  useEffect(() => { if (showForm) setBloquesF({ pedido:!(editJob?.jobType==="design" && form.jobType==="print"), produccion:!isMobile || !!editJob, pago:!isMobile || !!editJob }); }, [showForm]);   // eslint-disable-line react-hooks/exhaustive-deps
  // Al abrir el formulario el foco entra a la hoja (sin abrir el teclado de pantalla): el primer Tab va a la primera casilla
  const hojaRef = useRef(null);
  useEffect(() => instalarTab(), []);   // Tab de casilla en casilla en los formularios (ver tab.js)
  useEffect(() => {
    if (!showForm) return;
    const t = setTimeout(() => { const h = hojaRef.current; if (h && !h.contains(document.activeElement)) h.focus({ preventScroll:true }); }, 0);
    return () => clearTimeout(t);
  }, [showForm, multiMode]);
  const resumenPedido = [form.clientName || "Sin cliente", Number(form.quantity) > 1 ? `${form.quantity} uds.` : null,
    form.deliveryAt ? `entrega ${new Date(form.deliveryAt).toLocaleDateString("es-ES",{ day:"2-digit", month:"short" })}` : null].filter(Boolean).join(" · ");
  const resumenProduccion = (form.jobType === "design"
    ? [form.duration ? fmtTime(Number(form.duration)) : null]
    : [printers.find(p => p.id === form.printer)?.name, [form.material, form.color].filter(Boolean).join(" ") || null,
       Number(form.duration) > 0 ? fmtTime(Number(form.duration)) : null, Number(form.weight) > 0 ? `${form.weight} g` : null,
       Number(form.partes) > 1 ? `${form.partes} partes` : null]).filter(Boolean).join(" · ") || "Sin completar";
  const resumenPago = Number(form.price) > 0
    ? `Total ${fmtMoney(Number(form.price))}${Number(form.deposit) > 0 ? ` · saldo ${fmtMoney(Math.max(0, Number(form.price) - Number(form.deposit)))}` : " · sin adelanto"}`
    : null;
  const BloqueForm = (id, titulo, resumen, contenido) => {
    const abierto = bloquesF[id], falta = id === "pago" && !resumen;
    return (
      <div style={{ border:`1px solid ${abierto ? C.bg5 : falta ? `${C.orange}66` : C.bg4}`, borderRadius:C.rMd, marginBottom:12, background: abierto ? "transparent" : C.bg3 }}>
        <button type="button" onClick={()=>setBloquesF(b=>({ ...b, [id]:!b[id] }))} aria-expanded={abierto} data-tab={abierto ? undefined : "abrir"}
          style={{ width:"100%", display:"flex", alignItems:"center", gap:10, padding:"14px 14px", minHeight:52, background:"transparent", border:"none", cursor:"pointer", color:C.t1, textAlign:"left" }}>
          <div style={{ flex:1, minWidth:0 }}>
            <div style={{ fontSize:"var(--fs-sec)", fontWeight:900, textTransform:"uppercase", letterSpacing:.8, color: abierto ? C.orange : C.t1 }}>{titulo}</div>
            {!abierto && <div style={{ fontSize:"var(--fs-sec)", color: falta ? C.orange : C.t3, marginTop:2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{resumen || "Sin precio todavía"}</div>}
          </div>
          <ChevronDown size={20} color={C.t3} aria-hidden="true" style={{ transform: abierto ? "rotate(180deg)" : "none", transition:"transform .2s", flexShrink:0 }} />
        </button>
        {abierto && <div style={{ padding:"4px 14px 2px" }}>{contenido}</div>}
      </div>
    );
  };

  if (sesion === undefined) return <LoginView revisando />;
  if (!sesion) return <LoginView />;
  if (admin === null) return <LoginView sesion={sesion} revisando />;
  if (!admin) return <LoginView sesion={sesion} sinPermiso />;
  if (fbUser === undefined) return <LoginView sesion={sesion} revisando />;
  if (!fbUser) return <LoginView sesion={sesion} reconectar={entrarConGoogle} error={fbError} />;

  // ── Uso real de cada máquina (Estadísticas › Máquinas) ──
  // Horario del taller: lun–vie 9:00–12:15 y 15:00–19:00, sáb 8:30–13:00
  const HORARIO = { 1:[[9,12.25],[15,19]], 2:[[9,12.25],[15,19]], 3:[[9,12.25],[15,19]], 4:[[9,12.25],[15,19]], 5:[[9,12.25],[15,19]], 6:[[8.5,13]] };
  const tramosLaborales = (desde, hasta) => {
    const out = []; const d = new Date(desde); d.setHours(0,0,0,0);
    for (; d.getTime() < hasta; d.setDate(d.getDate()+1)) (HORARIO[d.getDay()]||[]).forEach(([a,b]) => {
      const i = d.getTime()+a*3600000, f = d.getTime()+b*3600000; if (f > desde && i < hasta) out.push([Math.max(i,desde), Math.min(f,hasta)]);
    });
    return out;
  };
  const solape = (a1,a2,b1,b2) => Math.max(0, Math.min(a2,b2) - Math.max(a1,b1));
  const UsoMaquinas = () => {
    if (impresiones === null) return <div style={{ color:C.t3, fontSize:"var(--fs-base)", padding:"20px 0" }}>Cargando…</div>;
    const ahoraU = Date.now(), desde = ahoraU - usoDias*DIA, lab = tramosLaborales(desde, ahoraU), horasLab = lab.reduce((t,[a,b])=>t+(b-a),0);
    const primera = impresiones.reduce((m,i)=>Math.min(m, Number(i.inicio)||ahoraU), ahoraU);
    const fdm = printers.filter(p => p.type !== "Resina");
    // Lo que se está imprimiendo ahora también cuenta
    const enCurso = maquinas.filter(m => OCUPADA_M.includes(m.estado) && puenteVivo).map(m => ({ printer: pidDeMaq(m), inicio: Number(m.inicio) || (m.tiempoSeg ? ahoraU - m.tiempoSeg*1000 : null), fin: ahoraU, estado:"imprimiendo" })).filter(x=>x.inicio);
    const filas = fdm.map(p => {
      const lista = impresiones.filter(i => i.printer === p.id).concat(enCurso.filter(i => i.printer === p.id));
      let ms = 0, msLab = 0;
      lista.forEach(i => { const a = Number(i.inicio), b = Number(i.fin); if (!a || !b) return; ms += solape(a,b,desde,ahoraU); lab.forEach(([x,y]) => { msLab += solape(a,b,x,y); }); });
      const enRango = lista.filter(i => Number(i.fin) >= desde);
      return { p, horas: ms/3600000, pct: ms/(ahoraU-desde)*100, pctLab: horasLab ? msLab/horasLab*100 : 0, n: enRango.filter(i=>i.estado==="terminada").length, canc: enRango.filter(i=>i.estado==="cancelada").length, paradaLab: Math.max(0, horasLab - msLab)/3600000 };
    });
    const prom = filas.length ? filas.reduce((t,f)=>t+f.pct,0)/filas.length : 0;
    return (
      <div>
        <div style={{ display:"flex", gap:6, marginBottom:16, background:C.bg3, borderRadius:C.r, padding:6 }}>
          {[[7,"7 días"],[30,"30 días"]].map(([k,l]) => (
            <button key={k} onClick={()=>setUsoDias(k)} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:usoDias===k?C.orange:"transparent", color:usoDias===k?"#191513":C.t3 }}>{l}</button>
          ))}
        </div>
        {!impresiones.length && !enCurso.length ? (
          <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"18px 16px", color:C.t2, fontSize:"var(--fs-base)", lineHeight:1.6 }}>Todavía no hay impresiones registradas. El puente anota cada impresión que termina o se cancela; en unos días vas a ver acá cuánto trabaja cada máquina.</div>
        ) : (<>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:12 }}>{primera > desde ? `Datos desde el ${new Date(primera).toLocaleDateString("es-ES",{day:"numeric",month:"long"})} (cuando se instaló el puente).` : `Últimos ${usoDias} días.`} Promedio de las máquinas: <b style={{ color:C.t1 }}>{Math.round(prom)}% del día imprimiendo</b>.</div>
          <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
            {filas.map(f => (
              <div key={f.p.id} style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"14px 16px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"baseline", gap:8, flexWrap:"wrap" }}>
                  <div style={{ fontSize:"var(--fs-bt)", fontWeight:900, color:C.t1 }}>{f.p.name}</div>
                  <div style={{ fontSize:"var(--fs-sec-t)", fontWeight:900, color:C.orange, fontVariantNumeric:"tabular-nums" }}>{Math.round(f.pct)}%</div>
                </div>
                <div role="progressbar" aria-valuenow={Math.round(f.pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`Uso de ${f.p.name}`} style={{ height:10, background:C.bg4, borderRadius:C.rXs, margin:"8px 0", overflow:"hidden" }}>
                  <div style={{ height:"100%", width:`${Math.min(100,f.pct)}%`, background:`linear-gradient(90deg,${C.orangeD},${C.orange})` }} />
                </div>
                <div style={{ display:"flex", gap:14, flexWrap:"wrap", fontSize:"var(--fs-sec)", color:C.t2 }}>
                  <span><b style={{ color:C.t1 }}>{Math.round(f.horas)} h</b> imprimiendo</span>
                  <span>En horario del taller: <b style={{ color:C.t1 }}>{Math.round(f.pctLab)}%</b> · parada {Math.round(f.paradaLab)} h</span>
                  <span>{f.n} impresiones{f.canc ? <span style={{ color:"#FF8A6B" }}> · {f.canc} canceladas</span> : null}</span>
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:12, lineHeight:1.6 }}>% del día = horas imprimiendo sobre las 24 h (cuenta las noches). Si todas pasan del 80%, hace falta otra máquina; si andan por debajo del 50%, conviene armar mejor la cola.</div>
        </>)}
      </div>
    );
  };

  // ── Mapa de clientes por zona (Estadísticas › Zonas) ──
  // Cada cliente cuenta en la zona de su pedido más reciente que la tenga (anotada o sacada del pedido web).
  const datosZonas = () => {
    const m = {}; let sinZona = 0;
    clients.forEach(c => {
      const zTxt = c.zona; if (!zTxt) { sinZona++; return; }
      const z = zonaPorNombre(zTxt)?.n || zonaDeTexto(zTxt) || zTxt.trim();
      const r = m[z] = m[z] || { zona: z, info: zonaPorNombre(z), clientes: 0, pedidos: 0, bs: 0 };
      r.clientes++; r.pedidos += pedidosDe(c.jobs).length; r.bs += c.totalRevenue;
    });
    return { lista: Object.values(m).sort((a,b) => b.clientes - a.clientes || b.bs - a.bs), sinZona };
  };
  const ZonasClientes = () => {
    const { lista, sinZona } = datosZonas(), total = lista.reduce((t,z)=>t+z.clientes,0), max = Math.max(1, ...lista.map(z=>z.clientes));
    const enSC = lista.filter(z => z.info?.sc).reduce((t,z)=>t+z.clientes,0), fuera = lista.filter(z => z.info && !z.info.sc && !z.info.cerca).reduce((t,z)=>t+z.clientes,0);
    return (
      <div>
        <div style={{ display:"flex", gap:6, marginBottom:12, background:C.bg3, borderRadius:C.r, padding:6 }}>
          {[["sc","Santa Cruz"],["bo","Bolivia"]].map(([k,l]) => (
            <button key={k} onClick={()=>setZonaVista(k)} style={{ flex:1, padding:"10px 0", borderRadius:C.rMd, border:"none", cursor:"pointer", fontSize:"var(--fs-sec)", fontWeight:800, background:zonaVista===k?C.orange:"transparent", color:zonaVista===k?"#191513":C.t3 }}>{l}</button>
          ))}
        </div>
        <div id="mapa-zonas" role="img" aria-label="Mapa de clientes por zona" style={{ height:380, borderRadius:C.r, overflow:"hidden", border:`1px solid ${C.bg4}`, background:C.bg2, marginBottom:14 }} />
        {total === 0 ? (
          <div style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"18px 16px", color:C.t2, fontSize:"var(--fs-base)", lineHeight:1.6 }}>Todavía no hay pedidos con zona. Desde ahora, al cargar un pedido completá "Zona o ciudad" (se completa sola para clientes que ya la tienen) y acá vas a ver de dónde te compran más. Los pedidos web con envío o delivery se ubican solos.</div>
        ) : (<>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:10 }}>{total} cliente{total!==1?"s":""} con zona · {enSC} en la ciudad · {fuera} en otros departamentos{sinZona?` · ${sinZona} sin zona todavía`:""}</div>
          <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
            {lista.map(z => (
              <div key={z.zona} style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.rMd, padding:"10px 14px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", gap:8, alignItems:"baseline", flexWrap:"wrap" }}>
                  <span style={{ fontSize:"var(--fs-base)", fontWeight:800, color:C.t1 }}>{z.zona}{!z.info && <span style={{ fontSize:"var(--fs-aux)", color:C.t4, fontWeight:600 }}> · sin ubicar en el mapa</span>}</span>
                  <span style={{ fontSize:"var(--fs-sec)", color:C.t2 }}><b style={{ color:C.orange }}>{z.clientes}</b> cliente{z.clientes!==1?"s":""} · {z.pedidos} pedidos · {fmtMoney(z.bs)}</span>
                </div>
                <div style={{ height:6, background:C.bg4, borderRadius:C.rXs, marginTop:6, overflow:"hidden" }}><div style={{ height:"100%", width:`${z.clientes/max*100}%`, background:C.orange }} /></div>
              </div>
            ))}
          </div>
          <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:12, lineHeight:1.6 }}>Sirve para segmentar la pauta de Meta Ads por zona y para ver si vale la pena delivery propio o envíos a otros departamentos.</div>
        </>)}
      </div>
    );
  };

  // Cuánto tardó en abrir la última vez en este dispositivo (para saber si el iPad anda lento)
  const SelectorDensidad = (corto) => (
    <div style={{ padding:"6px 4px 2px" }}>
      <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, marginBottom:6, textAlign: corto ? "center" : "left" }}>{corto ? "Tamaño de letra" : "Tamaño en este aparato"}</div>
      <div role="radiogroup" aria-label="Tamaño de letra y espacios" style={{ display:"flex", gap:2, background:C.bg3, borderRadius:C.rPill, padding:3 }}>
        {[["compacta","Compacta","A−"],["normal","Normal","A"],["comoda","Cómoda","A+"]].map(([k,l,c]) => (
          <button key={k} role="radio" aria-checked={densidad===k} aria-label={l} title={l} onClick={()=>setDensidad(k)} style={{ flex:1, minHeight:34, padding:"0 6px", borderRadius:C.rPill, border:"none", cursor:"pointer", fontSize:"var(--fs-aux)", fontWeight:800, background:densidad===k?C.orange:"transparent", color:densidad===k?"#191513":C.t2 }}>{corto ? c : l}</button>
        ))}
      </div>
      <div style={{ fontSize:"var(--fs-aux)", color:C.t4, textAlign:"center", marginTop:6 }}>Versión {(process.env.REACT_APP_VERSION || "dev").slice(0,7)}</div>
    </div>
  );
  const TextoArranque = () => {
    let a = null; try { a = JSON.parse(localStorage.getItem("w3d-arranque") || "null"); } catch (e) {}
    if (!a || !a.vivo) return null;
    const s = (ms) => (ms/1000).toLocaleString("es-ES",{maximumFractionDigits:1})+" s";
    return <div style={{ fontSize:"var(--fs-aux)", color:C.t4, textAlign:"center", padding:"4px 6px 2px" }}>Abrió en {s(a.ui)} · en vivo en {s(a.vivo)}</div>;
  };
  const CartelPedido = () => !avisoNuevo ? null : (
    <div style={{ position:"fixed", top:"calc(env(safe-area-inset-top) + 12px)", left:12, right:12, zIndex:90, display:"flex", justifyContent:"center", pointerEvents:"none" }}>
      <div style={{ pointerEvents:"auto", width:"100%", maxWidth:560, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", borderRadius:C.r, padding:"16px 18px", boxShadow:"0 12px 40px rgba(0,0,0,.55)", display:"flex", alignItems:"center", gap:14, animation:"w3dEntra .35s ease-out" }}>
        <div style={{ fontSize:34 }}><Icono e="🛎" size={36} /></div>
        <div style={{ flex:1, minWidth:0 }}>
          <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, opacity:.9, textTransform:"uppercase", letterSpacing:.8 }}>
            {avisoNuevo.estado==="pago confirmado" ? "Pedido pagado" : avisoNuevo.tipo==="cotizacion" ? "Nueva cotización" : "Pedido nuevo en la web"}
          </div>
          <div style={{ fontSize:"var(--fs-card)", fontWeight:900, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
            {numPedido(avisoNuevo)} · {avisoNuevo.cliente_nombre || "Sin nombre"}{Number(avisoNuevo.total)>0 ? ` · Bs. ${Number(avisoNuevo.total).toFixed(2)}` : ""}
          </div>
          {avisoNuevo.otros>0 && <div style={{ fontSize:"var(--fs-aux)", fontWeight:700, opacity:.9 }}>y {avisoNuevo.otros} más</div>}
        </div>
        <button onClick={()=>{ setAvisoNuevo(null); setKioskMode(false); setView("web"); }} style={{ background:"#191513", color:C.orange, border:"none", borderRadius:C.rSm, padding:"10px 14px", fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer", whiteSpace:"nowrap" }}>Ver</button>
        <button onClick={()=>setAvisoNuevo(null)} aria-label="Cerrar" style={{ background:"transparent", color:"#191513", border:"none", fontSize:"var(--fs-sec-t)", cursor:"pointer", padding:"0 4px" }}>×</button>
      </div>
      <style>{`@keyframes w3dEntra{from{transform:translateY(-30px);opacity:0}to{transform:none;opacity:1}}`}</style>
    </div>
  );

  // ── Cobrar al entregar (o una deuda después) ──
  const ModalCobro = () => {
    if (!cobro) return null;
    const { job, modo } = cobro, monto = saldoDe(job);
    const btn = { flex:1, display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:6, minHeight:76, borderRadius:C.rSm, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" };
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) setCobro(null); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="cobro-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:400, border:`1px solid ${C.bg4}` }}>
          <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>{modo==="entrega"?"Entregar":"Cobrar saldo"}</div>
          <div id="cobro-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{job.fileName}</div>
          {job.clientName && <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2 }}>{vNom(job.clientName)}</div>}
          <div style={{ background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"14px", margin:"16px 0", textAlign:"center" }}>
            <div style={{ fontSize:"var(--fs-base)", color:C.t2, fontWeight:700 }}>{modo==="entrega"?"¿Cobraste lo que faltaba?":"¿Cómo te pagó?"}</div>
            <div style={{ fontSize:32, fontWeight:900, color:C.yellow, letterSpacing:-.5 }}>{fmtMoney(monto)}</div>
            {Number(job.deposit)>0 && <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Total {fmtMoney(job.price)} · adelanto {fmtMoney(job.deposit)}</div>}
          </div>
          <div style={{ display:"flex", gap:10, marginBottom:10 }}>
            <button onClick={()=>resolverCobro("efectivo")} style={{ ...btn, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none" }}><Banknote size={24} aria-hidden="true" />Efectivo</button>
            <button onClick={()=>resolverCobro("qr")} style={{ ...btn, background:"#FFF0DE", color:"#191513", border:"none" }}><QrCode size={24} aria-hidden="true" />QR / transferencia</button>
          </div>
          {modo==="entrega" && <button onClick={()=>resolverCobro(null)} style={{ width:"100%", minHeight:48, background:C.bg3, color:C.t1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer", marginBottom:6 }}>Todavía no pagó · queda debiendo</button>}
          <button onClick={()=>setCobro(null)} style={{ width:"100%", minHeight:44, background:"transparent", color:C.t3, border:"none", fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Cancelar</button>
        </div>
      </div>
    );
  };

  // ── Cancelar un pedido: ¿qué pasó con el adelanto? ──
  const ModalCancelar = () => {
    if (!cancelar) return null;
    const { ids, elegidos, uno } = cancelar, lista = jobs.filter(j => ids.includes(j.id)), sel = lista.filter(j => elegidos.includes(j.id));
    if (!lista.length) return null;
    const vale = valeDeCancelar(elegidos), plata = Math.max(0, sel.reduce((t,j) => t + adelantoDe(j), 0) - vale), webs = webDeCancelar(elegidos);
    const btn = { flex:1, minHeight:60, padding:"8px 10px", borderRadius:C.rSm, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer" };
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) setCancelar(null); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="cancelar-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:420, maxHeight:"92vh", overflowY:"auto", border:`1px solid ${C.bg4}` }}>
          <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>Cancelar pedido</div>
          <div id="cancelar-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{vNom(lista[0].clientName) || lista[0].fileName}</div>
          <ul style={{ margin:"8px 0 0", paddingLeft:18, color:C.t2, fontSize:"var(--fs-sec)", lineHeight:1.6 }}>{sel.map(j => <li key={j.id}>{j.fileName}</li>)}</ul>
          {uno && ids.length > 1 && (
            <div style={{ display:"flex", gap:6, marginTop:12 }}>
              {[[ids,`Todo el pedido (${ids.length})`],[[uno],"Solo este producto"]].map(([v,l]) => { const on = v.length === elegidos.length; return (
                <button key={l} aria-pressed={on} onClick={()=>setCancelar({ ...cancelar, elegidos:v })} style={{ flex:1, minHeight:44, borderRadius:C.rSm, border:`1.5px solid ${on?C.orange:C.bg5}`, background:on?C.orangeBg:C.bg3, color:on?C.orange:C.t2, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer" }}>{l}</button>); })}
            </div>
          )}
          {sel.some(j => j.status === "printing") && <div style={{ marginTop:12, background:C.yellowBg, border:"1px solid #4A3F36", borderRadius:C.rSm, padding:"10px 12px", color:C.yellow, fontSize:"var(--fs-sec)", fontWeight:700 }}>Se está imprimiendo: pará la impresora vos, esto solo cambia el pedido.</div>}
          {webs.length > 0 && <div style={{ marginTop:12, color:C.t3, fontSize:"var(--fs-sec)" }}>También se cancela el pedido web {webs.map(numPedido).join(", ")}.{vale > 0 ? ` El vale (${fmtMoney(vale)}) recupera su saldo solo.` : ""}</div>}
          {plata > 0 ? (<>
            <div style={{ background:C.bg1, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, padding:"14px", margin:"16px 0", textAlign:"center" }}>
              <div style={{ fontSize:"var(--fs-base)", color:C.t2, fontWeight:700 }}>Te había pagado</div>
              <div style={{ fontSize:32, fontWeight:900, color:C.yellow, letterSpacing:-.5 }}>{fmtMoney(plata)}</div>
              <div style={{ fontSize:"var(--fs-sec)", color:C.t3 }}>¿Qué hiciste con esa plata?</div>
            </div>
            <div style={{ display:"flex", gap:10 }}>
              <button onClick={()=>resolverCancelar(true)} style={{ ...btn, background:"#FFF0DE", color:"#191513", border:"none" }}>Se la devolví</button>
              <button onClick={()=>resolverCancelar(false)} style={{ ...btn, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none" }}>Me la quedé</button>
            </div>
          </>) : <button onClick={()=>resolverCancelar(true)} style={{ ...btn, width:"100%", marginTop:18, background:C.redBg, color:"#FF8A6B", border:"1px solid #5C1F14" }}>Sí, cancelar</button>}
          <button onClick={()=>setCancelar(null)} style={{ width:"100%", minHeight:46, marginTop:8, background:"transparent", color:C.t2, border:"none", fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Volver</button>
        </div>
      </div>
    );
  };

  // ── Anotar una falla ──
  const ModalFalla = () => {
    if (!falla) return null;
    const { job } = falla, kg = matCosts[job.material]||0;
    const costo = (Number(falla.gramos)||0)/1000*kg + falla.minutos/60*porHoraMaq;
    return (
      <div onClick={e=>{ if(e.target===e.currentTarget) setFalla(null); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
        <div role="dialog" aria-modal="true" aria-labelledby="falla-titulo" style={{ background:C.bg2, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:440, border:`1px solid ${C.bg4}`, maxHeight:"92vh", overflowY:"auto" }}>
          <div style={{ fontSize:"var(--fs-aux)", color:"#FF8A6B", fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:4 }}>Anotar falla</div>
          <div id="falla-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1 }}>{job.fileName}</div>
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:2 }}>{printers.find(x=>x.id===job.printer)?.name||""}</div>
          <div style={{ fontSize:"var(--fs-base)", color:C.t2, fontWeight:800, margin:"16px 0 8px" }}>¿Qué pasó?</div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
            {MOTIVOS_FALLA.map(m=>(
              <button key={m} onClick={()=>setFalla(f=>({...f, motivo:m}))} aria-pressed={falla.motivo===m} style={{ minHeight:52, padding:"8px 10px", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer", background:falla.motivo===m?C.orange:C.bg3, color:falla.motivo===m?"#191513":C.t1, border:`1px solid ${falla.motivo===m?C.orange:C.bg5}` }}>{m}</button>
            ))}
          </div>
          <div style={{ fontSize:"var(--fs-base)", color:C.t2, fontWeight:800, margin:"16px 0 8px" }}>Filamento perdido (gramos){falla.real && <span style={{ color:C.orange, fontWeight:700 }}> · según la impresora</span>}</div>
          <input type="number" inputMode="numeric" value={falla.gramos} onChange={e=>setFalla(f=>({...f, gramos:e.target.value}))} style={{ ...inputSt, fontSize:"var(--fs-card)" }} />
          <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginTop:6 }}>Calculado según lo que llevaba impreso ({fmtTime(falla.minutos)}). Pérdida: <b style={{ color:"#FF8A6B" }}>{fmtMoney(costo)}</b></div>
          <button onClick={registrarFalla} disabled={!falla.motivo} style={{ width:"100%", marginTop:18, minHeight:54, background:falla.motivo?`linear-gradient(135deg,${C.orange},${C.orangeD})`:C.bg4, color:falla.motivo?"#191513":C.t3, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-bt)", fontWeight:900, cursor:falla.motivo?"pointer":"not-allowed" }}>Anotar y volver a la cola</button>
          <button onClick={()=>setFalla(null)} style={{ width:"100%", minHeight:44, background:"transparent", color:C.t3, border:"none", fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:4 }}>Cancelar</button>
        </div>
      </div>
    );
  };

  // ── Buscador rápido: clientes, trabajos y pedidos web ──
  const BuscadorRapido = () => {
    if (!showBuscar) return null;
    const q = normNombre(buscarQ), qt = buscarQ.replace(/\D/g,"");
    const hay = q.length >= 2 || qt.length >= 3;
    const telOk = (t) => qt.length >= 3 && (t||"").replace(/\D/g,"").includes(qt);
    const clientesR = !hay ? [] : clients.filter(c=>normNombre(c.name).includes(q)||telOk(c.phone)).slice(0,6);
    const activo = (j) => ["printing","paused","pending","done","shipping"].includes(j.status) || j.debe ? 0 : 1;
    const trabajosR = !hay ? [] : jobs.filter(j=>normNombre(j.fileName).includes(q)||normNombre(j.clientName).includes(q)||normNombre(j.notes).includes(q)||telOk(j.clientPhone)||(qt&&j.webPedido&&String(j.webPedido)===qt.replace(/^0+/,"")))
      .sort((a,b)=>activo(a)-activo(b)||(b.createdAt||0)-(a.createdAt||0));
    const webR = !hay ? [] : pedidos.filter(p=>normNombre(p.cliente_nombre).includes(q)||telOk(p.cliente_telefono)||(qt&&String(p.id)===qt.replace(/^0+/,""))).slice(0,5);
    const fila = { display:"flex", alignItems:"center", gap:12, width:"100%", padding:"10px 14px", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.rSm, marginBottom:6, cursor:"pointer", textAlign:"left", color:"inherit", fontFamily:"inherit" };
    return (
      <div role="dialog" aria-modal="true" aria-label="Buscar" style={{ position:"fixed", inset:0, background:C.bg1, zIndex:65, overflowY:"auto" }}>
        <div style={{ position:"sticky", top:0, background:C.bg0, borderBottom:`1px solid ${C.bg4}`, padding:"calc(env(safe-area-inset-top) + 12px) 14px 12px", zIndex:2 }}>
          <div style={{ display:"flex", gap:10, alignItems:"center", maxWidth:900, margin:"0 auto" }}>
            <div style={{ position:"relative", flex:1 }}>
              <Search size={20} color={C.t3} aria-hidden="true" style={{ position:"absolute", left:14, top:"50%", transform:"translateY(-50%)" }} />
              <input autoFocus value={buscarQ} onChange={e=>setBuscarQ(e.target.value)} placeholder="Cliente, teléfono, producto o n.º de pedido" aria-label="Buscar"
                style={{ ...inputSt, paddingLeft:44, fontSize:"var(--fs-bt)", background:C.bg3, borderColor:C.orange }} />
            </div>
            <button onClick={()=>setShowBuscar(false)} aria-label="Cerrar búsqueda" style={{ width:46, height:46, display:"flex", alignItems:"center", justifyContent:"center", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, color:C.t1, cursor:"pointer", flexShrink:0 }}><X size={22} aria-hidden="true" /></button>
          </div>
        </div>
        <div style={{ maxWidth:900, margin:"0 auto", padding:"16px 14px 60px" }}>
          {!hay && <div style={{ textAlign:"center", color:C.t3, fontSize:"var(--fs-base)", padding:"40px 10px", lineHeight:1.6 }}>Escribí al menos 2 letras o 3 números.<br/>Busca en clientes, teléfonos, productos, notas y pedidos de la web.</div>}
          {hay && !clientesR.length && !trabajosR.length && !webR.length && <Empty icon="🔍" title="Sin resultados" sub={`Nada coincide con "${buscarQ}"`} />}
          {clientesR.length>0 && <>{SectionLabel({color:C.t3, children:<>Clientes</>})}
            {clientesR.map(c=>{ const deb=c.jobs.reduce((t,j)=>t+porCobrarDe(j),0); return (
              <button key={c.key} onClick={()=>{ setSelectedClient(c.key); setShowBuscar(false); setView("clients"); }} style={fila}>
                <div style={{ width:40, height:40, borderRadius:"50%", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-base)", fontWeight:900, color:"#191513", flexShrink:0 }}>{initials(c.name)}</div>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:C.t1 }}>{vNom(c.name)}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{c.phone||"Sin teléfono"} · {c.totalJobs} pedido{c.totalJobs!==1?"s":""}{c.active?` · ${c.active} en proceso`:""}</div>
                </div>
                {deb>0 && <span style={{ fontSize:"var(--fs-aux)", color:C.yellow, fontWeight:800, flexShrink:0 }}>Por cobrar {fmtMoney(deb)}</span>}
                <ChevronRight size={18} color={C.t3} aria-hidden="true" />
              </button>); })}
          </>}
          {webR.length>0 && <>{SectionLabel({color:C.t3, children:<>Pedidos de la web</>})}
            {webR.map(p=>(
              <button key={p.id} onClick={()=>{ setShowBuscar(false); setView("web"); }} style={fila}>
                <Globe size={20} color={C.orange} aria-hidden="true" />
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:C.t1 }}>{numPedido(p)} · {p.cliente_nombre||"Sin nombre"}</div>
                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{p.estado}{Number(p.total)>0?` · ${fmtMoney(p.total)}`:""}</div>
                </div>
                <ChevronRight size={18} color={C.t3} aria-hidden="true" />
              </button>))}
          </>}
          {trabajosR.length>0 && <>{SectionLabel({color:C.t3, children:<>Trabajos ({trabajosR.length})</>})}
            <div className="cards-grid">{trabajosR.slice(0, lim("buscar:"+q)).map(j=><Fragment key={j.id}>{JobCard({job:j})}</Fragment>)}</div>
            {VerMas("buscar:"+q, trabajosR.length)}
          </>}
        </div>
      </div>
    );
  };

  return (
    kioskMode ? <Fragment key={"k"+vueltaPriv}>{KioskView()}{DetalleKiosco()}{CartelPedido()}{ModalCobro()}{ModalCancelar()}{ModalFalla()}{ModalAsignarM()}{ModalProgramar()}{ModalPlaca()}{ModalCuantas()}{VisorCamara()}</Fragment> :
    <div key={"v"+vueltaPriv} style={{ fontFamily:FUENTE_TEXTO, background:C.bg1, minHeight:"100vh", color:C.t1, display:"flex", flexDirection:"column" }}>
      {/* ── HEADER ── */}
      <div ref={cabRef} style={{ background:C.bg0, padding:"14px 18px 12px", position:"sticky", top:0, zIndex:10, borderBottom:`1px solid ${C.bg4}` }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", maxWidth: isDesktop?"100%":isTablet?"100%":430, margin:"0 auto", padding: isDesktop?"0 12px":isTablet?"0 8px":"0" }}>
          <div style={{ display:"flex", alignItems:"center", gap:isMobile?8:12, flex:1, minWidth:0 }}>
            <div style={{ width:40, height:40, borderRadius:12, overflow:"hidden", border:`1px solid ${C.orange}44`, flexShrink:0 }}>
              <img src={ISOTIPO} alt="W3D" style={{ width:"100%", height:"100%", objectFit:"contain" }} />
            </div>
            {!isMobile && <div style={{ minWidth:0 }}>
              <div className="w3d-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, letterSpacing:1.5, display:"flex", alignItems:"center", gap:8 }}>
                <span>WORLD<span style={{ color:C.orange }}>3D</span></span>
                {needs_attention>0 && <div style={{ width:8, height:8, borderRadius:"50%", background:C.green, boxShadow:`0 0 8px ${C.green}` }} />}
              </div>
              <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:1, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{jobs.length} trabajos{isMobile?"":` · ${clients.length} clientes`} · {done.length} listo{done.length===1?"":"s"} · {shipping.length} para entregar</div>
            </div>}
          </div>
          <div style={{ display:"flex", gap:isMobile?6:8, flexShrink:0, marginLeft:8 }}>
            <button onClick={cambiarPrivado} aria-pressed={privado} aria-label={privado ? "Desactivar modo privado" : "Modo privado: tapar plata y datos de clientes"} title={privado ? "Modo privado activo" : "Modo privado"}
              style={{ width:44, height:44, borderRadius:C.rSm, border:`1px solid ${privado?C.orange:C.bg5}`, background:privado?C.orangeBg:C.bg3, color:privado?C.orange:C.t2, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
              {privado ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
            </button>
            <IndicadorGrabando visible={view!=="consultas"} onClick={()=>irA("consultas")} />
            {BotonVoz()}
            {CampanaAvisos()}
            <button onClick={()=>{ setBuscarQ(""); setShowBuscar(true); }} aria-label="Buscar" title="Buscar ( / )" style={{ width:42, height:38, display:"flex", alignItems:"center", justifyContent:"center", background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, color:C.t1, cursor:"pointer" }}><Search size={20} aria-hidden="true" /></button>
            <div style={{ display:"flex", borderRadius:C.rSm, overflow:"hidden", boxShadow:`0 3px 16px rgba(241,132,27,.4)` }}>
              <button onClick={()=>abrirNuevoTrabajo()} aria-label={leerBorr(BORR.trabajo)?"Nuevo trabajo (tenés un borrador)":"Nuevo trabajo"} style={{ position:"relative", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", padding:"0 16px", height:38, fontSize:"var(--fs-sec-t)", fontWeight:900, cursor:"pointer", lineHeight:1 }}>+{!showForm && leerBorr(BORR.trabajo) && <span aria-hidden="true" style={{ position:"absolute", top:5, right:5, width:9, height:9, borderRadius:"50%", background:"#191513", boxShadow:"0 0 0 2px #FFF7F3" }} />}</button>
              {!isMobile && <div style={{ width:1, background:"rgba(0,0,0,.3)" }} />}
              {!isMobile && <button onClick={openMultiForm} title="Pedido con múltiples productos" style={{ position:"relative", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", padding:"0 14px", height:38, fontSize:"var(--fs-bt)", fontWeight:800, cursor:"pointer", lineHeight:1 }}>⊞{!showForm && leerBorr(BORR.pedido) && <span aria-hidden="true" style={{ position:"absolute", top:5, right:5, width:9, height:9, borderRadius:"50%", background:"#191513", boxShadow:"0 0 0 2px #FFF7F3" }} />}</button>}
            </div>
          </div>
        </div>
      </div>

      {PanelAvisos()}
      {PanelVoz()}
      {enLinea && !alDia && !DEMO && !loading && Date.now()-sinDiaDesde > 20000 && AvisoDesactualizado()}
      {!enLinea && (
        <div role="status" style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:8, background:C.redBg, borderBottom:`1px solid #5C1F14`, color:C.t1, fontSize:"var(--fs-sec)", fontWeight:700, padding:"8px 14px", textAlign:"center" }}>
          <WifiOff size={16} color={C.red} aria-hidden="true" />
          Sin conexión · lo que hagas se guarda en este dispositivo y se sube solo cuando vuelva la señal
        </div>
      )}
      {/* ── BODY (sidebar + content) ── */}
      <div style={{ display:"flex", flex:1 }}>

        {/* ── SIDEBAR NAV (tablet/desktop) ── */}
        {!isMobile && (
          <div style={{ width: isDesktop?220:72, background:C.bg0, borderRight:`1px solid ${C.bg4}`, display:"flex", flexDirection:"column", position:"sticky", top:"var(--w3d-cab, 68px)", height:"calc(100vh - var(--w3d-cab, 68px))", alignSelf:"flex-start", overflowY:"auto", flexShrink:0, zIndex:9 }}>
            <div style={{ padding: isDesktop?"12px 10px":"12px 6px", display:"flex", flexDirection:"column", gap:4, flex:1 }}>
              {TABS.map(({ key, Icon, label, badge, urgente }) => {
                const isActive = view===key;
                return (
                  <button key={key} onClick={()=>irA(key)} aria-current={isActive?"page":undefined} aria-label={badge?`${label}, ${badge} pendientes`:label}
                    style={{ position:"relative", display:"flex", flexDirection:isDesktop?"row":"column", alignItems:"center", gap:isDesktop?12:4, justifyContent:isDesktop?"flex-start":"center", padding: isDesktop?"11px 14px":"10px 0 8px", borderRadius:C.rMd, border:"none", background:isActive?`${C.orange}1F`:"transparent", cursor:"pointer", width:"100%", transition:"background .15s" }}
                    onMouseEnter={e=>{if(!isActive)e.currentTarget.style.background=C.bg3}}
                    onMouseLeave={e=>{if(!isActive)e.currentTarget.style.background="transparent"}}>
                    <span style={{ position:"relative", display:"inline-flex" }}>
                      <Icon size={22} strokeWidth={isActive?2.4:1.8} color={isActive?C.orange:C.t2} aria-hidden="true" />
                      <Insignia n={badge} urgente={urgente} />
                    </span>
                    <span style={{ fontSize:isDesktop?16:14, fontWeight:isActive?800:600, color:isActive?C.orange:C.t2, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", maxWidth:"100%" }}>{label}</span>
                    {isActive && <span style={{ position:"absolute", left:0, top:"20%", bottom:"20%", width:3, background:C.orange, borderRadius:"0 3px 3px 0" }} />}
                  </button>
                );
              })}
            </div>
            {/* Kiosk + export in sidebar */}
            <div style={{ padding: isDesktop?"10px":"8px 6px", borderTop:`1px solid ${C.bg4}`, display:"flex", flexDirection:"column", gap:6 }}>
              <button onClick={()=>exportExcel(jobs,printers)} style={{ display:"flex", flexDirection:isDesktop?"row":"column", alignItems:"center", gap:isDesktop?10:0, justifyContent:isDesktop?"flex-start":"center", padding: isDesktop?"10px 14px":"10px 0", borderRadius:C.rMd, background:"none", border:"none", color:C.green, cursor:"pointer", fontSize:isDesktop?15:19, fontWeight:700, width:"100%" }}>
                <FileSpreadsheet size={20} color={C.green} aria-hidden="true" />{isDesktop?" Exportar":<span style={{ fontSize:"var(--fs-aux)" }}>Excel</span>}
              </button>
              <button onClick={()=>setKioskMode(true)} style={{ display:"flex", flexDirection:isDesktop?"row":"column", alignItems:"center", gap:isDesktop?10:0, justifyContent:isDesktop?"flex-start":"center", padding: isDesktop?"10px 14px":"10px 0", borderRadius:C.rMd, background:"none", border:"none", color:C.t3, cursor:"pointer", fontSize:isDesktop?15:19, fontWeight:700, width:"100%" }}>
                <MonitorSmartphone size={20} color={C.t2} aria-hidden="true" />{isDesktop?" Modo kiosco":<span style={{ fontSize:"var(--fs-aux)" }}>Kiosco</span>}
              </button>
              {isDesktop && SelectorDensidad(true)}
            </div>
          </div>
        )}

        {/* ── MAIN CONTENT ── */}
        <div style={{ flex:1, overflowY:"auto", paddingBottom: isMobile?90:0 }}>
          {/* ── CONTENT ── */}
          {loading ? (
            // Esqueleto con la forma de la pantalla mientras llega la cola (clases en public/index.html)
            <div className="view-pad" aria-busy="true" aria-label="Cargando la cola">
              <div className="sk-line" style={{ width:170, height:14, marginBottom:16 }} />
              <div className="cards-grid">{[0,1,2,3].map(i=><div key={i} className="sk-card" />)}</div>
            </div>
          ) : (
            <div style={{ width:"100%" }}>
              {AvisosCriticos()}
              <div key={view} className="w3d-entra">{(views[view] || views.dashboard)()}</div>
            </div>
          )}
        </div>
      </div>

      {/* ── BOTTOM NAV (celu): 4 principales + Más ── */}
      {isMobile && (
      <nav aria-label="Secciones" style={{ position:"fixed", bottom:0, left:0, right:0, background:C.bg0, borderTop:`1px solid ${C.bg4}`, zIndex:10, display:"flex", padding:"6px 6px calc(env(safe-area-inset-bottom) + 8px)" }}>
        {[...TABS.filter(t=>!t.extra), { key:"__mas", Icon:MoreHorizontal, label:"Más" }].map(({ key, Icon, label, badge, urgente }) => {
          const enMas = TABS.some(t=>t.extra && t.key===view);
          const isActive = key==="__mas" ? (showMas || enMas) : view===key;
          return (
            <button key={key} aria-label={badge?`${label}, ${badge} pendientes`:label} onClick={()=> key==="__mas" ? setShowMas(v=>!v) : irA(key)} aria-current={isActive&&key!=="__mas"?"page":undefined} aria-expanded={key==="__mas"?showMas:undefined}
              style={{ flex:1, position:"relative", display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center", gap:3, minHeight:52, border:"none", background:"transparent", cursor:"pointer" }}>
              <span style={{ position:"relative", display:"inline-flex", alignItems:"center", justifyContent:"center", width:52, height:30, borderRadius:15, background:isActive?`${C.orange}26`:"transparent", transition:"background .2s" }}>
                <Icon size={22} strokeWidth={isActive?2.4:1.8} color={isActive?C.orange:C.t2} aria-hidden="true" />
                <Insignia n={badge} urgente={urgente} />
              </span>
              <span style={{ fontSize:"var(--fs-aux)", fontWeight:isActive?800:600, color:isActive?C.orange:C.t2 }}>{label}</span>
            </button>
          );
        })}
      </nav>
      )}
      {isMobile && showMas && (
        <div onClick={e=>{ if(e.target===e.currentTarget) setShowMas(false); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.6)", zIndex:9 }}>
          <div role="menu" aria-label="Más secciones" style={{ position:"absolute", left:10, right:10, bottom:"calc(env(safe-area-inset-bottom) + 80px)", background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:10, boxShadow:"0 -8px 30px rgba(0,0,0,.5)", animation:"w3dSube .2s ease-out" }}>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
              {TABS.filter(t=>t.extra).map(({ key, Icon, label }) => (
                <button key={key} role="menuitem" onClick={()=>irA(key)} style={{ display:"flex", alignItems:"center", gap:10, padding:"14px", minHeight:52, borderRadius:C.rMd, border:`1px solid ${view===key?C.orange:C.bg4}`, background:view===key?`${C.orange}1F`:C.bg3, color:view===key?C.orange:C.t1, fontSize:"var(--fs-bt)", fontWeight:700, cursor:"pointer" }}>
                  <Icon size={20} aria-hidden="true" />{label}
                </button>
              ))}
              <button role="menuitem" onClick={()=>{ setShowMas(false); openMultiForm(); }} style={{ display:"flex", alignItems:"center", gap:10, padding:"14px", minHeight:52, borderRadius:C.rMd, border:`1px solid ${C.orange}66`, background:C.orangeBg, color:C.orange, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer", gridColumn:"1 / -1" }}>
                <Plus size={20} aria-hidden="true" />Pedido con varios productos
              </button>
              <button role="menuitem" onClick={()=>{ setShowMas(false); exportExcel(jobs,printers); }} style={{ display:"flex", alignItems:"center", gap:10, padding:"14px", minHeight:52, borderRadius:C.rMd, border:`1px solid ${C.bg4}`, background:C.bg3, color:C.green, fontSize:"var(--fs-bt)", fontWeight:700, cursor:"pointer" }}>
                <FileSpreadsheet size={20} aria-hidden="true" />Exportar Excel
              </button>
              <button role="menuitem" onClick={()=>{ setShowMas(false); setKioskMode(true); }} style={{ display:"flex", alignItems:"center", gap:10, padding:"14px", minHeight:52, borderRadius:C.rMd, border:`1px solid ${C.bg4}`, background:C.bg3, color:C.t1, fontSize:"var(--fs-bt)", fontWeight:700, cursor:"pointer" }}>
                <MonitorSmartphone size={20} aria-hidden="true" />Modo kiosco
              </button>
            </div>
            <div style={{ marginTop:10 }}>{SelectorDensidad()}</div>
            <button onClick={()=>setShowMas(false)} style={{ display:"flex", alignItems:"center", justifyContent:"center", gap:6, width:"100%", marginTop:8, minHeight:44, border:"none", background:"transparent", color:C.t3, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}><X size={16} aria-hidden="true" />Cerrar</button>
          </div>
          <style>{`@keyframes w3dSube{from{transform:translateY(16px);opacity:0}to{transform:none;opacity:1}}`}</style>
        </div>
      )}

      {/* ── FORM: NUEVO TRABAJO ── */}
      {showForm && !multiMode && (
        <div className="w3d-fondo" style={overlayStyle} onClick={e=>{if(e.target===e.currentTarget) cerrarForm(false);}}>
          <div ref={hojaRef} style={sheetStyle} {...HOJA_TAB}>
            <div style={handleStyle} />
            <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:4 }}>{aImprimir?"Pasar a impresión":editJob?"Editar trabajo":"➕ Nuevo trabajo"}</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:16 }}>{aImprimir?"Es el mismo pedido, con su precio y su adelanto. Completa máquina, tiempo y gramos":editJob?"Modifica los datos del trabajo":"Completa los datos para agregar a la cola"}</div>
            {borradorAviso && (
              <div role="status" style={{ display:"flex", alignItems:"center", gap:10, background:C.orangeBg, border:`1px solid ${C.orange}55`, borderRadius:C.rSm, padding:"10px 10px 10px 14px", marginBottom:16 }}>
                <div style={{ flex:1, fontSize:"var(--fs-sec)", color:C.t1, fontWeight:700 }}>Seguís con tu borrador <span style={{ color:C.t3, fontWeight:600 }}>({new Date(borradorAviso).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}{Date.now()-borradorAviso>DIA?`, ${haceDias(borradorAviso)}`:""})</span></div>
                <button onClick={empezarDeCero} style={{ minHeight:38, padding:"0 12px", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>{editJob?"Descartar cambios":"Empezar de cero"}</button>
              </div>
            )}

            {/* Job type selector */}
            <div style={{ display:"flex", gap:8, marginBottom:20 }}>
              <button onClick={()=>setForm(f=>({...f,jobType:"print"}))} style={{ flex:1, padding:"14px 0", borderRadius:C.rMd, border:`2px solid ${form.jobType==="print"?C.orange:C.bg5}`, background:form.jobType==="print"?C.orangeBg:C.bg3, cursor:"pointer", textAlign:"center" }}>
                <div style={{ fontSize:"var(--fs-sec-t)" }}><Icono e="🖨" size={24} /></div>
                <div style={{ fontSize:"var(--fs-sec)", fontWeight:900, color:form.jobType==="print"?C.orange:C.t2, marginTop:4 }}>Impresión 3D</div>
              </button>
              <button onClick={()=>setForm(f=>({...f,jobType:"design"}))} style={{ flex:1, padding:"14px 0", borderRadius:C.rMd, border:`2px solid ${form.jobType==="design"?"#E9521E":C.bg5}`, background:form.jobType==="design"?"#2E1309":C.bg3, cursor:"pointer", textAlign:"center" }}>
                <div style={{ fontSize:"var(--fs-sec-t)" }}><Icono e="🎨" size={24} /></div>
                <div style={{ fontSize:"var(--fs-sec)", fontWeight:900, color:form.jobType==="design"?"#FFF0DE":C.t2, marginTop:4 }}>Diseño 3D</div>
              </button>
            </div>

            {BloqueForm("pedido", "Datos del pedido", resumenPedido, <>
            <FormField label="Nombre del archivo *">
              <div style={{ position:"relative" }}>
                <input style={inputSt} placeholder="ej: soporte_mesa_v2.stl" value={form.fileName} autoComplete="off"
                  onChange={e=>{ setForm(f=>({...f,fileName:e.target.value})); setProdSugOpen(true); }}
                  onFocus={()=>setProdSugOpen(true)}
                  onBlur={()=>{ setTimeout(()=>setProdSugOpen(false),150); completarDeHistorial(); }}
                />
                {prodSugOpen&&form.fileName.trim().length>=1&&(()=>{
                  const q=form.fileName.toLowerCase();
                  const matches=products.filter(p=>p.name.toLowerCase().includes(q));
                  if(matches.length===0) return null;
                  return (
                    <div style={{ position:"absolute", top:"100%", left:0, right:0, background:C.bg3, border:`1.5px solid ${C.orange}55`, borderRadius:C.rMd, zIndex:99, marginTop:4, overflow:"hidden", boxShadow:"0 12px 36px rgba(0,0,0,.7)" }}>
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, textTransform:"uppercase", letterSpacing:.8, padding:"8px 14px 4px" }}>Productos guardados</div>
                      {matches.slice(0,5).map(prod=>(
                        <div key={prod.id} onMouseDown={()=>{
                          setForm(f=>({
                            ...f,
                            fileName: prod.name,
                            material: prod.material||f.material,
                            color:    prod.color||f.color,
                            weight:   prod.weight||f.weight,
                            duration: prod.duration||f.duration,
                            price:    prod.price||f.price,
                            unitPrice:prod.price||f.unitPrice,
                            notes:    prod.notes||f.notes,
                          }));
                          setProdSugOpen(false);
                        }} style={{ padding:"12px 14px", cursor:"pointer", borderTop:`1px solid ${C.bg5}`, display:"flex", alignItems:"center", gap:12 }}
                          onMouseEnter={e=>e.currentTarget.style.background=C.bg4}
                          onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                          <div style={{ width:36, height:36, borderRadius:C.rSm, background:C.orangeBg, border:`1px solid ${C.orange}44`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-card)", flexShrink:0 }}><Icono e="📦" size={20} /></div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1 }}>{prod.name}</div>
                            <div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginTop:1 }}>
                              {prod.material&&<span>{prod.material} </span>}
                              {prod.color&&<span>· {prod.color} </span>}
                              {prod.duration>0&&<span>· {fmtTime(Number(prod.duration))} </span>}
                              {prod.weight>0&&<span>· {prod.weight}g</span>}
                            </div>
                          </div>
                          {prod.price&&<div style={{ fontSize:"var(--fs-base)", fontWeight:900, color:C.green, flexShrink:0 }}>Bs. {Number(prod.price).toFixed(2)}</div>}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </FormField>
            <FormField label="Nombre del cliente">
              <div style={{ position:"relative" }}>
                <input style={inputSt} placeholder="ej: Juan Pérez" value={form.clientName} autoComplete="off" onChange={e=>{setForm(f=>({...f,clientName:e.target.value}));setClientSugOpen(true);}} onFocus={()=>setClientSugOpen(true)} onBlur={()=>setTimeout(()=>setClientSugOpen(false),150)} />
                {clientSugOpen&&form.clientName.trim().length>=1&&(()=>{
                  const q=form.clientName.toLowerCase();
                  const matches=clients.filter(c=>c.name.toLowerCase().includes(q));
                  if(matches.length===0) return null;
                  return (
                    <div style={{ position:"absolute", top:"100%", left:0, right:0, background:C.bg3, border:`1.5px solid ${C.orange}55`, borderRadius:C.rMd, zIndex:99, marginTop:4, overflow:"hidden", boxShadow:"0 12px 36px rgba(0,0,0,.7)" }}>
                      <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:800, textTransform:"uppercase", letterSpacing:.8, padding:"8px 14px 4px" }}>Clientes anteriores</div>
                      {matches.slice(0,5).map(c=>(
                        <div key={c.name} onMouseDown={()=>{setForm(f=>({...f,clientName:c.name,clientPhone:c.phone||f.clientPhone,zona:f.zona||c.zona||""}));setClientSugOpen(false);}} style={{ padding:"12px 14px", cursor:"pointer", borderTop:`1px solid ${C.bg5}`, display:"flex", alignItems:"center", gap:12 }} onMouseEnter={e=>e.currentTarget.style.background=C.bg4} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                          <div style={{ width:34, height:34, borderRadius:"50%", background:`linear-gradient(135deg,${C.orange}88,${C.orangeD}88)`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-sec)", fontWeight:900, color:"#fff", flexShrink:0 }}>{c.name.split(" ").slice(0,2).map(w=>w[0]?.toUpperCase()||"").join("")}</div>
                          <div>
                            <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1 }}>{vNom(c.name)}</div>
                            <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{c.phone||"Sin tel."} · {c.totalJobs} pedido{c.totalJobs!==1?"s":""}</div>
                          </div>
                          <div style={{ marginLeft:"auto", fontSize:"var(--fs-aux)", color:C.orange, fontWeight:700 }}>Seleccionar</div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </FormField>
            <FormField label="Teléfono (para WhatsApp)">
              <input style={inputSt} placeholder="+591 77123456" value={form.clientPhone} onChange={e=>setForm(f=>({...f,clientPhone:e.target.value}))} />
            </FormField>
            <FormField label="Zona o ciudad" hint="Opcional. Para el mapa de clientes en Estadísticas › Zonas.">
              <input style={inputSt} list="zonas-lista" placeholder="ej: Equipetrol, Plan 3000, Cochabamba" value={form.zona||""} onChange={e=>setForm(f=>({...f,zona:e.target.value}))} />
            </FormField>

            <div style={{ display:"grid", gridTemplateColumns:"1fr", gap:10 }}>
              <FormField label="Cantidad de piezas">
                <input style={inputSt} type="number" min="1" placeholder="1" value={form.quantity} onChange={e=>{const q=e.target.value;setForm(f=>({...f,quantity:q,price:q&&f.unitPrice?(Number(q)*Number(f.unitPrice)).toFixed(2):f.price}));}} />
              </FormField>
            </div>
            <FormField label="¿Cuándo se lo entregas?" hint="Opcional. Ponela solo si acordaste un día con el cliente: así Inicio te avisa lo que vence hoy y lo atrasado.">
              {form.deliveryAt
                ? <DateTimePicker value={form.deliveryAt} onChange={v=>setForm(f=>({...f,deliveryAt:v}))} />
                : <BotonPonerFecha onClick={()=>setForm(f=>({...f,deliveryAt:fechaPropuesta()}))} />}
              {form.deliveryAt && (
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:8 }}>
                  <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:700 }}>{new Date(form.deliveryAt).toLocaleDateString("es-ES",{weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"})}</div>
                  <button onClick={()=>setForm(f=>({...f,deliveryAt:null}))} style={{ fontSize:"var(--fs-aux)", color:C.t4, background:"none", border:"none", cursor:"pointer", padding:"2px 6px" }}>✕ Quitar</button>
                </div>
              )}
            </FormField>

            <FormField label="Notas">
              <input style={inputSt} placeholder="Instrucciones especiales..." value={form.notes} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} />
            </FormField>

            </>)}
            {form.jobType!=="design" && BloqueForm("produccion", "Producción", resumenProduccion, <>
            {<FormField label="Impresora">
              <select style={inputSt} value={form.printer} onChange={e=>setForm(f=>({...f,printer:e.target.value}))}>
                {printers.map(p => {
                  const info=getPrinterQueueInfo(p.id);
                  const waitStr=info.totalWait>0?` — cola: ${Math.floor(info.totalWait/60)>0?Math.floor(info.totalWait/60)+"h ":""}${info.totalWait%60>0?(info.totalWait%60)+"min":""}`:" — libre";
                  return <option key={p.id} value={p.id}>{p.name} ({p.type}){waitStr}</option>;
                })}
              </select>
            </FormField>}
            {form.jobType!=="design" && <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              <FormField label="Material">
                <select style={inputSt} value={form.material} onChange={e=>setForm(f=>({...f,material:e.target.value}))}>
                  <option value="">Seleccionar...</option>
                  {MATERIALS.map(m=><option key={m} value={m}>{m}</option>)}
                </select>
              </FormField>
              <FormField label="Color">
                <select style={inputSt} value={form.color} onChange={e=>elegirColor(e.target.value, v=>setForm(f=>({...f,color:v})))}>
                  <option value="">Seleccionar...</option>
                  {opcionesColor(form.color)}
                </select>
              </FormField>
            </div>}
            <div style={{ display:"grid", gridTemplateColumns:form.jobType==="design"?"1fr":"1fr 1fr", gap:10 }}>
              <FormField label={form.jobType==="design"?"Tiempo estimado (min)":"Duración (min)"}>
                <input style={inputSt} type="number" placeholder={form.jobType==="design"?"60":"240"} value={form.duration} onChange={e=>setForm(f=>({...f,duration:e.target.value}))} />
              </FormField>
              {form.jobType!=="design" && <FormField label="Peso (g)">
                <input style={inputSt} type="number" placeholder="85" value={form.weight} onChange={e=>setForm(f=>({...f,weight:e.target.value}))} />
              </FormField>}
            </div>

            {form.duration&&Number(form.duration)>0&&form.printer&&(()=>{
              const selP=printers.find(p=>p.id===form.printer);
              const selInfo=getPrinterQueueInfo(form.printer);
              const readyAt=getEstimatedReady(form.printer,form.duration);
              const bestFDM=suggestBestPrinter(selP?.type||"FDM");
              const isBest=bestFDM?.id===form.printer;
              const bestReady=bestFDM?getEstimatedReady(bestFDM.id,form.duration):null;
              return (
                <div style={{ marginBottom:16 }}>
                  <div style={{ background:"linear-gradient(135deg,#221D1B,#221D1B)", border:"1px solid #372F2C", borderRadius:C.rMd, padding:"14px 16px", marginBottom:8 }}>
                    <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:6 }}>Estimado listo — {selP?.name}</div>
                    <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:6 }}>{fmtReadyDate(readyAt)}</div>
                    <div style={{ display:"flex", gap:10, fontSize:"var(--fs-aux)", color:C.t3, flexWrap:"wrap" }}>
                      {selInfo.activeJob&&<span>Imprimiendo: {fmtTime(selInfo.activeMins)}</span>}
                      {selInfo.queueCount>0&&<span>Cola: {selInfo.queueCount} trabajo{selInfo.queueCount>1?"s":""} ({fmtTime(selInfo.queuedMins)})</span>}
                      {selInfo.totalWait===0&&<span style={{ color:C.green }}>Libre — empieza de inmediato</span>}
                    </div>
                  </div>
                  {!isBest&&bestFDM&&bestReady&&(
                    <div style={{ background:C.greenBg, border:`1px solid ${C.greenD}33`, borderRadius:C.rSm, padding:"10px 14px", display:"flex", alignItems:"center", gap:10 }}>
                      <span style={{ fontSize:"var(--fs-bt)" }}><Icono e="💡" size={17} /></span>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.green }}>Más rápida: {bestFDM.name}</div>
                        <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Lista {fmtReadyDate(bestReady)}</div>
                      </div>
                      <button onClick={()=>setForm(f=>({...f,printer:bestFDM.id}))} style={{ padding:"8px 14px", background:C.green, color:"#000", border:"none", borderRadius:C.rXs, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer" }}>Usar</button>
                    </div>
                  )}
                </div>
              );
            })()}

            <FormField label="Estado inicial">
              <select style={inputSt} value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}>
                <option value="pending">Pendiente — en cola</option>
                <option value="printing">Imprimiendo ahora</option>
                <option value="paused">Pausado</option>
                <option value="done">Listo para entregar</option>
                <option value="shipping">Listo para envío</option>
                <option value="shipped">Ya entregado</option>
              </select>
            </FormField>

            {form.jobType!=="design" && (
              <FormField label="Partes de cada unidad" hint="Si cada uno se imprime en varias piezas (ej. un porta audífonos de 2 partes), poné cuántas. El pedido no pasa a listo hasta que salgan todas.">
                <input style={inputSt} type="number" min="1" placeholder="1" value={form.partes||""} onChange={e=>setForm(f=>({...f,partes:e.target.value}))} />
              </FormField>
            )}
            </>)}
            {form.jobType==="design" && BloqueForm("produccion", "Diseño", resumenProduccion, <>
            {form.jobType!=="design" && <FormField label="Impresora">
              <select style={inputSt} value={form.printer} onChange={e=>setForm(f=>({...f,printer:e.target.value}))}>
                {printers.map(p => {
                  const info=getPrinterQueueInfo(p.id);
                  const waitStr=info.totalWait>0?` — cola: ${Math.floor(info.totalWait/60)>0?Math.floor(info.totalWait/60)+"h ":""}${info.totalWait%60>0?(info.totalWait%60)+"min":""}`:" — libre";
                  return <option key={p.id} value={p.id}>{p.name} ({p.type}){waitStr}</option>;
                })}
              </select>
            </FormField>}
            {form.jobType!=="design" && <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              <FormField label="Material">
                <select style={inputSt} value={form.material} onChange={e=>setForm(f=>({...f,material:e.target.value}))}>
                  <option value="">Seleccionar...</option>
                  {MATERIALS.map(m=><option key={m} value={m}>{m}</option>)}
                </select>
              </FormField>
              <FormField label="Color">
                <select style={inputSt} value={form.color} onChange={e=>elegirColor(e.target.value, v=>setForm(f=>({...f,color:v})))}>
                  <option value="">Seleccionar...</option>
                  {opcionesColor(form.color)}
                </select>
              </FormField>
            </div>}
            <div style={{ display:"grid", gridTemplateColumns:form.jobType==="design"?"1fr":"1fr 1fr", gap:10 }}>
              <FormField label={form.jobType==="design"?"Tiempo estimado (min)":"Duración (min)"}>
                <input style={inputSt} type="number" placeholder={form.jobType==="design"?"60":"240"} value={form.duration} onChange={e=>setForm(f=>({...f,duration:e.target.value}))} />
              </FormField>
              {form.jobType!=="design" && <FormField label="Peso (g)">
                <input style={inputSt} type="number" placeholder="85" value={form.weight} onChange={e=>setForm(f=>({...f,weight:e.target.value}))} />
              </FormField>}
            </div>

            {form.duration&&Number(form.duration)>0&&form.printer&&(()=>{
              const selP=printers.find(p=>p.id===form.printer);
              const selInfo=getPrinterQueueInfo(form.printer);
              const readyAt=getEstimatedReady(form.printer,form.duration);
              const bestFDM=suggestBestPrinter(selP?.type||"FDM");
              const isBest=bestFDM?.id===form.printer;
              const bestReady=bestFDM?getEstimatedReady(bestFDM.id,form.duration):null;
              return (
                <div style={{ marginBottom:16 }}>
                  <div style={{ background:"linear-gradient(135deg,#221D1B,#221D1B)", border:"1px solid #372F2C", borderRadius:C.rMd, padding:"14px 16px", marginBottom:8 }}>
                    <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:800, textTransform:"uppercase", letterSpacing:.7, marginBottom:6 }}>Estimado listo — {selP?.name}</div>
                    <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:6 }}>{fmtReadyDate(readyAt)}</div>
                    <div style={{ display:"flex", gap:10, fontSize:"var(--fs-aux)", color:C.t3, flexWrap:"wrap" }}>
                      {selInfo.activeJob&&<span>Imprimiendo: {fmtTime(selInfo.activeMins)}</span>}
                      {selInfo.queueCount>0&&<span>Cola: {selInfo.queueCount} trabajo{selInfo.queueCount>1?"s":""} ({fmtTime(selInfo.queuedMins)})</span>}
                      {selInfo.totalWait===0&&<span style={{ color:C.green }}>Libre — empieza de inmediato</span>}
                    </div>
                  </div>
                  {!isBest&&bestFDM&&bestReady&&(
                    <div style={{ background:C.greenBg, border:`1px solid ${C.greenD}33`, borderRadius:C.rSm, padding:"10px 14px", display:"flex", alignItems:"center", gap:10 }}>
                      <span style={{ fontSize:"var(--fs-bt)" }}><Icono e="💡" size={17} /></span>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.green }}>Más rápida: {bestFDM.name}</div>
                        <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>Lista {fmtReadyDate(bestReady)}</div>
                      </div>
                      <button onClick={()=>setForm(f=>({...f,printer:bestFDM.id}))} style={{ padding:"8px 14px", background:C.green, color:"#000", border:"none", borderRadius:C.rXs, fontSize:"var(--fs-aux)", fontWeight:900, cursor:"pointer" }}>Usar</button>
                    </div>
                  )}
                </div>
              );
            })()}

            <FormField label="Estado inicial">
              <select style={inputSt} value={form.status} onChange={e=>setForm(f=>({...f,status:e.target.value}))}>
                <option value="pending">Pendiente — en cola</option>
                <option value="printing">Imprimiendo ahora</option>
                <option value="paused">Pausado</option>
                <option value="done">Listo para entregar</option>
                <option value="shipping">Listo para envío</option>
                <option value="shipped">Ya entregado</option>
              </select>
            </FormField>

            </>)}
            {BloqueForm("pago", "Pago", resumenPago, <>
            <div style={{ display:"grid", gridTemplateColumns:"1fr", gap:10 }}>
              <FormField label="Precio por unidad (Bs.)">
                <input style={inputSt} type="number" placeholder="0.00" value={form.unitPrice} onChange={e=>{const u=e.target.value;setForm(f=>({...f,unitPrice:u,price:u&&f.quantity?(Number(f.quantity)*Number(u)).toFixed(2):f.price}));}} />
              </FormField>
            </div>
            {Number(form.quantity)>1&&form.unitPrice&&(
              <div style={{ background:C.greenBg, border:`1px solid ${C.greenD}33`, borderRadius:C.rSm, padding:"12px 14px", marginBottom:16, fontSize:"var(--fs-base)", color:C.green, fontWeight:800, textAlign:"center" }}>
                {form.quantity} × Bs.{Number(form.unitPrice).toFixed(2)} = Bs.{(Number(form.quantity)*Number(form.unitPrice)).toFixed(2)}
              </div>
            )}
            <FormField label="Precio total (Bs.)" hint="Calculado automáticamente, o ajústalo manualmente">
              <input style={inputSt} type="number" placeholder="0.00" value={form.price} onChange={e=>setForm(f=>({...f,price:e.target.value}))} />
            </FormField>
            <FormField label="Adelanto recibido (Bs.)" hint="¿El cliente ya pagó algo? Déjalo en 0 si no hay adelanto">
              <input style={inputSt} type="number" placeholder="0.00" value={form.deposit} onChange={e=>setForm(f=>({...f,deposit:e.target.value}))} />
            </FormField>
            {form.deposit&&Number(form.deposit)>0&&form.price&&Number(form.price)>0&&(()=>{
              const pend=Number(form.price)-Number(form.deposit);
              return (
                <div style={{ background:pend>0?C.yellowBg:C.greenBg, border:`1px solid ${pend>0?"#4A3F36":C.greenD+"33"}`, borderRadius:C.rSm, padding:"12px 14px", marginBottom:16, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <div><div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:2 }}>Adelanto</div><div style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:"#F1841B" }}>{fmtMoney(Number(form.deposit))}</div></div>
                  <div style={{ fontSize:"var(--fs-card)", color:C.t4 }}>→</div>
                  <div style={{ textAlign:"right" }}><div style={{ fontSize:"var(--fs-aux)", color:C.t3, marginBottom:2 }}>{pend>0?"Por cobrar":"Pagado"}</div><div style={{ fontSize:"var(--fs-bt)", fontWeight:800, color:pend>0?C.yellow:C.green }}>{pend>0?fmtMoney(pend):"Bs. 0.00"}</div></div>
                </div>
              );
            })()}
            </>)}
            <div style={{ position:"sticky", bottom:-32, margin:"8px -18px -32px", padding:"12px 18px calc(env(safe-area-inset-bottom) + 16px)", background:`linear-gradient(180deg, ${C.bg2}00, ${C.bg2} 18px)`, zIndex:5 }}>
            <button data-tab="guardar" onClick={submitJob} disabled={guardando} aria-busy={guardando||undefined} style={{ opacity:guardando?.6:1, cursor:guardando?"wait":"pointer", width:"100%", padding:"16px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.r, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", marginTop:4, boxShadow:`0 6px 24px rgba(241,132,27,.4)` }}>
              {aImprimir?"Pasar a la cola":editJob?"Guardar cambios":"Agregar a la cola"}
            </button>
            <button onClick={()=>cerrarForm(true)} style={{ width:"100%", padding:"14px", background:C.bg4, color:C.t2, border:"none", borderRadius:C.r, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:8 }}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {/* ── FORM: PEDIDO MÚLTIPLE ── */}
      {showForm && multiMode && (
        <div className="w3d-fondo" style={overlayStyle} onClick={e=>{if(e.target===e.currentTarget) cerrarForm(false);}}>
          <div ref={hojaRef} style={sheetStyle} {...HOJA_TAB}>
            <div style={handleStyle} />
            <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:4 }}>Pedido con múltiples productos</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:20 }}>Agrupa varios productos en un solo pedido para un cliente</div>
            {borradorAviso && (
              <div role="status" style={{ display:"flex", alignItems:"center", gap:10, background:C.orangeBg, border:`1px solid ${C.orange}55`, borderRadius:C.rSm, padding:"10px 10px 10px 14px", marginBottom:16 }}>
                <div style={{ flex:1, fontSize:"var(--fs-sec)", color:C.t1, fontWeight:700 }}>Seguís con tu borrador <span style={{ color:C.t3, fontWeight:600 }}>({new Date(borradorAviso).toLocaleTimeString("es-ES",{hour:"2-digit",minute:"2-digit"})}{Date.now()-borradorAviso>DIA?`, ${haceDias(borradorAviso)}`:""})</span></div>
                <button onClick={empezarDeCero} style={{ minHeight:38, padding:"0 12px", background:C.bg3, color:C.t2, border:`1px solid ${C.bg5}`, borderRadius:C.rSm, fontSize:"var(--fs-sec)", fontWeight:800, cursor:"pointer", flexShrink:0 }}>{editJob?"Descartar cambios":"Empezar de cero"}</button>
              </div>
            )}

            {/* Client section */}
            <FormDivider label="Cliente del pedido" />
            <FormField label="Nombre del cliente">
              <div style={{ position:"relative" }}>
                <input style={inputSt} placeholder="ej: Juan Pérez" value={orderClient.name} autoComplete="off"
                  onChange={e=>{setOrderClient(c=>({...c,name:e.target.value}));setOrderClientSugOpen(true);}}
                  onFocus={()=>setOrderClientSugOpen(true)} onBlur={()=>setTimeout(()=>setOrderClientSugOpen(false),150)} />
                {orderClientSugOpen&&orderClient.name.trim().length>=1&&(()=>{
                  const q=orderClient.name.toLowerCase();
                  const matches=clients.filter(c=>c.name.toLowerCase().includes(q));
                  if(!matches.length) return null;
                  return (
                    <div style={{ position:"absolute", top:"100%", left:0, right:0, background:C.bg3, border:`1.5px solid ${C.orange}55`, borderRadius:C.rMd, zIndex:99, marginTop:4, overflow:"hidden", boxShadow:"0 12px 36px rgba(0,0,0,.7)" }}>
                      {matches.slice(0,4).map(c=>(
                        <div key={c.name} onMouseDown={()=>{setOrderClient(oc=>({...oc,name:c.name,phone:c.phone||oc.phone,zona:oc.zona||c.zona||""}));setOrderClientSugOpen(false);}} style={{ padding:"10px 14px", cursor:"pointer", borderBottom:`1px solid ${C.bg5}`, display:"flex", alignItems:"center", gap:10 }} onMouseEnter={e=>e.currentTarget.style.background=C.bg4} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                          <div style={{ width:32, height:32, borderRadius:"50%", background:`linear-gradient(135deg,${C.orange}88,${C.orangeD}88)`, display:"flex", alignItems:"center", justifyContent:"center", fontSize:"var(--fs-aux)", fontWeight:900, color:"#fff" }}>{initials(c.name)}</div>
                          <div><div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1 }}>{vNom(c.name)}</div><div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{c.phone||"Sin tel."}</div></div>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </FormField>
            <FormField label="Teléfono">
              <input style={inputSt} placeholder="+591 77123456" value={orderClient.phone} onChange={e=>setOrderClient(c=>({...c,phone:e.target.value}))} />
            </FormField>
            <FormField label="Zona o ciudad" hint="Opcional. Para el mapa de clientes en Estadísticas › Zonas.">
              <input style={inputSt} list="zonas-lista" placeholder="ej: Equipetrol, Plan 3000, Cochabamba" value={orderClient.zona||""} onChange={e=>setOrderClient(c=>({...c,zona:e.target.value}))} />
            </FormField>

            <FormDivider label="Fecha de entrega" />
            <FormField label="¿Cuándo se lo entregas?" hint="Se aplica a todos los productos del pedido">
              {orderClient.deliveryAt
                ? <DateTimePicker value={orderClient.deliveryAt} onChange={v=>setOrderClient(c=>({...c,deliveryAt:v}))} />
                : <BotonPonerFecha onClick={()=>setOrderClient(c=>({...c,deliveryAt:fechaPropuesta()}))} />}
              {orderClient.deliveryAt && (
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginTop:8 }}>
                  <div style={{ fontSize:"var(--fs-aux)", color:"#F1841B", fontWeight:700 }}>{new Date(orderClient.deliveryAt).toLocaleDateString("es-ES",{weekday:"long",day:"2-digit",month:"long",hour:"2-digit",minute:"2-digit"})}</div>
                  <button onClick={()=>setOrderClient(c=>({...c,deliveryAt:null}))} style={{ fontSize:"var(--fs-aux)", color:C.t4, background:"none", border:"none", cursor:"pointer" }}>✕ Quitar</button>
                </div>
              )}
            </FormField>

            {/* Items section */}
            <FormDivider label="Productos del pedido" />
            <div style={{ display:"flex", flexDirection:"column", gap:10, marginBottom:14 }}>
              {orderItems.map((item,idx)=>(
                <div key={item.id} style={{ background:C.bg3, borderRadius:C.rMd, border:`1px solid ${C.bg5}`, overflow:"hidden" }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:`1px solid ${C.bg5}`, background:C.bg4 }}>
                    <span style={{ fontSize:"var(--fs-aux)", fontWeight:800, color:C.orange }}>Producto {idx+1}</span>
                    {orderItems.length>1 && <button onClick={()=>removeOrderItem(item.id)} style={{ fontSize:"var(--fs-sec)", color:C.red, background:"none", border:"none", cursor:"pointer", fontWeight:800 }}>✕ Quitar</button>}
                  </div>
                  <div style={{ padding:"12px 14px", display:"flex", flexDirection:"column", gap:10 }}>
                    {/* Name with product autocomplete */}
                    <div style={{ position:"relative" }}>
                      <input style={{ ...inputSt, fontSize:"var(--fs-base)", fontWeight:700 }} placeholder="Nombre del producto *" value={item.fileName}
                        onChange={e=>updateOrderItem(item.id,"fileName",e.target.value)}
                        onFocus={()=>updateOrderItem(item.id,"_sug",true)} onBlur={()=>setTimeout(()=>updateOrderItem(item.id,"_sug",false),150)} />
                      {item._sug&&item.fileName.trim().length>=1&&(()=>{
                        const q=item.fileName.toLowerCase();
                        const matches=products.filter(p=>p.name.toLowerCase().includes(q));
                        if(!matches.length) return null;
                        return (
                          <div style={{ position:"absolute", top:"100%", left:0, right:0, background:C.bg3, border:`1.5px solid ${C.orange}55`, borderRadius:C.rMd, zIndex:99, marginTop:4, overflow:"hidden", boxShadow:"0 12px 36px rgba(0,0,0,.7)" }}>
                            {matches.slice(0,4).map(prod=>(
                              <div key={prod.id} onMouseDown={()=>{ updateOrderItem(item.id,"fileName",prod.name); updateOrderItem(item.id,"material",prod.material||""); updateOrderItem(item.id,"color",prod.color||""); updateOrderItem(item.id,"weight",prod.weight||""); updateOrderItem(item.id,"duration",prod.duration||""); updateOrderItem(item.id,"partes",prod.partes||""); updateOrderItem(item.id,"unitPrice",prod.price||""); }} style={{ padding:"10px 12px", cursor:"pointer", borderBottom:`1px solid ${C.bg5}`, display:"flex", alignItems:"center", gap:8 }} onMouseEnter={e=>e.currentTarget.style.background=C.bg4} onMouseLeave={e=>e.currentTarget.style.background="transparent"}>
                                <span style={{ fontSize:"var(--fs-bt)" }}><Icono e="📦" size={18} /></span>
                                <div style={{ flex:1, minWidth:0 }}>
                                  <div style={{ fontSize:"var(--fs-sec)", fontWeight:800, color:C.t1 }}>{prod.name}</div>
                                  <div style={{ fontSize:"var(--fs-aux)", color:C.t3 }}>{prod.material} {prod.color} {prod.duration>0?`· ${fmtTime(Number(prod.duration))}`:""}{prod.weight>0?` · ${prod.weight}g`:""}</div>
                                </div>
                                {prod.price&&<span style={{ fontSize:"var(--fs-sec)", color:C.green, fontWeight:900 }}>Bs.{Number(prod.price).toFixed(2)}</span>}
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                    </div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8 }}>
                      <div>
                        <label style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t4, textTransform:"uppercase", letterSpacing:.6, display:"block", marginBottom:6 }}>Material</label>
                        <select style={inputSt} value={item.material} onChange={e=>updateOrderItem(item.id,"material",e.target.value)}>
                          <option value="">—</option>{MATERIALS.map(m=><option key={m} value={m}>{m}</option>)}
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t4, textTransform:"uppercase", letterSpacing:.6, display:"block", marginBottom:6 }}>Color</label>
                        <select style={inputSt} value={item.color} onChange={e=>elegirColor(e.target.value, v=>updateOrderItem(item.id,"color",v))}>
                          <option value="">—</option>{opcionesColor(item.color)}
                        </select>
                      </div>
                    </div>
                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8 }}>
                      <div>
                        <label style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t4, textTransform:"uppercase", letterSpacing:.6, display:"block", marginBottom:6 }}>Cant.</label>
                        <input style={inputSt} type="number" min="1" placeholder="1" value={item.quantity} onChange={e=>updateOrderItem(item.id,"quantity",e.target.value)} />
                      </div>
                      <div>
                        <label style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t4, textTransform:"uppercase", letterSpacing:.6, display:"block", marginBottom:6 }}>Precio u.</label>
                        <input style={inputSt} type="number" placeholder="0.00" value={item.unitPrice} onChange={e=>updateOrderItem(item.id,"unitPrice",e.target.value)} />
                      </div>
                      <div>
                        <label style={{ fontSize:"var(--fs-aux)", fontWeight:700, color:C.t4, textTransform:"uppercase", letterSpacing:.6, display:"block", marginBottom:6 }}>min</label>
                        <input style={inputSt} type="number" placeholder="120" value={item.duration} onChange={e=>updateOrderItem(item.id,"duration",e.target.value)} />
                      </div>
                    </div>
                    {item.unitPrice&&Number(item.unitPrice)>0&&Number(item.quantity)>1&&(
                      <div style={{ fontSize:"var(--fs-aux)", color:C.green, fontWeight:800, textAlign:"right" }}>
                        Subtotal: Bs. {(Number(item.unitPrice)*Number(item.quantity)).toFixed(2)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Add item button */}
            <button onClick={()=>addOrderItem({printer:printers[0]?.id??""})} style={{ width:"100%", padding:"12px", background:"transparent", border:`2px dashed ${C.orange}66`, borderRadius:C.rMd, color:C.orange, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer", marginBottom:16 }}>
              + Agregar otro producto
            </button>

            {/* Order total */}
            {(()=>{
              const total = orderItems.reduce((s,x)=>s+(Number(x.unitPrice||0)*( Number(x.quantity)||1)),0);
              if(total<=0) return null;
              return (
                <div style={{ background:C.greenBg, border:`1px solid ${C.greenD}44`, borderRadius:C.rMd, padding:"14px 16px", marginBottom:16, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
                  <div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, textTransform:"uppercase", letterSpacing:.6 }}>Total del pedido</div>
                    <div style={{ fontSize:"var(--fs-aux)", color:C.t4, marginTop:2 }}>{orderItems.filter(x=>x.fileName).length} producto{orderItems.filter(x=>x.fileName).length!==1?"s":""}</div>
                  </div>
                  <div style={{ fontSize:"var(--fs-h)", fontWeight:900, color:C.green }}>Bs. {total.toFixed(2)}</div>
                </div>
              );
            })()}

            <FormField label="Notas del pedido">
              <input style={inputSt} placeholder="Instrucciones generales del pedido..." value={orderClient.notes} onChange={e=>setOrderClient(c=>({...c,notes:e.target.value}))} />
            </FormField>

            <button data-tab="guardar" onClick={submitOrder} disabled={guardando} aria-busy={guardando||undefined} style={{ opacity:guardando?.6:1, cursor:guardando?"wait":"pointer", width:"100%", padding:"16px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.r, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", marginTop:4, boxShadow:`0 6px 24px rgba(241,132,27,.4)` }}>
              Crear pedido ({orderItems.filter(x=>x.fileName.trim()).length} producto{orderItems.filter(x=>x.fileName.trim()).length!==1?"s":""})
            </button>
            <button onClick={()=>cerrarForm(true)} style={{ width:"100%", padding:"14px", background:C.bg4, color:C.t2, border:"none", borderRadius:C.r, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:8 }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* ── FORM: IMPRESORA ── */}
      {showPForm && (
        <div className="w3d-fondo" style={overlayStyle} onClick={e=>{if(e.target===e.currentTarget){setShowPForm(false);setEditP(null);}}}>
          <div style={sheetStyle} {...HOJA_TAB}>
            <div style={handleStyle} />
            <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:22 }}>{editP?"Editar impresora":"➕ Nueva impresora"}</div>
            <FormField label="Nombre de la impresora"><input style={inputSt} placeholder="ej: Creality K1 Max" value={pForm.name} onChange={e=>setPForm(f=>({...f,name:e.target.value}))} /></FormField>
            <FormField label="Marca"><input style={inputSt} placeholder="ej: Creality, Bambu Lab..." value={pForm.brand} onChange={e=>setPForm(f=>({...f,brand:e.target.value}))} /></FormField>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              <FormField label="Tipo">
                <select style={inputSt} value={pForm.type} onChange={e=>setPForm(f=>({...f,type:e.target.value}))}>
                  <option value="FDM">FDM</option><option value="Resina">Resina</option><option value="SLA">SLA</option><option value="DLP">DLP</option>
                </select>
              </FormField>
              <FormField label="Estado">
                <select style={inputSt} value={pForm.connected?"1":"0"} onChange={e=>setPForm(f=>({...f,connected:e.target.value==="1"}))}>
                  <option value="1">En línea</option><option value="0">⚫ Offline</option>
                </select>
              </FormField>
            </div>
            <FormField label="URL de imagen (opcional)"><input style={inputSt} placeholder="https://..." value={pForm.img} onChange={e=>setPForm(f=>({...f,img:e.target.value}))} /></FormField>
            <FormField label="Color de fondo">
              <div style={{ display:"flex", gap:10 }}>
                {["#1e1e1e","#000000","#ffffff","#221D1B"].map(col=>(
                  <div key={col} onClick={()=>setPForm(f=>({...f,imgBg:col}))} style={{ width:38, height:38, borderRadius:11, background:col, cursor:"pointer", border:`2.5px solid ${pForm.imgBg===col?C.orange:C.bg5}` }} />
                ))}
              </div>
            </FormField>
            <button data-tab="guardar" onClick={submitP} disabled={guardando} aria-busy={guardando||undefined} style={{ opacity:guardando?.6:1, cursor:guardando?"wait":"pointer", width:"100%", padding:"16px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.r, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", marginTop:6, boxShadow:`0 6px 24px rgba(241,132,27,.4)` }}>
              {editP?"Guardar cambios":"Agregar impresora"}
            </button>
            <button onClick={()=>{setShowPForm(false);setEditP(null);}} style={{ width:"100%", padding:"14px", background:C.bg4, color:C.t2, border:"none", borderRadius:C.r, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:8 }}>Cancelar</button>
          </div>
        </div>
      )}


      {/* ── FORM: PRODUCTO ── */}
      {showProductForm && (
        <div className="w3d-fondo" style={overlayStyle} onClick={e=>{if(e.target===e.currentTarget){setShowProductForm(false);setEditProduct(null);}}}>
          <div style={sheetStyle} {...HOJA_TAB}>
            <div style={handleStyle} />
            <div style={{ fontSize:"var(--fs-card-l)", fontWeight:900, color:C.t1, marginBottom:4 }}>{editProduct?"Editar producto":"Nuevo producto"}</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:22 }}>Guarda un producto frecuente para añadirlo rápido a la cola</div>
            <FormField label="Nombre del producto *">
              <input style={inputSt} placeholder="ej: Mango DJI Mini" value={prodForm.name} onChange={e=>setProdForm(f=>({...f,name:e.target.value}))} />
            </FormField>
            <FormField label="Precio (Bs.)">
              <input style={inputSt} type="number" placeholder="0.00" value={prodForm.price} onChange={e=>setProdForm(f=>({...f,price:e.target.value}))} />
            </FormField>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              <FormField label="Duración (min)">
                <input style={inputSt} type="number" placeholder="120" value={prodForm.duration} onChange={e=>setProdForm(f=>({...f,duration:e.target.value}))} />
              </FormField>
              <FormField label="Peso (g)">
                <input style={inputSt} type="number" placeholder="40" value={prodForm.weight} onChange={e=>setProdForm(f=>({...f,weight:e.target.value}))} />
              </FormField>
              <FormField label="Partes que lleva" hint="Si se imprime en varias piezas (ej. 2). Duración y peso: del producto completo.">
                <input style={inputSt} type="number" min="1" placeholder="1" value={prodForm.partes||""} onChange={e=>setProdForm(f=>({...f,partes:e.target.value}))} />
              </FormField>
            </div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
              <FormField label="Material">
                <select style={inputSt} value={prodForm.material} onChange={e=>setProdForm(f=>({...f,material:e.target.value}))}>
                  <option value="">Seleccionar...</option>
                  {MATERIALS.map(m=><option key={m} value={m}>{m}</option>)}
                </select>
              </FormField>
              <FormField label="Color">
                <select style={inputSt} value={prodForm.color} onChange={e=>elegirColor(e.target.value, v=>setProdForm(f=>({...f,color:v})))}>
                  <option value="">Seleccionar...</option>
                  {opcionesColor(prodForm.color)}
                </select>
              </FormField>
            </div>
            <FormField label="Notas">
              <input style={inputSt} placeholder="Instrucciones especiales..." value={prodForm.notes} onChange={e=>setProdForm(f=>({...f,notes:e.target.value}))} />
            </FormField>
            <FormField label="Categoría" hint="Ej: Cafetería, Llaveros, Porta mandos, Gaming...">
              {(()=>{
                const existingCats = Array.from(new Set(products.map(p=>p.category).filter(Boolean))).sort();
                return (
                  <div>
                    <input style={inputSt} placeholder="ej: Cafetería" value={prodForm.category} onChange={e=>setProdForm(f=>({...f,category:e.target.value}))} list="cat-suggestions" />
                    <datalist id="cat-suggestions">
                      {existingCats.map(c=><option key={c} value={c} />)}
                    </datalist>
                    {existingCats.length>0 && (
                      <div style={{ display:"flex", gap:6, flexWrap:"wrap", marginTop:8 }}>
                        {existingCats.map(c=>(
                          <button key={c} type="button" onClick={()=>setProdForm(f=>({...f,category:c}))} style={{ padding:"6px 12px", borderRadius:C.rPill, border:`1.5px solid ${prodForm.category===c?C.orange:C.bg5}`, background:prodForm.category===c?C.orangeBg:C.bg3, color:prodForm.category===c?C.orange:C.t3, fontSize:"var(--fs-aux)", fontWeight:700, cursor:"pointer" }}>{c}</button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}
            </FormField>
            <button data-tab="guardar" onClick={submitProduct} disabled={guardando} aria-busy={guardando||undefined} style={{ opacity:guardando?.6:1, cursor:guardando?"wait":"pointer", width:"100%", padding:"16px", background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.r, fontSize:"var(--fs-bt)", fontWeight:900, cursor:"pointer", marginTop:4, boxShadow:`0 6px 24px rgba(241,132,27,.4)` }}>
              {editProduct?"Guardar cambios":"Guardar producto"}
            </button>
            <button onClick={()=>{setShowProductForm(false);setEditProduct(null);}} style={{ width:"100%", padding:"14px", background:C.bg4, color:C.t2, border:"none", borderRadius:C.r, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer", marginTop:8 }}>Cancelar</button>
          </div>
        </div>
      )}

      {/* ── CONFIRM DELETE ── */}
      {confirmDel && (
        <div className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.88)", zIndex:60, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div style={{ background:C.bg2, borderRadius:C.r, padding:"26px 22px", width:"100%", maxWidth:320, border:`1px solid ${C.bg4}`, textAlign:"center" }}>
            {(()=>{ const j = jobsDb.find(x=>x.id===confirmDel), vivo = j && !["shipped","cancelled"].includes(j.status); return (<>
            <div style={{ fontSize:42, marginBottom:12 }}><Icono e="🗑️" size={44} /></div>
            <div style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, marginBottom:8 }}>{vivo?"¿Qué pasó con este pedido?":"¿Eliminar este trabajo?"}</div>
            <div style={{ fontSize:"var(--fs-sec)", color:C.t3, marginBottom:20 }}>{j?.fileName}{j?.clientName?` · ${vNom(j.clientName)}`:""}</div>
            {vivo && <button onClick={()=>abrirCancelar(j)} style={{ width:"100%", minHeight:60, padding:"10px 14px", marginBottom:10, background:`linear-gradient(135deg,${C.orange},${C.orangeD})`, color:"#191513", border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>El cliente canceló<span style={{ display:"block", fontSize:"var(--fs-aux)", fontWeight:700, marginTop:2 }}>Queda registrado en Cancelados</span></button>}
            <button onClick={()=>deleteJ(confirmDel)} style={{ width:"100%", minHeight:vivo?60:50, padding:"10px 14px", background:C.redBg, color:C.red, border:`1px solid #4A1A10`, borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:800, cursor:"pointer" }}>{vivo?"Borrarlo":"Eliminar"}{vivo && <span style={{ display:"block", fontSize:"var(--fs-aux)", fontWeight:700, marginTop:2 }}>Lo anoté por error o está repetido</span>}</button>
            <button onClick={()=>setConfirmDel(null)} style={{ width:"100%", minHeight:46, marginTop:8, background:"transparent", color:C.t2, border:"none", fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Volver</button>
            </>); })()}
          </div>
        </div>
      )}

      {BuscadorRapido()}
      {ModalCobro()}
      {ModalCancelar()}
      {ModalFalla()}
      {ModalAsignarM()}
      {ModalProgramar()}
      {ModalPlaca()}
      {ModalCuantas()}
      {VisorCamara()}
      <datalist id="zonas-lista">{ZONAS.map(z => <option key={z.n} value={z.n} />)}</datalist>
      {nuevoColor && (
        <div onClick={e=>{ if(e.target===e.currentTarget) setNuevoColor(null); }} className="w3d-fondo" style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.85)", zIndex:80, display:"flex", alignItems:"center", justifyContent:"center", padding:20 }}>
          <div role="dialog" aria-modal="true" aria-labelledby="color-titulo" style={{ background:C.bg2, border:`1px solid ${C.bg4}`, borderRadius:C.r, padding:"22px 20px", width:"100%", maxWidth:380 }}>
            <div id="color-titulo" style={{ fontSize:"var(--fs-card)", fontWeight:900, color:C.t1, marginBottom:14 }}>Agregar color</div>
            <FormField label="Nombre del color">
              <input autoFocus style={inputSt} placeholder="Ej: Plateado seda" value={nuevoColor.nombre} onChange={e=>setNuevoColor(n=>({...n, nombre:e.target.value}))} onKeyDown={e=>{ if(e.key==="Enter") guardarColorNuevo(); }} />
            </FormField>
            <FormField label="Recargo (Bs)" hint="Opcional: si este color cuesta más. Déjalo vacío si no.">
              <input style={inputSt} type="number" inputMode="numeric" placeholder="0" value={nuevoColor.recargo} onChange={e=>setNuevoColor(n=>({...n, recargo:e.target.value}))} />
            </FormField>
            {coloresExtra.length>0 && (
              <div style={{ marginBottom:14 }}>
                <div style={{ fontSize:"var(--fs-aux)", color:C.t3, fontWeight:700, marginBottom:6 }}>Colores que agregaste</div>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                  {coloresExtra.map(c=>(
                    <span key={c.nombre} style={{ display:"inline-flex", alignItems:"center", gap:4, background:C.bg3, border:`1px solid ${C.bg5}`, borderRadius:C.rPill, padding:"2px 4px 2px 10px", fontSize:"var(--fs-sec)", color:C.t1 }}>
                      {etiquetaCol(c.nombre)}
                      <button onClick={()=>borrarColorExtra(c.nombre)} aria-label={`Quitar ${c.nombre}`} style={{ background:"none", border:"none", color:C.t3, cursor:"pointer", minHeight:28, minWidth:28, fontSize:"var(--fs-bt)" }}>×</button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            <div style={{ display:"flex", gap:10 }}>
              <button onClick={()=>setNuevoColor(null)} style={{ flex:1, minHeight:48, background:C.bg4, color:C.t2, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:700, cursor:"pointer" }}>Cancelar</button>
              <button onClick={guardarColorNuevo} disabled={!nuevoColor.nombre.trim()} style={{ flex:1, minHeight:48, background:nuevoColor.nombre.trim()?C.orange:C.bg4, color:nuevoColor.nombre.trim()?"#191513":C.t3, border:"none", borderRadius:C.rSm, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>Agregar</button>
            </div>
          </div>
        </div>
      )}
      {/* ── TOAST ── */}
      {CartelPedido()}
      {toast && (
        <div role="status" aria-live="polite" key={toast.id} style={{ position:"fixed", bottom: isMobile?"calc(env(safe-area-inset-bottom) + 84px)":24, left:"50%", transform:"translateX(-50%)", width:"max-content", maxWidth:"calc(100vw - 24px)", display:"flex", alignItems:"center", gap:14, background:toast.type==="err"?"#3A1510":"#2E1A0B", border:`1px solid ${toast.type==="err"?"#6B2A1F":"#6B3A12"}`, color:C.t1, padding: toast.deshacer?"8px 8px 8px 20px":"13px 22px", borderRadius:C.rPill, fontSize:"var(--fs-bt)", fontWeight:700, zIndex:100, boxShadow:"0 10px 30px rgba(0,0,0,.5)", animation:"w3dSubeT .2s ease-out" }}>
          <span>{toast.msg}</span>
          {toast.deshacer && <button onClick={()=>{ const f=toast.deshacer; setToast(null); clearTimeout(toastTimer.current); f(); }} style={{ background:C.orange, color:"#191513", border:"none", borderRadius:C.rPill, padding:"0 16px", minHeight:40, fontSize:"var(--fs-base)", fontWeight:900, cursor:"pointer" }}>Deshacer</button>}
          <style>{`@keyframes w3dSubeT{from{transform:translate(-50%,12px);opacity:0}to{transform:translate(-50%,0);opacity:1}}`}</style>
        </div>
      )}
    </div>
  );
}
