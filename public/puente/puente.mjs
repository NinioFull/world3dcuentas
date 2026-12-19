// WORLD3D · Puente de impresoras
// Mira las impresoras del wifi del taller y le cuenta al Manager qué están haciendo de verdad
// (imprimiendo, pausada, terminada...). Corre en la PC (principal) y en un celular Android (respaldo):
// el celular solo trabaja cuando la PC está apagada.
//
// Impresoras: Creality con Creality OS (K1, K1 Max, Hi, Ender 3 V3, K2) por el puerto 9999,
// y Elegoo Centauri Carbon 2 por MQTT (puerto 1883). Sin dependencias: necesita Node 22 o más nuevo.
//
// Uso: node puente.mjs            (lee puente.json de esta misma carpeta)
//      node puente.mjs --probar   (solo busca impresoras y muestra lo que ven y los archivos que tienen, sin mandar nada)
//
// Impresiones programadas: el Manager guarda "a tal hora, tal archivo en tal máquina". El puente lo recibe con el
// latido y a la hora justa pregunta al Manager si sigue en pie (máquina libre, sin error, cama confirmada libre);
// recién ahí le da la orden a la impresora, revisa que haya arrancado y cuenta cómo le fue.
//
// Miniaturas: la imagen de la pieza que el laminador guarda en cada archivo (Creality la sirve por HTTP, la Elegoo
// la da por MQTT). Se sube una sola vez por archivo y el Manager la muestra al lado del nombre.
//
// También: cámara en vivo cuando alguien la abre en el Manager (por el canal de tiempo real de Supabase,
// cifrado y con un nombre secreto sacado de la clave), y se actualiza solo cuando sale una versión nueva.

import net from "node:net";
import dgram from "node:dgram";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const VERSION = "1.4.0";
// Clave pública del sitio (la misma que usa la web): solo sirve para el canal de la cámara
const SUPABASE_RT = "wss://swlmlwmjicsewwtudeah.supabase.co/realtime/v1/websocket";
const SUPABASE_KEY = "sb_publishable_pbWjcSpwmO1fhBNiYVAoow_OsUHX-y0";
const CARPETA = path.dirname(fileURLToPath(import.meta.url));
const ARCH_CONFIG = process.env.PUENTE_CONFIG || path.join(CARPETA, "puente.json");
const ARCH_LOG = path.join(CARPETA, "puente.log");
const ARCH_MINIS = path.join(CARPETA, "miniaturas.json");
const PROBAR = process.argv.includes("--probar");

const ESTADOS_OCUPADA = new Set(["preparando", "imprimiendo", "pausada"]);
const MODELOS = {
  "CR-K1 Max": "K1 Max", "CR-K1": "K1", "K1": "K1", "K1C": "K1C", "K1 SE": "K1 SE",
  F018: "Creality Hi", F005: "Ender-3 V3 KE", F001: "Ender-3 V3", F002: "Ender-3 V3 Plus",
  F021: "K2", F012: "K2 Pro", F008: "K2 Plus",
};

// ─── Config y registro ────────────────────────────────────────────────────────
function leerConfig() {
  try { return JSON.parse(fs.readFileSync(ARCH_CONFIG, "utf8")); } catch { return {}; }
}
function guardarConfig(c) {
  try { fs.writeFileSync(ARCH_CONFIG, JSON.stringify(c, null, 2)); } catch (e) { log("No pude guardar la config:", e.message); }
}
const config = leerConfig();
config.servidor ||= "https://world3dcuentas.vercel.app/api/puente";
config.fuente ||= os.platform() === "android" ? "celu" : "pc";

function log(...a) {
  const linea = new Date().toLocaleString("es-BO", { hour12: false }) + "  " + a.join(" ");
  console.log(linea);
  if (PROBAR) return;
  try {
    if (fs.existsSync(ARCH_LOG) && fs.statSync(ARCH_LOG).size > 1_000_000) fs.renameSync(ARCH_LOG, ARCH_LOG + ".1");
    fs.appendFileSync(ARCH_LOG, linea + "\n");
  } catch {}
}

if (typeof WebSocket === "undefined") {
  console.error("Este Node es muy viejo (" + process.version + "). Hace falta Node 22 o más nuevo.");
  process.exit(1);
}
if (!PROBAR && !config.clave) {
  console.error("Falta la clave del Manager en " + ARCH_CONFIG + ". Volvé a correr el instalador.");
  process.exit(1);
}

// ─── Red local ────────────────────────────────────────────────────────────────
// IP de este aparato en el wifi. En Android no siempre se pueden leer las interfaces, así que primero
// se pregunta al sistema por qué IP saldría hacia internet (no se manda nada).
function miIP() {
  return new Promise((res) => {
    const s = dgram.createSocket("udp4");
    const fin = (ip) => { try { s.close(); } catch {} res(ip); };
    s.on("error", () => fin(ipDeInterfaces()));
    try {
      s.connect(53, "8.8.8.8", () => { try { fin(s.address().address); } catch { fin(ipDeInterfaces()); } });
    } catch { fin(ipDeInterfaces()); }
  });
}
function ipDeInterfaces() {
  try {
    for (const lista of Object.values(os.networkInterfaces())) for (const i of lista || [])
      if (i.family === "IPv4" && !i.internal && /^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(i.address)) return i.address;
  } catch {}
  return null;
}
function puertoAbierto(ip, puerto, ms = 700) {
  return new Promise((res) => {
    const s = net.connect({ host: ip, port: puerto });
    const fin = (ok) => { s.destroy(); res(ok); };
    s.setTimeout(ms, () => fin(false));
    s.once("connect", () => fin(true));
    s.once("error", () => fin(false));
  });
}
async function escanear(base, puerto) {
  const ips = Array.from({ length: 254 }, (_, i) => `${base}.${i + 1}`), hallados = [];
  for (let i = 0; i < ips.length; i += 64) {
    const lote = ips.slice(i, i + 64);
    const r = await Promise.all(lote.map((ip) => puertoAbierto(ip, puerto)));
    lote.forEach((ip, k) => r[k] && hallados.push(ip));
  }
  return hallados;
}
// Elegoo Centauri Carbon 2: responde a un aviso por UDP (puerto 52700) con su número de serie
function buscarElegoo(base, extras = []) {
  return new Promise((res) => {
    const s = dgram.createSocket({ type: "udp4", reuseAddr: true }), hallados = new Map();
    const msj = Buffer.from(JSON.stringify({ id: 0, method: 7000 }));
    s.on("message", (buf, info) => {
      try {
        const r = JSON.parse(buf.toString()).result;
        if (r && r.sn) hallados.set(r.sn, { ip: info.address, sn: r.sn, nombre: r.host_name || r.machine_model, modelo: r.machine_model, conClave: r.token_status === 1 });
      } catch {}
    });
    s.on("error", () => { try { s.close(); } catch {} res([...hallados.values()]); });
    s.bind(0, () => {
      try { s.setBroadcast(true); } catch {}
      const destinos = new Set(["255.255.255.255", base + ".255", ...extras]);
      for (let k = 0; k < 2; k++) setTimeout(() => destinos.forEach((d) => s.send(msj, 52700, d, () => {})), k * 800);
      setTimeout(() => { try { s.close(); } catch {} res([...hallados.values()]); }, 3000);
    });
  });
}

// ─── Cámara: un cuadro JPEG (mjpg-streamer en el puerto 8080) ────────────────
// Si el puerto da una foto suelta, se usa; si da el video, se corta el primer cuadro.
async function cuadroJPEG(ip, ms = 5000) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(`http://${ip}:8080/?action=snapshot`, { signal: ctrl.signal });
    if (!r.ok) return null;
    if (/image\/jpeg/i.test(r.headers.get("content-type") || "")) return Buffer.from(await r.arrayBuffer());
    const lector = r.body.getReader();
    let buf = Buffer.alloc(0);
    while (buf.length < 3_000_000) {
      const { value, done } = await lector.read();
      if (done) break;
      buf = Buffer.concat([buf, Buffer.from(value)]);
      const ini = buf.indexOf(Buffer.from([0xff, 0xd8]));
      if (ini >= 0) { const fin = buf.indexOf(Buffer.from([0xff, 0xd9]), ini + 2); if (fin > 0) { ctrl.abort(); return buf.subarray(ini, fin + 2); } }
    }
    return null;
  } catch { return null; } finally { clearTimeout(t); }
}

