import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
  useColorScheme,
} from 'react-native';

import { GlassCard } from '@/components/glass';
import { Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { clearMyLocation } from '@/lib/location';
import { startBackgroundTracking, stopBackgroundTracking } from '@/lib/locationTask';
import { supabase } from '@/lib/supabase';

const BRAND = '#208AEF';

type Mode = 'normal' | 'party' | 'travel' | 'stealth';

const MODES: { key: Mode; label: string; emoji: string; hint: string }[] = [
  { key: 'normal', label: 'Normal', emoji: '📍', hint: 'Standard-Umkreis, sichtbar' },
  { key: 'party', label: 'Party', emoji: '🎉', hint: 'Kleiner Umkreis' },
  { key: 'travel', label: 'Travel', emoji: '✈️', hint: 'Großer Umkreis' },
  { key: 'stealth', label: 'Stealth', emoji: '🥷', hint: 'Du bleibst unsichtbar' },
];

export default function ProfileScreen() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const { session, signOut } = useAuth();
  const userId = session?.user.id;

  const [username, setUsername] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [sharing, setSharing] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    (async () => {
      const [{ data: profile }, { data: presence }] = await Promise.all([
        supabase.from('profiles').select('username').eq('id', userId).single(),
        supabase.from('user_presence').select('mode, sharing_enabled').eq('user_id', userId).single(),
      ]);
      if (!active) return;
      setUsername(profile?.username ?? null);
      setMode((presence?.mode as Mode) ?? 'normal');
      setSharing(presence?.sharing_enabled ?? true);
    })();
    return () => {
      active = false;
    };
  }, [userId]);

  const toggleSharing = useCallback(
    async (next: boolean) => {
      if (!userId) return;
      setSharing(next);

      if (next) {
        // Needs "Always" location permission to track in the background.
        const ok = await startBackgroundTracking();
        if (!ok) {
          setSharing(false);
          Alert.alert(
            'Standort benötigt',
            'Erlaube „Immer"-Standortzugriff in den Einstellungen, damit dich Freunde in der Nähe finden.',
          );
          return;
        }
      } else {
        await stopBackgroundTracking();
      }

      const { error } = await supabase
        .from('user_presence')
        .update({ sharing_enabled: next, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      if (error) {
        setSharing(!next); // revert on failure
        return;
      }
      // When turning sharing off, remove the stored location so we can't be matched.
      if (!next) await clearMyLocation(userId).catch(() => {});
    },
    [userId],
  );

  const changeMode = useCallback(
    async (next: Mode) => {
      if (!userId || next === mode) return;
      const previous = mode;
      setMode(next);
      setSaving(true);
      const { error } = await supabase
        .from('user_presence')
        .update({ mode: next, updated_at: new Date().toISOString() })
        .eq('user_id', userId);
      setSaving(false);
      if (error) setMode(previous); // revert on failure
    },
    [userId, mode],
  );

  return (
    <ScrollView
      style={{ backgroundColor: c.background }}
      contentContainerStyle={styles.content}>
      <Text style={[styles.username, { color: c.text }]}>
        {username ? `@${username}` : '…'}
      </Text>
      <Text style={[styles.email, { color: c.textSecondary }]}>{session?.user.email}</Text>

      <GlassCard style={styles.shareRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.shareLabel, { color: c.text }]}>Standort teilen</Text>
          <Text style={[styles.shareHint, { color: c.textSecondary }]}>
            Aus = du bist für niemanden sichtbar und bekommst keine Treffer.
          </Text>
        </View>
        <Switch value={sharing} onValueChange={toggleSharing} trackColor={{ true: BRAND }} />
      </GlassCard>

      <Text style={[styles.sectionTitle, { color: c.text }]}>Modus</Text>
      <View style={styles.modeGrid}>
        {MODES.map((m) => {
          const selected = mode === m.key;
          return (
            <Pressable
              key={m.key}
              onPress={() => changeMode(m.key)}
              style={[
                styles.modeCard,
                { backgroundColor: selected ? BRAND : c.backgroundElement },
              ]}>
              <Text style={styles.modeEmoji}>{m.emoji}</Text>
              <Text style={[styles.modeLabel, { color: selected ? '#fff' : c.text }]}>
                {m.label}
              </Text>
              <Text
                style={[styles.modeHint, { color: selected ? '#eaf2ff' : c.textSecondary }]}>
                {m.hint}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {saving ? <ActivityIndicator color={BRAND} style={{ marginTop: Spacing.two }} /> : null}

      <Pressable onPress={signOut} style={[styles.signOut, { borderColor: c.backgroundSelected }]}>
        <Text style={styles.signOutText}>Abmelden</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.four, gap: Spacing.two },
  username: { fontSize: 24, fontWeight: '800' },
  email: { fontSize: 15, marginBottom: Spacing.three },
  shareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: 14,
    marginTop: Spacing.two,
  },
  shareLabel: { fontSize: 16, fontWeight: '600' },
  shareHint: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  sectionTitle: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', marginTop: Spacing.two },
  modeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two, marginTop: Spacing.two },
  modeCard: {
    flexBasis: '47%',
    flexGrow: 1,
    borderRadius: 14,
    padding: Spacing.three,
    gap: 2,
  },
  modeEmoji: { fontSize: 24 },
  modeLabel: { fontSize: 16, fontWeight: '700' },
  modeHint: { fontSize: 12 },
  signOut: {
    marginTop: Spacing.five,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: Spacing.three,
    alignItems: 'center',
  },
  signOutText: { color: '#E5484D', fontSize: 16, fontWeight: '600' },
});
