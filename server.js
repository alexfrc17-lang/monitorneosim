"use strict";

const express = require("express");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const QRCode = require("qrcode");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  transports: ["websocket", "polling"],
  pingInterval: 25000,
  pingTimeout: 20000
});

const PORT = Number(process.env.PORT || 3000);
const sessions = new Map();

app.set("trust proxy", 1);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public"), {
  extensions: ["html"],
  maxAge: process.env.NODE_ENV === "production" ? "1h" : 0
}));

function generateCode() {
  for (let i = 0; i < 100; i += 1) {
    const code = String(crypto.randomInt(100000, 1000000));
    if (!sessions.has(code)) return code;
  }
  throw new Error("No fue posible generar un código de sesión.");
}

function newSession() {
  return {
    hr: 120,
    spo2: 95,
    timer: {
      running: false,
      elapsedMs: 0,
      startedAt: null
    },
    createdAt: Date.now(),
    lastSeenAt: Date.now()
  };
}

function publicOrigin(req) {
  const proto = String(req.headers["x-forwarded-proto"] || req.protocol)
    .split(",")[0]
    .trim();
  return `${proto}://${req.get("host")}`;
}

app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "NeoMonitor Pro",
    version: "3.0.0",
    activeSessions: sessions.size
  });
});

app.post("/api/sessions", (_req, res) => {
  try {
    const code = generateCode();
    sessions.set(code, newSession());
    res.status(201).json({ ok: true, code });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, error: "No se pudo crear la sesión." });
  }
});

app.get("/api/sessions/:code", (req, res) => {
  const code = String(req.params.code || "");
  const session = sessions.get(code);
  if (!session) {
    return res.status(404).json({ ok: false, error: "La sesión no existe o expiró." });
  }
  session.lastSeenAt = Date.now();
  res.json({ ok: true, code, state: session });
});

app.get("/api/sessions/:code/qr", async (req, res) => {
  try {
    const code = String(req.params.code || "");
    if (!sessions.has(code)) {
      return res.status(404).json({ ok: false, error: "La sesión no existe o expiró." });
    }

    const monitorUrl = `${publicOrigin(req)}/monitor.html?code=${encodeURIComponent(code)}`;
    const svg = await QRCode.toString(monitorUrl, {
      type: "svg",
      width: 320,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#06111e",
        light: "#ffffff"
      }
    });

    res.set("Cache-Control", "no-store");
    res.type("image/svg+xml").send(svg);
  } catch (error) {
    console.error(error);
    res.status(500).send("No se pudo generar el código QR.");
  }
});

app.get("/api/sessions/:code/link", (req, res) => {
  const code = String(req.params.code || "");
  if (!sessions.has(code)) {
    return res.status(404).json({ ok: false, error: "La sesión no existe o expiró." });
  }

  res.json({
    ok: true,
    url: `${publicOrigin(req)}/monitor.html?code=${encodeURIComponent(code)}`
  });
});

io.on("connection", (socket) => {
  socket.on("join-session", ({ code, role } = {}, acknowledge = () => {}) => {
    const normalizedCode = String(code || "").trim();
    const session = sessions.get(normalizedCode);

    if (!session) {
      acknowledge({ ok: false, error: "La sesión no existe o expiró." });
      return;
    }

    socket.join(normalizedCode);
    socket.data.code = normalizedCode;
    socket.data.role = role === "instructor" ? "instructor" : "monitor";
    session.lastSeenAt = Date.now();

    acknowledge({
      ok: true,
      code: normalizedCode,
      state: session
    });

    io.to(normalizedCode).emit("presence", {
      connected: io.sockets.adapter.rooms.get(normalizedCode)?.size || 0
    });
  });

  socket.on("set-vitals", ({ code, hr, spo2 } = {}, acknowledge = () => {}) => {
    const normalizedCode = String(code || "").trim();
    const session = sessions.get(normalizedCode);

    if (!session || socket.data.role !== "instructor") {
      acknowledge({ ok: false, error: "Acción no autorizada." });
      return;
    }

    const nextHr = Math.round(Number(hr));
    const nextSpo2 = Math.round(Number(spo2));

    if (!Number.isFinite(nextHr) || !Number.isFinite(nextSpo2)) {
      acknowledge({ ok: false, error: "Valores inválidos." });
      return;
    }

    session.hr = Math.max(0, Math.min(240, nextHr));
    session.spo2 = Math.max(0, Math.min(100, nextSpo2));
    session.lastSeenAt = Date.now();

    io.to(normalizedCode).emit("state-update", session);
    acknowledge({ ok: true, state: session });
  });

  socket.on("timer-command", ({ code, command } = {}, acknowledge = () => {}) => {
    const normalizedCode = String(code || "").trim();
    const session = sessions.get(normalizedCode);

    if (!session || socket.data.role !== "instructor") {
      acknowledge({ ok: false, error: "Acción no autorizada." });
      return;
    }

    const now = Date.now();
    const timer = session.timer;

    if (command === "start" && !timer.running) {
      timer.running = true;
      timer.startedAt = now;
    } else if (command === "pause" && timer.running) {
      timer.elapsedMs += now - timer.startedAt;
      timer.running = false;
      timer.startedAt = null;
    } else if (command === "reset") {
      timer.running = false;
      timer.elapsedMs = 0;
      timer.startedAt = null;
    } else {
      acknowledge({ ok: false, error: "Comando de cronómetro inválido." });
      return;
    }

    session.lastSeenAt = now;
    io.to(normalizedCode).emit("state-update", session);
    acknowledge({ ok: true, state: session });
  });

  socket.on("disconnect", () => {
    const code = socket.data.code;
    if (code) {
      io.to(code).emit("presence", {
        connected: io.sockets.adapter.rooms.get(code)?.size || 0
      });
    }
  });
});

setInterval(() => {
  const expiryMs = 12 * 60 * 60 * 1000;
  const now = Date.now();

  for (const [code, session] of sessions.entries()) {
    if (now - session.lastSeenAt > expiryMs) {
      sessions.delete(code);
    }
  }
}, 15 * 60 * 1000).unref();

server.listen(PORT, "0.0.0.0", () => {
  console.log(`NeoMonitor Pro 3.0 escuchando en el puerto ${PORT}`);
});
