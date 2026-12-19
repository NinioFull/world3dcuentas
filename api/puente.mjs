// Puente de impresoras → Manager. El programa del taller (PC o celular) manda acá lo que ve en cada impresora;
// esto lo guarda en Firestore (maquinas/<id>) y, cuando una máquina termina de verdad, cierra el trabajo que
// estaba imprimiendo en ella (el aviso de Telegram lo manda el Apps Script, igual que con el contador).
// La clave la crea el Manager (Impresoras → Conexión) y vive en config/puente: no hay variables nuevas en Vercel.
import { timingSafeEqual } from "node:crypto";
import { cuentaServicio, tokenGoogle, aObjeto } from "../alexa/datos.mjs";
import { impresoraDe, terminoAhora, cierreDe, impresionDe, limpiarMaquina, reclamoDe, arranqueDe, PC_VIVA_MS, OCUPADA } from "../impresoras/logica.mjs";
import { avisar, avisoDeCambio } from "../alexa/avisar.mjs";

const base = () => `https://firestore.googleapis.com/v1/projects/${cuentaServicio().project_id}/databases/(default)/documents`;
const aValor = (x) => x === null || x === undefined ? { nullValue: null }
  : typeof x === "boolean" ? { booleanValue: x }
  : typeof x === "number" ? (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x })
  : Array.isArray(x) ? { arrayValue: { values: x.map(aValor) } }
  : typeof x === "object" ? { mapValue: { fields: Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, aValor(v)])) } }
  : { stringValue: String(x) };

async function pedir(url, opciones = {}) {
  const r = await fetch(url, { ...opciones, headers: { authorization: "Bearer " + (await tokenGoogle()), "content-type": "application/json" } });
  return r;
}
async function leerDoc(ruta) {
  const r = await pedir(`${base()}/${ruta}`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("leer " + ruta + " " + r.status);
  const d = await r.json();
  return { ...aObjeto(d), _updateTime: d.updateTime };
}
// Documentos de una colección con campo == valor (una lectura aunque no haya ninguno)
async function donde(col, campo, valor) {
  const r = await pedir(`${base()}:runQuery`, { method: "POST", body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: col }], where: { fieldFilter: { field: { fieldPath: campo }, op: "EQUAL", value: aValor(valor) } },
  } }) });
  if (!r.ok) throw new Error("buscar " + col + " " + r.status);
  return (await r.json()).filter((x) => x.document).map((x) => ({ ...aObjeto(x.document), _updateTime: x.document.updateTime }));
}
// Escribe solo los campos dados (los demás quedan). Con "siNoCambio" falla si alguien lo tocó desde que se leyó.
async function escribir(ruta, campos, siNoCambio) {
  const q = Object.keys(campos).map((c) => "updateMask.fieldPaths=" + encodeURIComponent(c)).join("&")
    + (siNoCambio ? "&currentDocument.updateTime=" + encodeURIComponent(siNoCambio) : "");
  const fields = Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, aValor(v)]));
  const r = await pedir(`${base()}/${ruta}?${q}`, { method: "PATCH", body: JSON.stringify({ fields }) });
  if (!r.ok && !siNoCambio) throw new Error("escribir " + ruta + " " + r.status + ": " + (await r.text()).slice(0, 200));
  return r.ok;
}
// Suma las horas reales de impresión a la máquina (para el mantenimiento): segPuente += seg, y desde cuándo cuenta
async function sumarHoras(printerId, seg, desde) {
  const nombre = `projects/${cuentaServicio().project_id}/databases/(default)/documents/printers/${printerId}`;
  const r = await pedir(`${base().replace(/\/documents$/, "")}/documents:commit`, { method: "POST", body: JSON.stringify({ writes: [{
    transform: { document: nombre, fieldTransforms: [
      { fieldPath: "segPuente", increment: { integerValue: String(Math.round(seg)) } },
      { fieldPath: "segPuenteDesde", minimum: { integerValue: String(Math.round(desde)) } },
    ] },
    currentDocument: { exists: true },
  }] }) });
  if (!r.ok) console.error("sumarHoras", r.status, (await r.text()).slice(0, 200));
}
async function trabajosImprimiendo(printerId) {
  const igual = (campo, v) => ({ fieldFilter: { field: { fieldPath: campo }, op: "EQUAL", value: { stringValue: v } } });
  const r = await pedir(`${base()}:runQuery`, { method: "POST", body: JSON.stringify({ structuredQuery: {
    from: [{ collectionId: "jobs" }], where: { compositeFilter: { op: "AND", filters: [igual("printer", printerId), igual("status", "printing")] } },
  } }) });
  if (!r.ok) throw new Error("buscar trabajos " + r.status);
  return (await r.json()).filter((x) => x.document).map((x) => ({ ...aObjeto(x.document), _updateTime: x.document.updateTime }));
}

