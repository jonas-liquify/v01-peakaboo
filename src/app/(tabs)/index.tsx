import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useColorScheme,
} from 'react-native';
import * as Location from 'expo-location';
import MapView from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassButton, GlassCard } from '@/components/glass';
import { Colors, Spacing } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { loadNearby, type NearbyEntry } from '@/lib/friends';
import { ensureForegroundPermission, reportCurrentLocation } from '@/lib/location';

const BRAND = '#208AEF';
const BERLIN = { latitude: 52.52, longitude: 13.405, latitudeDelta: 0.05, longitudeDelta: 0.05 };

function formatDistance(m: number | null): string {
  if (m == null) return '';
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km entfernt` : `${Math.round(m)} m entfernt`;
}

export default function MapScreen() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const userId = session?.user.id;
  const mapRef = useRef<MapView>(null);

  const [nearby, setNearby] = useState<NearbyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);

  const refresh = useCallback(async () => {
    if (!userId) return;
    try {
      setNearby(await loadNearby(userId));
    } catch (e) {
      console.warn('[map] loadNearby', e);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // Center the map on the user's current position if we may read it.
  useEffect(() => {
    (async () => {
      const { status } = await Location.getForegroundPermissionsAsync();
      if (status !== 'granted') return;
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      mapRef.current?.animateToRegion({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        latitudeDelta: 0.04,
        longitudeDelta: 0.04,
      });
    })().catch(() => {});
  }, []);

  async function onShare() {
    setSharing(true);
    try {
      const granted = await ensureForegroundPermission();
      if (!granted) {
        Alert.alert(
          'Standort benötigt',
          'Erlaube den Standortzugriff, damit dich Freunde in der Nähe finden können.',
        );
        return;
      }
      const result = await reportCurrentLocation();
      await refresh();
      Alert.alert(
        'Standort geteilt ✅',
        result.matches > 0
          ? `${result.matches} Freund(e) in deiner Nähe.`
          : 'Aktuell ist niemand in deiner Nähe.',
      );
    } catch (e: any) {
      Alert.alert('Fehler', e?.message ?? 'Standort konnte nicht geteilt werden.');
    } finally {
      setSharing(false);
    }
  }

  return (
    <View style={styles.container}>
      <MapView
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        initialRegion={BERLIN}
        showsUserLocation
        showsMyLocationButton={false}
      />

      {/* Floating glass chrome on top of the map */}
      <View style={[styles.overlay, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <GlassCard style={styles.headerPill}>
          <Text style={[styles.headerText, { color: c.text }]}>In der Nähe</Text>
        </GlassCard>

        <View style={{ flex: 1 }} pointerEvents="none" />

        <GlassCard style={[styles.panel, { marginBottom: insets.bottom + 90 }]}>
          <GlassButton onPress={onShare} disabled={sharing} tintColor={BRAND} style={styles.shareBtn}>
            {sharing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.shareText}>📍 Standort jetzt teilen</Text>
            )}
          </GlassButton>

          {loading ? (
            <ActivityIndicator color={BRAND} style={{ marginVertical: Spacing.three }} />
          ) : nearby.length === 0 ? (
            <Text style={[styles.empty, { color: c.textSecondary }]}>
              Gerade ist niemand in deiner Nähe.
            </Text>
          ) : (
            <ScrollView style={styles.list} contentContainerStyle={{ gap: Spacing.two }}>
              {nearby.map((n) => (
                <View key={n.profile.id} style={styles.row}>
                  <View style={[styles.avatar, { backgroundColor: BRAND }]}>
                    <Text style={styles.avatarText}>
                      {(n.profile.display_name || n.profile.username).charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.name, { color: c.text }]}>
                      {n.profile.display_name || n.profile.username}
                    </Text>
                    <Text style={[styles.sub, { color: c.textSecondary }]}>
                      {formatDistance(n.distanceM)}
                    </Text>
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </GlassCard>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.three,
  },
  headerPill: { alignSelf: 'center', paddingHorizontal: Spacing.four, paddingVertical: Spacing.two },
  headerText: { fontSize: 17, fontWeight: '700' },
  panel: { padding: Spacing.three, gap: Spacing.three },
  shareBtn: { alignSelf: 'stretch' },
  shareText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  empty: { fontSize: 14, textAlign: 'center', paddingVertical: Spacing.two },
  list: { maxHeight: 220 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingVertical: 6 },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  name: { fontSize: 16, fontWeight: '600' },
  sub: { fontSize: 13, marginTop: 2 },
});
