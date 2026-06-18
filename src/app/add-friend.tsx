import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Colors, Spacing } from '@/constants/theme';
import {
  findByUsername,
  getMyId,
  searchProfiles,
  sendFriendRequest,
  type Profile,
  type SendResult,
} from '@/lib/friends';
import { supabase } from '@/lib/supabase';

const BRAND = '#208AEF';
const QR_PREFIX = 'friendsmap://u/';

function resultMessage(result: SendResult, username: string): string {
  switch (result) {
    case 'requested':
      return `Anfrage an @${username} gesendet ✅`;
    case 'accepted':
      return `Ihr seid jetzt Freunde 🎉 (@${username})`;
    case 'already_friends':
      return `Ihr seid bereits Freunde (@${username})`;
    case 'pending':
      return `Es läuft bereits eine Anfrage mit @${username}`;
  }
}

function parseUsernameFromQR(data: string): string {
  if (data.startsWith(QR_PREFIX)) {
    return decodeURIComponent(data.slice(QR_PREFIX.length));
  }
  return data.trim().replace(/^@/, '');
}

export default function AddFriendScreen() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];

  const [myUsername, setMyUsername] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Profile[]>([]);
  const [searching, setSearching] = useState(false);
  const [sendingId, setSendingId] = useState<string | null>(null);

  const [scanning, setScanning] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const scanLock = useRef(false);
  const myIdRef = useRef<string | null>(null);

  useEffect(() => {
    (async () => {
      const myId = await getMyId();
      myIdRef.current = myId;
      if (!myId) return;
      const { data } = await supabase.from('profiles').select('username').eq('id', myId).single();
      setMyUsername(data?.username ?? null);
    })();
  }, []);

  // Debounced search.
  useEffect(() => {
    const myId = myIdRef.current;
    if (!myId || query.trim().length === 0) {
      setResults([]);
      return;
    }
    setSearching(true);
    const handle = setTimeout(async () => {
      try {
        setResults(await searchProfiles(query, myId));
      } catch (e: any) {
        Alert.alert('Fehler', String(e?.message ?? e));
      } finally {
        setSearching(false);
      }
    }, 300);
    return () => clearTimeout(handle);
  }, [query]);

  async function onSend(target: Profile) {
    setSendingId(target.id);
    try {
      const result = await sendFriendRequest(target.id);
      Alert.alert('Friends Map', resultMessage(result, target.username));
    } catch (e: any) {
      Alert.alert('Fehler', String(e?.message ?? e));
    } finally {
      setSendingId(null);
    }
  }

  async function onScanned(data: string) {
    if (scanLock.current) return;
    scanLock.current = true;
    setScanning(false);
    const username = parseUsernameFromQR(data);
    try {
      const profile = await findByUsername(username);
      if (!profile) {
        Alert.alert('Nicht gefunden', `Kein Nutzer "${username}".`);
        return;
      }
      const result = await sendFriendRequest(profile.id);
      Alert.alert('Friends Map', resultMessage(result, profile.username));
    } catch (e: any) {
      Alert.alert('Fehler', String(e?.message ?? e));
    } finally {
      // Allow scanning again after a short delay.
      setTimeout(() => {
        scanLock.current = false;
      }, 1500);
    }
  }

  async function openScanner() {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Kamera', 'Ohne Kamera-Zugriff kann kein QR-Code gescannt werden.');
        return;
      }
    }
    scanLock.current = false;
    setScanning(true);
  }

  if (scanning) {
    return (
      <View style={styles.scannerContainer}>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => onScanned(data)}
        />
        <View style={styles.scanFrame} />
        <Pressable onPress={() => setScanning(false)} style={styles.scanCancel}>
          <Text style={styles.scanCancelText}>Abbrechen</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView style={{ backgroundColor: c.background }} contentContainerStyle={styles.content}>
      {/* My QR */}
      <View style={[styles.qrCard, { backgroundColor: c.backgroundElement }]}>
        <Text style={[styles.qrLabel, { color: c.textSecondary }]}>Dein Code</Text>
        {myUsername ? (
          <>
            <View style={styles.qrBox}>
              <QRCode value={`${QR_PREFIX}${encodeURIComponent(myUsername)}`} size={180} />
            </View>
            <Text style={[styles.qrUsername, { color: c.text }]}>@{myUsername}</Text>
          </>
        ) : (
          <ActivityIndicator color={BRAND} />
        )}
      </View>

      <Pressable onPress={openScanner} style={[styles.scanButton, { borderColor: BRAND }]}>
        <Ionicons name="qr-code-outline" size={20} color={BRAND} />
        <Text style={[styles.scanButtonText, { color: BRAND }]}>QR-Code scannen</Text>
      </Pressable>

      {/* Username search */}
      <Text style={[styles.searchLabel, { color: c.textSecondary }]}>Per Username suchen</Text>
      <View style={[styles.searchBox, { backgroundColor: c.backgroundElement }]}>
        <Ionicons name="search" size={18} color={c.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="username"
          placeholderTextColor={c.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.searchInput, { color: c.text }]}
        />
        {searching ? <ActivityIndicator color={c.textSecondary} /> : null}
      </View>

      {results.map((p) => (
        <View key={p.id} style={[styles.resultRow, { backgroundColor: c.backgroundElement }]}>
          <View style={[styles.avatar, { backgroundColor: c.backgroundSelected }]}>
            <Text style={[styles.avatarText, { color: c.text }]}>
              {p.username.charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.username, { color: c.text }]}>@{p.username}</Text>
            {p.display_name ? (
              <Text style={[styles.displayName, { color: c.textSecondary }]}>{p.display_name}</Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => onSend(p)}
            disabled={sendingId === p.id}
            style={[styles.sendBtn, { backgroundColor: BRAND, opacity: sendingId === p.id ? 0.6 : 1 }]}>
            {sendingId === p.id ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Ionicons name="person-add" size={18} color="#fff" />
            )}
          </Pressable>
        </View>
      ))}

      {query.trim().length > 0 && !searching && results.length === 0 ? (
        <Text style={[styles.noResults, { color: c.textSecondary }]}>Niemand gefunden.</Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: Spacing.three, gap: Spacing.two },
  qrCard: { alignItems: 'center', borderRadius: 16, padding: Spacing.four, gap: Spacing.three },
  qrLabel: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase' },
  qrBox: { backgroundColor: '#fff', padding: Spacing.three, borderRadius: 12 },
  qrUsername: { fontSize: 18, fontWeight: '700' },
  scanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    borderWidth: 1.5,
    borderRadius: 12,
    paddingVertical: Spacing.three,
  },
  scanButtonText: { fontSize: 16, fontWeight: '700' },
  searchLabel: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginTop: Spacing.three,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: Spacing.three },
  resultRow: {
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
  sendBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  noResults: { fontSize: 14, textAlign: 'center', marginTop: Spacing.three },
  scannerContainer: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  scanFrame: {
    width: 240,
    height: 240,
    borderWidth: 3,
    borderColor: '#fff',
    borderRadius: 24,
    backgroundColor: 'transparent',
  },
  scanCancel: {
    position: 'absolute',
    bottom: 60,
    paddingHorizontal: Spacing.five,
    paddingVertical: Spacing.three,
    backgroundColor: 'rgba(255,255,255,0.2)',
    borderRadius: 24,
  },
  scanCancelText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