// Se reutilizan entre pedidos mientras la función siga despierta
let cacheConfig = { at: 0, datos: null }, cacheImpresoras = { at: 0, lista: [] };
async function configPuente(fresca) {
  if (!fresca && cacheConfig.datos && Date.now() - cacheConfig.at < 60000) return cacheConfig.datos;
  cacheConfig = { at: Date.now(), datos: await leerDoc("config/puente") };
  return cacheConfig.datos;
}
async function impresoras() {
  if (Date.now() - cacheImpresoras.at < 120000) return cacheImpresoras.lista;
  const r = await pedir(`${base()}/printers?pageSize=50`);
  if (!r.ok) throw new Error("impresoras " + r.status);
  cacheImpresoras = { at: Date.now(), lista: ((await r.json()).documents || []).map(aObjeto) };
  return cacheImpresoras.lista;
}
const mismaClave = (a, b) => {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length >= 16 && timingSafeEqual(x, y);
};

// ─── Impresiones programadas ─────────────────────────────────────────────────
const nombreDe = (lista, pid, maq) => (lista.find((p) => p.id === pid)?.name || maq?.modelo || "impresora").replace(/^Creality\s+|^Elegoo\s+/i, "");
async function saltear(prog, motivo, ahora, estado = "salteada") {
  await escribir(`programadas/${prog.id}`, { estado, motivo, resultadoAt: ahora, aviso: "pendiente" });
  const lista = await impresoras().catch(() => []);
  await avisar(`Atención: no arrancó la impresión programada en la ${nombreDe(lista, prog.printer)}: ${motivo.split(":")[0]}.`);
}
// El puente pregunta justo antes de arrancar: se revisa todo y se marca "arrancando" (así nunca arranca dos veces)
async function reclamar(cuerpo, ahora) {
  const id = String(cuerpo.id || "");
  if (!/^[\w-]{3,64}$/.test(id)) return { ok: false, motivo: "id" };
  const prog = await leerDoc(`programadas/${id}`);
  if (!prog) return { ok: false, motivo: "ya no existe", nada: true };
  const maq = prog.maquina ? await leerDoc(`maquinas/${prog.maquina}`) : null;
  const local = cuerpo.local && typeof cuerpo.local === "object" ? { estado: String(cuerpo.local.estado || ""), error: Number(cuerpo.local.error) || 0 } : null;
  const r = reclamoDe({ ...prog, id }, maq, ahora, local);
  if (!r.ok) {
    if (!r.nada) await saltear({ ...prog, id }, r.motivo, ahora);
    return { ok: false, motivo: r.motivo };
  }
  const tomado = await escribir(`programadas/${id}`, { estado: "arrancando", arrancoAt: ahora }, prog._updateTime);
  return tomado ? { ok: true, ruta: prog.ruta || prog.archivo, archivo: prog.archivo } : { ok: false, motivo: "cambió recién", nada: true };
}
// El puente cuenta cómo le fue: arrancó (se pone el pedido a imprimir en esa máquina) o no
async function resultado(cuerpo, ahora) {
  const id = String(cuerpo.id || "");
  if (!/^[\w-]{3,64}$/.test(id)) return { ok: false };
  const prog = await leerDoc(`programadas/${id}`);
  if (!prog || prog.estado !== "arrancando") return { ok: false };
  if (!cuerpo.arranco) { await saltear({ ...prog, id }, String(cuerpo.motivo || "la impresora no arrancó").slice(0, 200), ahora, "fallo"); return { ok: true }; }
  await escribir(`programadas/${id}`, { estado: "imprimiendo", resultadoAt: ahora, aviso: "pendiente" });
  if (prog.jobId) {
    const job = await leerDoc(`jobs/${prog.jobId}`).catch(() => null);
    const lista = await impresoras().catch(() => []);
    const maq = prog.maquina ? await leerDoc(`maquinas/${prog.maquina}`).catch(() => null) : null;
    const printer = prog.printer || (maq ? impresoraDe(maq, lista) : null);
    const cambios = arranqueDe(job, { ...prog, id }, printer, ahora);
    if (cambios && !(await escribir(`jobs/${prog.jobId}`, cambios, job._updateTime))) console.warn("Programada: el pedido cambió recién, no lo toqué");
  }
  return { ok: true };
}

