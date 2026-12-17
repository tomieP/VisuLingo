import { VocabTag } from './moments';

export interface FriendSnapPhoto {
  id: string;
  imageUrl: string;
  caption: string;
  timeAgo: string;
  vocabTags: VocabTag[];
}

export interface FriendAlbum {
  id: string;
  title: string;
  emoji: string;
  description: string;
  photos: FriendSnapPhoto[];
}

export interface FriendProfile {
  id: string;
  name: string;
  username: string;
  avatar: string;
  bio: string;
  badge: string;
  streak: number;
  totalWords: number;
  snapsCount: number;
  isFollowing: boolean;
  albums: FriendAlbum[];
}

const FRIENDS_KEY = 'visulingo_friends_data';

const BANNED_FRIEND_IDS = new Set([
  'friend-1',
  'friend-2',
  'friend-3',
  'friend-4',
  'sug-1',
  'sug-2',
  'sug-3',
]);

const BANNED_FRIEND_NAMES = new Set([
  'Minh Quân',
  'Khánh Linh',
  'Thành Nam',
  'Hương Ly',
  'Tuấn Anh',
  'Mai Chi',
]);

function getSelfHandles(): Set<string> {
  const set = new Set<string>();
  const savedTag = localStorage.getItem('visulingo_username');
  if (savedTag) set.add(savedTag.toLowerCase().replace(/^@+/, '').trim());
  try {
    const rawUser = localStorage.getItem('visulingo_user');
    if (rawUser) {
      const u = JSON.parse(rawUser);
      if (u.username) set.add(u.username.toLowerCase().replace(/^@+/, '').trim());
      if (u.email) set.add(u.email.split('@')[0].toLowerCase().replace(/[^a-z0-9_.]/g, '').trim());
    }
  } catch {}
  return set;
}

function getSelfId(): string | null {
  try {
    const rawUser = localStorage.getItem('visulingo_user');
    if (!rawUser) return null;
    const user = JSON.parse(rawUser);
    return user?.id ? String(user.id) : null;
  } catch {
    return null;
  }
}

export function getFriends(): FriendProfile[] {
  try {
    const raw = localStorage.getItem(FRIENDS_KEY);
    if (!raw) return [];
    const parsed: FriendProfile[] = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const selfHandles = getSelfHandles();
    const selfId = getSelfId();
    const filtered = parsed.filter((f) => {
      if (BANNED_FRIEND_IDS.has(f.id) || BANNED_FRIEND_NAMES.has(f.name)) return false;
      if (selfId && (String(f.id) === selfId || String(f.id) === `friend-${selfId}`)) return false;
      const fHandle = (f.username || '').toLowerCase().replace(/^@+/, '').trim();
      if (selfHandles.size > 0 && selfHandles.has(fHandle)) return false;
      return true;
    });

    if (filtered.length !== parsed.length) {
      localStorage.setItem(FRIENDS_KEY, JSON.stringify(filtered));
    }

    return filtered;
  } catch {
    return [];
  }
}

export function toggleFollowFriend(friendId: string): FriendProfile[] {
  const friends = getFriends();
  const target = friends.find((f) => f.id === friendId);
  if (target) {
    target.isFollowing = !target.isFollowing;
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(friends));
    window.dispatchEvent(new Event('visulingo_friends_changed'));
  }
  return friends;
}

export function addNewFriend(newFriend: FriendProfile): FriendProfile[] {
  if (BANNED_FRIEND_IDS.has(newFriend.id) || BANNED_FRIEND_NAMES.has(newFriend.name)) {
    return getFriends();
  }

  // Chặn tuyệt đối tự kết bạn với chính mình
  const selfHandles = getSelfHandles();
  const selfId = getSelfId();
  const targetHandle = (newFriend.username || '').toLowerCase().replace(/^@+/, '').trim();
  if (
    (selfHandles.size > 0 && selfHandles.has(targetHandle)) ||
    (selfId && (String(newFriend.id) === selfId || String(newFriend.id) === `friend-${selfId}`))
  ) {
    return getFriends();
  }

  const friends = getFriends();
  const alreadyExists = friends.some(
    (f) =>
      f.id === newFriend.id ||
      (f.username && newFriend.username && f.username.toLowerCase() === newFriend.username.toLowerCase())
  );
  if (alreadyExists) return friends;

  friends.push(newFriend);
  localStorage.setItem(FRIENDS_KEY, JSON.stringify(friends));
  window.dispatchEvent(new Event('visulingo_friends_changed'));
  return friends;
}
