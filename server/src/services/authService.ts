import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'crypto';
import { query, queryOne } from '../config/database';
import { env } from '../config/env';
import { Role } from '../config/constants';
import logger from '../utils/logger';
import { PROFILE_COLUMNS, ProfileRowFields, profileFields, validateProfilePatch } from './profileService';

const SALT_ROUNDS = 10;

export interface PublicUser {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
  avatarUrl?: string | null;
  username?: string | null;
  bio?: string;
  dailyGoal?: number;
  voiceAccent?: string;
  profileVersion?: number;
}

export interface AuthResult {
  token: string;
  user: PublicUser;
}

interface UserRow extends ProfileRowFields {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  role: Role;
  status: 'active' | 'locked';
  created_at: Date;
  last_login_at: Date | null;
}

export interface UserProfile extends ReturnType<typeof profileFields> {
  id: string;
  email: string;
  displayName: string | null;
  role: Role;
  status: 'active' | 'locked';
  createdAt: string;
  lastLoginAt: string | null;
}

export interface FallbackUser {
  id: string;
  email: string;
  password_hash: string;
  display_name: string | null;
  role: Role;
  status: 'active' | 'locked';
  created_at: string;
  last_login_at: string | null;
  streak_count?: number;
  last_active_date?: string | null;
}

const FALLBACK_USERS_FILE = path.resolve(__dirname, '../../data/fallback_users.json');
const fallbackUsersMap = new Map<string, FallbackUser>();

function loadFallbackUsers(): void {
  try {
    const dir = path.dirname(FALLBACK_USERS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (fs.existsSync(FALLBACK_USERS_FILE)) {
      const data = fs.readFileSync(FALLBACK_USERS_FILE, 'utf-8');
      const list: FallbackUser[] = JSON.parse(data);
      for (const u of list) {
        fallbackUsersMap.set(u.email.toLowerCase(), u);
      }
      logger.info(`[AuthService] Loaded ${fallbackUsersMap.size} users from fallback store`);
    }
  } catch (err) {
    logger.warn('[AuthService] Could not load fallback users file: ' + err);
  }
}

function saveFallbackUsers(): void {
  try {
    const dir = path.dirname(FALLBACK_USERS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const list = Array.from(fallbackUsersMap.values());
    fs.writeFileSync(FALLBACK_USERS_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch (err) {
    logger.warn('[AuthService] Could not persist fallback users: ' + err);
  }
}

function saveFallbackUser(user: FallbackUser): void {
  fallbackUsersMap.set(user.email.toLowerCase(), user);
  saveFallbackUsers();
}

// Khởi tạo fallback store ngay khi nạp module
loadFallbackUsers();

function applicationError(message: string, statusCode: number, code: string, retryable = false): Error {
  const err = new Error(message) as Error & { statusCode: number; code: string; retryable: boolean };
  err.statusCode = statusCode;
  err.code = code;
  err.retryable = retryable;
  return err;
}

function toPublicUser(row: Pick<UserRow, 'id' | 'email' | 'display_name' | 'role'> & ProfileRowFields): PublicUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    ...profileFields(row),
  };
}

function toProfile(row: UserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
    ...profileFields(row),
  };
}

function generateToken(user: PublicUser): string {
  return jwt.sign(
    { userId: user.id, role: user.role },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] },
  );
}

export async function register(email: string, password: string, displayName?: string, username?: string): Promise<{ message: string; user: PublicUser }> {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanUsername = username ? validateProfilePatch({username}).username : null;
  const cleanDisplayName = displayName ? validateProfilePatch({displayName}).display_name : null;
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  try {
    const row = await queryOne<Pick<UserRow, 'id' | 'email' | 'display_name' | 'role'> & ProfileRowFields>(
      `INSERT INTO users (email, password_hash, display_name, role, status, username)
       VALUES ($1, $2, $3, 'user', 'active', $4)
       RETURNING id, email, display_name, role, ${PROFILE_COLUMNS}`,
      [normalizedEmail, passwordHash, cleanDisplayName, cleanUsername],
    );
    if (!row) throw applicationError('Không thể tạo tài khoản', 500, 'INTERNAL_ERROR');
    return { message: 'Đăng ký tài khoản thành công', user: toPublicUser(row) };
  } catch (error: any) {
    if (error?.code === '23505') {
      if (error.constraint === 'idx_users_username_unique') throw applicationError('Username đã được sử dụng', 409, 'USERNAME_EXISTS');
      throw applicationError('Email đã được đăng ký', 409, 'EMAIL_EXISTS');
    }
    throw error;
  }
}