// ─── Miniaturas de los archivos ──────────────────────────────────────────────
// El puente sube una vez la imagen de cada archivo (la que guarda el laminador). Va en miniaturas/<clave>, aparte de
// maquinas/<id>, para que el Manager la lea solo cuando la muestra (y la guarde en el aparato) y no en cada cambio de estado.
const TIPOS_MINI = new Set(["png", "jpeg", "webp"]);
async function guardarMiniaturas(cuerpo, ahora) {
  const items = (Array.isArray(cuerpo.items) ? cuerpo.items : []).slice(0, 12)
    .filter((x) => x && /^[a-f0-9]{24}$/.test(String(x.k)) && /^[\w-]{3,64}$/.test(String(x.maquina || "")) && TIPOS_MINI.has(x.tipo)
      && typeof x.d === "string" && x.d.length > 80 && x.d.length < 700000 && /^[A-Za-z0-9+/]+=*$/.test(x.d));
  for (const x of items) await escribir(`miniaturas/${x.k}`, { maquina: String(x.maquina), img: `data:image/${x.tipo};base64,${x.d}`, at: ahora });
  return { ok: true, guardadas: items.length };
}

export async function POST(request) {
  let cuerpo;
  try { cuerpo = await request.json(); } catch { return Response.json({ error: "JSON no válido" }, { status: 400 }); }
  try {
    let cfg = await configPuente(false);
    if (!cfg || !mismaClave(cuerpo.clave, cfg.clave)) {
      cfg = await configPuente(true);   // quizá la clave se cambió recién en el Manager
      if (!cfg || !mismaClave(cuerpo.clave, cfg.clave)) return Response.json({ error: "clave" }, { status: 401 });
    }
    const ahora = Date.now(), fuente = cuerpo.fuente === "celu" ? "celu" : "pc";
    const latido = fuente === "pc" ? { latidoPc: ahora, versionPc: String(cuerpo.version || "").slice(0, 12) } : { latidoCelu: ahora, versionCelu: String(cuerpo.version || "").slice(0, 12) };

    // El celular es respaldo: si la PC latió hace poco, queda en espera y no se guarda nada de lo que mande
    if (fuente === "celu") {
      const fresca = await configPuente(true);
      if (ahora - Number(fresca?.latidoPc || 0) < PC_VIVA_MS) {
        if (cuerpo.latido) await escribir("config/puente", { ...latido, activo: "pc" });
        return Response.json({ ok: true, espera: true });
      }
    }
    if (cuerpo.latido) await escribir("config/puente", { ...latido, activo: fuente });
    if (cuerpo.accion === "reclamar") return Response.json(await reclamar(cuerpo, ahora));
    if (cuerpo.accion === "resultado") return Response.json(await resultado(cuerpo, ahora));
    if (cuerpo.accion === "miniaturas") return Response.json(await guardarMiniaturas(cuerpo, ahora));

    const maquinas = (Array.isArray(cuerpo.maquinas) ? cuerpo.maquinas : []).slice(0, 12).map(limpiarMaquina).filter(Boolean);
    let cerrados = 0;
    const avisos = [];
    if (maquinas.length) {
      const lista = await impresoras();
      for (const m of maquinas) {
        const printer = impresoraDe(m, lista);
        const { antes, id, ...datos } = m;
        // ultimaFin: cuándo terminó (o se canceló) la última impresión, para no arrancar una programada con la pieza en la cama.
        // Si el puente recién arranca y la encuentra terminada, no se sabe cuándo fue: se toma ahora (mejor no arrancar que chocar).
        const fin = (m.estado === "terminada" || m.estado === "cancelada") && (OCUPADA.has(antes) || antes == null) ? { ultimaFin: ahora } : {};
        await escribir(`maquinas/${id}`, { ...datos, printer, at: ahora, fuente, ...fin, ...(antes !== m.estado ? { cambioAt: ahora, estadoAntes: antes } : {}) });
        // Lo que sigue no tumba toda la respuesta: si fallara, el puente reenviaría y volvería a escribir la máquina
        try {
        let jobId = null;
        let trabajos = [];
        if (printer && terminoAhora(m)) {
          trabajos = await trabajosImprimiendo(printer);
          for (const j of trabajos) {
            const cambios = cierreDe(j, m, ahora);
            if (cambios && await escribir(`jobs/${j.id}`, cambios, j._updateTime)) { cerrados++; jobId = j.id; }
          }
        } else if (printer && m.antes !== m.estado && ["pausada", "cancelada"].includes(m.estado)) {
          trabajos = await trabajosImprimiendo(printer).catch(() => []);
        }
        const imp = impresionDe(m, printer, ahora);
        if (imp) {
          await escribir(`impresiones/${imp.id}`, { ...imp.datos, jobId });
          // Cuenta una sola vez aunque la PC y el celu manden lo mismo: solo quien la registró primero (el doc no tenía "contada")
          const seg = imp.datos.seg || Math.round((imp.datos.fin - imp.datos.inicio) / 1000);
          if (printer && seg > 0 && seg < 7 * 86400) {
            const previo = await leerDoc(`impresiones/${imp.id}`);
            if (previo && !previo.contada) { await escribir(`impresiones/${imp.id}`, { contada: true }); await sumarHoras(printer, seg, imp.datos.inicio); }
          }
        }
        // Aviso hablado en el parlante (Voice Monkey), si está configurado
        const texto = avisoDeCambio(m, lista.find((p) => p.id === printer), trabajos);
        if (texto) avisos.push(texto);
        } catch (e) { console.error("Puente (después de guardar " + id + "):", e); }
      }
    }
    if (avisos.length) await Promise.all(avisos.map((t) => avisar(t)));
    // Con el latido van las impresiones programadas de los próximos 20 min (el puente las arranca a la hora justa)
    // y si alguien pidió en el Manager actualizar la lista de archivos de las impresoras
    let programadas;
    if (cuerpo.latido && cuerpo.programar) {
      programadas = (await donde("programadas", "estado", "pendiente").catch(() => []))
        .filter((p) => Number(p.hora) <= ahora + 20 * 60000)
        .map((p) => ({ id: p.id, maquina: p.maquina, archivo: p.archivo, ruta: p.ruta || p.archivo, hora: Number(p.hora) }));
    }
    return Response.json({ ok: true, espera: false, cerrados, ...(programadas ? { programadas, listar: Number(cfg.pedirListas) || 0 } : {}) });
  } catch (e) {
    if (/\b429\b|RESOURCE_EXHAUSTED/.test(String(e?.message))) { console.error("Puente: cuota de Firestore agotada"); return Response.json({ error: "cuota de Firestore agotada" }, { status: 503 }); }
    console.error("Puente:", e);
    return Response.json({ error: "No pude guardar: " + e.message }, { status: 500 });
  }
}

