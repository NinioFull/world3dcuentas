// Prueba del puente sin internet: Firestore falso en memoria. Correr: node impresoras/prueba.mjs
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { impresoraDe, cierreDe, gramosDe, impresionDe, reclamoDe, arranqueDe, limpiarMaquina } from "./logica.mjs";

const P = [
  { id: "p1", name: "Creality K1 Max", type: "FDM" }, { id: "p2", name: "Creality Hi 1", type: "FDM" },
  { id: "p3", name: "Creality Hi 2", type: "FDM" }, { id: "p4", name: "Creality LD-002R", type: "Resina" },
  { id: "e1", name: "Elegoo Centuri Carbon 2", type: "FDM" },
];
assert.equal(impresoraDe({ id: "a", modelo: "K1 Max" }, P), "p1");
assert.equal(impresoraDe({ id: "b", modelo: "Centauri Carbon 2" }, P), "e1");
assert.equal(impresoraDe({ id: "c", modelo: "Creality Hi" }, P), null, "dos Hi: no se adivina");
assert.equal(impresoraDe({ id: "c", modelo: "Creality Hi" }, P.map((p) => p.id === "p3" ? { ...p, maquina: "c" } : p)), "p3");
assert.equal(impresoraDe({ id: "d", modelo: "Creality Hi" }, P.map((p) => p.id === "p3" ? { ...p, maquina: "c" } : p)), "p2", "la otra Hi queda sola");

const ahora = Date.now();
const job = { status: "printing", duration: 120, quantity: 1, remaining: 120, runStart: ahora - 90 * 60000 };
assert.equal(cierreDe(job, { estado: "terminada", antes: "imprimiendo" }, ahora).status, "done");
assert.equal(cierreDe({ ...job, quantity: 4, remaining: 480 }, { estado: "terminada", antes: "imprimiendo" }, ahora).status, "paused", "tanda");
assert.equal(cierreDe(job, { estado: "terminada", antes: null, inicio: ahora - 10 * 3600000 }, ahora), null, "impresión vieja no cierra");
// Por tandas: 20 medalleros, 1 por placa → suma 1 y queda en pausa; la última placa lo deja listo
const fin = { estado: "terminada", antes: "imprimiendo" };
const t20 = cierreDe({ ...job, quantity: 20, porPlaca: 1, duration: 60 }, fin, ahora);
assert.equal(t20.status, "paused", "20 unidades, salió 1: no está listo"); assert.equal(t20.hechas, 1); assert.equal(t20.remaining, 19 * 60);
const t20b = cierreDe({ ...job, quantity: 20, porPlaca: 4, hechas: 16, duration: 60 }, fin, ahora);
assert.equal(t20b.status, "done", "con la última placa queda listo"); assert.equal(t20b.hechas, 20);
assert.equal(cierreDe({ ...job, quantity: 20, porPlaca: 6, hechas: 16 }, fin, ahora).hechas, 20, "no pasa del total");
assert.equal(cierreDe({ ...job, quantity: 20, duration: 0, remaining: 0 }, fin, ahora).status, "paused", "viejo sin tiempo cargado: no se da por listo");
// Un producto de 2 partes (porta audífonos): sale la primera parte → sigue en cola; con la segunda, listo
const pa = cierreDe({ ...job, quantity: 1, partes: 2, porPlaca: 1, duration: 120 }, fin, ahora);
assert.equal(pa.status, "paused", "falta la otra parte"); assert.equal(pa.hechas, 1); assert.equal(pa.remaining, 60);
assert.equal(cierreDe({ ...job, quantity: 1, partes: 2, porPlaca: 1, hechas: 1, duration: 120 }, fin, ahora).status, "done");
assert.equal(cierreDe({ ...job, quantity: 1, partes: 2, porPlaca: 2, duration: 120 }, fin, ahora).status, "done", "las 2 partes en la misma placa");
assert.equal(cierreDe(job, { estado: "terminada", antes: null, inicio: ahora - 80 * 60000 }, ahora).status, "done");

