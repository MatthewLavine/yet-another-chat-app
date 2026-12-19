import { spawn } from "node:child_process";
import net from "node:net";
import assert from "node:assert/strict";

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForServer(baseUrl, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/`);
      if (res.ok) return res;
    } catch {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Server did not respond at ${baseUrl} within ${timeoutMs}ms`);
}

const port = await getFreePort();
const baseUrl = `http://127.0.0.1:${port}`;
const child = spawn(process.execPath, ["index.js"], {
  env: { ...process.env, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
});

let stderr = "";
child.stderr.on("data", (chunk) => {
  stderr += chunk.toString();
});

try {
  const rootRes = await waitForServer(baseUrl);
  const rootText = await rootRes.text();
  assert.equal(rootText, "Backend Online");

  const roomsRes = await fetch(`${baseUrl}/api/rooms`);
  assert.equal(roomsRes.status, 200);
  const rooms = await roomsRes.json();
  assert.ok(Array.isArray(rooms) && rooms.includes("general"), `Unexpected rooms: ${JSON.stringify(rooms)}`);

  const sioRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  assert.equal(sioRes.status, 200);
  const sioText = await sioRes.text();
  assert.ok(sioText.includes('"sid"'), `Unexpected Engine.IO handshake: ${sioText}`);

  console.log(`Server smoke test passed on ${baseUrl} (rooms=${rooms.length})`);
} catch (err) {
  console.error("Server smoke test failed:", err);
  if (stderr) console.error("Server stderr:", stderr);
  process.exitCode = 1;
} finally {
  child.kill("SIGKILL");
}