// ─── Archivos guardados en cada impresora (para programar impresiones) ────────
// Cada marca (y cada firmware) responde con otra forma: se buscan los .gcode en lo que llegue, sin depender del formato.
const ES_GCODE = /\.(gcode|bgcode|g)$/i;
const numOk = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" && Number(v) > 0 ? Number(v) : null);
const fechaMs = (v) => { const n = Number(v); return n > 1e12 ? n : n > 1e9 ? n * 1000 : null; };
function archivosDe(x) {
  const out = new Map();
  const sumar = (nombre, ruta, extra = {}) => {
    const n = String(nombre).trim().split("/").pop();
    if (!n || !ES_GCODE.test(n)) return;
    let p = String(ruta || "").trim();
    p = !p ? n : ES_GCODE.test(p) ? p : p.replace(/\/+$/, "") + "/" + n;
    const datos = Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null));
    out.set(p, { n, p, ...(out.get(p) || {}), ...datos });
  };
  const recorrer = (v, prof) => {
    if (prof > 7 || v == null) return;
    if (typeof v === "string") {
      // K1: "carpeta:nombre.gcode:tamaño:...;carpeta:otro.gcode:..." (o con la ruta entera)
      for (const ent of v.split(";")) {
        const partes = ent.split(":").map((t) => t.trim()), i = partes.findIndex((t) => ES_GCODE.test(t));
        if (i < 0) continue;
        const nombre = partes[i], carpeta = partes.slice(0, i).find((t) => t.startsWith("/"));
        sumar(nombre, nombre.startsWith("/") ? nombre : carpeta ? carpeta.replace(/\/+$/, "") + "/" + nombre : null);
      }
      return;
    }
    if (Array.isArray(v)) { v.forEach((y) => recorrer(y, prof + 1)); return; }
    if (typeof v !== "object") return;
    const nombre = [v.name, v.filename, v.file_name, v.fileName, v.path, v.file_path, v.file].find((t) => typeof t === "string" && ES_GCODE.test(t.trim()));
    if (nombre) {
      const ruta = [v.path, v.file_path, v.filePath, v.fullPath, v.dir, v.folder].find((t) => typeof t === "string" && t.startsWith("/"));
      sumar(nombre, nombre.trim().startsWith("/") ? nombre : ruta || null, {
        s: numOk(v.timeCost ?? v.print_time ?? v.printTime ?? v.estimate_time ?? v.estimatedTime ?? v.total_time ?? v.time_cost),
        g: numOk(v.filamentWeight ?? v.filament_weight ?? v.weight ?? v.total_filament_used),
        t: fechaMs(v.create_time ?? v.createTime ?? v.ctime ?? v.mtime ?? v.modify_time ?? v.modified ?? v.date),
        th: [v.thumbnail, v.thumb, v.thumbnail_path].find((t) => typeof t === "string" && t.trim()) || null,   // dónde está la miniatura (Creality)
      });
      for (const k in v) if (v[k] && typeof v[k] === "object") recorrer(v[k], prof + 1);
    } else for (const k in v) recorrer(v[k], prof + 1);
  };
  recorrer(x, 0);
  // El mismo archivo con y sin carpeta: queda el que tiene la ruta entera
  const lista = [...out.values()].filter((a) => a.p.includes("/") || ![...out.values()].some((b) => b !== a && b.n === a.n && b.p.includes("/")));
  if (lista.some((a) => a.t)) lista.sort((a, b) => (b.t || 0) - (a.t || 0));
  return lista.slice(0, 60);
}
const huella = (lista) => createHash("sha1").update(JSON.stringify(lista || [])).digest("hex").slice(0, 12);
// Lo que se manda de los archivos de una impresora (solo cuando cambió, así no se escribe de más)
function guardarArchivos(p, lista, muestra) {
  if (!lista) return;
  p.archivosCrudos = lista;
  lista = conMiniaturas(p, lista);
  if (!PROBAR) setTimeout(() => subirMiniaturas(), 1000);
  const h = huella(lista);
  if (lista.length === 0 && muestra) { p.archivosMuestra = String(muestra).slice(0, 600); log(`${p.nombreCorto()}: no entendí la lista de archivos. Llegó: ${p.archivosMuestra.slice(0, 300)}`); }
  if (h === p.archivosHash) return;
  p.archivos = lista; p.archivosAt = Date.now(); p.archivosHash = h;
  log(`${p.nombreCorto()}: ${lista.length} archivo${lista.length === 1 ? "" : "s"} guardado${lista.length === 1 ? "" : "s"} en la impresora`);
  p.alCambiar(p);
}
// ─── Miniaturas de los archivos ──────────────────────────────────────────────
// Clave de cada miniatura: máquina + ruta + fecha del archivo (si se vuelve a laminar con el mismo nombre, cambia).
// En miniaturas.json queda qué se subió (1) y qué archivos no tienen imagen (0), para no repetir.
const minis = (() => { try { return JSON.parse(fs.readFileSync(ARCH_MINIS, "utf8")) || {}; } catch { return {}; } })();
const fallosMini = new Map();   // clave -> cuándo falló (se reintenta en 1 h)
let subiendoMinis = false;
const claveMini = (p, a) => createHash("sha1").update(`${p.id}|${a.p}|${a.t || ""}`).digest("hex").slice(0, 24);
// Lo que se manda al Manager: sin la ruta interna de la miniatura y con la clave si ya está subida
function conMiniaturas(p, lista) {
  return lista.map(({ th, ...a }) => { const k = claveMini(p, a); return minis[k] === 1 ? { ...a, m: k } : a; });
}
function guardarMinis() {
  const claves = Object.keys(minis);
  if (claves.length > 5000) claves.slice(0, claves.length - 4000).forEach((k) => delete minis[k]);   // no crece para siempre
  try { fs.writeFileSync(ARCH_MINIS, JSON.stringify(minis)); } catch (e) { log("No pude guardar miniaturas.json:", e.message); }
}
// PNG, JPEG o WebP de verdad (no una página de error)
const tipoImagen = (b) => !b || b.length < 60 ? null
  : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? "png"
  : b[0] === 0xff && b[1] === 0xd8 ? "jpeg"
  : b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" ? "webp" : null;
const MAX_MINI = 500_000;   // bytes: una miniatura es de unos pocos KB; algo enorme no se sube
async function subirMiniaturas() {
  if (subiendoMinis || enEspera || PROBAR) return;
  subiendoMinis = true;
  let nuevas = 0;
  try {
    for (const p of [...impresoras.values()]) {
      if (!p.vivo || !p.miniatura || !Array.isArray(p.archivosCrudos)) continue;
      let lote = [], tam = 0, sinImagen = 0;
      const mandar = async () => {
        if (!lote.length) return true;
        const r = await alManager({ accion: "miniaturas", items: lote }, 2);
        if (!r?.ok) { log(`${p.nombreCorto()}: el Manager no recibió las miniaturas${r?.error ? " (" + r.error + ")" : ""}. Reintento más tarde.`); return false; }
        for (const it of lote) minis[it.k] = 1;
        nuevas += lote.length; lote = []; tam = 0; guardarMinis();
        return true;
      };
      for (const a of p.archivosCrudos) {
        const k = claveMini(p, a);
        if (minis[k] !== undefined || Date.now() - (fallosMini.get(k) || 0) < 3600000) continue;
        if (!p.vivo || enEspera) break;
        const r = await p.miniatura(a).catch(() => null);
        if (!r) { fallosMini.set(k, Date.now()); continue; }
        if (r.no) { minis[k] = 0; sinImagen++; continue; }
        const b64 = r.buf.toString("base64");
        lote.push({ k, maquina: p.id, tipo: r.tipo, d: b64 }); tam += b64.length;
        if (lote.length >= 10 || tam > 1_500_000) if (!(await mandar())) break;
      }
      if (!(await mandar())) continue;
      if (sinImagen) guardarMinis();
    }
  } finally { subiendoMinis = false; }
  if (nuevas) {
    log(`Subí ${nuevas} miniatura${nuevas === 1 ? "" : "s"} de archivos al Manager`);
    // Ahora la lista de cada impresora lleva la clave de su miniatura: se vuelve a mandar
    for (const p of impresoras.values()) if (p.archivosCrudos) guardarArchivos(p, p.archivosCrudos);
  }
}