assert.equal(gramosDe(1000, "PLA"), 3);   // 1 m de PLA 1,75 ≈ 3 g
const real = cierreDe(job, { estado: "terminada", antes: "imprimiendo", tiempoSeg: 5400, usadoMm: 10000 }, ahora);
assert.equal(real.minReales, 90); assert.equal(real.gramosReales, 29.8);
const t1 = cierreDe({ ...job, quantity: 4, remaining: 480, material: "PETG" }, { estado: "terminada", antes: "imprimiendo", tiempoSeg: 3600, usadoMm: 5000 }, ahora);
assert.equal(t1.tandas, 1); assert.equal(t1.minReales, 60);
assert.equal(impresionDe({ id: "k", estado: "terminada", antes: "imprimiendo", inicio: 1000 * 60000, tiempoSeg: 60 }, "p1", ahora).id, "k-1000");
assert.equal(impresionDe({ id: "k", estado: "terminada", antes: null, inicio: 5 }, "p1", ahora), null);

// ── Firestore falso ──
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.FIREBASE_SERVICE_ACCOUNT = JSON.stringify({ client_email: "x@y", project_id: "demo", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
const db = new Map(); let version = 1;
const guardar = (ruta, campos) => db.set(ruta, { ...(db.get(ruta) || {}), ...campos, _t: String(version++) });
guardar("config/puente", { clave: "abcdefghijklmnopqrstuvwx" });
P.forEach((p) => guardar("printers/" + p.id, p));
guardar("jobs/j1", { ...job, printer: "p1", fileName: "Llavero" });
guardar("jobs/j2", { ...job, printer: "p2", fileName: "Otro" });
const aV = (v) => v === null || v === undefined ? { nullValue: null } : typeof v === "number" ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : typeof v === "boolean" ? { booleanValue: v }
  : Array.isArray(v) ? { arrayValue: { values: v.map(aV) } } : typeof v === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, aV(x)])) } } : { stringValue: String(v) };
const aF = (o) => ({ fields: Object.fromEntries(Object.entries(o).filter(([k]) => k !== "_t").map(([k, v]) => [k, aV(v)])) });
const valor = (v) => "nullValue" in v ? null : "integerValue" in v ? Number(v.integerValue) : "doubleValue" in v ? v.doubleValue : "booleanValue" in v ? v.booleanValue
  : "arrayValue" in v ? (v.arrayValue.values || []).map(valor) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, valor(x)])) : v.stringValue;
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(url), js = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  if (u.host === "oauth2.googleapis.com") return js({ access_token: "t", expires_in: 3600 });
  const ruta = decodeURIComponent(u.pathname.split("/documents")[1] || "").replace(/^\//, "");
  if (u.pathname.endsWith(":commit")) {
    for (const w of JSON.parse(op.body).writes) {
      const r = w.transform.document.split("/documents/")[1], d = db.get(r) || {}, c = {};
      for (const t of w.transform.fieldTransforms) {
        if (t.increment) c[t.fieldPath] = (Number(d[t.fieldPath]) || 0) + Number(t.increment.integerValue);
        if (t.minimum) c[t.fieldPath] = d[t.fieldPath] == null ? Number(t.minimum.integerValue) : Math.min(Number(d[t.fieldPath]), Number(t.minimum.integerValue));
      }
      guardar(r, c);
    }
    return js({});
  }
  if (u.pathname.endsWith(":runQuery")) {
    const q = JSON.parse(op.body).structuredQuery, col = q.from[0].collectionId;
    const f = (q.where.compositeFilter ? q.where.compositeFilter.filters : [q.where]).map((x) => [x.fieldFilter.field.fieldPath, valor(x.fieldFilter.value)]);
    return js([...db].filter(([k, v]) => k.startsWith(col + "/") && f.every(([c, val]) => v[c] === val)).map(([k, v]) => ({ document: { name: "x/" + k, ...aF(v), updateTime: v._t } })));
  }
  if (op.method === "PATCH") {
    const pre = u.searchParams.get("currentDocument.updateTime");
    if (pre && db.get(ruta)?._t !== pre) return js({ error: "cambió" }, 400);
    const campos = Object.fromEntries(Object.entries(JSON.parse(op.body).fields).map(([k, v]) => [k, valor(v)]));
    guardar(ruta, campos); return js({});
  }
  if (ruta === "printers") return js({ documents: [...db].filter(([k]) => k.startsWith("printers/")).map(([k, v]) => ({ name: "x/" + k, ...aF(v) })) });
  const d = db.get(ruta); return d ? js({ name: "x/" + ruta, ...aF(d), updateTime: d._t }) : js({}, 404);
};
const { POST } = await import("../api/puente.mjs");
const enviar = async (cuerpo) => { const r = await POST(new Request("http://x/api/puente", { method: "POST", body: JSON.stringify(cuerpo) })); return { s: r.status, ...(await r.json()) }; };
const K = { clave: "abcdefghijklmnopqrstuvwx" };
const k1 = { id: "creality-k1max", marca: "Creality", modelo: "K1 Max", estado: "imprimiendo", progreso: 40, faltaSeg: 3000, archivo: "llavero" };

