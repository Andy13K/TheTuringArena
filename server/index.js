// server/index.js
import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'http';
import { Server as SocketServer } from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { networkInterfaces } from 'os';
import './db.js'; // Inicializa la DB al arrancar

function getLanIP() {
  const nets = networkInterfaces();
  const VIRTUAL = /vmware|vmnet|vbox|virtualbox|hyper-v|vethernet|loopback/i;
  for (const [name, ifaces] of Object.entries(nets)) {
    if (VIRTUAL.test(name)) continue;
    for (const iface of ifaces || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return null;
}

import authRouter from './routes/auth.js';
import adminRouter from './routes/admin.js';
import gameRouter from './routes/game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const HOST = process.env.SERVER_HOST || '0.0.0.0';
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

const app = express();
const httpServer = createServer(app);

// ── SOCKET.IO ─────────────────────────────────────────────────
const io = new SocketServer(httpServer, {
  cors: { origin: CLIENT_ORIGIN === '*' ? '*' : [CLIENT_ORIGIN], methods: ['GET', 'POST'] },
});
app.set('io', io);

io.on('connection', (socket) => {
  socket.on('room:join', ({ roomCode, username }) => {
    socket.join(roomCode);
  });

  socket.on('join_room', ({ roomId }) => {
    socket.join(roomId);
  });

  socket.on('room:leave', ({ roomCode }) => {
    socket.leave(roomCode);
  });

  socket.on('leave_room', ({ roomId }) => {
    socket.leave(roomId);
  });

  socket.on('chat_message', ({ roomId, sender, content }) => {
    io.to(roomId).emit('chat_message', { sender, content, at: new Date().toISOString() });
  });
});

// ── MIDDLEWARES ────────────────────────────────────────────────
app.use(cors({ origin: CLIENT_ORIGIN === '*' ? '*' : [CLIENT_ORIGIN] }));
app.use(express.json());

// ── API ROUTES ────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);
app.use('/api/game', gameRouter);

// Health check
app.get('/api/health', (_, res) => res.json({ ok: true, time: new Date().toISOString() }));

app.use('/api', (_, res) => {
  res.status(404).json({ error: 'Ruta API no encontrada' });
});

// ── SERVIR FRONTEND (producción) ───────────────────────────────
const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));
app.get('/{*path}', (_, res) => {
  const indexPath = path.join(distPath, 'index.html');
  res.sendFile(indexPath, (err) => {
    if (err) res.status(404).send('Ejecuta npm run build primero, o usa npm run dev');
  });
});

// ── ARRANCAR ───────────────────────────────────────────────────
httpServer.listen(PORT, HOST, () => {
  const lanIP = getLanIP();
  console.log('\n  THE TURING ARENA');
  console.log(`  Local:     http://localhost:${PORT}`);
  if (lanIP) console.log(`  Red local: http://${lanIP}:${PORT}  <-- comparte esta URL`);
  console.log(`  Admin:     admin / turingarena2024\n`);
});
