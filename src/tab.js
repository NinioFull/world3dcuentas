// Tab en los formularios (hojas y ventanas que se abren encima de la pantalla).
// Antes el Tab no avanzaba: al abrir un formulario el foco podía quedar en la pantalla de atrás (tapada por el fondo
// oscuro) y el Tab recorría cosas invisibles; en el iPad, además, Safari se salta los botones y las listas.
// Ahora, con un formulario abierto, el Tab pasa de casilla en casilla (también por las listas), Mayús+Tab vuelve,
// nunca se escapa a la pantalla de atrás, y si el bloque siguiente está plegado lo abre y entra a su primera casilla.
// Se escucha en todo el documento: así funciona aunque el foco se haya quedado afuera del formulario.
// Enter en una casilla de una línea hace lo mismo que el Tab (en el iPad con teclado el Tab a veces no llega a la página);
// en la última casilla deja el foco en el botón de guardar, sin guardar solo.
import { flushSync } from "react-dom";

const CAMPOS = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), [data-tab]:not([disabled])';
const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";

// Marca de una hoja de formulario: se le pone {...HOJA_TAB} al contenedor
export const HOJA_TAB = { tabIndex: -1, "data-hoja": "" };

// La hoja donde tiene que moverse el Tab: la del foco, o si el foco quedó atrás, la de la ventana de más arriba
const hojaActiva = (act) => {
  const propia = act && act.closest ? act.closest("[data-hoja]") : null;
  if (propia) return propia;
  const fondos = [...document.querySelectorAll(".w3d-fondo")].filter(visible);
  const arriba = fondos[fondos.length - 1];
  if (!arriba) return null;
  if (act && act !== document.body && arriba.contains(act)) return null;   // otra ventana sin marca: Tab normal
  return arriba.querySelector("[data-hoja]");
};

const UNA_LINEA = /^(text|search|tel|email|url|number)?$/;
const esTab = (e) => e.key === "Tab" || e.keyCode === 9;
const esEnter = (e) => (e.key === "Enter" || e.keyCode === 13) && !e.shiftKey && !e.isComposing && e.keyCode !== 229;

export const moverTab = (e) => {
  if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
  const tab = esTab(e);
  if (!tab && !esEnter(e)) return;
  const act = document.activeElement;
  // Enter solo cuenta en una casilla de una línea que esté dentro de un formulario marcado
  if (!tab && !(act && act.tagName === "INPUT" && UNA_LINEA.test(act.type || "") && !act.getAttribute("list") && act.closest("[data-hoja]"))) return;
  const hoja = hojaActiva(act);
  if (!hoja) return;
  const atras = tab && e.shiftKey;
  const lista = [...hoja.querySelectorAll(CAMPOS)].filter(visible);
  if (!lista.length) return;
  let sig;
  if (!tab) {   // Enter: a la casilla siguiente; en la última, al botón de guardar (sin dar la vuelta)
    const i = lista.indexOf(act);
    sig = i >= 0 && i < lista.length - 1 ? lista[i + 1] : hoja.querySelector('[data-tab="guardar"]:not([disabled])');
    if (!sig || !visible(sig)) return;
  } else if (lista.includes(act)) sig = lista[(lista.indexOf(act) + (atras ? -1 : 1) + lista.length) % lista.length];
  else if (act && hoja.contains(act) && act !== hoja) {   // foco en un botón u otra cosa de la hoja: la casilla que sigue
    const despues = (el) => !!(act.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    sig = atras ? [...lista].reverse().find(el => !despues(el)) || lista[lista.length - 1] : lista.find(despues) || lista[0];
  } else sig = atras ? lista[lista.length - 1] : lista[0];
  e.preventDefault();
  if (sig.dataset.tab === "abrir") {   // bloque plegado: abrirlo y entrar a su primera (o última) casilla
    flushSync(() => sig.click());
    const dentro = [...(sig.parentElement?.querySelectorAll(CAMPOS) || [])].filter(el => el !== sig && visible(el));
    (atras ? dentro[dentro.length - 1] : dentro[0] || sig).focus();
    return;
  }
  sig.focus();
  if (sig.select && sig.tagName === "INPUT" && UNA_LINEA.test(sig.type || "")) { try { sig.select(); } catch (_) {} }
};

export const instalarTab = () => {
  document.addEventListener("keydown", moverTab, true);
  return () => document.removeEventListener("keydown", moverTab, true);
};