// Estado del puente (con la clave): hace cuánto latió cada aparato y qué versión tiene. Sirve para revisar sin abrir el Manager.
export async function GET(request) {
  const clave = new URL(request.url).searchParams.get("clave");
  if (!clave) return Response.json({ ok: true, puente: "WORLD3D", listo: !!process.env.FIREBASE_SERVICE_ACCOUNT });
  try {
    const cfg = await configPuente(true);
    if (!cfg || !mismaClave(clave, cfg.clave)) return Response.json({ error: "clave" }, { status: 401 });
    const hace = (t) => (Number(t) ? Math.round((Date.now() - Number(t)) / 1000) : null);
    const r = await pedir(`${base()}/maquinas?pageSize=20`);
    const maquinas = r.ok ? ((await r.json()).documents || []).map(aObjeto).map((m) => ({ id: m.id, estado: m.estado, camara: m.camara, fuente: m.fuente, haceSeg: hace(m.at) })) : [];
    return Response.json({ ok: true, activo: cfg.activo, pc: { haceSeg: hace(cfg.latidoPc), version: cfg.versionPc }, celu: { haceSeg: hace(cfg.latidoCelu), version: cfg.versionCelu }, maquinas });
  } catch (e) { return Response.json({ error: e.message }, { status: 500 }); }
}
