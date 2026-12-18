import { query, queryOne } from '../config/database';

export const PROFILE_COLUMNS = 'avatar_url, username, bio, daily_goal, voice_accent, profile_version';
export interface ProfileRowFields {
  avatar_url?: string | null;
  username?: string | null;
  bio?: string;
  daily_goal?: number;
  voice_accent?: string;
  profile_version?: number;
}
export function profileFields(row: ProfileRowFields) {
  return {
    avatarUrl: row.avatar_url ?? null, username: row.username ?? null, bio: row.bio ?? '',
    dailyGoal: row.daily_goal ?? 10, voiceAccent: row.voice_accent ?? 'en-US', profileVersion: row.profile_version ?? 0,
  };
}
function invalid(message: string): never {
  throw Object.assign(new Error(message), {statusCode:400,code:'VALIDATION_ERROR'});
}
export function validateProfilePatch(body: Record<string, unknown>): Record<string, unknown> {
  const fields: Record<string,unknown> = {};
  const allowed = new Set(['displayName','avatarUrl','username','bio','dailyGoal','voiceAccent']);
  for (const key of Object.keys(body)) if (!allowed.has(key)) invalid('Trường hồ sơ không được hỗ trợ.');
  if ('displayName' in body) {
    if (typeof body.displayName !== 'string' || !body.displayName.trim() || body.displayName.trim().length > 100) invalid('Tên hiển thị cần từ 1 đến 100 ký tự.');
    fields.display_name = body.displayName.trim();
  }
  if ('username' in body) {
    if (typeof body.username !== 'string') invalid('Username không hợp lệ.');
    const username = body.username.trim().toLowerCase().replace(/^@+/, '');
    if (!/^[a-z0-9_.]{3,40}$/.test(username)) invalid('Username cần 3–40 ký tự: chữ, số, dấu chấm hoặc gạch dưới.');
    fields.username = username;
  }
  if ('bio' in body) {
    if (typeof body.bio !== 'string' || body.bio.length > 500) invalid('Bio tối đa 500 ký tự.');
    fields.bio = body.bio.trim();
  }
  if ('dailyGoal' in body) {
    if (![5,10,20].includes(body.dailyGoal as number)) invalid('Mục tiêu học không hợp lệ.');
    fields.daily_goal = body.dailyGoal;
  }
  if ('voiceAccent' in body) {
    if (!['en-US','en-GB'].includes(body.voiceAccent as string)) invalid('Giọng đọc không hợp lệ.');
    fields.voice_accent = body.voiceAccent;
  }
  if ('avatarUrl' in body) {
    const value = body.avatarUrl;
    if (value === null || value === '') fields.avatar_url = null;
    else {
      if (typeof value !== 'string' || value.length > 2800000) invalid('Ảnh đại diện quá lớn.');
      const data = /^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=\r\n]+)$/i.exec(value);
      if (data) {
        const bytes = Buffer.from(data[2], 'base64');
        const jpeg = bytes[0]===255 && bytes[1]===216 && bytes[2]===255;
        const png = bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
        const webp = bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
        if (bytes.length > 2*1024*1024 || !({ 'image/jpeg':jpeg,'image/png':png,'image/webp':webp }[data[1].toLowerCase()])) invalid('Nội dung ảnh đại diện không hợp lệ.');
      } else {
        let parsed: URL;
        try { parsed = new URL(value); } catch { invalid('URL ảnh không hợp lệ.'); }
        if (parsed!.protocol !== 'https:' || parsed!.username || parsed!.password || value.length > 2000) invalid('Ảnh đại diện cần URL HTTPS hợp lệ.');
      }
      fields.avatar_url = value;
    }
  }
  if (!Object.keys(fields).length) invalid('Chưa có thông tin cần cập nhật.');
  return fields;
}

export async function updateProfile(userId: string, body: Record<string, unknown>) {
  const fields = validateProfilePatch(body);
  const entries = Object.entries(fields);
  try {
    const row = await queryOne<any>(
      `UPDATE users SET ${entries.map(([key],i)=>`${key} = $${i+2}`).join(', ')}, profile_version = profile_version + 1
       WHERE id = $1 AND status = 'active'
       RETURNING id, email, display_name, role, status, created_at, last_login_at, ${PROFILE_COLUMNS}`,
      [userId, ...entries.map(([,v])=>v)],
    );
    if (!row) throw Object.assign(new Error('Tài khoản không còn hoạt động.'),{statusCode:401,code:'UNAUTHORIZED'});
    return { id:row.id,email:row.email,displayName:row.display_name,role:row.role,status:row.status,
      createdAt:new Date(row.created_at).toISOString(),lastLoginAt:row.last_login_at ? new Date(row.last_login_at).toISOString() : null,
      ...profileFields(row) };
  } catch (err: any) {
    if (err.code === '23505') throw Object.assign(new Error('Username đã được sử dụng.'),{statusCode:409,code:'USERNAME_EXISTS'});
    throw err;
  }
}

export async function getPublicProfiles(ids: string[]) {
  if (ids.length > 100 || ids.some(id=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) invalid('Danh sách tài khoản không hợp lệ.');
  if (!ids.length) return [];
  return (await query<any>(
    `SELECT id, display_name, username, avatar_url, bio FROM users WHERE id = ANY($1::uuid[]) AND status = 'active'`,[ids],
  )).map(row=>({id:row.id,displayName:row.display_name,username:row.username,avatarUrl:row.avatar_url,bio:row.bio}));
}
