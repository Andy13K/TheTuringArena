// server/middleware/auth.js
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'turing_arena_secret_key_2024';

export function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Token requerido' });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch {
    res.status(401).json({ error: 'Token inválido' });
  }
}

export function adminMiddleware(req, res, next) {
  authMiddleware(req, res, () => {
    if (req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Acceso restringido a administradores' });
    }
    next();
  });
}

export function signToken(user) {
  const payload = { id: user.id, username: user.username, role: user.role };
  if (user.is_anonymous) payload.isAnonymous = true;
  const expiresIn = user.is_anonymous ? '24h' : '7d';
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}
