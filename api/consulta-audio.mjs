// Consultas: pasa a texto un pedazo de la grabación de una charla con un cliente.
// El Manager graba en partes de ~90 s (cada parte es un archivo completo, así nunca pasa el límite de 4,5 MB de Vercel)
// y manda cada una apenas termina, mientras la charla sigue.
//
// Necesita UNA de estas variables en Vercel (Settings > Environment Variables):
//   GROQ_API_KEY    console.groq.com > API Keys. Modelo whisper-large-v3-turbo (el más barato).
//   OPENAI_API_KEY  platform.openai.com > API keys. Modelo gpt-4o-mini-transcribe.
// TRANSCRIPCION_MODELO (opcional) cambia el modelo. Sin ninguna clave, GET dice { transcripcion: null } y el Manager
// usa el dictado del navegador (gratis, pero se corta más).
import { usuarioDe } from "./_admin.mjs";

export const maxDuration = 60;

function proveedor() {
  if (process.env.GROQ_API_KEY) return { nombre: "groq", clave: process.env.GROQ_API_KEY,
    url: "https://api.groq.com/openai/v1/audio/transcriptions", modelo: process.env.TRANSCRIPCION_MODELO || "whisper-large-v3-turbo" };
  if (process.env.OPENAI_API_KEY) return { nombre: "openai", clave: process.env.OPENAI_API_KEY,
    url: "https://api.openai.com/v1/audio/transcriptions", modelo: process.env.TRANSCRIPCION_MODELO || "gpt-4o-mini-transcribe" };
  return null;
}

// ¿Hay transcripción configurada? (no dice nada de la clave, solo el proveedor)
export async function GET() {
  const p = proveedor();
  return Response.json({ transcripcion: p ? p.nombre : null, claude: !!process.env.ANTHROPIC_API_KEY }, { headers: { "cache-control": "no-store" } });
}

// Palabras que suelen aparecer en las charlas del taller (ayuda a que no las escriba mal)
const VOCABULARIO = "WORLD3D, impresión 3D, PLA, PETG, TPU, resina, filamento, llavero, trofeo, figura, busto, maqueta, Bs, bolivianos, centímetros, milímetros, K1 Max, dorado, pintado.";

export async function POST(req) {
  const p = proveedor();
  const idToken = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!(await usuarioDe(idToken))) return Response.json({ error: "sin permiso" }, { status: 401 });
  if (!p) return Response.json({ error: "Falta la clave de transcripción", falta: "clave" }, { status: 503 });

  const tipo = (req.headers.get("content-type") || "audio/mp4").split(";")[0].trim();
  const audio = await req.arrayBuffer();
  if (!audio.byteLength) return Response.json({ error: "audio vacío" }, { status: 400 });
  const ext = tipo.includes("webm") ? "webm" : tipo.includes("ogg") ? "ogg" : tipo.includes("wav") ? "wav" : tipo.includes("mpeg") ? "mp3" : "m4a";
  // Lo último que se dijo en la parte anterior: así no corta palabras ni cambia cómo escribe los nombres
  let anterior = ""; try { anterior = decodeURIComponent(req.headers.get("x-anterior") || "").slice(-400); } catch (e) {}

  const form = new FormData();
  form.append("file", new Blob([audio], { type: tipo }), `parte.${ext}`);
  form.append("model", p.modelo);
  form.append("language", "es");
  form.append("response_format", "json");
  form.append("temperature", "0");
  form.append("prompt", `${VOCABULARIO} ${anterior}`.trim());

  const r = await fetch(p.url, { method: "POST", headers: { authorization: `Bearer ${p.clave}` }, body: form });
  if (!r.ok) { const e = await r.text(); console.error("Transcripción:", p.nombre, r.status, e.slice(0, 300)); return Response.json({ error: "No se pudo transcribir", status: r.status }, { status: 502 }); }
  const d = await r.json();
  return Response.json({ texto: String(d.text || "").trim(), proveedor: p.nombre });
}
