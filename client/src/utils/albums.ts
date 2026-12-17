import api from '@/services/api';
import { getCurrentUser } from '@/services/authService';
import { getMoments, isFakeMoment, MomentPost, VocabTag } from './moments';

export interface Album {
  id: string;
  title: string;
  emoji: string;
  description?: string;
  createdAt: string;
  coverImageUrl?: string | null;
  imageCount?: number;
}

export interface SnapPhoto {
  id: string;
  albumId: string;
  imageUrl: string;
  caption?: string;
  createdAt: string;
  vocabTags: VocabTag[];
}

// Never assign the old shared cache to whichever account happens to sign in next.
const albumsKey = (id: string) => `visulingo_user_albums:${id}`;
const photosKey = (id: string) => `visulingo_user_photos:${id}`;
const notify = () => window.dispatchEvent(new Event('visulingo_albums_changed'));
function readCache<T>(key: string): T[] {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}
function requireUserId(): string {
  const id = getCurrentUser()?.id;
  if (!id || !localStorage.getItem('visulingo_token')) throw new Error('Vui lòng đăng nhập để quản lý album.');
  return id;
}
function assertSameUser(id: string): void {
  if (getCurrentUser()?.id !== id) throw new Error('Tài khoản đã thay đổi. Vui lòng mở lại album.');
}

export function getOwnAlbumSnaps(): MomentPost[] {
  const userId = getCurrentUser()?.id;
  return userId ? getMoments().filter((m) => m.userId === userId && !isFakeMoment(m) && !!m.imageUrl && !m.imageUrl.startsWith('blob:')) : [];
}

export function getAlbums(): Album[] {
  const id = getCurrentUser()?.id;
  return id ? readCache<Album>(albumsKey(id)) : [];
}
export function getPhotos(albumId?: string): SnapPhoto[] {
  const id = getCurrentUser()?.id;
  const photos = id ? readCache<SnapPhoto>(photosKey(id)) : [];
  return albumId && albumId !== 'all' ? photos.filter((p) => p.albumId === albumId) : photos;
}

export async function syncCollectionsFromApi(): Promise<Album[]> {
  const id = getCurrentUser()?.id;
  if (!id || !localStorage.getItem('visulingo_token')) return [];
  try {
    const res = await api.get<{ data: any[] }>('/collections');
    if (!Array.isArray(res.data?.data)) throw new Error('Dữ liệu album không hợp lệ.');
    const mapped: Album[] = res.data.data.map((c) => ({
      id: c.id, title: c.name, emoji: c.theme || '📁', description: c.description || '',
      createdAt: c.createdAt, coverImageUrl: c.coverImageUrl, imageCount: c.imageCount,
    }));
    // Restore server-confirmed photos on a second device; don't display the old shared cache.
    const details = await Promise.all(mapped.map(async (album) => {
      const response = await api.get<{ collection: any }>(`/collections/${album.id}`);
      const collection = response.data.collection;
      if (!collection || !Array.isArray(collection.images)) throw new Error('Dữ liệu ảnh không hợp lệ.');
      return collection.images.map((image: any): SnapPhoto => {
        const snap = getOwnAlbumSnaps().find((m) => m.imageUrl === image.storagePath);
        return {
          id: image.id, albumId: album.id, imageUrl: image.storagePath, caption: snap?.caption || '',
          createdAt: image.addedAt, vocabTags: snap?.vocabTags || (image.detectedObjects || []).map((o: any) => ({
            id: o.id, word: o.label, meaningVi: '', x: (o.bbox.x + o.bbox.w / 2) * 100,
            y: (o.bbox.y + o.bbox.h / 2) * 100,
          })),
        };
      });
    }));
    assertSameUser(id);
    localStorage.setItem(albumsKey(id), JSON.stringify(mapped));
    localStorage.setItem(photosKey(id), JSON.stringify(details.flat()));
    notify();
    return mapped;
  } catch (err) {
    console.warn('Không thể đồng bộ album:', err);
    return getCurrentUser()?.id === id ? getAlbums() : [];
  }
}

export async function createAlbum(title: string, emoji: string, description?: string): Promise<Album> {
  const id = requireUserId();
  const res = await api.post<{ collection: any }>('/collections', {
    name: title.trim(), theme: emoji || '📁', description: description?.trim(),
  });
  if (!res.data?.collection?.id) throw new Error('Máy chủ chưa xác nhận album.');
  assertSameUser(id);
  const c = res.data.collection;
  const album: Album = {
    id: c.id, title: c.name, emoji: c.theme || '📁', description: c.description || '',
    createdAt: c.createdAt, imageCount: c.imageCount, coverImageUrl: c.coverImageUrl,
  };
  localStorage.setItem(albumsKey(id), JSON.stringify([album, ...getAlbums()]));
  notify();
  return album;
}

export async function deleteAlbum(albumId: string): Promise<void> {
  const id = requireUserId();
  await api.delete(`/collections/${albumId}`);
  assertSameUser(id);
  localStorage.setItem(albumsKey(id), JSON.stringify(getAlbums().filter((a) => a.id !== albumId)));
  localStorage.setItem(photosKey(id), JSON.stringify(getPhotos().filter((p) => p.albumId !== albumId)));
  notify();
}

export async function savePhotoToAlbum(
  albumId: string, imageUrl: string, vocabTags: VocabTag[], caption?: string,
  imageId?: string, analysisId?: string, momentId?: string,
): Promise<SnapPhoto> {
  const id = requireUserId();
  if (!getAlbums().some((a) => a.id === albumId)) throw new Error('Vui lòng chọn album của bạn.');
  if (momentId) {
    const snap = getOwnAlbumSnaps().find((m) => m.id === momentId && m.imageUrl === imageUrl);
    if (!snap) throw new Error('Chỉ có thể thêm Snap của bạn vào album.');
  } else if (!imageId && !analysisId) {
    throw new Error('Chưa xác định được ảnh của bạn để thêm vào album.');
  }
  const res = await api.post<{ imageId: string }>(`/collections/${albumId}/images`, { imageId, analysisId, momentId });
  if (!res.data?.imageId) throw new Error('Máy chủ chưa xác nhận thêm ảnh.');
  assertSameUser(id);
  const photo: SnapPhoto = {
    id: res.data.imageId, albumId, imageUrl, caption: caption || '',
    createdAt: new Date().toISOString(), vocabTags,
  };
  localStorage.setItem(photosKey(id), JSON.stringify([photo, ...getPhotos().filter((p) => !(p.albumId === albumId && p.id === photo.id))]));
  notify();
  return photo;
}

export async function deletePhoto(photoId: string, albumId?: string): Promise<void> {
  const id = requireUserId();
  const photo = getPhotos().find((p) => p.id === photoId && (!albumId || p.albumId === albumId));
  if (!photo) return;
  await api.delete(`/collections/${photo.albumId}/images/${photo.id}`);
  assertSameUser(id);
  localStorage.setItem(photosKey(id), JSON.stringify(getPhotos().filter((p) => !(p.id === photo.id && p.albumId === photo.albumId))));
  notify();
}
