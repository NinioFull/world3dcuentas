// Acceso a la base de la cola.
// Normal: Firebase Firestore. Modo demo (REACT_APP_DEMO=1): una base de ejemplo en memoria,
// para probar el diseño sin tocar ni poder romper la cola real.
import * as fs from "firebase/firestore";

const DEMO = process.env.REACT_APP_DEMO === "1";

// ── Base de ejemplo ──
const ahora = Date.now(), h = 3600000;
const memoria = {
  printers: {
    p1: { name: "Creality K1 Max", type: "FDM", brand: "Creality", connected: true, img: "", imgBg: "#1e1e1e" },
    p2: { name: "Creality Hi 1", type: "FDM", brand: "Creality", connected: true, img: "", imgBg: "#1e1e1e" },
    p3: { name: "Elegoo Centauri Carbon 2", type: "FDM", brand: "Elegoo", connected: true, img: "", imgBg: "#1e1e1e" },
    p4: { name: "Creality LD-002R", type: "Resina", brand: "Creality", connected: false, img: "", imgBg: "#000" },
  },
  jobs: {
    j1: { fileName: "PortaMochilas", printer: "p3", material: "PETG", color: "Blanco", weight: 25, duration: 180, remaining: 180, runStart: ahora - 70 * 60000, status: "printing", quantity: 12, price: 288, unitPrice: 24, deposit: 100, clientName: "José Luis Moya", clientPhone: "+591 79060710", createdAt: ahora - 5 * h, startedAt: ahora - 70 * 60000, priority: 1, deliveryAt: ahora + 3 * h },
    j2: { fileName: "Soporte de mando de Pikachu", printer: "p1", material: "PLA", color: "Amarillo", weight: 60, duration: 140, remaining: 140, runStart: ahora - 20 * 60000, status: "printing", quantity: 2, price: 160, unitPrice: 80, deposit: 160, clientName: "Jorge Mamani", clientPhone: "77788899", createdAt: ahora - 3 * h, startedAt: ahora - 20 * 60000, priority: 2 },
    j3: { fileName: "Trofeo de pádel", printer: "p1", material: "PLA", color: "Dorado impreso en 3D", weight: 90, duration: 210, remaining: 210, status: "pending", quantity: 4, price: 420, unitPrice: 105, deposit: 200, clientName: "Club Pádel Norte", clientPhone: "70123456", createdAt: ahora - 2 * h, priority: 3, deliveryAt: ahora - 2 * h },
    j4: { fileName: "Llavero personalizado LEO", printer: "p2", material: "PLA", color: "Negro", weight: 0, duration: 35, remaining: 35, status: "pending", quantity: 1, price: 45, unitPrice: 45, deposit: 45, clientName: "Ana Rojas", clientPhone: "68855443", createdAt: ahora - h, priority: 4, deliveryAt: ahora + 20 * h, webPedido: 116, notes: "Pedido web #00116 · Envío a Cochabamba (por pagar)" },
    j5: { fileName: "Figura de capibara 12cm", printer: "p2", material: "PLA", color: "Café", weight: 70, duration: 0, remaining: 0, status: "done", quantity: 2, price: 120, unitPrice: 60, deposit: 60, clientName: "María Pérez", clientPhone: "76543210", createdAt: ahora - 30 * h, endedAt: ahora - 4 * h, priority: 5, deliveryAt: ahora + 2 * h },
    j6: { fileName: "Organizador de cafetería", printer: "p1", material: "PETG", color: "Rojo", weight: 140, duration: 0, remaining: 0, status: "shipping", quantity: 1, price: 95, unitPrice: 95, deposit: 95, clientName: "Carla Suárez", clientPhone: "70011223", createdAt: ahora - 150 * h, endedAt: ahora - 100 * h, priority: 6 },
    m1: { fileName: "Llavero corazón", printer: "p2", material: "PLA", color: "Rojo", weight: 6, duration: 30, remaining: 30, status: "pending", quantity: 5, price: 75, unitPrice: 15, clientName: "Lucía Vargas", clientPhone: "70555111", createdAt: ahora - 3 * h, priority: 20, orderId: "order_demo" },
    m2: { fileName: "Porta celular", printer: "p2", material: "PLA", color: "Negro", weight: 30, duration: 90, remaining: 90, status: "pending", quantity: 1, price: 40, unitPrice: 40, clientName: "Lucía Vargas", clientPhone: "70555111", createdAt: ahora - 3 * h, priority: 21, orderId: "order_demo" },
    j10: { fileName: "Maceta geométrica", printer: "p3", material: "PLA", color: "Blanco", weight: 60, duration: 0, remaining: 0, status: "shipped", debe: true, quantity: 1, price: 80, unitPrice: 80, deposit: 30, clientName: "Carla Suárez", clientPhone: "70011223", createdAt: ahora - 120 * h, endedAt: ahora - 100 * h, shippedAt: ahora - 48 * h, priority: 10 },
    j7: { fileName: "Busto de Vecna pintado", printer: "", jobType: "design", material: "", color: "", weight: 0, duration: 240, remaining: 240, status: "pending", quantity: 1, price: 350, unitPrice: 350, deposit: 150, clientName: "Luis Vaca", clientPhone: "71234567", createdAt: ahora - 8 * h, priority: 7 },
    j9: { fileName: "Llaveros con logo", printer: "p2", material: "PLA", color: "Negro", weight: 8, duration: 20, remaining: 0, status: "shipped", quantity: 10, price: 150, unitPrice: 15, deposit: 50, clientName: "Jose Luis Moya", clientPhone: "79060710", createdAt: ahora - 200 * h, shippedAt: ahora - 2 * h, priority: 9 },
    j8: { fileName: "Cortagalletas hombre de jengibre", printer: "p2", material: "PLA", color: "Blanco", weight: 15, duration: 0, remaining: 0, status: "shipped", quantity: 6, price: 90, unitPrice: 15, deposit: 90, clientName: "Repostería Dulce", clientPhone: "77001122", createdAt: ahora - 100 * h, endedAt: ahora - 90 * h, shippedAt: ahora - 80 * h, priority: 8 },
  },
  products: {
    pr1: { name: "Organizador de cafetería", price: "95", duration: "300", weight: "140", material: "PETG", color: "Rojo", category: "Hogar" },
    pr2: { name: "Soporte de mando de Pikachu", price: "80", duration: "70", weight: "30", material: "PLA", color: "Amarillo", category: "Gamer" },
  },
  stock: {},
  fallas: { f1: { jobId: "j2", fileName: "Soporte de mando de Pikachu", printer: "p1", material: "PLA", motivo: "Se despegó / warping", gramos: 35, minutos: 50, costo: 7.37, at: Date.now() - 26 * 3600000 } },
  config: { matCosts: { PLA: 160, PETG: 180 } },
};
// Historial grande como el real (unos 380 entregados) para probar que las listas largas no traben
for (let i = 0; i < 380; i++) {
  const t = ahora - (i + 3) * 20 * h;
  memoria.jobs["h" + i] = { fileName: ["Trofeo", "Llavero", "Soporte de mando", "Organizador", "Figura"][i % 5] + " #" + i, printer: ["p1", "p2", "p3"][i % 3], material: "PLA", color: "Negro", weight: 20, duration: 60, remaining: 0, status: "shipped", quantity: 1 + (i % 4), price: 50 + (i % 7) * 10, unitPrice: 50, deposit: 50, clientName: i < 300 ? "Cliente " + (i % 60) : "Antiguo " + (i % 8), clientPhone: i < 300 ? "7" + String(1000000 + (i % 60)) : "6" + String(1000000 + (i % 8)), createdAt: t, endedAt: t + h, shippedAt: t + 2 * h, priority: 100 + i };
}
// Puente de impresoras: impresiones de la última semana y tiempos reales de dos productos (para probar Stats y Productos)
memoria.impresiones = {};
// Una impresión programada para dentro de 3 h en la K1 Max (ahora imprimiendo: hay que retirar la pieza antes)
memoria.programadas = { pr1: { maquina: "creality-k1max", printer: "p1", archivo: "K1M_Trofeo_padel_PLA_3h30m.gcode", ruta: "/usr/data/printer_data/gcodes/K1M_Trofeo_padel_PLA_3h30m.gcode", hora: Math.ceil((ahora + 3 * h) / 300000) * 300000, camaOk: ahora - h, estado: "pendiente", creado: ahora - h, jobId: "j3", pedido: "Trofeo de pádel", porPlaca: 2 } };
for (let d = 0; d < 7; d++) for (const [pid, mq, hs] of [["p1", "creality-k1max", 9], ["p2", "creality-hi-7c1d", 6], ["p3", "elegoo-CC2DEMO", 3]]) {
  const ini = ahora - (d + 1) * 24 * h + 8 * h;
  memoria.impresiones[`${mq}-${d}`] = { maquina: mq, printer: pid, archivo: "demo", inicio: ini, fin: ini + hs * h, seg: hs * 3600, estado: d === 3 && pid === "p3" ? "cancelada" : "terminada" };
}
for (let i = 0; i < 4; i++) memoria.jobs["r" + i] = { fileName: "Soporte de mando de Pikachu", printer: "p1", material: "PLA", weight: 30, duration: 70, quantity: 2, remaining: 0, status: "shipped", finImpresora: true, minReales: 166 + i * 4, gramosReales: 70 + i, createdAt: ahora - (i + 2) * 30 * h, endedAt: ahora - (i + 2) * 28 * h, shippedAt: ahora - (i + 2) * 27 * h, price: 160, deposit: 160 };
// Zonas de ejemplo para el mapa de clientes
{ const zs = ["Equipetrol", "Plan 3000", "Norte (Banzer)", "Cochabamba", "Equipetrol", "Urubó / Porongo", "Centro (dentro del 2do anillo)", "Montero", "Sur (Santos Dumont)"];
  Object.values(memoria.jobs).forEach((j, i) => { if (j.clientName && i % 4 !== 3) j.zona = zs[i % zs.length]; }); }
