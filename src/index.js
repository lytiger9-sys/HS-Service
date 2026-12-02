import { loadConfig } from "./config/env.js";
import { createContext } from "./app/createContext.js";
import { createBot } from "./bot/client.js";
import { startWebsite } from "../website/server.js";
import { startBootHealthServer, stopBootHealthServer } from "../website/boot-health.js";

async function main() {
  const config = loadConfig();
  const bootHealthServer = await startBootHealthServer(config.webHost, config.webPort);
  try {
    const context = await createContext(config);
    await stopBootHealthServer(bootHealthServer);
    await startWebsite(context);
    const client = await createBot(context);
    context.client = client;
  } catch (error) {
    await stopBootHealthServer(bootHealthServer);
    throw error;
  }
}

main().catch((error) => {
  console.error("[boot] fatal error:", error);
  process.exitCode = 1;
});
