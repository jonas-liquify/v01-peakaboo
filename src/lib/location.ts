import * as Location from 'expo-location';

import { supabase } from '@/lib/supabase';

export type ReportResult = { matches: number; notified: number };

/** Ask for foreground location permission. Returns whether it was granted. */
export async function ensureForegroundPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

export async function getForegroundPermissionStatus(): Promise<Location.PermissionStatus> {
  const { status } = await Location.getForegroundPermissionsAsync();
  return status;
}

/**
 * Reads the current position and sends it to the report-location Edge Function,
 * which stores it and runs the proximity check server-side. Returns how many
 * matches/pushes resulted (useful for debugging).
 */
export async function reportCurrentLocation(): Promise<ReportResult> {
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  const { data, error } = await supabase.functions.invoke('report-location', {
    body: {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy ?? null,
    },
  });
  if (error) throw error;
  return { matches: data?.matches ?? 0, notified: data?.notified ?? 0 };
}

/** Stop sharing: removes the stored location so the user can't be matched. */
export async function clearMyLocation(userId: string): Promise<void> {
  const { error } = await supabase.from('locations').delete().eq('user_id', userId);
  if (error) throw error;
}