// Miniaturas de ejemplo de los archivos de las impresoras (en la real las sube el puente)
{ const svg = (cuerpo) => "data:image/svg+xml;base64," + btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" fill="#2b2b2b"/>${cuerpo}</svg>`);
  memoria.miniaturas = {
    d0d0d0d0d0d0d0d0d0d0d0d1: { img: svg('<rect x="30" y="64" width="36" height="10" fill="#F1841B"/><rect x="44" y="34" width="8" height="30" fill="#F1841B"/><circle cx="48" cy="26" r="14" fill="#F1841B"/>') },
    d0d0d0d0d0d0d0d0d0d0d0d2: { img: svg('<path d="M20 70 L48 20 L76 70 Z" fill="#E9521E"/>') },
    d0d0d0d0d0d0d0d0d0d0d0d3: { img: svg('<rect x="22" y="30" width="52" height="40" rx="6" fill="#9C8E85"/>') },
  }; }
let sec = 100;
const oyentes = [];
const avisar = (col) => oyentes.filter(o => o.col === col).forEach(o => o.cb(foto(col)));
const foto = (col) => ({ docs: Object.entries(memoria[col] || {}).map(([id, d]) => ({ id, data: () => ({ ...d }) })) });

// Sin conexión: la cola se guarda en el dispositivo (IndexedDB). Si se corta el wifi del taller se sigue viendo
// y lo que tocás se guarda al instante; se sube solo cuando vuelve la señal. Funciona aunque haya varias pestañas abiertas.
export const getFirestore = DEMO ? () => ({ demo: true }) : (app) => {
  try {
    // App instalada (iPad/celu, pantalla de inicio): hay una sola ventana, así que toma el control del caché al
    // instante. Con varias pestañas iOS a veces deja "tomado" el caché por una ventana que cerró de golpe y la
    // nueva espera antes de conectarse.
    const instalada = (typeof window !== "undefined") && ((window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true);
    const tabManager = instalada ? fs.persistentSingleTabManager({ forceOwnership: true }) : fs.persistentMultipleTabManager();
    return fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager }) });
  } catch (e) {
    return fs.getFirestore(app);   // ya estaba iniciada (recarga en caliente) o el navegador no permite guardar
  }
};
// Firestore aplica el cambio en el dispositivo al instante, pero la promesa espera al servidor.
// Sin conexión eso es "para siempre": damos por guardado a los 1,5 s y el envío sigue en segundo plano.
const sinEsperarRed = (p) => Promise.race([p, new Promise(r => setTimeout(r, 1500))]).catch(e => { console.error("No se pudo guardar:", e); throw e; });
export const collection = DEMO ? (_db, col) => ({ col }) : fs.collection;
export const doc = DEMO ? (_db, col, id) => ({ col, id }) : fs.doc;
export const onSnapshot = DEMO
  ? (ref, a, b) => { const cb = typeof a === "function" ? a : b; const o = { col: ref.col, cb }; oyentes.push(o); setTimeout(() => cb(foto(ref.col)), 50); return () => oyentes.splice(oyentes.indexOf(o), 1); }
  : fs.onSnapshot;
