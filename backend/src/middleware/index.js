import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import multer from 'multer';
import { ZodError } from 'zod';
import { env } from '../config/env.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

export const sign = (user) => jwt.sign({ sub: String(user._id) }, env.jwtSecret, { expiresIn: '12h' });
export const verify = (token) => jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });

export function requireAuth(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(new HttpError(401, 'Authentication required.'));
  try {
    req.userId = verify(token).sub;
    return next();
  } catch {
    return next(new HttpError(401, 'Session expired. Please log in again.'));
  }
}

export const requireDatabase = (req, res, next) =>
  next(mongoose.connection.readyState === 1 ? undefined : new HttpError(503, 'Database is not connected.'));

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 8 },
});

export function isImage(buffer) {
  if (!buffer || buffer.length < 12) return false;
  return (buffer[0] === 0xff && buffer[1] === 0xd8)
    || buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    || (buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP')
    || (buffer[0] === 0x42 && buffer[1] === 0x4d);
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  let status = error.status || 500;
  let message = error.message;
  if (error instanceof ZodError) {
    status = 400;
    message = error.issues.map((issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`).join('; ');
  } else if (error instanceof multer.MulterError) {
    status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  } else if (error.name === 'ValidationError' || error.name === 'CastError') {
    status = 400;
  } else if (/Mongo(oseServerSelection|Network)/.test(error.name)) {
    status = 503;
    message = 'Database is not reachable.';
  }
  if (status >= 500 && status !== 503 && status !== 502 && status !== 504) {
    console.error(error);
    message = 'Internal server error.';
  }
  return res.status(status).json({ error: message });
}
