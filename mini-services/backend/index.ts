/**
 * BizMind Backend - Starts and keeps the Python FastAPI server alive.
 */

import { spawn } from "child_process";
import { existsSync } from "fs";

const SCRIPT = "/home/z/my-project/backend/run_backend.sh";

function startBackend() {
  if (!existsSync(SCRIPT)) {
    console.error(`[bizmind-backend] Script not found: ${SCRIPT}`);
    return;
  }
  console.log("[bizmind-backend] Starting Python backend...");

  const child = spawn(SCRIPT, [], {
    cwd: "/home/z/my-project/backend",
    stdio: ["ignore", "inherit", "inherit"],
    env: { ...process.env, PYTHONUNBUFFERED: "1" },
  });

  child.on("exit", (code) => {
    console.log(`[bizmind-backend] Exited (code=${code}). Restarting in 3s...`);
    setTimeout(startBackend, 3000);
  });

  child.on("error", (err) => {
    console.error(`[bizmind-backend] Error: ${err.message}. Retrying in 5s...`);
    setTimeout(startBackend, 5000);
  });
}

startBackend();

// Keep process alive
setInterval(() => {}, 10000);