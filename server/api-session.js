import { createHash, randomBytes } from "node:crypto";
import { fail, loadUser, publicUser } from "./core.js";

const tokenLifetime = 8 * 3600000;

function sessionId(token) {
  return "api:" + createHash("sha256").update(token).digest("hex");
}

export async function issueApiSession(req, user) {
  const token = randomBytes(32).toString("base64url");
  const expires = new Date(Date.now() + tokenLifetime).toISOString();
  const data = {
    uid: user.id,
    version: user.auth_version,
    cookie: { expires },
  };
  await new Promise((resolve, reject) =>
    req.sessionStore.set(sessionId(token), data, (error) =>
      error ? reject(error) : resolve(),
    ),
  );
  return { token, tipo: "Bearer", vence_en: expires, user: publicUser(user) };
}

export async function authenticateApiSession(req, res, next) {
  const authorization = req.get("authorization");
  if (authorization === undefined) return next();
  const token = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(authorization)?.[1];
  if (!token) fail(401, "Token de autenticación no válido.");
  const id = sessionId(token);
  const session = await new Promise((resolve, reject) =>
    req.sessionStore.get(id, (error, value) =>
      error ? reject(error) : resolve(value),
    ),
  );
  if (!session?.uid || !(Date.parse(session.cookie?.expires) > Date.now()))
    fail(401, "La sesión de la API expiró o no existe.");
  const user = await loadUser(session.uid);
  if (!user?.activo || user.auth_version !== session.version)
    fail(401, "La sesión de la API ya no está disponible.");
  req.apiSessionId = id;
  req.user = user;
  next();
}
