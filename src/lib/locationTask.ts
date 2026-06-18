import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { supabase } from '@/lib/supabase';

export const BACKGROUND_LOCATION_TASK = 'friends-map-background-location';

// Registered at import time (this module is imported once from the root layout).
// Fires in the background with batched location updates and reports the latest
// position to the proximity engine via the report-location Edge Function.
TaskManager.defineTask(BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    console.warn('[bg-location] task error:', error.message);
    return;
  }
  const locations = (data as { locations?: Location.LocationObject[] } | undefined)?.locations;
  const latest = locations?.[locations.length - 1];
  if (!latest) return;

  try {
    await supabase.functions.invoke('report-location', {
      body: {
        lat: latest.coords.latitude,
        lng: latest.coords.longitude,
        accuracy: latest.coords.accuracy ?? null,
      },
    });
  } catch (e) {
    console.warn('[bg-location] report failed:', e);
  }
});

/**
 * Requests foreground + background ("Always") permission and starts batched
 * background location updates. Returns false if permission was denied.
 */
export async function startBackgroundTracking(): Promise<boolean> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;
  const bg = await Location.requestBackgroundPermissionsAsync();
  if (bg.status !== 'granted') return false;

  const already = await isBackgroundTrackingActive();
  if (already) return true;

  await Location.startLocationUpdatesAsync(BACKGROUND_LOCATION_TASK, {
    accuracy: Location.Accuracy.Balanced,
    distanceInterval: 100, // metres of movement before a new update
    deferredUpdatesInterval: 60_000, // batch background updates (ms)
    pausesUpdatesAutomatically: true,
    activityType: Location.ActivityType.Fitness,
    showsBackgroundLocationIndicator: false,
    foregroundService: {
      notificationTitle: 'Friends Map',
      notificationBody: 'Standort wird geteilt, um Freunde in der Nähe zu finden.',
    },
  });
  return true;
}

export async function stopBackgroundTracking(): Promise<void> {
  if (await isBackgroundTrackingActive()) {
    await Location.stopLocationUpdatesAsync(BACKGROUND_LOCATION_TASK);
  }
}

export async function isBackgroundTrackingActive(): Promise<boolean> {
  return Location.hasStartedLocationUpdatesAsync(BACKGROUND_LOCATION_TASK).catch(() => false);
}
