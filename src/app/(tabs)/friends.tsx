import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { GlassCard } from '@/components/glass';
import { Colors, Spacing } from '@/constants/theme';
import {
  acceptRequest,
  getMyId,
  loadFriendData,
  removeFriendship,
  type FriendData,
  type FriendEntry,
} from '@/lib/friends';

const BRAND = '#208AEF';
const EMPTY: FriendData = { accepted: [], incoming: [], outgoing: [] };

export default function FriendsScreen() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const router = useRouter();

  const [data, setData] = useState<FriendData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const myId = await getMyId();
    if (!myId) return;
    const next = await loadFriendData(myId);
    setData(next);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setLoading(true);
      load()
        .catch((e) => Alert.alert('Fehler', String(e?.message ?? e)))
        .finally(() => {
          if (active) setLoading(false);
        });
      return () => {
        active = false;
      };
    }, [load]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load().catch((e) => Alert.alert('Fehler', String(e?.message ?? e)));
    setRefreshing(false);
  }, [load]);

  async function onAccept(entry: FriendEntry) {
    try {
      await acceptRequest(entry.friendship.id);
      await load();
    } catch (e: any) {
      Alert.alert('Fehler', String(e?.message ?? e));
    }
  }

  async function onRemove(entry: FriendEntry, confirm: string) {
    Alert.alert(confirm, `@${entry.profile.username}`, [
      { text: 'Abbrechen', style: 'cancel' },
      {
        text: 'Entfernen',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeFriendship(entry.friendship.id);
            await load();
          } catch (e: any) {
            Alert.alert('Fehler', String(e?.message ?? e));
          }
        },
      },
    ]);
  }

  const Row = ({ entry, right }: { entry: FriendEntry; right: React.ReactNode }) => (
    <GlassCard style={styles.row}>
      <View style={[styles.avatar, { backgroundColor: c.backgroundSelected }]}>
        <Text style={[styles.avatarText, { color: c.text }]}>
          {entry.profile.username.charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.username, { color: c.text }]}>@{entry.profile.username}</Text>
        {entry.profile.display_name ? (
          <Text style={[styles.displayName, { color: c.textSecondary }]}>
            {entry.profile.display_name}
          </Text>
        ) : null}
      </View>
      {right}
    </GlassCard>
  );

  const hasNothing =
    !loading &&
    data.accepted.length === 0 &&
    data.incoming.length === 0 &&
    data.outgoing.length === 0;

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BRAND} />}>
      <Pressable
        onPress={() => router.push('/add-friend')}
        style={[styles.addButton, { backgroundColor: BRAND }]}>
        <Ionicons name="person-add" size={18} color="#fff" />
        <Text style={styles.addButtonText}>Freund hinzufügen</Text>
      </Pressable>

      {loading ? <ActivityIndicator color={BRAND} style={{ marginTop: Spacing.four }} /> : null}

      {data.incoming.length > 0 ? (
        <>
          <Text style={[styles.section, { color: c.textSecondary }]}>Anfragen an dich</Text>
          {data.incoming.map((entry) => (
            <Row
              key={entry.friendship.id}
              entry={entry}
              right={
                <View style={styles.actions}>
                  <Pressable
                    onPress={() => onAccept(entry)}
                    style={[styles.iconBtn, { backgroundColor: BRAND }]}>
                    <Ionicons name="checkmark" size={20} color="#fff" />
                  </Pressable>
                  <Pressable
                    onPress={() => onRemove(entry, 'Anfrage ablehnen?')}
                    style={[styles.iconBtn, { backgroundColor: c.backgroundSelected }]}>
                    <Ionicons name="close" size={20} color={c.text} />
                  </Pressable>
                </View>
              }
            />
          ))}
        </>
      ) : null}

      {data.outgoing.length > 0 ? (
        <>
          <Text style={[styles.section, { color: c.textSecondary }]}>Gesendet</Text>
          {data.outgoing.map((entry) => (
            <Row
              key={entry.friendship.id}
              entry={entry}
              right={
                <Pressable onPress={() => onRemove(entry, 'Anfrage zurückziehen?')}>
                  <Text style={[styles.pending, { color: c.textSecondary }]}>Ausstehend</Text>
                </Pressable>
              }
            />
          ))}
        </>
      ) : null}

      {data.accepted.length > 0 ? (
        <>
          <Text style={[styles.section, { color: c.textSecondary }]}>
            Freunde · {data.accepted.length}
          </Text>
          {data.accepted.map((entry) => (
            <Row
              key={entry.friendship.id}
              entry={entry}
              right={
                <Pressable
                  onPress={() => onRemove(entry, 'Freund entfernen?')}
                  hitSlop={8}
                  style={styles.iconBtn}>
                  <Ionicons name="ellipsis-horizontal" size={20} color={c.textSecondary} />
                </Pressable>
              }
            />
          ))}
        </>
      ) : null}

      {hasNothing ? (
        <View style={styles.empty}>
          <Text style={styles.emptyEmoji}>👋</Text>
          <Text style={[styles.emptyText, { color: c.textSecondary }]}>
            Noch keine Freunde. Füge jemanden über Username oder QR-Code hinzu.
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderRadius: 12,
    paddingVertical: Spacing.three,
  },
  addButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  section: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: Spacing.three,
    marginBottom: Spacing.one,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: 12,
    padding: Spacing.three,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 18, fontWeight: '700' },
  username: { fontSize: 16, fontWeight: '600' },
  displayName: { fontSize: 13, marginTop: 1 },
  actions: { flexDirection: 'row', gap: Spacing.two },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pending: { fontSize: 14, fontWeight: '600' },
  empty: { alignItems: 'center', marginTop: Spacing.six, paddingHorizontal: Spacing.four, gap: Spacing.two },
  emptyEmoji: { fontSize: 48 },
  emptyText: { fontSize: 15, textAlign: 'center', lineHeight: 21 },
});