// Espera a que la máquina arranque de verdad (preparando o imprimiendo) después de darle la orden
async function esperarArranque(p, ms) {
  const hasta = Date.now() + ms;
  while (Date.now() < hasta) {
    await new Promise((r) => setTimeout(r, 2000));
    if (ESTADOS_OCUPADA.has(p.estado())) return true;
  }
  return false;
}

// ─── Cámaras WebRTC (K1 Max con firmware nuevo, Hi): go2rtc ───────────────────
// go2rtc (programa libre de video, github.com/AlexxIT/go2rtc) habla el WebRTC de Creality. Con ffmpeg convierte el
// cuadro en JPEG (se ve en cualquier navegador, también en iPads viejos); sin ffmpeg manda el cuadro en MP4.
// Los dos se bajan solos la primera vez; go2rtc escucha únicamente en esta máquina (127.0.0.1).
// Corre un programa sin frenar el puente (las impresoras se siguen leyendo mientras tanto)
const correr = (cmd, args, ms = 900000) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { windowsHide: true, stdio: "ignore" });
  const t = setTimeout(() => { p.kill(); rej(new Error("tardó demasiado")); }, ms);
  p.on("error", (e) => { clearTimeout(t); rej(e); });
  p.on("exit", (c) => { clearTimeout(t); c === 0 ? res() : rej(new Error(cmd + " salió con " + c)); });
});
const esTermux = () => String(process.env.PREFIX || "").includes("com.termux");
const Ff = {
  ruta: undefined, bajando: null,
  buscar() {
    const propio = path.join(CARPETA, "ffmpeg", "bin", process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
    if (fs.existsSync(propio)) return (this.ruta = propio);
    try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore", windowsHide: true }); return (this.ruta = "ffmpeg"); } catch {}
    return (this.ruta = null);
  },
  async asegurar() {
    if (this.ruta === undefined) this.buscar();
    if (this.ruta) return this.ruta;
    if (this.bajando) return this.bajando;
    this.bajando = (async () => {
      try {
        if (process.platform === "win32") {
          log("Bajando ffmpeg para ver las cámaras en cualquier navegador (una sola vez, unos 80 MB)...");
          const zip = path.join(CARPETA, "ffmpeg.zip"), tmp = path.join(CARPETA, "ffmpeg-tmp");
          const r = await fetch("https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-win64-lgpl-shared.zip", { signal: AbortSignal.timeout(900000) });
          if (!r.ok) throw new Error("HTTP " + r.status);
          await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(zip));
          fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp);
          await correr("tar", ["-xf", zip, "-C", tmp]);
          const sub = fs.readdirSync(tmp).find((x) => fs.existsSync(path.join(tmp, x, "bin")));
          fs.rmSync(path.join(CARPETA, "ffmpeg"), { recursive: true, force: true });
          fs.renameSync(path.join(tmp, sub), path.join(CARPETA, "ffmpeg"));
          fs.rmSync(tmp, { recursive: true, force: true }); fs.unlinkSync(zip);
        } else if (esTermux()) {
          log("Instalando ffmpeg para las cámaras (una sola vez)...");
          await correr("sh", ["-c", "yes | pkg install -y ffmpeg"]);
        } else return null;
        const ruta = this.buscar();
        log(ruta ? "ffmpeg listo: las cámaras salen en JPEG." : "No quedó ffmpeg: las cámaras siguen en MP4.");
        return ruta;
      } catch (e) { log("No pude bajar ffmpeg (" + e.message + "): las cámaras siguen en MP4."); this.ruta = null; return null; }
      finally { this.bajando = null; }
    })();
    return this.bajando;
  },
};
const Go2 = {
  proc: null, streams: {}, bajando: null, vivos: new Map(), conFf: null,
  binario() { return path.join(CARPETA, process.platform === "win32" ? "go2rtc.exe" : "go2rtc"); },
  async bajar() {
    if (fs.existsSync(this.binario())) return true;
    if (this.bajando) return this.bajando;
    this.bajando = (async () => {
      const base = "https://github.com/AlexxIT/go2rtc/releases/latest/download/";
      const arch = process.arch === "arm64" ? "arm64" : process.arch === "arm" ? "arm" : "amd64";
      const nombre = process.platform === "win32" ? "go2rtc_win64.zip" : `go2rtc_linux_${arch}`;
      log("Bajando go2rtc para las cámaras WebRTC (una sola vez)...");
      try {
        const r = await fetch(base + nombre, { signal: AbortSignal.timeout(120000) });
        if (!r.ok) throw new Error("HTTP " + r.status);
        const buf = Buffer.from(await r.arrayBuffer());
        if (nombre.endsWith(".zip")) {
          const zip = path.join(CARPETA, nombre);
          fs.writeFileSync(zip, buf);
          execFileSync("tar", ["-xf", zip, "-C", CARPETA], { windowsHide: true });   // Windows 10+ trae tar
          fs.unlinkSync(zip);
        } else { fs.writeFileSync(this.binario(), buf); fs.chmodSync(this.binario(), 0o755); }
        log("go2rtc listo.");
        return fs.existsSync(this.binario());
      } catch (e) { log("No pude bajar go2rtc: " + e.message); return false; } finally { this.bajando = null; }
    })();
    return this.bajando;
  },
  async asegurar(id, url) {
    const ff = Ff.ruta || null;
    if (this.streams[id] === url && this.proc && this.conFf === ff) return true;
    if (!(await this.bajar())) return false;
    this.streams[id] = url; this.conFf = ff;
    const yaml = ["api: { listen: \"127.0.0.1:1984\" }", "rtsp: { listen: \"\" }", "webrtc: { listen: \"\", ice_servers: [] }", "log: { level: error }",
      ...(ff ? [`ffmpeg: { bin: '${ff.replace(/'/g, "''")}' }`] : []), "streams:",
      ...Object.entries(this.streams).map(([k, u]) => `  ${k}: ${u}`)].join("\n") + "\n";
    fs.writeFileSync(path.join(CARPETA, "go2rtc.yaml"), yaml);
    if (this.proc) { this.proc.removeAllListeners("exit"); this.proc.kill(); this.proc = null; await new Promise((r) => setTimeout(r, 500)); }
    this.proc = spawn(this.binario(), ["-config", path.join(CARPETA, "go2rtc.yaml")], { cwd: CARPETA, windowsHide: true, stdio: "ignore" });
    this.proc.on("exit", () => { this.proc = null; });
    await new Promise((r) => setTimeout(r, 1200));
    return !!this.proc;
  },
  // Mientras alguien mira, una conexión abierta mantiene viva la cámara (los cuadros salen al instante)
  mantener(id) {
    const v = this.vivos.get(id);
    if (v) { v.hasta = Date.now() + 15000; return; }
    const ctrl = new AbortController(), reg = { ctrl, hasta: Date.now() + 15000 };
    this.vivos.set(id, reg);
    fetch(`http://127.0.0.1:1984/api/stream.mp4?src=${id}`, { signal: ctrl.signal }).then(async (r) => { const l = r.body.getReader(); while (!(await l.read()).done); }).catch(() => {}).finally(() => this.vivos.delete(id));
    const t = setInterval(() => { if (Date.now() > reg.hasta) { ctrl.abort(); clearInterval(t); } }, 3000);
  },
  async cuadro(id, url) {
    if (Ff.ruta === undefined) Ff.buscar();
    if (!Ff.ruta) Ff.asegurar();   // en segundo plano: mientras tanto, MP4
    if (!(await this.asegurar(id, url))) return null;
    this.mantener(id);
    if (Ff.ruta) {
      try {
        const r = await fetch(`http://127.0.0.1:1984/api/frame.jpeg?src=${id}&width=1280`, { signal: AbortSignal.timeout(10000) });
        if (r.ok && /jpeg/i.test(r.headers.get("content-type") || "")) { const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 500) return { buf, tipo: "jpg" }; }
      } catch {}
    }
    try {
      const r = await fetch(`http://127.0.0.1:1984/api/frame.mp4?src=${id}`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer());
      return buf.length > 500 ? { buf, tipo: "mp4" } : null;
    } catch { return null; }
  },
  cerrar() { for (const v of this.vivos.values()) v.ctrl.abort(); try { this.proc?.kill(); } catch {} },
};
process.on("exit", () => Go2.cerrar());

