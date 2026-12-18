import { Request, Response, NextFunction } from 'express';
import * as authService from '../services/authService';
import * as profileService from '../services/profileService';

export async function updateProfile(req: Request,res: Response,next: NextFunction): Promise<void> {
  try { res.status(200).json(await profileService.updateProfile(req.user!.userId, req.body || {})); }
  catch(err) { next(err); }
}
export async function publicProfiles(req: Request,res: Response,next: NextFunction): Promise<void> {
  try {
    const ids = typeof req.query.ids === 'string' ? req.query.ids.split(',').filter(Boolean) : [];
    res.status(200).json({users:await profileService.getPublicProfiles(ids)});
  } catch(err) { next(err); }
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function register(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password, displayName, username } = req.body as Record<string, unknown>;

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Email không hợp lệ', retryable: false });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Mật khẩu tối thiểu 8 ký tự', retryable: false });
      return;
    }

    const result = await authService.register(
      email as string,
      password as string,
      typeof displayName === 'string' ? displayName : undefined,
      typeof username === 'string' ? username : undefined,
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function login(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, password } = req.body as Record<string, unknown>;

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Email không hợp lệ', retryable: false });
      return;
    }
    if (typeof password !== 'string' || password.length < 8) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Mật khẩu tối thiểu 8 ký tự', retryable: false });
      return;
    }

    const result = await authService.login(email as string, password as string);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.userId;
    const profile = await authService.getCurrentUser(userId);
    res.status(200).json(profile);
  } catch (error) {
    next(error);
  }
}

export function getServerTime(_req: Request, res: Response): void {
  const now = new Date();
  res.status(200).json({
    serverTime: now.toISOString(),
    timestamp: now.getTime(),
    serverDate: now.toISOString().slice(0, 10),
  });
}

export async function getStreak(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.userId;
    const result = await authService.getUserStreak(userId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function recordStreak(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const userId = req.user!.userId;
    const result = await authService.recordUserStreak(userId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function searchUsersController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const q = (req.query.q as string) || '';
    const users = await authService.searchUsers(q);
    res.status(200).json({ users });
  } catch (error) {
    next(error);
  }
}

export async function resetPasswordController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email, code, newPassword } = req.body as Record<string, unknown>;

    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Email không hợp lệ', retryable: false });
      return;
    }
    if (typeof code !== 'string' || !/^[a-f0-9]{48}$/i.test(code.trim())) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Mã khôi phục không hợp lệ', retryable: false });
      return;
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Mật khẩu mới tối thiểu 8 ký tự', retryable: false });
      return;
    }

    const result = await authService.resetPassword(email as string, code as string, newPassword as string);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function requestPasswordResetController(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const { email } = req.body as Record<string, unknown>;
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      res.status(400).json({ code: 'VALIDATION_ERROR', message: 'Email không hợp lệ', retryable: false });
      return;
    }
    res.status(200).json(await authService.requestPasswordReset(email));
  } catch (error) {
    next(error);
  }
}
