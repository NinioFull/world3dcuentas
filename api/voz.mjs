// Control por voz del Manager con Claude.
// El Manager manda lo que dijiste (ya pasado a texto en el navegador) y un resumen de los pedidos activos;
// Claude devuelve QUÉ HARÍA (cambios de estado, un pedido nuevo, una respuesta o una pregunta). Acá no se guarda
// nada: el Manager muestra la propuesta y recién al tocar "Confirmar" lo hace con la sesión del usuario.
// Variable en Vercel: ANTHROPIC_API_KEY (console.anthropic.com → API Keys). Sin ella responde 503 { falta: "clave" }.
// Sonnet: razona mejor las preguntas de planificación ("¿me da tiempo para…?"). Cuesta ~1 centavo de dólar por orden.
const MODELO = "claude-sonnet-5-5";
const FIREBASE_WEB_KEY = "AIzaSyCZ2MG8VEPL7WcLQCojJk4Ola3SUkkud70";   // clave pública del proyecto (la misma del Manager)
const ADMIN = ["world3dbo@gmail.com"];                               // igual que firestore.rules

// Solo la cuenta del taller puede usarlo (así nadie gasta la clave de Claude desde afuera)
async function usuarioDe(idToken) {
  if (!idToken) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken }),
  });
  if (!r.ok) return null;
  const u = (await r.json()).users?.[0];
  return u && u.emailVerified && ADMIN.includes(String(u.email).toLowerCase()) ? u : null;
}

const ESTADOS = ["listo", "entregado", "para_envio", "imprimiendo", "pausado", "en_cola"];
const HERRAMIENTAS = [
  { name: "cambiar_estado", description: "Cambia el estado de uno o más pedidos que YA existen en la lista. Usá siempre el id exacto de la lista.",
    input_schema: { type: "object", properties: { cambios: { type: "array", items: { type: "object", properties: {
      id: { type: "string", description: "id del pedido, tal cual figura en la lista" },
      estado: { type: "string", enum: ESTADOS, description: "listo = terminado de imprimir; entregado = el cliente ya lo recogió o se le entregó; para_envio = listo para mandar por delivery/envío; imprimiendo = empezar a imprimir; pausado; en_cola = volver a la cola" },
    }, required: ["id", "estado"] } } }, required: ["cambios"] } },
  { name: "nuevo_pedido", description: "Anota un pedido nuevo. Si el producto se parece a uno del catálogo, usá producto_id. No inventes precios ni datos que no se dijeron.",
    input_schema: { type: "object", properties: {
      producto: { type: "string", description: "qué es (nombre del trabajo)" }, producto_id: { type: "string", description: "id del producto del catálogo, si corresponde" },
      cliente: { type: "string" }, telefono: { type: "string" }, cantidad: { type: "integer" },
      precio_unitario: { type: "number", description: "en Bs, solo si se dijo" }, adelanto: { type: "number", description: "en Bs, solo si se dijo" },
      entrega: { type: "string", description: "fecha y hora de entrega en ISO 8601 con zona -04:00, solo si se dijo" },
      material: { type: "string" }, color: { type: "string" }, impresora_id: { type: "string" }, notas: { type: "string" },
    }, required: ["producto"] } },
  { name: "ir_a", description: "Lleva al usuario a una pantalla del Manager: a un pedido (lo muestra en la Cola resaltado), a la ficha de un cliente, a la cola filtrada o a una sección. Usalo para 'llevame / mostrame / abrí / buscame ...'.",
    input_schema: { type: "object", properties: {
      pedido_id: { type: "string", description: "id del pedido de la lista, si quiere ver un pedido" },
      cliente_pedido_id: { type: "string", description: "id de cualquier pedido de ese cliente, si quiere ver la ficha del cliente" },
      seccion: { type: "string", enum: ["inicio", "cola", "atrasados", "hoy", "web", "envios", "clientes", "estadisticas", "productos", "maquinas", "planificador"], description: "si quiere ir a una sección" },
    } } },
  { name: "responder", description: "Contesta una pregunta sobre el taller con los datos de la lista (qué hay para hoy, qué está atrasado, cuánto debe alguien, etc.). Corto y en español de Bolivia.",
    input_schema: { type: "object", properties: { texto: { type: "string" } }, required: ["texto"] } },
  { name: "preguntar", description: "Si no está claro a qué pedido se refiere (por ejemplo, hay dos pedidos de la misma persona) o falta un dato imprescindible, preguntá. Ofrecé opciones cortas.",
    input_schema: { type: "object", properties: { texto: { type: "string" }, opciones: { type: "array", items: { type: "string" } } }, required: ["texto"] } },
];

