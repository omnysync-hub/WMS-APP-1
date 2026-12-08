import { Linking, Platform } from "react-native";
import * as Location from "expo-location";
import * as SecureStore from "expo-secure-store";
import { KEY_LOCATION_FLOW_DONE } from "@/constants/location";

export type LocationPermState = {
  foreground: Location.PermissionStatus;
  background: Location.PermissionStatus;
  canAskAgain: boolean;
  trackingReady: boolean;
};

export async function getLocationPermState(): Promise<LocationPermState> {
  // Hardening A7: the gate and the launch-resume path call this without
  // their own guards — a native permission call throwing on an OEM build
  // (seen on cheap import handsets) escaped as an unhandled rejection at
  // root. Degrade to "not granted" so the gate shows its guidance UI.
  try {
    const fg = await Location.getForegroundPermissionsAsync();
    const bg = await Location.getBackgroundPermissionsAsync();
    const trackingReady =
      fg.status === Location.PermissionStatus.GRANTED &&
      bg.status === Location.PermissionStatus.GRANTED;
    return {
      foreground: fg.status,
      background: bg.status,
      canAskAgain: fg.canAskAgain !== false && bg.canAskAgain !== false,
      trackingReady,
    };
  } catch {
    return {
      foreground: Location.PermissionStatus.UNDETERMINED,
      background: Location.PermissionStatus.UNDETERMINED,
      canAskAgain: true,
      trackingReady: false,
    };
  }
}

export async function wasLocationFlowCompleted(employeeId: string): Promise<boolean> {
  const v = await SecureStore.getItemAsync(`${KEY_LOCATION_FLOW_DONE}_${employeeId}`);
  return v === "1";
}

export async function markLocationFlowCompleted(employeeId: string): Promise<void> {
  await SecureStore.setItemAsync(`${KEY_LOCATION_FLOW_DONE}_${employeeId}`, "1");
}

/**
 * Request foreground then background via raw OS dialogs (no in-app policy UI).
 *
 * Android 11+ (API 30+): the runtime dialog for ACCESS_BACKGROUND_LOCATION
 * never offers "Allow all the time" (it only re-offers "While using the
 * app" / "Only this time" / "Don't allow"), so firing it can never succeed —
 * background must be granted from the app's system Settings page instead.
 * On Android 11+ this therefore stops after the foreground request and the
 * enforcement gate guides the user through Settings. On Android 10 the
 * dialog CAN grant "all the time", and on iOS
 * requestBackgroundPermissionsAsync() is the correct "Always" upgrade
 * prompt, so both still request background here.
 */
export async function requestTechnicianLocationPermissions(): Promise<LocationPermState> {
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== Location.PermissionStatus.GRANTED) {
    return getLocationPermState();
  }

  if (backgroundPermissionNeedsSettings()) {
    return getLocationPermState();
  }

  // Android 10: must request background as a separate step after foreground
  if (Platform.OS === "android") {
    await new Promise((r) => setTimeout(r, 350));
  }

  await Location.requestBackgroundPermissionsAsync();
  return getLocationPermState();
}

/** Request ONLY the foreground permission via the runtime dialog. */
export async function requestForegroundLocationPermission(): Promise<LocationPermState> {
  await Location.requestForegroundPermissionsAsync();
  return getLocationPermState();
}

/**
 * Request ONLY the background permission via the OS flow. Only meaningful
 * where that flow can actually grant it: Android 10's runtime dialog, or
 * iOS's "Always" upgrade prompt. On Android 11+ use Settings instead —
 * see backgroundPermissionNeedsSettings().
 */
export async function requestBackgroundLocationPermission(): Promise<LocationPermState> {
  await Location.requestBackgroundPermissionsAsync();
  return getLocationPermState();
}

/**
 * True when "Allow all the time" can ONLY be granted from the app's system
 * Settings page: Android 11+ (API 30+) never offers it in a runtime dialog.
 */
export function backgroundPermissionNeedsSettings(): boolean {
  return (
    Platform.OS === "android" &&
    typeof Platform.Version === "number" &&
    Platform.Version >= 30
  );
}

export function openAppLocationSettings() {
  void Linking.openSettings();
}

export type LocationEnforcementState = {
  servicesEnabled: boolean;
  foregroundGranted: boolean;
  backgroundGranted: boolean;
  permissionGranted: boolean;
  /** True only when BOTH permission prompts can still be shown. */
  canAskAgain: boolean;
  foregroundCanAskAgain: boolean;
  backgroundCanAskAgain: boolean;
  isReady: boolean;
};

export async function checkLocationEnforcement(): Promise<LocationEnforcementState> {
  try {
    const servicesEnabled = await Location.hasServicesEnabledAsync();
    const fg = await Location.getForegroundPermissionsAsync();
    const bg = await Location.getBackgroundPermissionsAsync();
    const foregroundGranted = fg.status === Location.PermissionStatus.GRANTED;
    const backgroundGranted = bg.status === Location.PermissionStatus.GRANTED;
    const permissionGranted = foregroundGranted && backgroundGranted;
    const foregroundCanAskAgain = fg.canAskAgain !== false;
    const backgroundCanAskAgain = bg.canAskAgain !== false;
    return {
      servicesEnabled,
      foregroundGranted,
      backgroundGranted,
      permissionGranted,
      canAskAgain: foregroundCanAskAgain && backgroundCanAskAgain,
      foregroundCanAskAgain,
      backgroundCanAskAgain,
      isReady: servicesEnabled && permissionGranted,
    };
  } catch {
    return {
      servicesEnabled: false,
      foregroundGranted: false,
      backgroundGranted: false,
      permissionGranted: false,
      canAskAgain: true,
      foregroundCanAskAgain: true,
      backgroundCanAskAgain: true,
      isReady: false,
    };
  }
}

export async function enableDeviceLocationProvider(): Promise<void> {
  if (Platform.OS === "android") {
    try {
      await Location.enableNetworkProviderAsync();
      const enabled = await Location.hasServicesEnabledAsync();
      if (enabled) return;
    } catch {
      /* user rejected or provider not available; open location settings */
    }

    try {
      // Direct intent to Android system Location screen
      await Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS");
      return;
    } catch {
      /* fallback to app settings */
    }
  }
  openAppLocationSettings();
}
