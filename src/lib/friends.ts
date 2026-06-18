import { supabase } from '@/lib/supabase';

export type Profile = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

export type FriendshipStatus = 'pending' | 'accepted' | 'blocked';

export type Friendship = {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: FriendshipStatus;
  created_at: string;
};

export type FriendEntry = { friendship: Friendship; profile: Profile };

export type FriendData = {
  accepted: FriendEntry[];
  incoming: FriendEntry[]; // requests others sent to me
  outgoing: FriendEntry[]; // requests I sent, still pending
};

const PROFILE_COLS = 'id, username, display_name, avatar_url';

function normalizeUsername(input: string): string {
  return input.trim().replace(/^@/, '');
}

export async function getMyId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

/** Free-text username search (case-insensitive), excluding myself. */
export async function searchProfiles(query: string, excludeId: string): Promise<Profile[]> {
  const q = normalizeUsername(query);
  if (!q) return [];
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLS)
    .ilike('username', `%${q}%`)
    .neq('id', excludeId)
    .limit(20);
  if (error) throw error;
  return data ?? [];
}

export async function findByUsername(username: string): Promise<Profile | null> {
  const u = normalizeUsername(username);
  if (!u) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLS)
    .eq('username', u)
    .maybeSingle();
  if (error) throw error;
  return data ?? null;
}

export type SendResult = 'requested' | 'accepted' | 'already_friends' | 'pending';

/**
 * Send a friend request. Handles the reverse case: if the other person already
 * sent me a pending request, this accepts it instead of creating a duplicate.
 */
export async function sendFriendRequest(addresseeId: string): Promise<SendResult> {
  const me = await getMyId();
  if (!me) throw new Error('Nicht eingeloggt');
  if (me === addresseeId) throw new Error('Du kannst dich nicht selbst hinzufügen');

  const { data: existing, error: existingError } = await supabase
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at')
    .or(
      `and(requester_id.eq.${me},addressee_id.eq.${addresseeId}),` +
        `and(requester_id.eq.${addresseeId},addressee_id.eq.${me})`,
    )
    .maybeSingle();
  if (existingError) throw existingError;

  if (existing) {
    if (existing.status === 'accepted') return 'already_friends';
    // They already invited me → accept it.
    if (existing.addressee_id === me && existing.status === 'pending') {
      await acceptRequest(existing.id);
      return 'accepted';
    }
    return 'pending';
  }

  const { error } = await supabase
    .from('friendships')
    .insert({ requester_id: me, addressee_id: addresseeId, status: 'pending' });
  if (error) throw error;
  return 'requested';
}

export async function acceptRequest(friendshipId: string): Promise<void> {
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted', updated_at: new Date().toISOString() })
    .eq('id', friendshipId);
  if (error) throw error;
}

/** Decline an incoming request or cancel an outgoing one (deletes the row). */
export async function removeFriendship(friendshipId: string): Promise<void> {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
  if (error) throw error;
}

/** Loads all of my friendships and resolves the other party's profile. */
export async function loadFriendData(myId: string): Promise<FriendData> {
  const { data: rows, error } = await supabase
    .from('friendships')
    .select('id, requester_id, addressee_id, status, created_at');
  if (error) throw error;

  const friendships = (rows ?? []) as Friendship[];
  const otherId = (f: Friendship) => (f.requester_id === myId ? f.addressee_id : f.requester_id);

  const ids = Array.from(new Set(friendships.map(otherId)));
  const profiles = new Map<string, Profile>();
  if (ids.length) {
    const { data: profileRows, error: profileError } = await supabase
      .from('profiles')
      .select(PROFILE_COLS)
      .in('id', ids);
    if (profileError) throw profileError;
    for (const p of profileRows ?? []) profiles.set(p.id, p);
  }

  const toEntry = (f: Friendship, profileId: string): FriendEntry | null => {
    const profile = profiles.get(profileId);
    return profile ? { friendship: f, profile } : null;
  };
  const keep = (e: FriendEntry | null): e is FriendEntry => e !== null;

  return {
    accepted: friendships
      .filter((f) => f.status === 'accepted')
      .map((f) => toEntry(f, otherId(f)))
      .filter(keep),
    incoming: friendships
      .filter((f) => f.status === 'pending' && f.addressee_id === myId)
      .map((f) => toEntry(f, f.requester_id))
      .filter(keep),
    outgoing: friendships
      .filter((f) => f.status === 'pending' && f.requester_id === myId)
      .map((f) => toEntry(f, f.addressee_id))
      .filter(keep),
  };
}

export type NearbyEntry = { profile: Profile; distanceM: number | null; updatedAt: string };

/** Friends currently within my radius, from my own proximity_state (RLS-scoped). */
export async function loadNearby(myId: string): Promise<NearbyEntry[]> {
  const { data: states, error } = await supabase
    .from('proximity_state')
    .select('target_id, last_distance_m, updated_at')
    .eq('observer_id', myId)
    .eq('is_near', true);
  if (error) throw error;

  const rows = states ?? [];
  if (!rows.length) return [];

  const { data: profileRows } = await supabase
    .from('profiles')
    .select(PROFILE_COLS)
    .in(
      'id',
      rows.map((r) => r.target_id),
    );
  const byId = new Map<string, Profile>((profileRows ?? []).map((p) => [p.id, p]));

  return rows
    .map((r) => {
      const profile = byId.get(r.target_id);
      return profile
        ? { profile, distanceM: r.last_distance_m, updatedAt: r.updated_at }
        : null;
    })
    .filter((x): x is NearbyEntry => x !== null);
}