// ─── Creality (puerto 9999) ───────────────────────────────────────────────────
class Creality {
  constructor(ip, alCambiar) {
    this.ip = ip; this.alCambiar = alCambiar; this.d = {}; this.vivo = false; this.ultimo = 0;
    this.preparandoDesde = 0; this.errorBase = undefined; this.errorNuevo = false; this.cerrada = false;
    this.conectar();
    this.reloj = setInterval(() => this.vigilar(), 10000);
  }
  get id() {
    const h = String(this.d.hostname || "").replace(/[^\w-]/g, "");
    return h ? (/^creality/i.test(h) ? h.toLowerCase() : "creality-" + h) : "creality-" + this.ip.replace(/\./g, "-");
  }
  conectar() {
    if (this.cerrada) return;
    let ws;
    try { ws = new WebSocket(`ws://${this.ip}:9999`); } catch { return this.reintentar(); }
    this.ws = ws;
    ws.onopen = () => { this.pedir(); };
    ws.onmessage = (ev) => {
      const t = typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString();
      if (t === "ok") return;
      let m; try { m = JSON.parse(t); } catch { return; }
      if (!m || typeof m !== "object") return;
      if (m.ModeCode === "heart_beat") { try { ws.send("ok"); } catch {} this.ultimo = Date.now(); return; }
      if (m.retGcodeFileInfo || m.retGcodeFileInfo2) return;   // listado de archivos: no hace falta
      Object.assign(this.d, m);
      this.ultimo = Date.now();
      if (!this.vivo) { this.vivo = true; log(`Conectada ${this.nombre()} (${this.ip})`); this.probarCamara(); }
      this.avisar();
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.reintentar(); } };
    ws.onerror = () => {};
  }
  // Las que tienen cámara por video simple (K1, K1 Max con firmware viejo) dan foto; las de WebRTC (Hi) no
  async probarCamara() {
    if (this.probandoCam || (this.camara && Date.now() - (this.camaraAt || 0) < 1800000)) return;
    this.probandoCam = true;
    const antes = this.camara;
    if (await cuadroJPEG(this.ip, 4000)) this.camaraTipo = "mjpeg";
    else if (Number(this.d.webrtcSupport) === 1 || await puertoAbierto(this.ip, 8000, 1500)) { this.camaraTipo = "webrtc"; if (!PROBAR) Ff.asegurar(); }
    else this.camaraTipo = null;
    this.camara = !!this.camaraTipo; this.camaraAt = Date.now(); this.probandoCam = false;
    if (antes !== this.camara) { log(`${this.nombre()}: cámara ${this.camaraTipo === "webrtc" ? "WebRTC (por go2rtc)" : this.camara ? "disponible" : "no encontrada"}`); this.avisar(); }
  }
  async cuadro() {
    if (this.camaraTipo === "webrtc") return Go2.cuadro(this.id, `webrtc:http://${this.ip}:8000/call/webrtc_local#format=creality`);
    const buf = await cuadroJPEG(this.ip); return buf ? { buf, tipo: "jpg" } : null;
  }
  pedir() { try { this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ method: "get", params: { ReqPrinterPara: 1 } })); } catch {} }
  reintentar() { if (!this.cerrada) setTimeout(() => this.conectar(), 15000); }
  nombreCorto() { return this.d.hostname || this.nombre(); }
  // Carpeta de los G-code si la lista no trae la ruta: K1 en /usr/data, Hi y K2 en /mnt/UDISK
  carpeta() { return /^(CR-K1|K1|F005|F001|F002)/.test(String(this.d.model || "")) ? "/usr/data/printer_data/gcodes" : "/mnt/UDISK/printer_data/gcodes"; }
  // Miniatura de un archivo: la sirve la web de la impresora (puerto 80) en /downloads/humbnail/<nombre>.png
  async miniatura(a) {
    let ruta = a.th && a.th.includes("local_gcode/") ? a.th.split("local_gcode").pop() : "/humbnail/" + a.n.replace(ES_GCODE, "") + ".png";
    ruta = "/downloads" + ruta.replace(/\/+/g, "/").split("/").map(encodeURIComponent).join("/");
    try {
      const r = await fetch(`http://${this.ip}${ruta}`, { signal: AbortSignal.timeout(8000) });
      if (r.status === 404) return { no: true };
      if (!r.ok) return null;
      const buf = Buffer.from(await r.arrayBuffer()), tipo = tipoImagen(buf);
      return !tipo || buf.length > MAX_MINI ? { no: true } : { buf, tipo };
    } catch { return null; }
  }
  // Lista de archivos: por una conexión aparte (algunas cierran después de responder), juntando lo que llegue en 6 s
  listar() {
    return new Promise((res) => {
      let ws, listo = false;
      const msjs = [];
      const fin = () => {
        if (listo) return; listo = true; clearTimeout(t); try { ws?.close(); } catch {}
        if (!msjs.length) return res(null);
        const lista = archivosDe(msjs).map((a) => (a.p.startsWith("/") ? a : { ...a, p: this.carpeta() + "/" + a.n }));
        res({ lista, muestra: lista.length ? null : JSON.stringify(msjs[0]) });
      };
      const t = setTimeout(fin, 6000);
      try { ws = new WebSocket(`ws://${this.ip}:9999`); } catch { return fin(); }
      ws.onopen = () => { try { ws.send(JSON.stringify({ method: "get", params: { reqGcodeFile: 1 } })); } catch {} };
      ws.onmessage = (ev) => {
        const tx = typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString();
        if (tx === "ok") return;
        let m; try { m = JSON.parse(tx); } catch { return; }
        if (m?.ModeCode === "heart_beat") { try { ws.send("ok"); } catch {} return; }
        if (m && (m.retGcodeFileInfo || m.retGcodeFileInfo2)) msjs.push(m.retGcodeFileInfo2 ? { lista2: m.retGcodeFileInfo2 } : { lista: m.retGcodeFileInfo });
      };
      ws.onerror = () => {}; ws.onclose = () => { if (msjs.length) fin(); };
    });
  }
  // Orden de imprimir un archivo que ya está en la impresora (lo mismo que manda Creality Print)
  async arrancar(ruta) {
    if (this.ws?.readyState !== 1) return { ok: false, motivo: "la impresora no estaba conectada al puente" };
    const p = String(ruta).startsWith("/") ? String(ruta) : this.carpeta() + "/" + String(ruta);
    this.ws.send(JSON.stringify({ method: "set", params: { opGcodeFile: "printprt:" + p } }));
    log(`${this.nombreCorto()}: orden de imprimir ${p}`);
    return { ok: true };
  }
  vigilar() {
    this.pedir();
    const callada = Date.now() - this.ultimo;
    if (this.ws && this.ultimo && callada > 35000) { try { this.ws.close(); } catch {} this.ws = null; this.reintentar(); }
    if (this.vivo && callada > 45000) { this.vivo = false; log(`Sin respuesta de ${this.nombre()} (${this.ip})`); this.avisar(); }
  }
  nombre() { return MODELOS[this.d.model] || this.d.model || "Creality"; }
  estado() {
    if (!this.vivo) return "apagada";
    const d = this.d, archivo = d.printFileName || "";
    const prog = Number(d.printProgress ?? d.dProgress ?? -1), st = Number(d.state), falta = Number(d.printLeftTime);
    const autotest = Number(d.withSelfTest);
    let e = "libre";
    if (autotest >= 1 && autotest <= 99) e = "preparando";
    else if (archivo) {
      if (prog >= 100 && !((st === 1 || st === 5) && falta > 0)) e = "terminada";
      else if (st === 5) e = "pausada";
      else if (st === 4) e = "cancelada";
      else if (st === 1) e = "imprimiendo";
      else if (st === 0 || st === 7 || st === 9) e = "preparando";
    }
    // Algunas (Hi) al cancelar dejan el archivo con 0%: sin moverse 3 min y en reposo es "libre"
    if (e === "preparando" && st === 0) {
      if (!this.preparandoDesde) this.preparandoDesde = Date.now();
      else if (Date.now() - this.preparandoDesde > 180000) e = "libre";
    } else this.preparandoDesde = 0;
    return e;
  }
  error(inicio, progreso) {
    const err = this.d.err, cod = Number(err && typeof err === "object" ? err.errcode : err) || 0;
    if (this.errorBase === undefined && this.vivo) this.errorBase = cod;   // un código viejo que nunca se borra no cuenta
    // La Creality deja el último código guardado aunque ya se haya solucionado. Se da por resuelto si arranca
    // otra impresión o si la que está en curso sigue avanzando después del aviso.
    if (inicio && this.inicioErr !== undefined && inicio !== this.inicioErr) { this.errorBase = cod; this.errorNuevo = false; }
    if (inicio) this.inicioErr = inicio;
    if (this.errorNuevo && progreso != null && this.progresoErr != null && progreso >= this.progresoErr + 2) { this.errorBase = cod; this.errorNuevo = false; }
    if (cod && cod !== this.errorBase && !this.errorNuevo) { this.errorNuevo = true; this.progresoErr = progreso; }
    if (!cod) { this.errorNuevo = false; this.errorBase = 0; }
    return this.errorNuevo ? cod : 0;
  }
  datos() {
    const d = this.d, archivo = String(d.printFileName || "").split("/").pop().replace(/\.gcode$/i, "");
    const inicio = Number(d.printStartTime) > 1e9 ? Number(d.printStartTime) * 1000 : null;
    const prog = Number.isFinite(Number(d.printProgress)) ? Math.max(0, Math.min(100, Math.round(Number(d.printProgress)))) : null;
    return {
      id: this.id, marca: "Creality", modelo: this.nombre(), nombre: d.hostname || this.nombre(), ip: this.ip,
      estado: this.estado(), archivo: archivo || null,
      progreso: Number.isFinite(Number(d.printProgress)) ? Math.max(0, Math.min(100, Math.round(Number(d.printProgress)))) : null,
      faltaSeg: Number.isFinite(Number(d.printLeftTime)) ? Math.max(0, Math.round(Number(d.printLeftTime))) : null,
      inicio, capa: Number(d.layer) || null, capas: Number(d.TotalLayer) || null, error: this.error(inicio, prog),
      tiempoSeg: Number(d.printJobTime) >= 0 && archivo ? Math.round(Number(d.printJobTime)) : null,
      usadoMm: Number(d.usedMaterialLength) >= 0 && archivo ? Math.round(Number(d.usedMaterialLength)) : null,
      camara: !!this.camara,
    };
  }
  avisar() { if (this.d.model || !this.vivo) this.alCambiar(this); }
  cerrar() { this.cerrada = true; clearInterval(this.reloj); try { this.ws?.close(); } catch {} }
}

