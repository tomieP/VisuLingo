import api from './api';
import { User, LoginRequest, RegisterRequest, AuthResponse } from '@/types/auth';

const STORAGE_USER_KEY = 'visulingo_user';
const STORAGE_TOKEN_KEY = 'visulingo_token';
const STORAGE_USERNAME_KEY = 'visulingo_username';

export function getUserUsername(): string {
  const customTag = localStorage.getItem(STORAGE_USERNAME_KEY);
  if (customTag && customTag.trim()) return customTag.trim();
  const user = getCurrentUser();
  if (user?.username && user.username.trim()) return user.username.trim();
  if (user?.email) return user.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '');
  return 'snapper';
}

export function setUserUsername(newUsername: string): string {
  const clean = newUsername.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]/g, '') || 'snapper';
  localStorage.setItem(STORAGE_USERNAME_KEY, clean);
  updateCurrentUser({ username: clean });
  window.dispatchEvent(new Event('visulingo_username_changed'));
  return clean;
}

export async function loginUser(data: LoginRequest): Promise<AuthResponse> {
  const normEmail = data.email.trim().toLowerCase();

  try {
    const res = await api.post<{ token: string; user: any }>('/auth/login', {
      email: normEmail,
      password: data.password,
    });

    const previousUser = getCurrentUser();
    const savedTag = previousUser?.email?.toLowerCase() === normEmail
      ? localStorage.getItem(STORAGE_USERNAME_KEY) : null;
    const username = savedTag || res.data.user.username || res.data.user.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '');

    const user: User = {
      id: res.data.user.id,
      email: res.data.user.email,
      firstName: res.data.user.displayName || res.data.user.email.split('@')[0],
      lastName: '',
      username,
      role: res.data.user.role || 'user',
    };

    localStorage.setItem(STORAGE_TOKEN_KEY, res.data.token);
    localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(user));
    localStorage.setItem(STORAGE_USERNAME_KEY, username);
    window.dispatchEvent(new Event('visulingo_auth_changed'));

    return { token: res.data.token, user };
  } catch (err: any) {
    if (err?.response?.data?.message) {
      throw new Error(err.response.data.message);
    }
    if (!err.response || err.response.status >= 500 || err.code === 'ERR_NETWORK') {
      throw new Error('Không thể kết nối máy chủ tài khoản. Vui lòng thử lại sau.');
    }
    throw err;
  }
}

export async function registerUser(data: RegisterRequest): Promise<AuthResponse> {
  const normEmail = data.email.trim().toLowerCase();
  const displayName = `${data.firstName || ''} ${data.lastName || ''}`.trim() || normEmail.split('@')[0];
  const cleanUsername = data.username
    ? data.username.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]/g, '')
    : normEmail.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '');

  try {
    await api.post('/auth/register', {
      email: normEmail,
      password: data.password,
      displayName,
    });
  } catch (err: any) {
    // Nếu backend báo trùng lặp Email (409 Conflict)
    if (err?.response?.status === 409 || err?.response?.data?.code === 'EMAIL_EXISTS') {
      throw new Error('Email này đã được đăng ký tài khoản. Vui lòng đăng nhập hoặc dùng email khác.');
    }

    // Accounts must be created on the server so they work on every device.
    // Never report success by silently creating a browser-only credential.
    const isServerUnavailable =
      !err.response ||
      err.response.status === 404 ||
      err.response.status >= 500 ||
      err.code === 'ERR_NETWORK' ||
      typeof err.response?.data === 'string';

    if (isServerUnavailable) {
      throw new Error('Không thể kết nối máy chủ nên chưa thể tạo tài khoản. Vui lòng thử lại sau.');
    }

    if (err?.response?.data?.message) {
      throw new Error(err.response.data.message);
    }
    throw err;
  }

  try {
    const result = await loginUser({ email: normEmail, password: data.password });
    if (cleanUsername) setUserUsername(cleanUsername);
    return result;
  } catch {
    throw new Error('Tài khoản đã được tạo trên máy chủ, nhưng chưa thể đăng nhập tự động. Vui lòng mở trang Đăng nhập và thử lại.');
  }
}

export async function requestPasswordReset(email: string): Promise<string> {
  try {
    const res = await api.post<{ message?: string }>('/auth/request-password-reset', {
      email: email.trim().toLowerCase(),
    });
    return res.data.message || 'Nếu email có tài khoản, mã khôi phục đã được gửi.';
  } catch (err: any) {
    throw new Error(err?.response?.data?.message || 'Không thể gửi email khôi phục. Vui lòng thử lại sau.');
  }
}

export async function resetPassword(email: string, code: string, newPassword: string): Promise<string> {
  try {
    const res = await api.post<{ message?: string }>('/auth/reset-password', {
      email: email.trim().toLowerCase(),
      code: code.trim(),
      newPassword,
    });
    return res.data.message || 'Đặt lại mật khẩu thành công.';
  } catch (err: any) {
    if (err?.response?.data?.message) {
      throw new Error(err.response.data.message);
    }
    if (!err.response || err.response.status >= 500 || err.code === 'ERR_NETWORK') {
      throw new Error('Không thể kết nối máy chủ để đặt lại mật khẩu. Vui lòng thử lại sau.');
    }
    throw err;
  }
}

export function getCurrentUser(): User | null {
  try {
    const token = localStorage.getItem(STORAGE_TOKEN_KEY);
    const raw = localStorage.getItem(STORAGE_USER_KEY);
    if (!token || !raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function updateCurrentUser(updatedFields: Partial<User>): User | null {
  const current = getCurrentUser();
  if (!current) return null;
  const updated = { ...current, ...updatedFields };
  localStorage.setItem(STORAGE_USER_KEY, JSON.stringify(updated));
  window.dispatchEvent(new Event('visulingo_auth_changed'));
  return updated;
}

export function logoutUser(): void {
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_USERNAME_KEY);
  window.dispatchEvent(new Event('visulingo_auth_changed'));
}
