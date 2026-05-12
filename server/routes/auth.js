// server/routes/auth.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import db from '../db.js';
import { signToken } from '../middleware/auth.js';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'turing_arena_secret_key_2024';

// POST /api/auth/login - solo administradores
router.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res.status(400).json({ error: 'Credenciales requeridas' });

  const user = db.prepare('SELECT * FROM users WHERE username = ? OR email = ?').get(username, username);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'Credenciales incorrectas' });

  if (user.role !== 'admin')
    return res.status(403).json({ error: 'Este acceso es solo para administradores' });

  db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?').run(user.id);
  const token = signToken(user);
  res.json({ token, user: { id: user.id, username: user.username, email: user.email, role: user.role } });
});

// POST /api/auth/anonymous - entrada de jugadores solo con nombre
router.post('/anonymous', (req, res) => {
  const raw = req.body?.name;
  if (!raw || typeof raw !== 'string')
    return res.status(400).json({ error: 'Nombre requerido' });

  const name = raw.replace(/[<>]/g, '').trim();
  if (name.length < 2 || name.length > 30)
    return res.status(400).json({ error: 'El nombre debe tener entre 2 y 30 caracteres' });

  const suffix = Math.random().toString(36).substring(2, 6).toUpperCase();
  const username = `${name}_${suffix}`;
  const email = `anon_${suffix}_${Date.now()}@turing.local`;

  try {
    const result = db.prepare(
      'INSERT INTO users (username, email, password_hash, role, is_anonymous, display_name) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(username, email, '', 'player', 1, name);

    const token = jwt.sign(
      { id: result.lastInsertRowid, username: name, role: 'player', isAnonymous: true },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.json({
      token,
      user: { id: result.lastInsertRowid, username: name, email, role: 'player', isAnonymous: true },
    });
  } catch {
    res.status(500).json({ error: 'Error al crear sesion anonima' });
  }
});

// GET /api/auth/me
router.get('/me', (req, res) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'No autenticado' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const row = db.prepare(
      'SELECT id, username, email, role, created_at, is_anonymous, display_name FROM users WHERE id = ?'
    ).get(payload.id);
    if (!row) return res.status(404).json({ error: 'Usuario no encontrado' });
    const user = {
      id: row.id,
      username: row.is_anonymous ? (row.display_name ?? row.username) : row.username,
      email: row.email,
      role: row.role,
      created_at: row.created_at,
      ...(row.is_anonymous ? { isAnonymous: true } : {}),
    };
    res.json({ user });
  } catch {
    res.status(401).json({ error: 'Token invalido' });
  }
});

export default router;