// ─── MQTT mínimo (3.1.1, QoS 0) para la Elegoo ───────────────────────────────
function largoMQTT(n) { const b = []; do { let x = n % 128; n = Math.floor(n / 128); if (n > 0) x |= 128; b.push(x); } while (n > 0); return Buffer.from(b); }
const cadena = (s) => { const b = Buffer.from(s); return Buffer.concat([Buffer.from([b.length >> 8, b.length & 255]), b]); };
const paquete = (tipo, cuerpo) => Buffer.concat([Buffer.from([tipo]), largoMQTT(cuerpo.length), cuerpo]);

class MQTT {
  constructor({ host, port = 1883, clientId, usuario, clave }, eventos) {
    this.e = eventos; this.buf = Buffer.alloc(0); this.id = 1;
    this.s = net.connect({ host, port });
    this.s.setTimeout(20000, () => this.s.destroy(new Error("sin respuesta")));
    this.s.on("connect", () => {
      const flags = 0x80 | 0x40 | 0x02;
      this.s.write(paquete(0x10, Buffer.concat([cadena("MQTT"), Buffer.from([4, flags, 0, 60]), cadena(clientId), cadena(usuario), cadena(clave)])));
      this.ping = setInterval(() => { try { this.s.write(Buffer.from([0xc0, 0])); } catch {} }, 30000);
    });
    this.s.on("data", (d) => this.leer(d));
    this.s.on("close", () => { clearInterval(this.ping); this.e.cerrado?.(); });
    this.s.on("error", () => {});
  }
  leer(d) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 2) {
      let mult = 1, largo = 0, i = 1, b;
      do { if (i >= this.buf.length) return; b = this.buf[i++]; largo += (b & 127) * mult; mult *= 128; } while (b & 128);
      if (this.buf.length < i + largo) return;
      const tipo = this.buf[0], cuerpo = this.buf.subarray(i, i + largo);
      this.buf = this.buf.subarray(i + largo);
      if ((tipo >> 4) === 2) this.e.conectado?.(cuerpo[1]);   // CONNACK: 0 = ok
      else if ((tipo >> 4) === 3) {
        const lt = cuerpo.readUInt16BE(0), tema = cuerpo.subarray(2, 2 + lt).toString();
        const qos = (tipo >> 1) & 3, desde = 2 + lt + (qos ? 2 : 0);
        this.e.mensaje?.(tema, cuerpo.subarray(desde).toString());
      }
    }
  }
  suscribir(temas) {
    const id = this.id++;
    this.s.write(paquete(0x82, Buffer.concat([Buffer.from([id >> 8, id & 255]), ...temas.map((t) => Buffer.concat([cadena(t), Buffer.from([0])]))])));
  }
  publicar(tema, texto) { try { this.s.write(paquete(0x30, Buffer.concat([cadena(tema), Buffer.from(texto)]))); } catch {} }
  cerrar() { clearInterval(this.ping); try { this.s.write(Buffer.from([0xe0, 0])); } catch {} this.s.destroy(); }
}

// ─── Elegoo Centauri Carbon 2 ─────────────────────────────────────────────────
const fusionar = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === "object" && !Array.isArray(b[k])) a[k] = fusionar(a[k] && typeof a[k] === "object" ? a[k] : {}, b[k]); else a[k] = b[k]; } return a; };

