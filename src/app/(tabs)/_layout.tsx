import { Ionicons } from '@expo/vector-icons';
import { Tabs } from 'expo-router';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';
import { useAuth } from '@/lib/auth';
import { startBackgroundTracking } from '@/lib/locationTask';
import { supabase } from '@/lib/supabase';

const BRAND = '#208AEF';

export default function TabsLayout() {
  const c = Colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
  const { session } = useAuth();

  // Resume background tracking on app launch if the user has sharing enabled.
  useEffect(() => {
    const uid = session?.user.id;
    if (!uid) return;
    (async () => {
      const { data } = await supabase
        .from('user_presence')
        .select('sharing_enabled')
        .eq('user_id', uid)
        .single();
      if (data?.sharing_enabled) await startBackgroundTracking().catch(() => {});
    })();
  }, [session?.user.id]);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: BRAND,
        tabBarInactiveTintColor: c.textSecondary,
        headerStyle: { backgroundColor: c.background },
        headerTitleStyle: { color: c.text },
        tabBarStyle: { backgroundColor: c.background },
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Karte',
          tabBarIcon: ({ color, size }) => <Ionicons name="map" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: 'Freunde',
          tabBarIcon: ({ color, size }) => <Ionicons name="people" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profil',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-circle" color={color} size={size} />
          ),
        }}
      />
    </Tabs>
  );
}