export async function POST(req) {
  const clave = process.env.ANTHROPIC_API_KEY;
  let cuerpo; try { cuerpo = await req.json(); } catch (e) { return Response.json({ error: "pedido inválido" }, { status: 400 }); }
  const { texto, idToken, contexto, historial } = cuerpo || {};
  // Lo hablado antes en el mismo panel (para repreguntar). Solo texto, alternando usuario/asistente.
  const previos = (Array.isArray(historial) ? historial : []).slice(-8)
    .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role, content: m.content.slice(0, 1500) }));
  while (previos.length && previos[0].role !== "user") previos.shift();
  if (!(await usuarioDe(idToken))) return Response.json({ error: "sin permiso" }, { status: 401 });
  if (!clave) return Response.json({ error: "Falta la clave de Claude", falta: "clave" }, { status: 503 });
  if (!texto || String(texto).length > 600) return Response.json({ error: "texto vacío o muy largo" }, { status: 400 });

  const ahora = new Date().toLocaleString("es-BO", { timeZone: "America/La_Paz", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const system = `Sos el asistente por voz de WORLD3D Manager, el sistema de pedidos de un taller de impresión 3D en Santa Cruz, Bolivia.
Ahora es ${ahora} (hora de Bolivia, -04:00).
El usuario habla con voseo boliviano y el texto viene de un dictado: puede tener errores (nombres mal escritos, "k uno" = K1, "hai" = Hi).
Tu trabajo: entender qué quiere y llamar SIEMPRE a una herramienta (nunca contestes solo con texto). No se guarda nada sin que el usuario confirme, así que proponé la acción directamente.
Reglas:
- Para pedidos existentes usá SIEMPRE ids de la lista. Si hay más de un pedido que encaja y no se puede saber cuál, usá "preguntar" con opciones (producto · cliente).
- "Ya está listo" = estado listo. "Ya lo recogió / se lo entregué / ya se llevó" = entregado. "Mandalo / va por delivery" = para_envio.
- Para un pedido nuevo, preferí productos del catálogo (producto_id) y no inventes precios ni teléfonos.
- Si dice el día de entrega pero no la hora, usá las 18:00 de ese día.
- Para preguntas, contestá con "responder". Hablás como Claude: natural, con voseo, breve (2 a 4 frases), porque se lee en voz alta.
- Preguntas de planificación ("si pongo ahora a imprimir X, ¿me da para Y?", "¿llego con lo de Juan para el viernes?", "¿qué máquina se libera primero?"): calculá con los datos de "maquinas[].plan" (hora de inicio y fin de cada trabajo en cada máquina), "min_falta" de cada pedido, "entrega", "margen_entre_impresiones_min" y "horario_taller". Decí la respuesta primero (sí / no / justo) y después la cuenta corta (hasta qué hora estaría ocupada la máquina, cuándo terminaría Y, cuánto margen queda con la entrega). Si a un pedido le falta la duración, decilo y estimá con un producto parecido del catálogo si lo hay. Si conviene, sugerí la otra máquina libre.
- Recordá lo que se habló antes en esta charla (mensajes previos) para entender repreguntas.
- "Llevame / mostrame / abrí / buscame el pedido de X" = ir_a con pedido_id (si hay varios de X y no se sabe cuál, preguntá). "La ficha / los datos de X" = ir_a con cliente_pedido_id.
Datos (JSON):
${JSON.stringify(contexto || {}).slice(0, 150000)}`;

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": clave, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model: MODELO, max_tokens: 1500, system, tools: HERRAMIENTAS, tool_choice: { type: "auto" },
      messages: [...previos, { role: "user", content: String(texto) }] }),
  });
  if (!r.ok) { const e = await r.text(); console.error("Claude:", r.status, e.slice(0, 300)); return Response.json({ error: "Claude no respondió", status: r.status }, { status: 502 }); }
  const d = await r.json();
  const acciones = (d.content || []).filter(b => b.type === "tool_use").map(b => ({ tipo: b.name, datos: b.input }));
  // Si contestó con texto en vez de usar una herramienta, se muestra como respuesta
  if (!acciones.length) { const t = (d.content || []).filter(b => b.type === "text").map(b => b.text).join(" ").trim(); if (t) acciones.push({ tipo: "responder", datos: { texto: t } }); }
  return Response.json({ acciones, uso: d.usage });
}