class Elegoo {
  constructor(info, alCambiar) {
    Object.assign(this, { ip: info.ip, sn: info.sn, nombreImp: info.nombre, modeloImp: info.modelo || "Centauri Carbon 2", alCambiar });
    this.d = {}; this.vivo = false; this.ultimo = 0; this.terminoArchivo = null; this.inicioCalc = null; this.cerrada = false;
    this.claves = [config.elegooClave, "123456", ""].filter((x, i, a) => x !== undefined && x !== null && a.indexOf(x) === i);
    this.intento = 0; this.errorBase = undefined; this.esperas = new Map(); this.sigId = 100;
    this.conectar();
    this.reloj = setInterval(() => this.vigilar(), 10000);
  }
  get id() { return "elegoo-" + this.sn; }
  conectar() {
    if (this.cerrada) return;
    const hex = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    this.clientId = ("0cli" + Date.now().toString(16) + hex(6)).slice(0, 10);
    this.requestId = hex(16) + Date.now().toString(16);
    const clave = this.claves[this.intento % this.claves.length];
    const base = `elegoo/${this.sn}`;
    this.m = new MQTT({ host: this.ip, clientId: this.clientId, usuario: "elegoo", clave }, {
      conectado: (rc) => {
        if (rc !== 0) { log(`La Elegoo rechazó la clave (código ${rc})${this.claves.length > 1 ? ", pruebo otra" : ". Poné la clave de acceso en puente.json (elegooClave)"}`); this.intento++; this.m.cerrar(); return; }
        this.m.suscribir([`${base}/${this.clientId}/api_response`, `${base}/api_status`, `${base}/${this.requestId}/register_response`]);
        this.m.publicar(`${base}/api_register`, JSON.stringify({ client_id: this.clientId, request_id: this.requestId }));
      },
      mensaje: (tema, texto) => {
        let m; try { m = JSON.parse(texto); } catch { return; }
        this.ultimo = Date.now();
        // Respuesta a un pedido nuestro (lista de archivos, imprimir)
        if (m && m.id != null && this.esperas.has(Number(m.id))) { const f = this.esperas.get(Number(m.id)); this.esperas.delete(Number(m.id)); f(m); }
        if (tema.endsWith("/register_response")) {
          if (m.error && m.error !== "ok") { log(`La Elegoo no aceptó la conexión: ${m.error}`); return; }
          this.pedirEstado();
        } else if (m.type === "PONG") return;
        else if ((m.method === 6000 || m.method === 1002) && m.result) {
          if (m.method === 1002) this.d = {};
          fusionar(this.d, m.result);
          if (!this.vivo) { this.vivo = true; log(`Conectada ${this.nombreImp} (${this.ip})`); }
          this.avisar();
        }
      },
      cerrado: () => { if (!this.cerrada) setTimeout(() => this.conectar(), 15000); },
    });
  }
  pedirEstado() { this.m.publicar(`elegoo/${this.sn}/${this.clientId}/api_request`, JSON.stringify({ id: Date.now() % 100000, method: 1002, params: {} })); }
  // Un pedido con respuesta (null si no contesta a tiempo)
  pedir(method, params, ms = 8000) {
    return new Promise((res) => {
      if (!this.m || !this.vivo) return res(null);
      this.sigId = this.sigId >= 99000 ? 100 : this.sigId + 1;
      const id = this.sigId, t = setTimeout(() => { this.esperas.delete(id); res(null); }, ms);
      this.esperas.set(id, (m) => { clearTimeout(t); res(m); });
      this.m.publicar(`elegoo/${this.sn}/${this.clientId}/api_request`, JSON.stringify({ id, method, params }));
    });
  }
  nombreCorto() { return this.nombreImp || this.modeloImp; }
  async listar() {
    const r = await this.pedir(1044, { storage_media: "local", dir: "/", offset: 0, limit: 100 });
    if (!r) return null;
    const lista = archivosDe(r.result ?? r);
    return { lista, muestra: lista.length ? null : JSON.stringify(r) };
  }
  // Miniatura de un archivo (método 1045): llega en base64
  async miniatura(a) {
    const r = await this.pedir(1045, { storage_media: "local", file_name: a.n }, 10000);
    if (!r) return null;
    const res = r.result ?? r, cod = Number(res?.error_code ?? 0) || 0;
    const b64 = typeof res?.thumbnail === "string" ? res.thumbnail.replace(/^data:[^,]*,/, "") : "";
    if (!b64) {
      if (!this.avisoMini) { this.avisoMini = true; log(`${this.nombreCorto()}: la miniatura no vino${cod ? " (código " + cod + ")" : ""}. Llegó: ${JSON.stringify(r).slice(0, 300)}`); }
      return { no: true };
    }
    const buf = Buffer.from(b64, "base64"), tipo = tipoImagen(buf);
    return !tipo || buf.length > MAX_MINI ? { no: true } : { buf, tipo };
  }
  // Imprimir un archivo de la memoria de la Elegoo (método 1020). Si pide nivelar (1026), se reintenta nivelando.
  async arrancar(ruta) {
    const filename = String(ruta).split("/").pop();
    const params = (nivelar) => ({ filename, storage_media: "local", config: { delay_video: false, printer_check: false, print_layout: "A", bedlevel_force: nivelar, slot_map: [] } });
    log(`${this.nombreCorto()}: orden de imprimir ${filename}`);
    let r = await this.pedir(1020, params(false), 15000);
    let cod = Number(r?.result?.error_code ?? r?.error_code ?? 0) || 0;
    if (cod === 1026) { r = await this.pedir(1020, params(true), 15000); cod = Number(r?.result?.error_code ?? r?.error_code ?? 0) || 0; }
    if (cod) return { ok: false, motivo: `la Elegoo no aceptó la orden (código ${cod})` };
    return { ok: true };
  }
  vigilar() {
    if (this.m) this.m.publicar(`elegoo/${this.sn}/${this.clientId}/api_request`, JSON.stringify({ type: "PING" }));
    if (this.vivo && Date.now() - this.ultimo > 70000) { this.vivo = false; log(`Sin respuesta de ${this.nombreImp} (${this.ip})`); this.avisar(); try { this.m.cerrar(); } catch {} }
  }
  estado() {
    if (!this.vivo) return "apagada";
    const ms = this.d.machine_status || {}, ps = this.d.print_status || {};
    const st = Number(ms.status), sub = Number(ms.sub_status), prog = Number(ps.progress ?? ms.progress ?? 0), archivo = ps.filename || "";
    let e;
    if (st === 2) {
      if (sub === 2077) e = "terminada";
      else if ([2501, 2502, 2505].includes(sub)) e = "pausada";
      else if ([2503, 2504].includes(sub)) e = "cancelada";
      else if ([1045, 1096, 1405, 1906, 2801, 2802, 2901, 2902].includes(sub)) e = "preparando";
      else e = "imprimiendo";
    } else if (st === 15) e = "pausada";
    else e = "libre";
    // Al volver a reposo, si llegó al final queda "terminada" hasta que arranque otra cosa
    if (ESTADOS_OCUPADA.has(this.ultimoEstado) && e === "libre" && prog >= 98) this.terminoArchivo = archivo || "?";
    if (e === "terminada") this.terminoArchivo = archivo || "?";
    if (ESTADOS_OCUPADA.has(e)) this.terminoArchivo = null;
    if (e === "libre" && this.terminoArchivo) e = "terminada";
    this.ultimoEstado = e;
    return e;
  }
  error(inicio, progreso) {
    const ex = (this.d.machine_status || {}).exception_status;
    const cod = Number(Array.isArray(ex) && ex.length ? ex[0] : 0) || (Number(this.d.machine_status?.status) === 14 ? 14 : 0);
    if (this.errorBase === undefined && this.vivo) this.errorBase = cod;
    // Igual que en la Creality: otra impresión, o la actual sigue avanzando → el código viejo ya no es una falla
    if (inicio && this.inicioErr !== undefined && inicio !== this.inicioErr) this.errorBase = cod;
    if (inicio) this.inicioErr = inicio;
    if (cod && cod !== this.errorBase) {
      if (this.codErr !== cod) { this.codErr = cod; this.progresoErr = progreso; }
      else if (progreso != null && this.progresoErr != null && progreso >= this.progresoErr + 2) this.errorBase = cod;
    }
    if (!cod) { this.errorBase = 0; this.codErr = 0; }
    return cod && cod !== this.errorBase ? cod : 0;
  }
  datos() {
    const ps = this.d.print_status || {}, ms = this.d.machine_status || {};
    const estado = this.estado(), archivo = String(ps.filename || "").split("/").pop().replace(/\.gcode$/i, "");
    if (archivo !== this.archivoInicio) { this.archivoInicio = archivo; this.inicioCalc = Number(ps.print_duration) >= 0 && archivo ? Date.now() - Number(ps.print_duration || 0) * 1000 : null; }
    const prog = ps.progress ?? ms.progress;
    return {
      id: this.id, marca: "Elegoo", modelo: this.modeloImp, nombre: this.nombreImp, ip: this.ip,
      estado, archivo: archivo || null,
      progreso: Number.isFinite(Number(prog)) ? Math.max(0, Math.min(100, Math.round(Number(prog)))) : null,
      faltaSeg: Number.isFinite(Number(ps.remaining_time_sec)) ? Math.max(0, Math.round(Number(ps.remaining_time_sec))) : null,
      inicio: this.inicioCalc, capa: Number(ps.current_layer) || null, capas: Number(ps.total_layer) || null, error: this.error(this.inicioCalc, Number.isFinite(Number(prog)) ? Math.round(Number(prog)) : null),
      tiempoSeg: Number(ps.print_duration) >= 0 && archivo ? Math.round(Number(ps.print_duration)) : null, usadoMm: null,
      camara: this.d.external_device ? !!this.d.external_device.camera : true,
    };
  }
  // La cámara de la Elegoo se prende a pedido (método 1042) y da video por el puerto 8080
  async cuadro() {
    if (!this.camPrendidaAt || Date.now() - this.camPrendidaAt > 120000) {
      this.m?.publicar(`elegoo/${this.sn}/${this.clientId}/api_request`, JSON.stringify({ id: Date.now() % 100000, method: 1042, params: { enable: true } }));
      this.camPrendidaAt = Date.now();
      await new Promise((r) => setTimeout(r, 1500));
    }
    const buf = await cuadroJPEG(this.ip); return buf ? { buf, tipo: "jpg" } : null;
  }
  avisar() { this.alCambiar(this); }
  cerrar() { this.cerrada = true; clearInterval(this.reloj); try { this.m?.cerrar(); } catch {} }
}

