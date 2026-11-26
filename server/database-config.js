const boliviaOffset = "-04:00";
export const setBoliviaTimeZone = `SET SESSION time_zone = '${boliviaOffset}'`;

process.env.TZ = "America/La_Paz";

export function databaseConnectionOptions(env = process.env) {
  return {
    host: env.DB_HOST || "127.0.0.1",
    port: Number(env.DB_PORT || 3306),
    database: env.DB_NAME || "orbit",
    user: env.DB_USER || "orbit_app",
    password: env.DB_PASSWORD || "",
    timezone: boliviaOffset,
    ssl:
      env.DB_TLS === "true"
        ? { rejectUnauthorized: true, verifyIdentity: true }
        : undefined,
  };
}
