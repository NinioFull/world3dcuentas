// Quién está llamando: solo la cuenta del taller puede usar las funciones que gastan claves (Claude, transcripción).
// Mismo control que api/voz.mjs: se valida el token de Firebase que trae la sesión del Manager.
const FIREBASE_WEB_KEY = "AIzaSyCZ2MG8VEPL7WcLQCojJk4Ola3SUkkud70";   // clave pública del proyecto (la misma del Manager)
const ADMIN = ["world3dbo@gmail.com"];                               // igual que firestore.rules

export async function usuarioDe(idToken) {
  if (!idToken) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${FIREBASE_WEB_KEY}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idToken }),
  });
  if (!r.ok) return null;
  const u = (await r.json()).users?.[0];
  return u && u.emailVerified && ADMIN.includes(String(u.email).toLowerCase()) ? u : null;
}