// Transacción: lee del servidor y escribe solo si el dato sigue igual. Sin conexión falla y no escribe nada.
export const runTransaction = DEMO
  ? async (_db, fn) => fn({
      get: async (ref) => { const d = (memoria[ref.col] || {})[ref.id]; return { exists: () => !!d, data: () => ({ ...d }) }; },
      update: (ref, data) => { const c = memoria[ref.col] || {}; c[ref.id] = { ...(c[ref.id] || {}), ...data }; avisar(ref.col); },
    })
  : fs.runTransaction;
export const addDoc = DEMO
  ? async (ref, data) => { const id = "d" + (++sec); (memoria[ref.col] = memoria[ref.col] || {})[id] = data; avisar(ref.col); return { id }; }
  : (ref, data) => { const r = fs.doc(ref); return sinEsperarRed(fs.setDoc(r, data)).then(() => r); };  // id generado en el dispositivo
// Aviso de escritura: el Manager lo usa para mantener al día su copia local del historial (pedidos entregados
// hace tiempo), que no se escucha en vivo para no gastar lecturas.
let alEscribirFn = null;
export const alEscribir = (fn) => { alEscribirFn = fn; };
const escrito = (tipo, ref, data) => { try { if (alEscribirFn && ref && (ref.col || ref.path)) alEscribirFn(tipo, ref.col || ref.path.split("/")[0], ref.id, data); } catch (e) {} };
export const setDoc = DEMO
  ? async (ref, data) => { (memoria[ref.col] = memoria[ref.col] || {})[ref.id] = data; avisar(ref.col); }
  : (...a) => { escrito("set", a[0], a[1]); return sinEsperarRed(fs.setDoc(...a)); };