// ─── Cámara en vivo a pedido ──────────────────────────────────────────────────
// El Manager pide "cámara de tal máquina" por un canal con nombre secreto; mientras la sigan pidiendo
// (cada pocos segundos) se manda un cuadro cada ~2 s, partido en pedazos.
class CanalCamara {
  constructor() {
    this.tema = "realtime:w3d-cam-" + createHash("sha256").update(String(config.clave)).digest("hex").slice(0, 24);
    this.pedidos = new Map(); this.ref = 1; this.cerrado = false; this.mandando = false;
    this.conectar();
    this.reloj = setInterval(() => this.tick(), 2000);
  }
  conectar() {
    if (this.cerrado) return;
    const ws = new WebSocket(`${SUPABASE_RT}?apikey=${SUPABASE_KEY}&vsn=1.0.0`);
    this.ws = ws;
    ws.onopen = () => {
      this.enviar({ topic: this.tema, event: "phx_join", payload: { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false } } });
      this.latido = setInterval(() => this.enviar({ topic: "phoenix", event: "heartbeat", payload: {} }), 25000);
    };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.event === "broadcast" && m.payload?.event === "pedir" && m.payload.payload?.maq) {
        const id = String(m.payload.payload.maq);
        if (!this.pedidos.has(id)) log(`Abrieron la cámara de ${id}`);
        this.pedidos.set(id, Date.now() + 12000);
      }
    };
    ws.onclose = () => { clearInterval(this.latido); if (!this.cerrado) setTimeout(() => this.conectar(), 10000); };
    ws.onerror = () => {};
  }
  enviar(o) { try { this.ws?.readyState === 1 && this.ws.send(JSON.stringify({ ...o, ref: String(this.ref++) })); } catch {} }
  async tick() {
    if (this.mandando) return;
    this.mandando = true;
    try {
      for (const [id, hasta] of this.pedidos) {
        if (Date.now() > hasta) { this.pedidos.delete(id); continue; }
        const p = [...impresoras.values()].find((x) => x.id === id);
        if (!p) continue;
        const c = await p.cuadro();
        if (!c) { this.enviar({ topic: this.tema, event: "broadcast", payload: { type: "broadcast", event: "cuadro", payload: { maq: id, error: "sin imagen" } } }); continue; }
        const b64 = c.buf.toString("base64"), TAM = 120000, n = Math.ceil(b64.length / TAM), cid = Date.now();
        for (let i = 0; i < n; i++) this.enviar({ topic: this.tema, event: "broadcast", payload: { type: "broadcast", event: "cuadro", payload: { maq: id, cid, i, n, tipo: c.tipo, d: b64.slice(i * TAM, (i + 1) * TAM) } } });
      }
    } finally { this.mandando = false; }
  }
  cerrar() { this.cerrado = true; clearInterval(this.reloj); clearInterval(this.latido); try { this.ws?.close(); } catch {} }
}
let canal = null;
const prenderCanal = () => { if (!canal && !PROBAR && config.clave) canal = new CanalCamara(); };
const apagarCanal = () => { canal?.cerrar(); canal = null; };

// ─── Se actualiza solo ────────────────────────────────────────────────────────
const numVersion = (v) => String(v).split(".").map(Number).reduce((a, x) => a * 1000 + (x || 0), 0);
async function actualizar() {
  try {
    const url = new URL("/puente/puente.mjs", config.servidor).href;
    const r = await fetch(url + "?v=" + Date.now(), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return;
    const texto = await r.text(), v = (texto.match(/const VERSION = "([\d.]+)"/) || [])[1];
    if (!v || numVersion(v) <= numVersion(VERSION) || !texto.includes("WORLD3D · Puente")) return;
    const destino = fileURLToPath(import.meta.url);
    fs.writeFileSync(destino + ".nuevo", texto);
    fs.renameSync(destino + ".nuevo", destino);
    log(`Actualizado a la versión ${v}. Reiniciando...`);
    process.exit(0);   // el arranque (PC o celu) lo vuelve a levantar en unos segundos
  } catch {}
}

// ─── Coordinación ─────────────────────────────────────────────────────────────
const impresoras = new Map();          // clave: ip (Creality) o sn (Elegoo)
const enviado = new Map();             // id -> último registro mandado
let enEspera = false, ultimoLatido = 0, urgente = null, buscando = false, ultimoFallo = 0, avisoFallo = 0;

function alCambiar() {
  if (PROBAR) return;
  const hayUrgente = [...impresoras.values()].some((p) => {
    const r = p.datos(), a = enviado.get(r.id);
    return !a || a.estado !== r.estado || a.archivo !== r.archivo || a.error !== r.error || a.camara !== r.camara || a.archivosHash !== (p.archivosHash || null);
  });
  // Si el Manager no responde, no se insiste a cada rato: se reintenta cada 30 s
  if (hayUrgente && !urgente) urgente = setTimeout(() => { urgente = null; enviar(false); }, Date.now() - ultimoFallo < 30000 ? 30000 : 1500);
}

// ─── Archivos e impresiones programadas ──────────────────────────────────────
let pedidoListar = 0, listando = false;
async function listarTodas(forzar) {
  if (listando || enEspera) return;
  listando = true;
  try {
    for (const p of impresoras.values()) {
      if (!p.vivo || !p.listar) continue;
      if (!forzar && p.listadoAt && Date.now() - p.listadoAt < 10 * 60000) continue;
      p.listadoAt = Date.now();
      const r = await p.listar().catch(() => null);
      if (r) guardarArchivos(p, r.lista, r.muestra);
    }
  } finally { listando = false; }
}
// Pedidos al Manager que no son el latido (reclamar una programada, contar cómo salió)
async function alManager(cuerpo, intentos = 1) {
  for (let i = 0; i < intentos; i++) {
    try {
      const r = await fetch(config.servidor, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ clave: config.clave, fuente: config.fuente, version: VERSION, ...cuerpo }), signal: AbortSignal.timeout(20000) });
      if (r.ok) return await r.json();
    } catch {}
    if (i < intentos - 1) await new Promise((res) => setTimeout(res, 5000 * (i + 1)));
  }
  return null;
}
const agenda = new Map(), enCurso = new Set();
function recibirProgramadas(lista) {
  const ids = new Set(lista.map((x) => x.id));
  for (const id of agenda.keys()) if (!ids.has(id)) agenda.delete(id);   // cancelada en el Manager
  for (const x of lista) if (x && x.id && !enCurso.has(x.id)) {
    if (!agenda.has(x.id)) log(`Programada: «${String(x.archivo || x.ruta).split("/").pop()}» a las ${new Date(x.hora).toLocaleTimeString("es-BO", { hour: "2-digit", minute: "2-digit", hour12: false })}`);
    agenda.set(x.id, x);
  }
}
function revisarAgenda() {
  if (enEspera) return;
  for (const x of agenda.values()) {
    if (enCurso.has(x.id) || Date.now() < Number(x.hora)) continue;
    agenda.delete(x.id); enCurso.add(x.id);
    arrancarProgramada(x).catch((e) => log("Programada:", e?.message || e)).finally(() => enCurso.delete(x.id));
  }
}
async function arrancarProgramada(x) {
  const p = [...impresoras.values()].find((q) => q.id === x.maquina);
  const nombre = String(x.archivo || x.ruta).split("/").pop();
  const local = p ? { estado: p.estado(), error: p.datos().error } : { estado: "apagada", error: 0 };
  if (p && local.estado !== "apagada" && !["libre", "terminada", "cancelada"].includes(local.estado)) log(`Programada «${nombre}»: la máquina está ${local.estado}`);
  const r = await alManager({ accion: "reclamar", id: x.id, local }, 2);
  if (!r) { log(`Programada «${nombre}»: el Manager no responde, reintento con el próximo latido`); return; }
  if (!r.ok) { log(`Programada «${nombre}»: no arranca (${r.motivo})`); return; }
  let res = await p.arrancar(r.ruta || x.ruta);
  if (res.ok && !(await esperarArranque(p, 120000))) res = { ok: false, motivo: "le di la orden pero no arrancó en 2 minutos (¿el archivo sigue en la impresora?)" };
  log(res.ok ? `Arrancó «${nombre}» en ${p.nombreCorto()} (programada)` : `No arrancó «${nombre}»: ${res.motivo}`);
  alCambiar();
  await alManager({ accion: "resultado", id: x.id, arranco: !!res.ok, motivo: res.motivo || null }, 4);
}

