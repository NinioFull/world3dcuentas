// Consultas: Claude lee la charla con el cliente (ya en texto) y arma el resumen para el taller:
// piezas, colores, medidas, partes frágiles, qué pedirle al cliente, sugerencias y lo que no hay que olvidar.
// Acá no se guarda nada: el Manager guarda el resumen en la consulta (Firestore) con la sesión del usuario.
// Usa la misma variable que el control por voz: ANTHROPIC_API_KEY en Vercel.
import { usuarioDe } from "./_admin.mjs";

export const maxDuration = 60;
const MODELO = "claude-sonnet-5-5";

const lista = (descripcion) => ({ type: "array", items: { type: "string" }, description: descripcion });
const HERRAMIENTA = {
  name: "guardar_resumen",
  description: "Guarda el resumen de la consulta. Solo con lo que se dijo en la charla o en las notas; lo que no se dijo queda vacío.",
  input_schema: { type: "object", properties: {
    resumen: { type: "string", description: "2 o 3 frases: qué quiere el cliente y en qué quedaron" },
    piezas: { type: "array", description: "cada cosa que el cliente quiere que se imprima", items: { type: "object", properties: {
      que: { type: "string", description: "nombre corto del trabajo, como se anotaría en la cola (ej: 'Figura de perro salchicha')" },
      producto_id: { type: "string", description: "id del catálogo solo si es claramente ese producto" },
      cantidad: { type: "integer" },
      medidas: { type: "string", description: "alto/ancho/largo o tamaño que se dijo, con unidades" },
      colores: { type: "string" },
      material: { type: "string", description: "PLA, PETG, TPU, resina… solo si se dijo o es imprescindible" },
      detalles: { type: "string", description: "lo particular de esta pieza (pintado, texto, logo, base, imanes…)" },
    }, required: ["que"] } },
    colores: lista("todos los colores que se nombraron"),
    medidas: lista("todas las medidas que se dijeron, con a qué pieza corresponden"),
    partes_fragiles: lista("partes delgadas, finas o que se pueden romper al imprimir, despegar los soportes o en el envío"),
    pedir_al_cliente: lista("lo que hay que pedirle al cliente para avanzar: fotos (de qué ángulo), logo en buena calidad, medidas exactas, textos, confirmación de colores, adelanto…"),
    sugerencias: lista("sugerencias prácticas para el taller: material, escala, partirla en piezas, orientación, soportes, pintado; marcadas como idea, no como algo que el cliente pidió"),
    recordar: lista("datos importantes que no hay que olvidar: para qué es, fecha del evento, gustos del cliente, lo que NO quiere, cómo lo recoge"),
    fecha_entrega: { type: "string", description: "si se dijo para cuándo lo necesita: fecha y hora ISO 8601 con zona -04:00 (si no dijo la hora, 18:00). Si no, vacío" },
    presupuesto: { type: "string", description: "lo que se habló de precio o presupuesto, tal cual. Si no, vacío" },
    telefono: { type: "string", description: "solo si se dijo en la charla" },
    confirmo: { type: "boolean", description: "true solo si en la charla el cliente dejó claro que hace el pedido" },
  }, required: ["resumen", "piezas", "pedir_al_cliente", "sugerencias", "recordar"] },
};

