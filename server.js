const http = require("http");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 3000;

// Храним только активные комнаты в оперативной памяти (никаких баз и логов переписок!)
const rooms = new Map();

let serverGeo = { country: "проверяю...", city: "", org: "", ip: "скрыт" };

async function checkServerLocation() {
  try {
    const res = await fetch("https://ipinfo.io/json", {
      signal: AbortSignal.timeout(4000),
    });
    if (res.ok) {
      const data = await res.json();
      serverGeo = {
        country: data.country || "??",
        city: data.city || "",
        org: data.org || "",
        ip: data.ip || "??",
      };
    }
  } catch {
    serverGeo.country = "не удалось проверить";
  }
}
checkServerLocation();

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
  }

  let totalClients = 0;
  rooms.forEach((set) => (totalClients += set.size));

  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Coffline Server</title>
  <style>
    body { margin:0; font-family:system-ui,sans-serif; background:#0b0d12; color:#eef2ff; display:flex; justify-content:center; padding:20px; }
    .card { max-width:480px; width:100%; background:#141821; border:1px solid #262e40; border-radius:16px; padding:20px; }
    .ok { color:#00e676; font-weight:700; }
    .box { background:#0b0d12; padding:12px; border-radius:10px; margin:12px 0; font-family:monospace; font-size:0.9rem; line-height:1.5; }
    button { width:100%; padding:12px; border:none; border-radius:10px; background:#7c4dff; color:#fff; font-weight:700; font-size:1rem; cursor:pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h2>☕ Coffline Relay Server</h2>
    <p>Статус: <span class="ok">● ONLINE (0 ₽)</span></p>
    <div class="box">
      🌍 Страна: <b>${serverGeo.country}</b> (${serverGeo.city})<br>
      🏢 Провайдер: ${serverGeo.org}<br>
      🔌 Комнат сейчас: ${rooms.size} | Людей: ${totalClients}
    </div>
    <button onclick="testWs()">⚡ Проверить WebSocket</button>
    <div id="log" class="box" style="display:none; color:#00e676;"></div>
  </div>
  <script>
    function testWs() {
      const log = document.getElementById("log");
      log.style.display = "block";
      log.textContent = "Подключаюсь по WebSocket...";
      const proto = location.protocol === "https:" ? "wss://" : "ws://";
      const ws = new WebSocket(proto + location.host + "/?room=test");
      ws.onopen = () => {
        log.textContent = "✅ WebSocket работает! Сервер готов к шифрованному чату.";
        ws.close();
      };
      ws.onerror = () => {
        log.textContent = "❌ Ошибка WebSocket";
      };
    }
  <\/script>
</body>
</html>`);
});

// Подключаем WebSocket-сервер поверх HTTP
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

wss.on("connection", (ws, req) => {
  let roomId = "lobby";
  try {
    const u = new URL(req.url, "http://localhost");
    const raw = u.searchParams.get("room") || "lobby";
    roomId = raw.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "lobby";
  } catch {}

  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  const room = rooms.get(roomId);
  room.add(ws);
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (data, isBinary) => {
    // Просто пересылаем зашифрованный пакет всем остальным в комнате, ничего не читая и не сохраняя
    for (const client of room) {
      if (client !== ws && client.readyState === 1) {
        client.send(data, { binary: isBinary });
      }
    }
  });

  ws.on("close", () => {
    room.delete(ws);
    if (room.size === 0) rooms.delete(roomId);
  });
});

// Пингуем мобильных клиентов каждые 25 сек, чтобы связь не рвалась
setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25000);

server.listen(PORT, "0.0.0.0", () => {
  console.log("Coffline server listening on port", PORT);
});