async function buscar() {
  if (buscando || enEspera) return;
  buscando = true;
  try {
    const ip = process.env.PUENTE_RED ? process.env.PUENTE_RED + ".0" : await miIP();   // PUENTE_RED: solo para pruebas
    if (!ip) { log("No encuentro la red wifi de este aparato."); return; }
    const base = ip.split(".").slice(0, 3).join(".");
    const conocidas = (config.conocidas || []).filter((x) => x.startsWith(base + "."));
    const [creality, mqtt] = await Promise.all([escanear(base, 9999), escanear(base, 1883)]);
    const elegoo = await buscarElegoo(base, [...new Set([...conocidas, ...mqtt])]);
    for (const c of creality) if (!impresoras.has(c)) { impresoras.set(c, new Creality(c, alCambiar)); log(`Encontré una Creality en ${c}`); }
    for (const e of elegoo) if (!impresoras.has(e.sn)) { impresoras.set(e.sn, new Elegoo(e, alCambiar)); log(`Encontré una ${e.nombre || "Elegoo"} en ${e.ip}`); }
    // Si una impresora cambió de IP (el router le dio otra), la vieja se descarta
    for (const [k, p] of impresoras) if (p instanceof Creality && !creality.includes(k) && !p.vivo) { p.cerrar(); impresoras.delete(k); }
    const ips = [...impresoras.values()].map((p) => p.ip);
    if (JSON.stringify(ips) !== JSON.stringify(config.conocidas)) { config.conocidas = ips; if (!PROBAR) guardarConfig(config); }
    if (!impresoras.size) log(`No encontré impresoras en ${base}.x (¿están prendidas y en el mismo wifi?)`);
  } finally { buscando = false; }
}

async function enviar(latido) {
  if (enEspera && !latido) return;
  const maquinas = [];
  if (!enEspera) for (const p of impresoras.values()) {
    if (!p.vivo && !enviado.has(p.id) && !p.d.model && !p.sn) continue;   // nunca respondió
    const r = { ...p.datos(), archivosHash: p.archivosHash || null }, a = enviado.get(r.id);
    // La lista de archivos va solo cuando cambió
    if (p.archivosHash && (!a || a.archivosHash !== p.archivosHash)) Object.assign(r, { archivos: p.archivos, archivosAt: p.archivosAt, ...(p.archivosMuestra ? { archivosMuestra: p.archivosMuestra } : {}) });
    // Cambio de estado: al toque. Solo avance (% o tiempo): como mucho cada 3 min por máquina (cuota gratis de Firestore)
    const importante = !a || a.estado !== r.estado || a.archivo !== r.archivo || a.error !== r.error || a.ip !== r.ip || a.camara !== r.camara || a.archivosHash !== r.archivosHash;
    const avance = a && (a.progreso !== r.progreso || Math.abs((a.faltaSeg ?? 0) - (r.faltaSeg ?? 0)) >= 120) && Date.now() - (a._at || 0) >= 180000;
    const cambio = importante || avance;
    if (cambio) maquinas.push({ ...r, antes: a ? a.estado : null });
  }
  if (!maquinas.length && !latido) return;
  try {
    const resp = await fetch(config.servidor, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ clave: config.clave, fuente: config.fuente, version: VERSION, latido: !!latido, programar: true, maquinas }),
      signal: AbortSignal.timeout(20000),
    });
    const j = await resp.json().catch(() => ({}));
    if (resp.status === 401) { log("El Manager no reconoce la clave. Copiala de nuevo desde Impresoras → Conexión."); return; }
    if (!resp.ok) {
      // No insistir cada 1,5 s si el Manager falla (cada intento puede volver a escribir): esperar 30 s
      ultimoFallo = Date.now();
      if (Date.now() - avisoFallo > 600000) { avisoFallo = Date.now(); log("El Manager respondió " + resp.status + (j.error ? ": " + j.error : "") + ". Reintento en un rato."); }
      return;
    }
    ultimoFallo = 0;
    for (const r of maquinas) { const { antes, archivos, archivosMuestra, ...resto } = r; enviado.set(r.id, { ...resto, _at: Date.now() }); }
    if (latido) ultimoLatido = Date.now();
    if (Array.isArray(j.programadas)) recibirProgramadas(j.programadas);
    if (Number(j.listar) > pedidoListar) { const primera = !pedidoListar; pedidoListar = Number(j.listar); if (!primera) listarTodas(true); }
    if (j.espera && !enEspera) {
      enEspera = true; log("La PC está prendida: este aparato queda de respaldo, sin conectarse a las impresoras.");
      for (const p of impresoras.values()) p.cerrar();
      impresoras.clear(); enviado.clear(); apagarCanal();
    } else if (!j.espera && enEspera) {
      enEspera = false; log("La PC no responde: este aparato toma el control de las impresoras.");
      buscar(); prenderCanal();
    }
  } catch (e) {
    ultimoFallo = Date.now();
    if (Date.now() - avisoFallo > 600000) { avisoFallo = Date.now(); log("No pude hablar con el Manager (" + (e.cause?.code || e.name || e.message) + "). Reintento en un rato."); }
  }
}

// ─── Arranque ─────────────────────────────────────────────────────────────────
if (PROBAR) {
  log("Buscando impresoras en el wifi...");
  await buscar();
  setTimeout(async () => {
    for (const p of impresoras.values()) {
      const d = p.datos(); console.log(`${d.modelo} (${d.ip}): ${d.estado}${d.archivo ? " · " + d.archivo : ""}${d.progreso != null && d.estado !== "libre" ? " · " + d.progreso + "%" : ""}${d.camara ? " · con cámara" : ""}`);
      const r = p.vivo ? await p.listar().catch(() => null) : null;
      if (!r) console.log("   Archivos: no respondió la lista");
      else if (!r.lista.length) console.log("   Archivos: llegó algo que no entendí: " + String(r.muestra).slice(0, 400));
      else {
        console.log(`   Archivos (${r.lista.length}):`); r.lista.slice(0, 8).forEach((a) => console.log("   · " + a.p));
        const mini = p.miniatura ? await p.miniatura(r.lista[0]).catch(() => null) : null;
        console.log("   Miniatura del primero: " + (!mini ? "no respondió" : mini.no ? "no tiene" : `${mini.tipo}, ${Math.round(mini.buf.length / 1024)} KB`));
      }
    }
    for (const p of impresoras.values()) p.cerrar();
    process.exit(0);
  }, 12000);
} else {
  // Uno solo por aparato: si ya hay otro puente corriendo (el vigilante y el instalador a la vez), este se va
  await new Promise((res) => {
    const candado = net.createServer().once("error", () => { console.log("Ya hay un puente corriendo en este aparato."); process.exit(0); });
    candado.listen(47653, "127.0.0.1", res); candado.unref();
  });
  log(`Puente WORLD3D ${VERSION} (${config.fuente === "celu" ? "celular, respaldo" : "PC, principal"}) · Node ${process.version}`);
  if (config.fuente === "celu") await enviar(true);   // primero pregunta si la PC está activa
  if (!enEspera) { await buscar(); prenderCanal(); }
  setTimeout(() => enviar(true), 8000);
  setTimeout(actualizar, 60000);
  setInterval(actualizar, 3600000);   // revisa cada hora si hay versión nueva
  setInterval(() => enviar(Date.now() - ultimoLatido > (enEspera ? 230000 : 110000)), 30000);
  setInterval(() => buscar(), 5 * 60000);
  setInterval(revisarAgenda, 5000);
  setTimeout(() => listarTodas(), 20000);
  setInterval(() => listarTodas(), 60000);   // cada máquina, como mucho cada 10 min
  setInterval(() => subirMiniaturas(), 15 * 60000);   // las que fallaron se reintentan
  process.on("SIGINT", () => process.exit(0));
  // Un error raro no apaga el puente: se anota y sigue
  process.on("uncaughtException", (e) => log("Error:", e?.stack || e));
  process.on("unhandledRejection", (e) => log("Error:", e?.stack || e));
}