export const updateDoc = DEMO
  ? async (ref, data) => { const c = memoria[ref.col] || {}; c[ref.id] = { ...(c[ref.id] || {}), ...data }; avisar(ref.col); }
  : (...a) => { escrito("update", a[0], a[1]); return sinEsperarRed(fs.updateDoc(...a)); };
// Un documento de una vez: primero el guardado en el aparato (no gasta lecturas), si no, del servidor. null si no existe.
export const leerUno = DEMO
  ? async (ref) => { const d = (memoria[ref.col] || {})[ref.id]; return d ? { ...d } : null; }
  : async (ref) => {
      try { const c = await fs.getDocFromCache(ref); if (c.exists()) return c.data(); } catch (e) {}
      const d = await fs.getDoc(ref);
      return d.exists() ? d.data() : null;
    };
// Consultas con filtro (en demo se ignora el filtro: la base de ejemplo es chica)
export const query = DEMO ? (ref) => ref : fs.query;
export const where = DEMO ? () => null : fs.where;
// Lectura de una vez (sin escuchar). En demo devuelve todo lo de la colección.
export const getDocs = DEMO ? async (ref) => foto(ref.col) : fs.getDocs;
export const deleteDoc = DEMO
  ? async (ref) => { delete (memoria[ref.col] || {})[ref.id]; avisar(ref.col); }
  : (...a) => { escrito("delete", a[0]); return sinEsperarRed(fs.deleteDoc(...a)); };
