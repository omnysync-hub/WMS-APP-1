import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import * as SecureStore from "expo-secure-store";

const DEVICE_ID_KEY = "wms_device_id";

let identityPromise: Promise<{ deviceId: string; deviceName: string }> | null =
  null;

/** Memoised: the device id is stable for the life of the install, but every
 * punch (and login) otherwise pays a SecureStore round-trip for it. */
export function getDeviceIdentity() {
  if (!identityPromise) {
    identityPromise = loadDeviceIdentity().catch((e) => {
      identityPromise = null;
      throw e;
    });
  }
  return identityPromise;
}

async function loadDeviceIdentity() {
  let deviceId = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = Crypto.randomUUID();
    await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId);
  }

  const deviceName = [Device.manufacturer, Device.modelName]
    .filter(Boolean)
    .join(" ") || "Workman mobile device";

  return { deviceId, deviceName };
}
