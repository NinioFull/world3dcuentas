// Pestaña "Web": los pedidos que entran por world3d.com.bo, con un toque pasan a la cola de impresión.
import { useState, useRef } from "react";
import { CreditCard, CheckCircle2, Printer, PartyPopper, FileText, MessageCircle, RefreshCw, Ticket, Truck, X, Globe, ListPlus, Link2, PencilLine, RotateCcw, Send, Undo2 } from "lucide-react";
import { C, STATUS } from "./tema";
import { ESTADO_WEB, numPedido, cotizacionNoAceptada } from "./web";
import { esSoloVale, telWa, mensajeEstado, mensajeSinPago, mensajeRecordatorio } from "./mensajes-estado";

let PRIVADO = false;   // modo privado del Manager: plata y datos de clientes tapados en pantalla
const bs = (n) => PRIVADO ? "Bs. •••" : `Bs. ${Number(n || 0).toFixed(2)}`;
const vNom = (n) => !PRIVADO || !n ? n : String(n).trim().split(/\s+/).map(x => x.charAt(0).toUpperCase() + ".").join(" ");
const vTel = (t) => !PRIVADO || !t ? t : "••• " + String(t).replace(/\D/g, "").slice(-2);
const fecha = (iso) => new Date(iso).toLocaleDateString("es-ES", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const hace = (iso) => { const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000); return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };
const waLink = (p, texto) => { const t = telWa(p.cliente_telefono); return t ? `https://wa.me/${t}?text=${encodeURIComponent(texto)}` : ""; };

const Btn = ({ children, onClick, href, bg = C.bg3, color = C.t1, border = C.bg5, grow, ocupado, label }) => {
  const st = { background: bg, color, border: `1px solid ${border}`, borderRadius: C.rSm, padding: "0 16px", minHeight: 44, minWidth: 44, fontSize:"var(--fs-base)", fontWeight: 800, cursor: ocupado ? "wait" : "pointer", opacity: ocupado ? 0.6 : 1, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, flex: grow ? "1 1 auto" : "none", whiteSpace: "nowrap", transition: "opacity .15s, transform .1s" };
  if (href) return <a href={href} target="_blank" rel="noopener noreferrer" style={st} aria-label={label}>{children}</a>;
  return <button onClick={onClick} disabled={ocupado} aria-busy={ocupado || undefined} aria-label={label} style={st}>{ocupado ? <><Spinner />Guardando…</> : children}</button>;
};
const Spinner = () => (
  <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid currentColor", borderRightColor: "transparent", display: "inline-block", animation: "w3dGira .7s linear infinite" }} />
);

const Seccion = ({ titulo, sub, color, children, vacio, Icono }) => (
  <section style={{ marginBottom: 26 }}>
    <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 10, rowGap: 2, marginBottom: 10 }}>
      <h2 style={{ display: "flex", alignItems: "center", gap: 8, fontSize:"var(--fs-bt)", fontWeight: 900, color, margin: 0 }}>{Icono && <Icono size={18} aria-hidden="true" />}{titulo}{children.length > 0 && <span style={{ fontSize:"var(--fs-sec)", color: C.t3, fontWeight: 700 }}>· {children.length}</span>}</h2>
      {sub && <div style={{ fontSize:"var(--fs-aux)", color: C.t3 }}>{sub}</div>}
    </div>
    {children.length === 0
      ? <div style={{ fontSize:"var(--fs-sec)", color: C.t4, padding: "14px 16px", background: C.bg2, borderRadius: C.rMd, border: `1px dashed ${C.bg4}` }}>{vacio}</div>
      : <div className="cards-grid">{children}</div>}
  </section>
);