assert.equal((await enviar({ clave: "mal-mal-mal-mal-mal-mal" })).s, 401);
assert.equal((await enviar({ ...K, fuente: "pc", latido: true, maquinas: [{ ...k1, antes: null }] })).s, 200);
assert.equal(db.get("maquinas/creality-k1max").printer, "p1");
assert.equal(db.get("jobs/j1").status, "printing");
// El celular queda en espera mientras la PC late
const c = await enviar({ ...K, fuente: "celu", latido: true, maquinas: [{ ...k1, estado: "terminada", antes: "imprimiendo" }] });
assert.equal(c.espera, true); assert.equal(db.get("jobs/j1").status, "printing", "el celular en espera no toca nada");
// La PC ve que terminó: se cierra el trabajo de la K1 Max y no el de la Hi
const t = await enviar({ ...K, fuente: "pc", maquinas: [{ ...k1, estado: "terminada", progreso: 100, faltaSeg: 0, antes: "imprimiendo", inicio: Date.now() - 3600000, tiempoSeg: 3600, usadoMm: 8000 }] });
assert.equal(t.cerrados, 1); assert.equal(db.get("jobs/j1").status, "done"); assert.equal(db.get("jobs/j1").finImpresora, true);
assert.equal(db.get("jobs/j1").finAuto, db.get("jobs/j1").endedAt, "finAuto = endedAt para el aviso de Telegram");
assert.equal(db.get("jobs/j2").status, "printing");
assert.ok([...db.keys()].some((k) => k.startsWith("impresiones/creality-k1max-")), "queda registrada la impresión");
assert.equal(db.get("printers/p1").segPuente, 3600, "suma las horas reales a la máquina");
await enviar({ ...K, fuente: "pc", maquinas: [{ ...k1, estado: "terminada", progreso: 100, faltaSeg: 0, antes: "imprimiendo", inicio: Date.now() - 3600000, tiempoSeg: 3600, usadoMm: 8000 }] });
assert.equal(db.get("printers/p1").segPuente, 3600, "la misma impresión no se cuenta dos veces");
// PC apagada (latido viejo): el celular toma el control
guardar("config/puente", { latidoPc: Date.now() - 10 * 60000 });
const c2 = await enviar({ ...K, fuente: "celu", latido: true, maquinas: [] });
assert.equal(c2.espera, false); assert.equal(db.get("config/puente").activo, "celu");

