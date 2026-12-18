import api from './api';
import { User, LoginRequest, RegisterRequest, AuthResponse } from '@/types/auth';

const STORAGE_USER_KEY = 'visulingo_user';
const STORAGE_TOKEN_KEY = 'visulingo_token';
const STORAGE_USERNAME_KEY = 'visulingo_username';
const PROFILE_MIRRORS = ['visulingo_avatar','visulingo_bio','visulingo_display_name',STORAGE_USERNAME_KEY,'visulingo_daily_goal','visulingo_voice_accent'];
let epoch = 0;
let pendingWrites = 0;
let writeQueue: Promise<unknown> = Promise.resolve();
let profileRequest: {key:string;promise:Promise<User|null>} | null = null;

export interface ProfilePatch {
  displayName?: string; username?: string; avatarUrl?: string | null; bio?: string;
  dailyGoal?: number; voiceAccent?: 'en-US' | 'en-GB';
}
function clearProfileMirrors() { PROFILE_MIRRORS.forEach(key=>localStorage.removeItem(key)); }
function storeServerProfile(row: any): User {
  const previous = getCurrentUser();
  if (previous && previous.id === row.id && (previous.profileVersion || 0) > (row.profileVersion || 0)) return previous;
  const user: User = {
    id:row.id,email:row.email,firstName:row.displayName || row.email.split('@')[0],lastName:'',
    username:row.username || (previous && previous.id === row.id ? previous.username : undefined) || row.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g,''),
    role:row.role,avatarUrl:row.avatarUrl ?? null,bio:row.bio ?? '',dailyGoal:row.dailyGoal ?? 10,
    voiceAccent:row.voiceAccent || 'en-US',profileVersion:row.profileVersion ?? 0,
  };
  const changed = JSON.stringify(previous) !== JSON.stringify(user);
  localStorage.setItem(STORAGE_USER_KEY,JSON.stringify(user));
  const values: Record<string,string> = {
    visulingo_avatar:user.avatarUrl || '',visulingo_bio:user.bio || '',visulingo_display_name:user.firstName || '',
    visulingo_username:user.username || '',visulingo_daily_goal:String(user.dailyGoal),visulingo_voice_accent:user.voiceAccent || 'en-US',
  };
  for(const [key,value] of Object.entries(values)) {
    try { localStorage.setItem(key,value); } catch { /* The canonical cached user still contains these fields. */ }
  }
  if (changed) for(const event of ['visulingo_auth_changed','visulingo_profile_changed','visulingo_avatar_changed','visulingo_username_changed','visulingo_moments_changed']) window.dispatchEvent(new Event(event));
  return user;
}
function sameSession(userId:string,token:string|null,version:number) {
  return epoch===version && getCurrentUser()?.id===userId && localStorage.getItem(STORAGE_TOKEN_KEY)===token;
}
export function syncProfileFromApi(): Promise<User|null> {
  const user=getCurrentUser(); const token=localStorage.getItem(STORAGE_TOKEN_KEY); const version=epoch;
  if (!user || !token || pendingWrites) return Promise.resolve(user);
  const key=user.id+':'+token+':'+version;
  if(profileRequest?.key===key) return profileRequest.promise;
  const promise=api.get('/auth/profile').then(res=>{
    if (!sameSession(user.id,token,version) || res.data.id!==user.id) return null;
    return storeServerProfile(res.data);
  }).finally(()=>{if(profileRequest?.key===key)profileRequest=null;});
  profileRequest={key,promise};return promise;
}
export function saveProfile(patch: ProfilePatch): Promise<User> {
  const user=getCurrentUser();const token=localStorage.getItem(STORAGE_TOKEN_KEY);const version=epoch;
  if(!user || !token) return Promise.reject(new Error('Vui lòng đăng nhập lại để lưu hồ sơ.'));
  pendingWrites++;
  const operation=writeQueue.catch(()=>{}).then(async()=>{
    if(!sameSession(user.id,token,version))throw new Error('Tài khoản đã thay đổi. Vui lòng thử lại.');
    const res=await api.patch('/auth/profile',patch);
    if(!sameSession(user.id,token,version) || res.data.id!==user.id)throw new Error('Tài khoản đã thay đổi.');
    return storeServerProfile(res.data);
  }).finally(()=>{pendingWrites--;});
  writeQueue=operation;return operation;
}

export function getUserUsername(): string {
  const customTag = localStorage.getItem(STORAGE_USERNAME_KEY);
  if (customTag && customTag.trim()) return customTag.trim();
  const user = getCurrentUser();
  if (user?.username && user.username.trim()) return user.username.trim();
  if (user?.email) return user.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '');
  return 'snapper';
}

export async function setUserUsername(newUsername: string): Promise<string> {
  const clean = newUsername.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_.]/g, '') || 'snapper';
  return (await saveProfile({username:clean})).username || clean;
}

export async function loginUser(data: LoginRequest): Promise<AuthResponse> {
  const normEmail = data.email.trim().toLowerCase();

  try {
    const res = await api.post<{ token: string; user: any }>('/auth/login', {
      email: normEmail,
      password: data.password,
    });

    if(getCurrentUser()?.id!==res.data.user.id) {
      clearProfileMirrors();localStorage.removeItem(STORAGE_USER_KEY);
    }
    epoch++;
    localStorage.setItem(STORAGE_TOKEN_KEY, res.data.token);
    const user=storeServerProfile(res.data.user);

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
      username: data.username ? cleanUsername : undefined,
    });
  } catch (err: any) {
    // Nếu backend báo trùng lặp Email (409 Conflict)
    if (err?.response?.data?.code === 'USERNAME_EXISTS') throw new Error('Username đã được sử dụng.');
    if (err?.response?.data?.code === 'EMAIL_EXISTS') {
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
  epoch++;
  clearProfileMirrors();
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_USER_KEY);
  localStorage.removeItem(STORAGE_USERNAME_KEY);
  window.dispatchEvent(new Event('visulingo_auth_changed'));
}