export default function WebView({ privado, pedidos, cargando, error, recargar, jobs, printers, pasarACola, anotarDesdeWeb, relacionarConTrabajo, esCotizacionWeb, cotizadas = {}, pasarPrecio, aceptarCotizacion, cancelarConTrabajos, cambiarEstado, goToJob, sesion, salir }) {
  PRIVADO = !!privado;
  const [confirmar, setConfirmar] = useState(null); // {p, estado}
  const [precioDe, setPrecioDe] = useState(null);   // { p, modo: "precio" | "acepto", precio, pago: "todo" | "adelanto" | "nada", adelanto }
  const [relacionar, setRelacionar] = useState(null); // pedido web que se está relacionando con un trabajo ya anotado
  const [buscaRel, setBuscaRel] = useState("");
  const [busca, setBusca] = useState("");
  const [verCerrados, setVerCerrados] = useState(false);
  const [verNoAcep, setVerNoAcep] = useState(false);
  // Un pedido a la vez: mientras se guarda, sus botones quedan bloqueados (evita duplicar trabajos con un doble toque)
  const [ocupados, setOcupados] = useState({});
  const enCurso = useRef(new Set());
  const correr = async (p, fn) => {
    if (enCurso.current.has(p.id)) return;
    enCurso.current.add(p.id); setOcupados(o => ({ ...o, [p.id]: true }));
    try { await fn(); } finally { enCurso.current.delete(p.id); setOcupados(o => { const n = { ...o }; delete n[p.id]; return n; }); }
  };

  const q = busca.trim().toLowerCase();
  const filtra = (p) => !q || numPedido(p).includes(q) || (p.cliente_nombre || "").toLowerCase().includes(q) || (p.cliente_telefono || "").includes(q) || p.items.some(i => (i.nombre || "").toLowerCase().includes(q));
  const lista = pedidos.filter(filtra);
  const compras = lista.filter(p => p.tipo === "compra");
  const esperando = compras.filter(p => p.estado === "enviado");
  const abiertas = lista.filter(p => p.tipo === "cotizacion" && p.estado === "enviado");
  const porResponder = abiertas.filter(p => !cotizadas[p.id]), conPrecio = abiertas.filter(p => cotizadas[p.id]);
  const pagados = lista.filter(p => p.estado === "pago confirmado");
  const produccion = lista.filter(p => p.estado === "en produccion");
  const listos = lista.filter(p => p.estado === "listo");
  const cerrados = lista.filter(p => p.estado === "entregado" || (p.estado === "cancelado" && !cotizacionNoAceptada(p)));
  const noAceptadas = lista.filter(cotizacionNoAceptada);

  const trabajosDe = (p) => jobs.filter(j => j.webPedido === p.id);

  const pedir = (p, estado) => {
    const pagadosE = ["pago confirmado", "en produccion", "listo", "entregado"];
    if (p.tipo === "compra" && !pagadosE.includes(p.estado) && pagadosE.includes(estado)) { setConfirmar({ p, estado }); return; }
    // Si ya tiene trabajos en marcha se cancelan juntos, preguntando qué pasó con la plata
    if (estado === "cancelado" && cancelarConTrabajos && trabajosDe(p).some(j => j.status !== "shipped")) { cancelarConTrabajos(p); return; }
    if (estado === "cancelado") { setConfirmar({ p, estado }); return; }
    correr(p, () => cambiarEstado(p, estado));
  };

  // A qué estado se puede volver si se tocó sin querer. Si el pedido tiene trabajos y ya están en esa etapa,
  // manda la cola: se vuelve atrás desde el trabajo y el pedido lo sigue solo.
  const anteriorDe = (p, tj) => {
    if (p.estado === "cancelado") return [...(Array.isArray(p.historial) ? p.historial : [])].map(h => h?.estado).filter(e => e && e !== "cancelado").pop() || "enviado";
    const lista = tj.every(j => ["done", "shipping", "shipped"].includes(j.status) && (j.jobType !== "design" || j.status === "shipped")), entregada = tj.every(j => j.status === "shipped");
    if (p.estado === "pago confirmado") return tj.length ? null : "enviado";
    if (p.estado === "en produccion") return tj.length ? null : p.tipo === "cotizacion" ? "enviado" : "pago confirmado";
    if (p.estado === "listo") return tj.length && lista ? null : "en produccion";
    if (p.estado === "entregado") return tj.length && entregada ? null : "listo";
    return null;
  };
  const abrirPrecio = (p, modo) => setPrecioDe({ p, modo, precio: Number(p.total) > 0 ? String(Number(p.total)) : "", pago: modo === "acepto" ? "todo" : null, adelanto: "" });

  const Tarjeta = ({ p }) => {
    const e = ESTADO_WEB[p.estado] || ESTADO_WEB.enviado;
    const vale = esSoloVale(p), noAcep = cotizacionNoAceptada(p);
    const estadoTxt = noAcep ? "No aceptada" : p.tipo === "cotizacion" && p.estado === "enviado" ? (cotizadas[p.id] ? `Precio enviado ${hace(cotizadas[p.id].at)}` : "Por responder") : e.label;
    const abierta = p.tipo === "cotizacion" && p.estado === "enviado", cotizada = abierta && !!cotizadas[p.id];
    const tj = trabajosDe(p);
    const hechos = tj.filter(j => ["done", "shipping", "shipped"].includes(j.status)).length;
    const envio = /^Envío a /i.test(p.recepcion || "");
    const oc = !!ocupados[p.id];
    return (
      <div style={{ background: C.bg2, border: `1px solid ${C.bg4}`, borderRadius: C.r, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize:"var(--fs-base)", fontWeight: 900, color: C.t1 }}>{numPedido(p)}</span>
              <span style={{ fontSize:"var(--fs-aux)", fontWeight: 800, color: C.orange, background: C.orangeBg, border: `1px solid ${C.orange}44`, borderRadius: C.rPill, padding: "2px 9px" }}>{estadoTxt}</span>
              {p.tipo === "cotizacion" && <span style={{ fontSize:"var(--fs-aux)", fontWeight: 800, color: C.purple, background: C.purpleBg, borderRadius: C.rPill, padding: "2px 9px" }}>Cotización</span>}
              {vale && <span style={{ fontSize:"var(--fs-aux)", fontWeight: 800, color: C.yellow, background: C.yellowBg, borderRadius: C.rPill, padding: "2px 9px" }}>Vale</span>}
            </div>
            <div style={{ fontSize:"var(--fs-base)", fontWeight: 800, color: C.t1, marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{vNom(p.cliente_nombre) || "Sin nombre"}</div>
            <div style={{ fontSize:"var(--fs-aux)", color: C.t3 }}>{vTel(p.cliente_telefono) || "sin teléfono"} · {fecha(p.creado)} ({hace(p.creado)})</div>
          </div>
          <div style={{ textAlign: "right", flexShrink: 0 }}>
            <div style={{ fontSize:"var(--fs-card)", fontWeight: 900, color: C.green }}>{bs(p.total)}</div>
            {Number(p.vale_monto) > 0 && <div style={{ fontSize:"var(--fs-aux)", color: C.yellow }}>vale −{bs(p.vale_monto)}</div>}
          </div>
        </div>

        <div style={{ background: C.bg1, borderRadius: C.rMd, padding: "10px 12px", marginBottom: 10 }}>
          {p.items.map((it, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize:"var(--fs-sec)", padding: "3px 0", borderBottom: i < p.items.length - 1 ? `1px solid ${C.bg3}` : "none" }}>
              <div style={{ color: C.t2, minWidth: 0 }}>
                <span style={{ color: C.orange, fontWeight: 800 }}>{it.cant || 1}×</span> {it.nombre}
                {it.det && <div style={{ fontSize:"var(--fs-aux)", color: C.t4, whiteSpace: "pre-wrap" }}>{it.det}</div>}
              </div>
              <div style={{ color: C.t3, flexShrink: 0 }}>{bs((Number(it.precio) || 0) * (it.cant || 1))}</div>
            </div>
          ))}
          {p.recepcion && <div style={{ fontSize:"var(--fs-aux)", color: envio ? C.purple : C.t3, marginTop: 6 }}>{PRIVADO ? (envio ? "Envío · dirección oculta" : "Recojo") : p.recepcion}</div>}
          {p.nota && <div style={{ fontSize:"var(--fs-aux)", color: C.t3, marginTop: 3, whiteSpace: "pre-wrap" }}>{PRIVADO ? "Nota oculta (modo privado)" : p.nota}</div>}
          {p.aviso && <div style={{ fontSize:"var(--fs-aux)", color: C.t4, marginTop: 3 }}>Aviso: {p.aviso}</div>}
        </div>

        {tj.length > 0 && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 10 }}>
            {tj.map(j => { const s = STATUS[j.status] || STATUS.pending; return (
              <button key={j.id} onClick={() => goToJob(j.id)} style={{ background: s.bg, border: `1px solid ${s.border}`, color: s.color, borderRadius: C.rPill, padding: "4px 10px", fontSize:"var(--fs-aux)", fontWeight: 800, cursor: "pointer" }}>
                {s.label} · {j.fileName}
              </button>); })}
            <span style={{ fontSize:"var(--fs-aux)", color: C.t4, alignSelf: "center" }}>{hechos}/{tj.length} terminados</span>
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {p.estado === "enviado" && p.tipo === "compra" && <Btn ocupado={oc} onClick={() => pedir(p, "pago confirmado")} bg={C.greenBg} color={C.green} border={C.greenD + "66"} grow><CheckCircle2 size={16} aria-hidden="true" />Pago confirmado</Btn>}
          {abierta && !cotizada && <Btn ocupado={oc} onClick={() => abrirPrecio(p, "precio")} bg={`linear-gradient(135deg,${C.orange},${C.orangeD})`} color="#191513" border="transparent" grow><Send size={16} aria-hidden="true" />Ya le pasé precio</Btn>}
          {abierta && <Btn ocupado={oc} onClick={() => abrirPrecio(p, "acepto")} bg={cotizada ? `linear-gradient(135deg,${C.orange},${C.orangeD})` : C.greenBg} color={cotizada ? "#191513" : C.green} border={cotizada ? "transparent" : C.greenD + "66"} grow><CheckCircle2 size={16} aria-hidden="true" />Aceptó</Btn>}
          {abierta && !cotizada && waLink(p, "") && <Btn href={`https://wa.me/${telWa(p.cliente_telefono)}`} bg={C.waBg} color={C.wa} border={C.wa + "55"}><MessageCircle size={16} aria-hidden="true" />Escribirle</Btn>}
          {cotizada && <Btn ocupado={oc} onClick={() => abrirPrecio(p, "precio")}><PencilLine size={16} aria-hidden="true" />Precio</Btn>}
          {p.estado === "enviado" && (!abierta || cotizada) && <Btn href={waLink(p, p.tipo === "cotizacion" ? mensajeRecordatorio(p) : mensajeSinPago(p))} bg={C.waBg} color={C.wa} border={C.wa + "55"}><MessageCircle size={16} aria-hidden="true" />Recordar</Btn>}
          {p.estado === "pago confirmado" && !vale && tj.length === 0 && (esCotizacionWeb && esCotizacionWeb(p)
            ? <Btn onClick={() => anotarDesdeWeb(p)} bg={`linear-gradient(135deg,${C.orange},${C.orangeD})`} color="#191513" border="transparent" grow><PencilLine size={16} aria-hidden="true" />Anotar trabajo</Btn>
            : <Btn ocupado={oc} onClick={() => correr(p, () => pasarACola(p))} bg={`linear-gradient(135deg,${C.orange},${C.orangeD})`} color="#191513" border="transparent" grow><ListPlus size={16} aria-hidden="true" />Pasar a la cola</Btn>)}
          {["pago confirmado", "en produccion"].includes(p.estado) && !vale && relacionarConTrabajo && <Btn onClick={() => { setBuscaRel(""); setRelacionar(p); }} bg={C.bg3} color={C.t1}><Link2 size={16} aria-hidden="true" />{tj.length ? "Cambiar trabajo" : "Ya lo anoté"}</Btn>}
          {p.estado === "pago confirmado" && vale && <Btn ocupado={oc} onClick={() => pedir(p, "listo")} bg={C.yellowBg} color={C.yellow} border={C.yellow + "55"} grow><Ticket size={16} aria-hidden="true" />Vale emitido</Btn>}
          {p.estado === "en produccion" && <Btn ocupado={oc} onClick={() => pedir(p, "listo")} bg={C.blueBg} color={C.blue} border={C.blueD + "66"} grow><PartyPopper size={16} aria-hidden="true" />Marcar listo</Btn>}
          {p.estado === "listo" && <Btn ocupado={oc} onClick={() => pedir(p, "entregado")} bg={C.tealBg} color={C.teal} border={C.teal + "55"} grow><Truck size={16} aria-hidden="true" />Entregado</Btn>}
          {p.estado !== "enviado" && p.estado !== "cancelado" && <Btn href={waLink(p, mensajeEstado(p, p.estado))} bg={C.waBg} color={C.wa} border={C.wa + "55"}><MessageCircle size={16} aria-hidden="true" />Avisar</Btn>}
          {p.estado === "enviado" && p.tipo === "cotizacion" && <Btn ocupado={oc} label={`Marcar la cotización ${numPedido(p)} como no aceptada`} onClick={() => correr(p, () => cambiarEstado(p, "cancelado"))} bg={C.bg3} color={C.t1}><X size={16} aria-hidden="true" />No aceptada</Btn>}
          {noAcep && <Btn ocupado={oc} label={`Volver a abrir la cotización ${numPedido(p)}`} onClick={() => correr(p, () => cambiarEstado(p, "enviado"))} bg={C.bg3} color={C.t1}><RotateCcw size={16} aria-hidden="true" />Volver a abrir</Btn>}
          {!noAcep && anteriorDe(p, tj) && <Btn ocupado={oc} label={`${numPedido(p)}: volver a ${(ESTADO_WEB[anteriorDe(p, tj)] || {}).label}`} onClick={() => correr(p, () => cambiarEstado(p, anteriorDe(p, tj), true))} color={C.t3}><Undo2 size={16} aria-hidden="true" />{p.estado === "cancelado" ? "Volver a abrir" : `Volver a ${anteriorDe(p, tj) === "enviado" ? "sin pagar" : (ESTADO_WEB[anteriorDe(p, tj)] || {}).label.toLowerCase()}`}</Btn>}
          {(["pago confirmado", "en produccion", "listo"].includes(p.estado) || (p.estado === "enviado" && p.tipo !== "cotizacion")) && <Btn ocupado={oc} label={`Cancelar pedido ${numPedido(p)}`} onClick={() => pedir(p, "cancelado")} bg={C.bg3} color={C.t3}><X size={18} aria-hidden="true" /></Btn>}
        </div>
      </div>
    );
  };

  return (
    <div className="view-pad">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 14, flexWrap: "wrap" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize:"var(--fs-sec-t)", fontWeight: 900, color: C.t1 }}><Globe size={24} color={C.orange} aria-hidden="true" />Pedidos web</div>
          <div style={{ fontSize:"var(--fs-aux)", color: C.t3 }}>world3d.com.bo · {sesion?.user?.email}</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Btn onClick={recargar}><RefreshCw size={16} aria-hidden="true" style={cargando ? { animation: "w3dGira 1s linear infinite" } : undefined} />Actualizar</Btn>
          <Btn onClick={salir} color={C.t3}>Salir</Btn>
        </div>
      </div>
      <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por N°, nombre, teléfono o producto…"
        style={{ width: "100%", padding: "12px 16px", borderRadius: C.rMd, border: `1.5px solid ${C.bg5}`, fontSize:"var(--fs-bt)", color: C.t1, background: C.bg3, outline: "none", marginBottom: 20, fontFamily: "inherit" }} />

      {error && <div style={{ background: C.redBg, border: `1px solid ${C.red}66`, color: C.red, borderRadius: C.rMd, padding: 14, fontSize:"var(--fs-sec)", marginBottom: 16 }}>No se pudieron cargar los pedidos: {error}</div>}

      <Seccion Icono={CreditCard} titulo="Esperando pago" sub="pidieron por QR, verificá en la app del banco" color={C.yellow} vacio="Nadie está esperando que confirmes un pago.">
        {esperando.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <Seccion Icono={FileText} titulo="Cotizaciones por responder" sub="todavía no les pasaste precio" color={C.purple} vacio="No le debés precio a nadie.">
        {porResponder.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <Seccion Icono={Send} titulo="Precio enviado" sub="esperando que el cliente conteste" color={C.purple} vacio="Ninguna cotización esperando respuesta.">
        {conPrecio.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <Seccion Icono={CheckCircle2} titulo="Pagados, por fabricar" sub="un toque y entran a la cola" color={C.green} vacio="Todo lo pagado ya está en la cola.">
        {pagados.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <Seccion Icono={Printer} titulo="En producción" sub="se marcan listos solos cuando terminan sus trabajos" color={C.orange} vacio="Nada de la web en las impresoras ahora.">
        {produccion.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <Seccion Icono={PartyPopper} titulo="Listos para entregar" color={C.blue} vacio="Sin pedidos web listos.">
        {listos.map(p => <Tarjeta key={p.id} p={p} />)}
      </Seccion>
      <button onClick={() => setVerNoAcep(v => !v)} aria-expanded={verNoAcep} style={{ display: "block", minHeight: 44, background: "transparent", border: "none", color: C.t2, fontSize:"var(--fs-sec)", fontWeight: 800, cursor: "pointer", padding: "6px 0", textAlign: "left" }}>
        {verNoAcep ? "▾" : "▸"} Cotizaciones no aceptadas (últimos 30 días) · {noAceptadas.length}
      </button>
      {verNoAcep && <div className="cards-grid" style={{ margin: "10px 0 16px" }}>{noAceptadas.map(p => <Tarjeta key={p.id} p={p} />)}</div>}
      <button onClick={() => setVerCerrados(v => !v)} style={{ background: "transparent", border: "none", color: C.t3, fontSize:"var(--fs-sec)", fontWeight: 800, cursor: "pointer", padding: "6px 0" }}>
        {verCerrados ? "▾" : "▸"} Entregados y cancelados (últimos 30 días) · {cerrados.length}
      </button>
      {verCerrados && <div className="cards-grid" style={{ marginTop: 10 }}>{cerrados.map(p => <Tarjeta key={p.id} p={p} />)}</div>}

      {precioDe && (() => {
        const { p, modo, precio, pago, adelanto } = precioDe, num = (t) => Math.max(0, Number(String(t).replace(",", ".")) || 0);
        const monto = num(precio), adel = pago === "todo" ? monto : pago === "adelanto" ? num(adelanto) : 0;
        const falta = !(monto > 0) ? "Escribí el precio" : pago === "adelanto" && !(adel > 0) ? "Escribí cuánto te dio" : pago === "adelanto" && adel > monto ? "El adelanto es más que el precio" : "";
        const campo = { width: "100%", minHeight: 52, padding: "0 14px", borderRadius: C.rSm, border: `1.5px solid ${C.bg5}`, background: C.bg3, color: C.t1, fontSize: "var(--fs-card)", fontWeight: 800, fontFamily: "inherit", outline: "none" };
        const cerrar = () => setPrecioDe(null);
        const listo = () => { if (falta) return; cerrar(); correr(p, () => modo === "precio" ? pasarPrecio(p, monto) : aceptarCotizacion(p, { precio: monto, adelanto: adel })); };
        return (
          <div className="w3d-fondo" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={e => { if (e.target === e.currentTarget) cerrar(); }}>
            <form role="dialog" aria-modal="true" aria-labelledby="precio-titulo" onSubmit={e => { e.preventDefault(); listo(); }} style={{ background: C.bg2, borderRadius: C.r, padding: "22px 20px", maxWidth: 420, width: "100%", maxHeight: "92vh", overflowY: "auto", border: `1px solid ${C.bg4}` }}>
              <div style={{ fontSize:"var(--fs-aux)", color: C.t3, fontWeight: 800 }}>{numPedido(p)} · {vNom(p.cliente_nombre) || "Sin nombre"}</div>
              <div id="precio-titulo" style={{ fontSize:"var(--fs-card)", fontWeight: 900, color: C.t1, margin: "2px 0 14px" }}>{modo === "precio" ? "¿Qué precio le pasaste?" : "¿Cómo quedaron?"}</div>
              <label style={{ display: "block", fontSize:"var(--fs-sec)", fontWeight: 800, color: C.t2, marginBottom: 14 }}>Precio total (Bs)
                <input autoFocus={!(monto > 0)} inputMode="decimal" value={precio} onChange={e => setPrecioDe({ ...precioDe, precio: e.target.value })} placeholder="150" style={{ ...campo, marginTop: 6 }} />
              </label>
              {modo === "acepto" && <>
                <div style={{ fontSize:"var(--fs-sec)", fontWeight: 800, color: C.t2, marginBottom: 6 }}>¿Ya te pagó?</div>
                <div role="radiogroup" aria-label="Pago" style={{ display: "flex", gap: 6, marginBottom: 12 }}>
                  {[["todo", "Todo"], ["adelanto", "Un adelanto"], ["nada", "Nada aún"]].map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={pago === k} onClick={() => setPrecioDe({ ...precioDe, pago: k })} style={{ flex: 1, minHeight: 48, borderRadius: C.rSm, border: `1.5px solid ${pago === k ? C.orange : C.bg5}`, background: pago === k ? C.orangeBg : C.bg3, color: pago === k ? C.orange : C.t2, fontSize:"var(--fs-sec)", fontWeight: 800, cursor: "pointer" }}>{l}</button>)}
                </div>
                {pago === "adelanto" && <label style={{ display: "block", fontSize:"var(--fs-sec)", fontWeight: 800, color: C.t2, marginBottom: 12 }}>Adelanto (Bs)
                  <input autoFocus inputMode="decimal" value={adelanto} onChange={e => setPrecioDe({ ...precioDe, adelanto: e.target.value })} placeholder={monto > 0 ? String(Math.round(monto / 2)) : "75"} style={{ ...campo, marginTop: 6 }} />
                  {monto > adel && adel > 0 && <span style={{ display: "block", marginTop: 6, color: C.t3, fontWeight: 700 }}>Quedan por cobrar {bs(monto - adel)}</span>}
                </label>}
                {pago !== "nada" && <div style={{ fontSize:"var(--fs-aux)", color: C.t3, marginBottom: 12 }}>Fijate que el dinero ya esté en tu cuenta: las capturas se pueden falsificar.</div>}
              </>}
              <button type="submit" disabled={!!falta} style={{ width: "100%", minHeight: 54, background: falta ? C.bg4 : `linear-gradient(135deg,${C.orange},${C.orangeD})`, color: falta ? C.t3 : "#191513", border: "none", borderRadius: C.rSm, fontSize:"var(--fs-bt)", fontWeight: 900, cursor: falta ? "not-allowed" : "pointer" }}>{falta || (modo === "precio" ? "Guardar" : "Anotar trabajo")}</button>
              {modo === "acepto" && relacionarConTrabajo && <button type="button" onClick={() => { cerrar(); setBuscaRel(""); setRelacionar(p); }} style={{ width: "100%", minHeight: 46, marginTop: 8, background: C.bg3, color: C.t1, border: `1px solid ${C.bg5}`, borderRadius: C.rSm, fontSize:"var(--fs-base)", fontWeight: 800, cursor: "pointer" }}>Ya lo tengo anotado en la cola</button>}
              <button type="button" onClick={cerrar} style={{ width: "100%", minHeight: 44, marginTop: 4, background: "transparent", color: C.t3, border: "none", fontSize:"var(--fs-base)", fontWeight: 700, cursor: "pointer" }}>Volver</button>
            </form>
          </div>
        );
      })()}

      {relacionar && (() => {
        const p = relacionar, dig = (t) => String(t || "").replace(/\D/g, "").slice(-8), tel = dig(p.cliente_telefono);
        const nom = (p.cliente_nombre || "").trim().toLowerCase().split(/\s+/)[0] || "";
        const qq = buscaRel.trim().toLowerCase();
        const puntaje = (j) => (tel && dig(j.clientPhone) === tel ? 2 : 0) + (nom && (j.clientName || "").toLowerCase().includes(nom) ? 1 : 0);
        const cands = jobs.filter(j => !j.webPedido || j.webPedido === p.id)
          .filter(j => !qq || [j.fileName, j.clientName, j.clientPhone, j.notes].some(x => String(x || "").toLowerCase().includes(qq)))
          .map(j => ({ j, s: puntaje(j) }))
          .filter(x => qq || x.s > 0 || Date.now() - (x.j.createdAt || 0) < 21 * 86400000)
          .sort((a, b) => b.s - a.s || (b.j.createdAt || 0) - (a.j.createdAt || 0)).slice(0, 30);
        const automaticos = jobs.filter(j => j.webPedido === p.id);
        return (
          <div role="dialog" aria-modal="true" aria-label={`Relacionar ${numPedido(p)} con un trabajo`} onClick={() => setRelacionar(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: C.bg2, border: `1px solid ${C.bg4}`, borderRadius: C.r, padding: 18, width: "100%", maxWidth: 520, maxHeight: "86vh", display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize:"var(--fs-card)", fontWeight: 900, color: C.t1 }}>¿Con qué trabajo va {numPedido(p)}?</div>
              <div style={{ fontSize:"var(--fs-sec)", color: C.t3 }}>Elige el trabajo que ya anotaste para {p.cliente_nombre || "este cliente"}. El pedido web se moverá con ese trabajo (seguimiento, listo y entregado).{automaticos.length ? " Lo que se creó solo desde la web se quita de la cola (con Deshacer)." : ""}</div>
              <input value={buscaRel} onChange={e => setBuscaRel(e.target.value)} placeholder="Buscar por nombre, cliente o teléfono" style={{ background: C.bg1, border: `1px solid ${C.bg4}`, borderRadius: C.rSm, color: C.t1, padding: "10px 12px", fontSize:"var(--fs-base)" }} />
              <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 6 }}>
                {cands.length === 0 && <div style={{ fontSize:"var(--fs-sec)", color: C.t4, padding: 10 }}>No encontré trabajos de este cliente. Busca por nombre o usa «Anotar trabajo».</div>}
                {cands.map(({ j, s }) => { const st = STATUS[j.status] || STATUS.pending, ya = j.webPedido === p.id; return (
                  <button key={j.id} disabled={ya} onClick={async () => { setRelacionar(null); await correr(p, () => relacionarConTrabajo(p, j)); }} style={{ textAlign: "left", background: ya ? C.bg3 : C.bg1, border: `1px solid ${s > 1 ? C.orange + "88" : C.bg4}`, borderRadius: C.rMd, padding: "10px 12px", cursor: ya ? "default" : "pointer", color: C.t1, display: "flex", justifyContent: "space-between", gap: 10 }}>
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: "block", fontWeight: 800, fontSize:"var(--fs-base)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{j.fileName}</span>
                      <span style={{ display: "block", fontSize:"var(--fs-aux)", color: C.t3 }}>{j.clientName || "sin cliente"}{j.clientPhone ? " · " + j.clientPhone : ""}{Number(j.price) > 0 ? " · " + bs(j.price) : ""}{ya ? " · ya está relacionado" : ""}</span>
                    </span>
                    <span style={{ fontSize:"var(--fs-aux)", fontWeight: 800, color: st.color, background: st.bg, borderRadius: C.rPill, padding: "2px 9px", alignSelf: "center", flexShrink: 0 }}>{st.label}</span>
                  </button>); })}
              </div>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><Btn onClick={() => setRelacionar(null)}>Cancelar</Btn></div>
            </div>
          </div>
        );
      })()}

      {confirmar && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.85)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={e => { if (e.target === e.currentTarget) setConfirmar(null); }}>
          <div style={{ background: C.bg2, borderRadius: C.r, padding: 24, maxWidth: 420, width: "100%", border: `1px solid ${C.bg4}` }}>
            <div style={{ fontSize:"var(--fs-card)", fontWeight: 900, color: C.t1, marginBottom: 8 }}>
              {confirmar.estado === "cancelado" ? "¿Cancelar el pedido?" : "¿Ya viste el dinero?"}
            </div>
            <div style={{ fontSize:"var(--fs-base)", color: C.t2, lineHeight: 1.5, marginBottom: 20 }}>
              {confirmar.estado === "cancelado"
                ? `El pedido ${numPedido(confirmar.p)} de ${confirmar.p.cliente_nombre || "este cliente"} queda cancelado. Si tenía un vale, el saldo se devuelve solo.`
                : `Confirmá que ${bs(confirmar.p.total)} del pedido ${numPedido(confirmar.p)} ya aparece en tu app del banco. Las capturas de comprobante se pueden falsificar.`}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <Btn onClick={() => setConfirmar(null)} grow>Volver</Btn>
              <Btn onClick={() => { const { p: cp, estado: ce } = confirmar; setConfirmar(null); correr(cp, () => cambiarEstado(cp, ce)); }} bg={confirmar.estado === "cancelado" ? C.redBg : C.greenBg} color={confirmar.estado === "cancelado" ? C.red : C.green} border="transparent" grow>
                {confirmar.estado === "cancelado" ? "Sí, cancelar" : "Sí, lo vi"}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
