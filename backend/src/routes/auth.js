import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { User } from '../models/index.js';
import { HttpError, requireAuth, sign, wrap } from '../middleware/index.js';

const router = Router();
const password = z.string().min(8, 'Use at least 8 characters.').max(72);
const name = z.string().trim().min(2).max(80);
const email = z.string().trim().toLowerCase().max(160).pipe(z.email());
const publicUser = (user) => ({ id: String(user._id), name: user.name, email: user.email, createdAt: user.createdAt });

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts. Try again in a few minutes.' } });

// This is a single-owner local system: registration is open only until the first account exists.
router.get('/status', wrap(async (req, res) => res.json({ needsSetup: (await User.estimatedDocumentCount()) === 0 })));

router.post('/register', limiter, wrap(async (req, res) => {
  const body = z.object({ name, email, password }).parse(req.body);
  if (await User.exists({})) throw new HttpError(403, 'An account already exists. Please log in.');
  const user = await User.create({ name: body.name, email: body.email, passwordHash: await bcrypt.hash(body.password, 12) });
  res.status(201).json({ token: sign(user), user: publicUser(user) });
}));

router.post('/login', limiter, wrap(async (req, res) => {
  const body = z.object({ email, password: z.string().min(1).max(72) }).parse(req.body);
  const user = await User.findOne({ email: body.email });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) throw new HttpError(401, 'Incorrect email or password.');
  res.json({ token: sign(user), user: publicUser(user) });
}));

router.get('/me', requireAuth, wrap(async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new HttpError(401, 'Account not found.');
  res.json(publicUser(user));
}));

router.patch('/me', requireAuth, wrap(async (req, res) => {
  const body = z.object({ name, email }).parse(req.body);
  const user = await User.findByIdAndUpdate(req.userId, body, { returnDocument: 'after', runValidators: true });
  if (!user) throw new HttpError(401, 'Account not found.');
  res.json(publicUser(user));
}));

router.post('/password', requireAuth, limiter, wrap(async (req, res) => {
  const body = z.object({ currentPassword: z.string().max(72), newPassword: password }).parse(req.body);
  const user = await User.findById(req.userId);
  if (!user || !(await bcrypt.compare(body.currentPassword, user.passwordHash))) throw new HttpError(400, 'Current password is incorrect.');
  user.passwordHash = await bcrypt.hash(body.newPassword, 12);
  await user.save();
  res.json({ ok: true });
}));

export default router;