export async function POST(req) {
  const clave = process.env.ANTHROPIC_API_KEY;
  let cuerpo; try { cuerpo = await req.json(); } catch (e) { return Response.json({ error: "pedido inválido" }, { status: 400 }); }
  const { idToken, cliente, transcripcion, notas, catalogo, colores } = cuerpo || {};
  if (!(await usuarioDe(idToken))) return Response.json({ error: "sin permiso" }, { status: 401 });
  if (!clave) return Response.json({ error: "Falta la clave de Claude", falta: "clave" }, { status: 503 });
  const charla = String(transcripcion || "").trim(), apuntes = String(notas || "").trim();
  if (!charla && !apuntes) return Response.json({ error: "No hay nada para resumir" }, { status: 400 });

  const ahora = new Date().toLocaleString("es-BO", { timeZone: "America/La_Paz", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const system = `Sos el asistente de WORLD3D, un estudio de impresión 3D en Santa Cruz de la Sierra, Bolivia (Sebastian, el dueño, atiende a los clientes).
Ahora es ${ahora} (hora de Bolivia, -04:00).
Te paso la transcripción automática de una consulta entre Sebastian y un cliente (${String(cliente || "sin nombre").slice(0, 80)}). No dice quién habla en cada frase y puede tener errores de dictado: deducilo por el contexto.
Equipos del taller: Creality K1 Max y dos Creality Hi (FDM, PLA/PETG/TPU) y una Elegoo LD-002R (resina, piezas chicas y con mucho detalle).
Colores de filamento que hay: ${(Array.isArray(colores) ? colores : []).slice(0, 40).join(", ") || "los de siempre"}.
Tu trabajo: llamar a la herramienta guardar_resumen (siempre, una sola vez y sin escribir texto aparte) con lo que el taller necesita para no olvidarse de nada y seguir el trabajo.
Reglas:
- No inventes: medidas, colores, cantidades, precios y fechas solo si se dijeron. Si algo quedó en duda, ponelo en pedir_al_cliente.
- Escribí corto, en español de Bolivia con voseo, como notas de taller.
- pedir_al_cliente: cosas concretas (ej: "Foto de frente y de perfil del perro", "Logo en PNG o PDF").
- sugerencias: ideas tuyas útiles para imprimir bien; no las presentes como pedido del cliente.
- Si una pieza es claramente un producto del catálogo, poné su producto_id.
Catálogo (id, nombre, precio Bs): ${JSON.stringify((Array.isArray(catalogo) ? catalogo : []).slice(0, 400)).slice(0, 40000)}`;
  const contenido = [charla && `Transcripción de la consulta:\n${charla.slice(0, 80000)}`, apuntes && `Notas que escribió Sebastian:\n${apuntes.slice(0, 5000)}`].filter(Boolean).join("\n\n");

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": clave, "anthropic-version": "2023-06-01" },
    // Este modelo no acepta forzar la herramienta (tool_choice "tool" devuelve 400): se pide en auto y se indica en el prompt.
    body: JSON.stringify({ model: MODELO, max_tokens: 8000, output_config: { effort: "low" }, system, tools: [HERRAMIENTA], tool_choice: { type: "auto" },
      messages: [{ role: "user", content: contenido }] }),
  });
  if (!r.ok) {
    const e = await r.text(); console.error("Claude:", r.status, e.slice(0, 500));
    let detalle = ""; try { detalle = JSON.parse(e)?.error?.message || ""; } catch (_) {}
    return Response.json({ error: "Claude no respondió", status: r.status, detalle: String(detalle).slice(0, 200) }, { status: 502 });
  }
  const d = await r.json();
  if (d.stop_reason === "refusal") return Response.json({ error: "Claude no quiso resumir esta charla", detalle: "refusal" }, { status: 502 });
  const uso = (d.content || []).find(b => b.type === "tool_use" && b.name === HERRAMIENTA.name);
  if (uso && uso.input && typeof uso.input === "object") return Response.json({ resumen: uso.input, uso: d.usage });
  // Si respondió con texto en vez de usar la herramienta, igual se guarda como resumen simple.
  const texto = (d.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim();
  if (!texto) { console.error("Claude sin resumen:", d.stop_reason); return Response.json({ error: "Claude no armó el resumen", detalle: String(d.stop_reason || "") }, { status: 502 }); }
  return Response.json({ resumen: { resumen: texto.slice(0, 4000), piezas: [], pedir_al_cliente: [], sugerencias: [], recordar: [] }, uso: d.usage });
}