// ── Impresiones programadas ──
const T = Date.now();
const prog = { id: "pr1", estado: "pendiente", hora: T, camaOk: T - 3600000, maquina: "creality-k1max" };
assert.equal(reclamoDe(prog, { estado: "libre" }, T).ok, true);
assert.equal(reclamoDe(prog, { estado: "terminada", ultimaFin: T - 7200000 }, T).ok, true, "terminó antes de confirmar la cama: ok");
assert.match(reclamoDe(prog, { estado: "terminada", ultimaFin: T - 60000 }, T).motivo, /retirá la pieza/, "terminó después de confirmar: no arranca");
assert.match(reclamoDe(prog, { estado: "imprimiendo" }, T).motivo, /imprimiendo/);
assert.match(reclamoDe(prog, { estado: "libre", error: 3 }, T).motivo, /error/);
assert.match(reclamoDe(prog, { estado: "libre" }, T, { estado: "pausada" }).motivo, /pausa/, "manda lo que ve el puente en vivo");
assert.match(reclamoDe(prog, { estado: "libre" }, T + 20 * 60000).motivo, /se pasó la hora/);
assert.equal(reclamoDe({ ...prog, estado: "cancelada" }, { estado: "libre" }, T).nada, true, "cancelada: no hace nada");
assert.equal(reclamoDe(prog, null, T).ok, false);
const a1 = arranqueDe({ status: "pending", duration: 90, quantity: 1 }, prog, "p1", T);
assert.equal(a1.status, "printing"); assert.equal(a1.remaining, 90); assert.equal(a1.printer, "p1"); assert.equal(a1.runStart, T);
const a2 = arranqueDe({ status: "pending", duration: 60, quantity: 20, hechas: 18 }, { ...prog, porPlaca: 4 }, "p1", T);
assert.equal(a2.porPlaca, 2, "no más de lo que falta"); assert.equal(a2.remaining, 120);
assert.equal(arranqueDe({ status: "printing" }, prog, "p1", T), null, "ya imprimiendo: no se toca");
assert.equal(arranqueDe({ status: "pending", jobType: "design" }, prog, "p1", T), null);
assert.deepEqual(limpiarMaquina({ id: "abc", estado: "libre" }).archivos, undefined, "sin lista no se borra la guardada");
assert.equal(limpiarMaquina({ id: "abc", estado: "libre", archivos: [{ n: "a.gcode", p: "/x/a.gcode", s: 60 }, { p: "sin nombre" }] }).archivos.length, 1);

