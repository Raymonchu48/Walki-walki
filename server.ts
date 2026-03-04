import express from "express";
import { createServer as createViteServer } from "vite";
import { WebSocketServer, WebSocket } from "ws";
import { createServer } from "http";
import { v4 as uuidv4 } from "uuid";
import path from "path";
import fs from "fs";
import { User, Message } from "./src/types.ts";

async function startServer() {
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ server });
  const PORT = 3000;

  const users = new Map<string, { ws: WebSocket; user: User }>();

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", env: process.env.NODE_ENV });
  });

  const colors = [
    "#F27D26", "#00FF00", "#FF4444", "#4444FF", "#FFFF00", "#FF00FF", "#00FFFF"
  ];

  wss.on("connection", (ws) => {
    const userId = uuidv4();
    const user: User = {
      id: userId,
      name: `User ${Math.floor(Math.random() * 1000)}`,
      isTalking: false,
      color: colors[Math.floor(Math.random() * colors.length)],
    };

    users.set(userId, { ws, user });

    // Send initial state to the new user
    const initMsg: Message = {
      type: 'init',
      userId,
      users: Array.from(users.values()).map(u => u.user),
    };
    ws.send(JSON.stringify(initMsg));

    // Notify others
    const joinMsg: Message = { type: 'user_joined', user };
    broadcast(joinMsg, userId);

    ws.on("message", (data) => {
      try {
        const msg: Message = JSON.parse(data.toString());
        
        switch (msg.type) {
          case 'talk_start':
            user.isTalking = true;
            broadcast(msg, userId);
            break;
          case 'talk_stop':
            user.isTalking = false;
            broadcast(msg, userId);
            break;
          case 'audio_chunk':
            broadcast(msg, userId);
            break;
        }
      } catch (e) {
        console.error("Failed to parse message", e);
      }
    });

    ws.on("close", () => {
      users.delete(userId);
      const leaveMsg: Message = { type: 'user_left', userId };
      broadcast(leaveMsg);
    });
  });

  function broadcast(msg: Message, excludeId?: string) {
    const payload = JSON.stringify(msg);
    users.forEach((client, id) => {
      if (id !== excludeId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    });
  }

  // Vite middleware for development
  const isProd = process.env.NODE_ENV === "production";
  const hasDist = fs.existsSync(path.resolve("dist"));
  
  if (!isProd || !hasDist) {
    console.log("--- Starting in DEVELOPMENT mode (Vite middleware) ---");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    
    app.use(vite.middlewares);

    // Serve index.html for all other requests (SPA fallback)
    app.use('*', async (req, res, next) => {
      const url = req.originalUrl;
      
      // Ignore API and HMR requests
      if (url.startsWith('/api') || url.startsWith('/@vite') || url.includes('node_modules')) {
        return next();
      }

      try {
        let template = fs.readFileSync(path.resolve("index.html"), "utf-8");
        template = await vite.transformIndexHtml(url, template);
        res.status(200).set({ "Content-Type": "text/html" }).end(template);
      } catch (e: any) {
        vite.ssrFixStacktrace(e);
        console.error("Vite transform error:", e);
        res.status(500).end(e.message);
      }
    });
  } else {
    console.log("--- Starting in PRODUCTION mode (Static files) ---");
    app.use(express.static("dist"));
    app.get("*", (req, res) => {
      const indexPath = path.resolve("dist/index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send("Production build not found. Please run npm run build.");
      }
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
