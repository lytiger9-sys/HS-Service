import dotenv from "dotenv";

dotenv.config();

function readRequired(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required in the environment`);
  }
  return value;
}

function readNumber(name, fallback) {
  const raw = process.env[name];
  if (raw == null || raw.trim() === "") {
    return fallback;
  }

  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`${name} must be a valid number`);
  }

  return value;
}

function readBoolean(name, fallback = false) {
  const raw = process.env[name];
  if (raw == null || raw.trim() === "") {
    return fallback;
  }

  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

function readWebHost() {
  if (process.env.PORT || process.env.RENDER || process.env.RENDER_SERVICE_ID) return "0.0.0.0";
  const raw = process.env.WEB_HOST?.trim();
  if (!raw) return "0.0.0.0";
  if (!/^https?:\/\//i.test(raw)) return raw.replace(/\/+$/, "");

  return "0.0.0.0";
}

export function loadConfig() {
  return {
    botName: process.env.BOT_NAME?.trim() || "VC 종합봇",
    discordToken: readRequired("DISCORD_TOKEN"),
    allowedGuildId: readRequired("ALLOWED_GUILD_ID"),
    mongoUri: readRequired("MONGODB_URI"),
    mongoDbName: process.env.MONGODB_DB_NAME?.trim() || "vc_service",
    discordClientId: readRequired("DISCORD_CLIENT_ID"),
    discordClientSecret: readRequired("DISCORD_CLIENT_SECRET"),
    discordCallbackUrl: readRequired("DISCORD_CALLBACK_URL"),
    sessionSecret: readRequired("SESSION_SECRET"),
    licenseAdminId: process.env.LICENSE_ADMIN_ID?.trim() || "",
    licenseAdminPassword: process.env.LICENSE_ADMIN_PASSWORD || "",
    sessionCookieSecure: readBoolean("SESSION_COOKIE_SECURE", false),
    meloTtsUrl: process.env.MELO_TTS_URL?.trim() || "http://127.0.0.1:8888",
    meloTtsApiKey: process.env.MELO_TTS_API_KEY?.trim() || "",
    meloTtsLanguage: process.env.MELO_TTS_LANGUAGE?.trim() || "KR",
    meloTtsSpeaker: process.env.MELO_TTS_SPEAKER?.trim() || "",
    lavalinkHost: process.env.LAVALINK_HOST?.trim() || "",
    lavalinkPort: readNumber("LAVALINK_PORT", 2333),
    lavalinkPassword: process.env.LAVALINK_PASSWORD?.trim() || "youshallnotpass",
    lavalinkNodeId: process.env.LAVALINK_NODE_ID?.trim() || "main",
    lavalinkSecure: readBoolean("LAVALINK_SECURE", false),
    webHost: readWebHost(),
    webPort: readNumber("PORT", readNumber("WEB_PORT", 3000))
  };
}