// Por la API: la lista de archivos se guarda, el latido trae las programadas, reclamar y contar el resultado
guardar("jobs/j3", { status: "pending", duration: 45, quantity: 1, printer: "p2", fileName: "Llavero corazón" });
await enviar({ ...K, fuente: "pc", maquinas: [{ ...k1, estado: "libre", antes: "terminada", archivos: [{ n: "llavero.gcode", p: "/usr/data/printer_data/gcodes/llavero.gcode", s: 2700 }], archivosAt: T }] });
assert.equal(db.get("maquinas/creality-k1max").archivos[0].p, "/usr/data/printer_data/gcodes/llavero.gcode", "guarda la lista de archivos");
const ultimaFin = db.get("maquinas/creality-k1max").ultimaFin;
assert.ok(ultimaFin > 0, "marca cuándo terminó la última");
await enviar({ ...K, fuente: "pc", maquinas: [{ ...k1, estado: "libre", antes: "libre", progreso: 0 }] });
assert.equal(db.get("maquinas/creality-k1max").archivos.length, 1, "un envío sin lista no la borra");
guardar("programadas/pr1", { maquina: "creality-k1max", printer: "p1", archivo: "llavero.gcode", ruta: "/usr/data/printer_data/gcodes/llavero.gcode", hora: Date.now() + 60000, camaOk: ultimaFin + 1, estado: "pendiente", jobId: "j3" });
guardar("programadas/pr2", { maquina: "creality-k1max", archivo: "otro.gcode", hora: Date.now() + 3 * 3600000, camaOk: Date.now(), estado: "pendiente" });
guardar("config/puente", { pedirListas: 123 });
const lat = await enviar({ ...K, fuente: "pc", latido: true, programar: true, maquinas: [] });
assert.deepEqual(lat.programadas.map((x) => x.id), ["pr1"], "solo las de los próximos 20 min");
assert.equal(lat.programadas[0].ruta, "/usr/data/printer_data/gcodes/llavero.gcode");
const sinProg = await enviar({ ...K, fuente: "pc", latido: true, maquinas: [] });
assert.equal(sinProg.programadas, undefined, "un puente viejo no recibe programadas");
guardar("programadas/pr1", { hora: Date.now() - 1000 });
const rec = await enviar({ ...K, fuente: "pc", accion: "reclamar", id: "pr1", local: { estado: "libre", error: 0 } });
assert.equal(rec.ok, true, JSON.stringify(rec)); assert.equal(db.get("programadas/pr1").estado, "arrancando");
assert.equal((await enviar({ ...K, fuente: "pc", accion: "reclamar", id: "pr1", local: { estado: "libre" } })).ok, false, "no se reclama dos veces");
await enviar({ ...K, fuente: "pc", accion: "resultado", id: "pr1", arranco: true });
assert.equal(db.get("programadas/pr1").estado, "imprimiendo");
assert.equal(db.get("jobs/j3").status, "printing", "el pedido pasa a imprimiendo"); assert.equal(db.get("jobs/j3").printer, "p1", "en esa máquina");
assert.equal(db.get("jobs/j3").programadaId, "pr1");
// Otra con la pieza de la anterior en la cama: no arranca y queda el motivo
guardar("maquinas/creality-k1max", { estado: "terminada", ultimaFin: Date.now() });
guardar("programadas/pr3", { maquina: "creality-k1max", printer: "p1", archivo: "x.gcode", hora: Date.now() - 1000, camaOk: Date.now() - 60000, estado: "pendiente" });
const r3 = await enviar({ ...K, fuente: "pc", accion: "reclamar", id: "pr3", local: { estado: "terminada", error: 0 } });
assert.equal(r3.ok, false); assert.equal(db.get("programadas/pr3").estado, "salteada"); assert.equal(db.get("programadas/pr3").aviso, "pendiente", "queda para el Telegram");
// Falla al arrancar
guardar("maquinas/creality-k1max", { estado: "libre", ultimaFin: 1 });
guardar("programadas/pr4", { maquina: "creality-k1max", archivo: "x.gcode", hora: Date.now(), camaOk: Date.now() - 1000, estado: "pendiente" });
assert.equal((await enviar({ ...K, fuente: "pc", accion: "reclamar", id: "pr4", local: { estado: "libre" } })).ok, true);
await enviar({ ...K, fuente: "pc", accion: "resultado", id: "pr4", arranco: false, motivo: "no arrancó en 2 minutos" });
assert.equal(db.get("programadas/pr4").estado, "fallo"); assert.match(db.get("programadas/pr4").motivo, /2 minutos/);

// ── Miniaturas ──
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(120, 7)]).toString("base64");
const mk = "0123456789abcdef01234567";
const mi = await enviar({ ...K, fuente: "pc", accion: "miniaturas", items: [{ k: mk, maquina: "creality-k1max", tipo: "png", d: png }, { k: "../malo", maquina: "x", tipo: "png", d: png }, { k: "fedcba9876543210fedcba98", maquina: "creality-k1max", tipo: "gif", d: png }] });
assert.equal(mi.ok, true); assert.equal(mi.guardadas, 1, "solo la válida");
assert.ok(db.get("miniaturas/" + mk).img.startsWith("data:image/png;base64,"));
assert.equal(limpiarMaquina({ id: "abc", estado: "libre", archivos: [{ n: "a.gcode", m: mk }, { n: "b.gcode", m: "<script>" }] }).archivos.map((a) => a.m).join(","), mk + ",", "la clave pasa, basura no");
assert.equal((await enviar({ clave: "mal-mal-mal-mal-mal-mal", accion: "miniaturas", items: [] })).s, 401);
console.log("Puente: todo bien");
