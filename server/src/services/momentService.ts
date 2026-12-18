import fs from 'fs';
import path from 'path';
import { query, queryOne } from '../config/database';
import logger from '../utils/logger';

export interface MomentRecord {
  id: string;
  userId?: string | null;
  author: {
    name: string;
    avatar: string;
    badge?: string;
  };
  caption: string;
  imageUrl: string;
  tagThemeId: string;
  vocabTags: any[];
  reactions: {
    fire: number;
    heart: number;
  };
  comments?: any[];
  createdAt: string;
  timeAgo?: string;
}

const FALLBACK_MOMENTS_FILE = path.resolve(__dirname, '../../data/fallback_moments.json');
let fallbackMomentsList: MomentRecord[] = [];

function loadFallbackMoments(): void {
  try {
    const dir = path.dirname(FALLBACK_MOMENTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(FALLBACK_MOMENTS_FILE)) {
      const raw = fs.readFileSync(FALLBACK_MOMENTS_FILE, 'utf-8');
      fallbackMomentsList = JSON.parse(raw);
      logger.info(`[MomentService] Loaded ${fallbackMomentsList.length} moments from fallback store`);
    }
  } catch (e) {
    logger.warn('[MomentService] Could not load fallback moments: ' + e);
  }
}

function saveFallbackMoments(): void {
  try {
    const dir = path.dirname(FALLBACK_MOMENTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(FALLBACK_MOMENTS_FILE, JSON.stringify(fallbackMomentsList.slice(0, 100), null, 2), 'utf-8');
  } catch (e) {
    logger.warn('[MomentService] Could not save fallback moments: ' + e);
  }
}

loadFallbackMoments();

function computeTimeAgo(dateString: string): string {
  try {
    const diffMs = Date.now() - new Date(dateString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 60) return 'Vừa xong';
    if (diffMin < 60) return `${diffMin} phút trước`;
    if (diffHour < 24) return `${diffHour} giờ trước`;
    if (diffDay < 7) return `${diffDay} ngày trước`;
    return new Date(dateString).toLocaleDateString('vi-VN');
  } catch {
    return 'Gần đây';
  }
}

export async function listMoments(limit = 60, offset = 0): Promise<MomentRecord[]> {
  const safeLimit = Math.min(Math.max(1, limit), 100);
  const safeOffset = Math.max(0, Math.floor(offset));
  let dbMoments: MomentRecord[] = [];

  try {
    let rows: any[] = [];
    try {
      rows = await query<any>(
        `SELECT
                  id, user_id, author_name, author_avatar, author_badge, caption,
                  image_url, tag_theme_id, vocab_tags, reactions, comments, created_at
           FROM moments
         ORDER BY created_at DESC, id DESC
         LIMIT $1 OFFSET $2`,
        [safeLimit, safeOffset]
      );
    } catch (err: any) {
      if (err?.code === '42703') {
        try {
          await query(`ALTER TABLE moments ADD COLUMN IF NOT EXISTS comments JSONB DEFAULT '[]'::jsonb`);
          rows = await query<any>(
            `SELECT
                      id, user_id, author_name, author_avatar, author_badge, caption,
                      image_url, tag_theme_id, vocab_tags, reactions, comments, created_at
               FROM moments
             ORDER BY created_at DESC, id DESC
             LIMIT $1 OFFSET $2`,
            [safeLimit, safeOffset]
          );
        } catch {
          rows = await query<any>(
            `SELECT
                      id, user_id, author_name, author_avatar, author_badge, caption,
                      image_url, tag_theme_id, vocab_tags, reactions, created_at
               FROM moments
             ORDER BY created_at DESC, id DESC
             LIMIT $1 OFFSET $2`,
            [safeLimit, safeOffset]
          );
        }
      } else {
        throw err;
      }
    }

    const authorIds = [...new Set(rows.map((r) => r.user_id).filter(Boolean))];
    const profiles = authorIds.length ? await query<{id:string;display_name:string|null;avatar_url:string|null}>(
      'SELECT id, display_name, avatar_url FROM users WHERE id = ANY($1::uuid[])', [authorIds],
    ) : [];
    const authors = new Map(profiles.map((p) => [p.id,p]));
    dbMoments = rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      author: {
        name: authors.get(r.user_id)?.display_name || r.author_name || 'Snapper',
        avatar: (authors.has(r.user_id) ? authors.get(r.user_id)?.avatar_url : r.author_avatar) || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
        badge: r.author_badge || 'Hôm nay 🔥',
      },
      caption: r.caption || '',
      imageUrl: r.image_url,
      tagThemeId: r.tag_theme_id || 'classic',
      vocabTags: Array.isArray(r.vocab_tags) ? r.vocab_tags : [],
      reactions: r.reactions || { fire: 0, heart: 0 },
      comments: Array.isArray(r.comments) ? r.comments : [],
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      timeAgo: computeTimeAgo(r.created_at),
    }));
  } catch (err: any) {
    logger.warn('[MomentService] listMoments DB error:', err?.message || err);
    throw err;
  }

  // Kết hợp DB moments với fallback store
  const combinedMap = new Map<string, MomentRecord>();
  for (const m of dbMoments) {
    combinedMap.set(m.id, m);
  }
  for (const m of fallbackMomentsList) {
    if (safeOffset === 0 && !combinedMap.has(m.id)) {
      m.timeAgo = computeTimeAgo(m.createdAt);
      combinedMap.set(m.id, m);
    }
  }

  return Array.from(combinedMap.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function createMoment(data: {
  userId?: string | null;
  authorName: string;
  authorAvatar?: string;
  authorBadge?: string;
  caption?: string;
  imageUrl: string;
  tagThemeId?: string;
  vocabTags?: any[];
}): Promise<MomentRecord> {
  const authorName = (data.authorName || 'Snapper').trim();
  const authorAvatar = data.authorAvatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80';
  const authorBadge = data.authorBadge || 'Hôm nay 🔥';
  const caption = (data.caption || '').trim();
  const tagThemeId = data.tagThemeId || 'classic';
  const vocabTagsJson = JSON.stringify(data.vocabTags || []);
  const initialReactions = JSON.stringify({ fire: 0, heart: 0 });

  // Chống tạo trùng lặp: nếu cùng người dùng vừa gửi cùng 1 ảnh, trả về bản ghi đã có
  try {
    const existing = await queryOne<any>(
      `SELECT id, user_id, author_name, author_avatar, author_badge, caption, image_url, tag_theme_id, vocab_tags, reactions, created_at
       FROM moments
       WHERE author_name = $1 AND image_url = $2 AND user_id IS NOT DISTINCT FROM $3
         AND created_at > now() - interval '2 minutes'
       ORDER BY created_at DESC
       LIMIT 1`,
      [authorName, data.imageUrl, data.userId || null]
    );
    if (existing) {
      logger.info(`[MomentService] Prevented duplicate moment creation for ${authorName}`);
      return {
        id: existing.id,
        userId: existing.user_id,
        author: {
          name: existing.author_name,
          avatar: existing.author_avatar,
          badge: existing.author_badge,
        },
        caption: existing.caption || '',
        imageUrl: existing.image_url,
        tagThemeId: existing.tag_theme_id || 'classic',
        vocabTags: Array.isArray(existing.vocab_tags) ? existing.vocab_tags : [],
        reactions: existing.reactions || { fire: 0, heart: 0 },
        createdAt: existing.created_at ? new Date(existing.created_at).toISOString() : new Date().toISOString(),
        timeAgo: 'Vừa xong',
      };
    }
  } catch (err: any) {
    logger.warn('[MomentService] Duplicate check warning:', err?.message || err);
  }

  try {
    const row = await queryOne<any>(
      `INSERT INTO moments (user_id, author_name, author_avatar, author_badge, caption, image_url, tag_theme_id, vocab_tags, reactions)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb)
       RETURNING id, user_id, author_name, author_avatar, author_badge, caption, image_url, tag_theme_id, vocab_tags, reactions, created_at`,
      [
        data.userId || null,
        authorName,
        authorAvatar,
        authorBadge,
        caption,
        data.imageUrl,
        tagThemeId,
        vocabTagsJson,
        initialReactions,
      ]
    );

    if (row) {
      const created: MomentRecord = {
        id: row.id,
        userId: row.user_id,
        author: {
          name: row.author_name,
          avatar: row.author_avatar,
          badge: row.author_badge,
        },
        caption: row.caption || '',
        imageUrl: row.image_url,
        tagThemeId: row.tag_theme_id || 'classic',
        vocabTags: Array.isArray(row.vocab_tags) ? row.vocab_tags : [],
        reactions: row.reactions || { fire: 0, heart: 0 },
        comments: [],
        createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        timeAgo: 'Vừa xong',
      };

      return created;
    }
  } catch (dbErr: any) {
    logger.warn('[MomentService] DB insert failed: ' + (dbErr?.message || dbErr));
    throw dbErr;
  }

  throw new Error('Không thể lưu Snap vào cơ sở dữ liệu');
}

export async function reactToMoment(momentId: string, type: 'fire' | 'heart'): Promise<{ fire: number; heart: number }> {
  const fieldKey = type === 'heart' ? 'heart' : 'fire';
  let newReactions = { fire: 0, heart: 0 };

  try {
    const current = await queryOne<any>(`SELECT reactions FROM moments WHERE id = $1`, [momentId]);
    const currentReactions = current?.reactions || { fire: 0, heart: 0 };
    const currentCount = parseInt(currentReactions[fieldKey] || '0', 10);
    const updatedCount = isNaN(currentCount) ? 1 : currentCount + 1;
    newReactions = { ...currentReactions, [fieldKey]: updatedCount };

    await query(`UPDATE moments SET reactions = $1::jsonb WHERE id = $2`, [JSON.stringify(newReactions), momentId]);
  } catch (err: any) {
    logger.warn('[MomentService] DB react warning: ' + (err?.message || err));
  }

  // Cập nhật trong fallback store
  const fb = fallbackMomentsList.find((m) => m.id === momentId);
  if (fb) {
    fb.reactions[fieldKey] = (fb.reactions[fieldKey] || 0) + 1;
    newReactions = fb.reactions;
    saveFallbackMoments();
  }

  return newReactions;
}

export async function addComment(
  momentId: string,
  comment: { authorName: string; authorAvatar?: string; text: string }
): Promise<any> {
  const newCmt = {
    id: `cmt-${Date.now()}`,
    author: {
      name: comment.authorName || 'Snapper',
      avatar:
        comment.authorAvatar ||
        'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=150&q=80',
    },
    text: comment.text,
    createdAt: new Date().toISOString(),
    timeAgo: 'Vừa xong',
  };

  try {
    await query(
      `UPDATE moments
       SET comments = COALESCE(comments, '[]'::jsonb) || $1::jsonb
       WHERE id = $2`,
      [JSON.stringify([newCmt]), momentId]
    );
  } catch (err: any) {
    if (err?.code === '42703') {
      try {
        await query(`ALTER TABLE moments ADD COLUMN IF NOT EXISTS comments JSONB DEFAULT '[]'::jsonb`);
        await query(
          `UPDATE moments
           SET comments = COALESCE(comments, '[]'::jsonb) || $1::jsonb
           WHERE id = $2`,
          [JSON.stringify([newCmt]), momentId]
        );
      } catch {}
    } else {
      logger.warn('[MomentService] DB comment warning: ' + (err?.message || err));
    }
  }

  // Cập nhật trong fallback store
  const fb = fallbackMomentsList.find((m) => m.id === momentId);
  if (fb) {
    if (!fb.comments) fb.comments = [];
    fb.comments.push(newCmt);
    saveFallbackMoments();
  }

  return newCmt;
}

export async function deleteMoment(momentId: string, userId?: string, isAdmin?: boolean): Promise<boolean> {
  try {
    if (isAdmin) {
      await query(`DELETE FROM moments WHERE id = $1`, [momentId]);
    } else if (userId) {
      await query(`DELETE FROM moments WHERE id = $1 AND (user_id = $2 OR user_id IS NULL)`, [momentId, userId]);
    } else {
      await query(`DELETE FROM moments WHERE id = $1`, [momentId]);
    }
  } catch (err: any) {
    logger.warn('[MomentService] DB delete warning: ' + (err?.message || err));
  }

  fallbackMomentsList = fallbackMomentsList.filter((m) => m.id !== momentId);
  saveFallbackMoments();
  return true;
}
