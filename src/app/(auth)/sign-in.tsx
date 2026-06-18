import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Colors, Spacing } from '@/constants/theme';
import { createSessionFromUrl, useAuth } from '@/lib/auth';

const BRAND = '#208AEF';

export default function SignIn() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const { signInWithEmail } = useAuth();

  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [showPaste, setShowPaste] = useState(false);
  const [pastedUrl, setPastedUrl] = useState('');

  async function onSubmit() {
    const trimmed = email.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    const result = await signInWithEmail(trimmed);
    setLoading(false);
    if (result.error) setError(result.error);
    else setSent(true);
  }

  // Dev fallback: paste the redirect URL from the login email (it carries the
  // session tokens) when deep-linking back into the app isn't set up yet.
  async function onPasteLogin() {
    const url = pastedUrl.trim();
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      const session = await createSessionFromUrl(url);
      if (!session) setError('Im Link wurden keine gültigen Tokens gefunden.');
      // On success the auth listener swaps to the app automatically.
    } catch (e: any) {
      setError(e?.message ?? 'Login-Link ungültig oder abgelaufen.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: c.background }]}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.inner}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets>
        <Text style={[styles.logo, { color: BRAND }]}>Friends Map</Text>

        {sent ? (
          <>
            <Text style={[styles.title, { color: c.text }]}>Check deine Mails 📬</Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]}>
              Wir haben dir einen Login-Link an {email} geschickt. Öffne die Mail{' '}
              <Text style={{ fontWeight: '700' }}>auf diesem Gerät</Text> und tippe auf den Link, um
              dich anzumelden.
            </Text>
            <Pressable
              onPress={() => {
                setSent(false);
                setError(null);
              }}
              hitSlop={8}>
              <Text style={[styles.link, { color: BRAND }]}>Andere E-Mail / erneut senden</Text>
            </Pressable>
          </>
        ) : (
          <>
            <Text style={[styles.title, { color: c.text }]}>Anmelden</Text>
            <Text style={[styles.subtitle, { color: c.textSecondary }]}>
              Gib deine E-Mail ein – wir senden dir einen magischen Login-Link.
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="du@example.com"
              placeholderTextColor={c.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              inputMode="email"
              returnKeyType="go"
              onSubmitEditing={onSubmit}
              style={[styles.input, { color: c.text, backgroundColor: c.backgroundElement }]}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <Pressable
              onPress={onSubmit}
              disabled={loading}
              style={[styles.button, { backgroundColor: BRAND, opacity: loading ? 0.7 : 1 }]}>
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.buttonText}>Login-Link senden</Text>
              )}
            </Pressable>
          </>
        )}

        <View style={styles.pasteSection}>
          <Pressable onPress={() => setShowPaste((v) => !v)} hitSlop={8}>
            <Text style={[styles.link, { color: c.textSecondary }]}>
              {showPaste ? 'Verbergen' : 'Login-Link einfügen (Dev)'}
            </Text>
          </Pressable>
          {showPaste ? (
            <>
              <TextInput
                value={pastedUrl}
                onChangeText={setPastedUrl}
                placeholder="http://localhost:3000/#access_token=…"
                placeholderTextColor={c.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                multiline
                style={[
                  styles.input,
                  { color: c.text, backgroundColor: c.backgroundElement, height: 80 },
                ]}
              />
              <Pressable
                onPress={onPasteLogin}
                disabled={loading}
                style={[styles.button, { backgroundColor: BRAND, opacity: loading ? 0.7 : 1 }]}>
                <Text style={styles.buttonText}>Mit Link einloggen</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  inner: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    gap: Spacing.three,
  },
  logo: { fontSize: 28, fontWeight: '800', marginBottom: Spacing.three },
  title: { fontSize: 26, fontWeight: '700' },
  subtitle: { fontSize: 15, lineHeight: 21 },
  input: {
    borderRadius: 12,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    fontSize: 16,
    marginTop: Spacing.two,
  },
  button: {
    borderRadius: 12,
    paddingVertical: Spacing.three,
    alignItems: 'center',
    marginTop: Spacing.two,
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { fontSize: 15, fontWeight: '600', marginTop: Spacing.two },
  error: { color: '#E5484D', fontSize: 14 },
  pasteSection: { marginTop: Spacing.five, gap: Spacing.two },
});
