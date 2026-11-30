// Zonas para el mapa de clientes: barrios grandes de Santa Cruz, pueblos cercanos y las capitales del resto del país.
// Las coordenadas son el centro aproximado de cada zona (alcanza para ver de dónde compran más, no son direcciones).
export const ZONAS = [
  // Santa Cruz de la Sierra
  { n: "Centro (dentro del 2do anillo)", lat: -17.7838, lng: -63.1820, sc: true, claves: ["centro", "casco viejo", "1er anillo", "primer anillo", "2do anillo", "segundo anillo", "plaza 24"] },
  { n: "Equipetrol", lat: -17.7660, lng: -63.1960, sc: true, claves: ["equipetrol", "las palmas", "sirari"] },
  { n: "Norte (Banzer)", lat: -17.7380, lng: -63.1700, sc: true, claves: ["norte", "banzer", "cristo redentor", "4to anillo norte"] },
  { n: "Noreste (Beni, Alemana)", lat: -17.7560, lng: -63.1520, sc: true, claves: ["noreste", "av beni", "avenida beni", "alemana", "mutualista"] },
  { n: "Este (Virgen de Cotoca)", lat: -17.7860, lng: -63.1400, sc: true, claves: ["este", "virgen de cotoca", "paragua", "los lotes"] },
  { n: "Plan 3000", lat: -17.8220, lng: -63.1260, sc: true, claves: ["plan 3000", "plan tres mil", "villa 1ro de mayo", "villa primero de mayo"] },
  { n: "Sur (Santos Dumont)", lat: -17.8160, lng: -63.1720, sc: true, claves: ["sur", "santos dumont", "pampa de la isla", "palmasola"] },
  { n: "Suroeste (Doble vía a La Guardia)", lat: -17.8100, lng: -63.2120, sc: true, claves: ["suroeste", "doble via", "la guardia doble", "radial 17"] },
  { n: "Oeste (Roca y Coronado)", lat: -17.7850, lng: -63.2220, sc: true, claves: ["oeste", "roca y coronado", "radial 27", "la chacarilla", "chacarilla", "guapay", "diego lopez"] },
  { n: "Noroeste (Busch)", lat: -17.7520, lng: -63.2080, sc: true, claves: ["noroeste", "busch", "grigota"] },
  { n: "Urubó / Porongo", lat: -17.7520, lng: -63.2450, sc: true, claves: ["urubo", "porongo", "colinas del urubo"] },
  // Alrededores
  { n: "Warnes", lat: -17.5167, lng: -63.1667, cerca: true, claves: ["warnes"] },
  { n: "Montero", lat: -17.3420, lng: -63.2540, cerca: true, claves: ["montero"] },
  { n: "Cotoca", lat: -17.7500, lng: -62.9970, cerca: true, claves: ["cotoca"] },
  { n: "La Guardia", lat: -17.8930, lng: -63.3270, cerca: true, claves: ["la guardia"] },
  { n: "El Torno", lat: -17.9890, lng: -63.3860, cerca: true, claves: ["el torno"] },
  // Resto del país
  { n: "Cochabamba", lat: -17.3895, lng: -66.1568, claves: ["cochabamba", "cbba"] },
  { n: "La Paz / El Alto", lat: -16.5000, lng: -68.1500, claves: ["la paz", "el alto"] },
  { n: "Sucre", lat: -19.0333, lng: -65.2627, claves: ["sucre", "chuquisaca"] },
  { n: "Tarija", lat: -21.5355, lng: -64.7296, claves: ["tarija"] },
  { n: "Oruro", lat: -17.9833, lng: -67.1500, claves: ["oruro"] },
  { n: "Potosí", lat: -19.5836, lng: -65.7531, claves: ["potosi"] },
  { n: "Beni (Trinidad)", lat: -14.8333, lng: -64.9000, claves: ["beni", "trinidad", "riberalta", "guayaramerin"] },
  { n: "Pando (Cobija)", lat: -11.0267, lng: -68.7692, claves: ["pando", "cobija"] },
];

const sinAcentos = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Zona a partir de un texto libre ("Envío a Montero", "Delivery por Yango, zona Equipetrol"...). null si no se reconoce.
// Primero las ciudades y pueblos (más específicos), después los barrios; los puntos cardinales solos van al final.
export function zonaDeTexto(texto) {
  const t = " " + sinAcentos(texto).replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ") + " ";
  if (!t.trim()) return null;
  const orden = [...ZONAS.filter((z) => !z.sc), ...ZONAS.filter((z) => z.sc)];
  const cardinales = new Set(["norte", "sur", "este", "oeste", "noreste", "noroeste", "suroeste", "centro"]);
  for (const z of orden) for (const c of z.claves) if (!cardinales.has(c) && t.includes(" " + c + " ")) return z.n;
  for (const z of orden) for (const c of z.claves) if (cardinales.has(c) && t.includes(" zona " + c + " ")) return z.n;
  return null;
}

export const zonaPorNombre = (n) => ZONAS.find((z) => z.n === n) || null;