export async function login(email: string, password: string): Promise<AuthResult> {
  const normalizedEmail = email.trim().toLowerCase();
  let row: UserRow | null = null;
  row = await queryOne<UserRow>(
      `SELECT id, email, password_hash, display_name, role, status, created_at, last_login_at, ${PROFILE_COLUMNS}
       FROM users WHERE lower(email) = $1`,
      [normalizedEmail],
    );

  // 1. Trường hợp tìm thấy trong PostgreSQL
  if (row) {
    if (row.status === 'locked') {
      throw applicationError('Tài khoản của bạn đã bị khóa', 403, 'ACCOUNT_LOCKED');
    }

    const passwordMatches = await bcrypt.compare(password, row.password_hash);

    if (!passwordMatches) {
      throw applicationError('Email hoặc mật khẩu không chính xác', 401, 'INVALID_CREDENTIALS');
    }

    queryOne<UserRow>(
      `UPDATE users SET last_login_at = now() WHERE id = $1 RETURNING id`,
      [row.id],
    ).catch(() => {});

    const user = toPublicUser(row);
    return { token: generateToken(user), user };
  }

  throw applicationError('Email hoặc mật khẩu không chính xác', 401, 'INVALID_CREDENTIALS');
}

export async function requestPasswordReset(email: string): Promise<{ message: string }> {
  const normalizedEmail = email.trim().toLowerCase();
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESET_EMAIL_FROM;
  if (!apiKey || !from) throw applicationError('Dịch vụ khôi phục mật khẩu chưa được cấu hình', 503, 'RESET_UNAVAILABLE');
  const user = await queryOne<{ id: string }>('SELECT id FROM users WHERE lower(email) = $1 AND status = $2', [normalizedEmail, 'active']);
  const message = 'Nếu email có tài khoản, mã khôi phục đã được gửi. Vui lòng kiểm tra hộp thư.';
  if (!user) return { message };
  const code = randomBytes(24).toString('hex');
  const hash = createHash('sha256').update(code).digest('hex');
  await query('DELETE FROM password_reset_tokens WHERE user_id = $1', [user.id]);
  await query(`INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
    VALUES ($1, $2, now() + interval '15 minutes')`, [user.id, hash]);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [normalizedEmail], subject: 'VisuLingo - khôi phục mật khẩu',
        text: `Mã khôi phục của bạn: ${code}\nMã hết hạn sau 15 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.` }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Email provider returned ${response.status}`);
  } catch (error) {
    await query('DELETE FROM password_reset_tokens WHERE user_id = $1 AND token_hash = $2', [user.id, hash]);
    logger.warn('[AuthService] Password reset delivery failed', error);
    throw applicationError('Không gửi được email khôi phục. Vui lòng thử lại sau.', 502, 'EMAIL_DELIVERY_FAILED');
  }
  return { message };
}

export async function resetPassword(email: string, code: string, newPassword: string): Promise<{ message: string }> {
  const hash = createHash('sha256').update(code.trim()).digest('hex');
  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
  const rows = await query<{ id: string }>(`WITH consumed AS (
    DELETE FROM password_reset_tokens WHERE token_hash = $1
      AND user_id IN (SELECT id FROM users WHERE lower(email) = $2 AND status = 'active')
      AND expires_at > now() RETURNING user_id
  ) UPDATE users SET password_hash = $3
    WHERE id IN (SELECT user_id FROM consumed) RETURNING id`,
    [hash, email.trim().toLowerCase(), passwordHash]);
  if (!rows[0]) throw applicationError('Mã khôi phục không hợp lệ hoặc đã hết hạn', 400, 'INVALID_RESET_CODE');
  return { message: 'Đặt lại mật khẩu thành công. Bạn có thể đăng nhập ngay!' };
}

export async function getCurrentUser(userId: string): Promise<UserProfile> {
    const row = await queryOne<UserRow>(
      `SELECT id, email, password_hash, display_name, role, status, created_at, last_login_at, ${PROFILE_COLUMNS}
       FROM users WHERE id = $1`,
      [userId],
    );
    if (row && row.status === 'active') {
      return toProfile(row);
    }

  throw applicationError('Phiên đăng nhập không hợp lệ hoặc đã hết hạn', 401, 'UNAUTHORIZED');
}

export interface StreakResult {
  streak: number;
  isNewStreakDay?: boolean;
  lastActiveDate: string | null;
  serverDate: string;
}

export async function getUserStreak(userId: string): Promise<StreakResult> {
  const now = new Date();
  const serverDate = now.toISOString().slice(0, 10);
  try {
    const row = await queryOne<{ streak_count: number | null; last_active_date: string | null }>(
      `SELECT streak_count, to_char(last_active_date, 'YYYY-MM-DD') as last_active_date FROM users WHERE id = $1`,
      [userId]
    );
    if (row) {
      return {
        streak: row.streak_count || 0,
        lastActiveDate: row.last_active_date || null,
        serverDate,
      };
    }
  } catch (err: any) {
    logger.warn('[AuthService] DB getUserStreak warning: ' + (err?.message || err));
  }

  for (const fb of fallbackUsersMap.values()) {
    if (fb.id === userId) {
      return {
        streak: fb.streak_count || 1,
        lastActiveDate: fb.last_active_date || serverDate,
        serverDate,
      };
    }
  }

  return { streak: 1, lastActiveDate: serverDate, serverDate };
}

export async function recordUserStreak(userId: string): Promise<StreakResult> {
  const now = new Date();
  const serverDate = now.toISOString().slice(0, 10);
  try {
    const row = await queryOne<{ streak_count: number | null; last_active_date: string | null }>(
      `SELECT streak_count, to_char(last_active_date, 'YYYY-MM-DD') as last_active_date FROM users WHERE id = $1`,
      [userId]
    );

    if (row) {
      const currentStreak = row.streak_count || 0;
      const lastDate = row.last_active_date;

      if (lastDate === serverDate && currentStreak > 0) {
        return {
          streak: currentStreak,
          isNewStreakDay: false,
          lastActiveDate: serverDate,
          serverDate,
        };
      }

      const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      let newStreak = 1;
      if (lastDate === yesterdayDate && currentStreak > 0) {
        newStreak = currentStreak + 1;
      }

      await query(
        `UPDATE users SET streak_count = $1, last_active_date = CURRENT_DATE WHERE id = $2`,
        [newStreak, userId]
      );

      return {
        streak: newStreak,
        isNewStreakDay: true,
        lastActiveDate: serverDate,
        serverDate,
      };
    }
  } catch (err: any) {
    logger.warn('[AuthService] DB recordUserStreak warning: ' + (err?.message || err));
  }

  for (const fb of fallbackUsersMap.values()) {
    if (fb.id === userId) {
      const cur = fb.streak_count || 0;
      const last = fb.last_active_date;
      if (last === serverDate && cur > 0) {
        return { streak: cur, isNewStreakDay: false, lastActiveDate: serverDate, serverDate };
      }
      const newStk = cur > 0 ? cur + 1 : 1;
      fb.streak_count = newStk;
      fb.last_active_date = serverDate;
      saveFallbackUsers();
      return { streak: newStk, isNewStreakDay: true, lastActiveDate: serverDate, serverDate };
    }
  }

  return { streak: 1, isNewStreakDay: true, lastActiveDate: serverDate, serverDate };
}

export async function searchUsers(q: string): Promise<{ id: string; displayName: string | null; tagName: string; role: string; avatarUrl: string | null; bio: string }[]> {
  const clean = q.trim();
  if (!clean) return [];
  const term = `%${clean.replace(/^@+/, '')}%`;
    const rows = await query<{ id: string; email: string; display_name: string | null; role: Role; username: string | null; avatar_url: string | null; bio: string }>(
      `SELECT id, email, display_name, role, username, avatar_url, bio
       FROM users
       WHERE status = 'active'
         AND (LOWER(email) LIKE LOWER($1) OR LOWER(display_name) LIKE LOWER($1) OR LOWER(username) LIKE LOWER($1))
       ORDER BY created_at DESC
       LIMIT 10`,
      [term]
    );
    return rows.map((r) => {
      const handle = r.username || r.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '');
      return {
        id: r.id,
        displayName: r.display_name || handle,
        tagName: `@${handle}`,
        role: r.role,
        avatarUrl: r.avatar_url,
        bio: r.bio,
      };
    });
}
