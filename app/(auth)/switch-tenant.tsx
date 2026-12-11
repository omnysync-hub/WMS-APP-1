import { useState } from "react";
import { Alert, ScrollView, Text, View } from "react-native";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TextField } from "@/components/ui/TextField";
import * as SecureStore from "expo-secure-store";
import { Button } from "@/components/ui/Button";
import { ERP_BASE_URL, normalizeSafeApiBaseUrl, setErpBaseUrl } from "@/services/api";
import { getFailedCount, getPendingCount } from "@/services/syncService";
import { colors, layout, space, type } from "@/constants/theme";
import { useAuthStore } from "@/store/authStore";

const PRESETS = [
  { label: "Production (softwareworkmanservices.com.pk)", url: "https://softwareworkmanservices.com.pk" },
  { label: "Production (VPS IP)", url: "http://169.58.158.49" },
  { label: "Android Emulator → localhost", url: "http://10.0.2.2:3001" },
  { label: "iOS Simulator → localhost", url: "http://localhost:3001" },
];

export default function SwitchTenantScreen() {
  const [url, setUrl] = useState(ERP_BASE_URL);

  async function save(next: string) {
    try {
      // Pinned to known Workman servers (plus private-LAN http in dev builds); see services/api.ts.
      const safe = normalizeSafeApiBaseUrl(next);
      if (!safe) {
        throw new Error(
          __DEV__
            ? "Use a known Workman server, or an HTTP localhost/private-LAN address while developing."
            : "This app can connect only to the official Workman servers."
        );
      }
      const cleaned = safe;
      if (cleaned !== ERP_BASE_URL) {
        // Hardening C14: switching servers signs out and wipes the queue.
        // A technician mid-shift can carry a day of unsent work — never
        // destroy it silently from a settings screen. Block the switch
        // while anything is unsent; switching is only possible after an
        // explicit "Discard and switch" confirmation below, which is
        // passed through so logout() does not ask a second time.
        const [pending, failed] = await Promise.all([getPendingCount(), getFailedCount()]);
        if (pending + failed > 0) {
          const proceed = await new Promise<boolean>((resolve) => {
            Alert.alert(
              "Unsynced work on this phone",
              `You have ${pending + failed} offline action${pending + failed === 1 ? "" : "s"} that haven't reached the office yet. Switching servers signs you out and DELETES them. Connect to the internet and let them send first — or discard them and switch.`,
              [
                { text: "Keep my work", style: "cancel", onPress: () => resolve(false) },
                {
                  text: "Discard and switch",
                  style: "destructive",
                  onPress: () => resolve(true),
                },
              ],
              { cancelable: true, onDismiss: () => resolve(false) }
            );
          });
          if (!proceed) return;
        }
        // Never carry a signed session to a different host.
        await useAuthStore.getState().logout({ queueDiscardConfirmed: true });
      }
      await SecureStore.setItemAsync("wms_api_url", cleaned);
      setErpBaseUrl(cleaned);
      setUrl(cleaned);
      Alert.alert("Saved", `API base URL set to:\n${cleaned}`);
    } catch (error) {
      Alert.alert("Invalid server address", error instanceof Error ? error.message : "Enter a valid URL.");
    }
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Connection settings" subtitle="Point the companion at your ERP host." />
      <Text style={{ color: colors.textMuted, marginBottom: space.md, ...type.bodySmall }}>
        Point the companion at your ERP host. Physical devices need your LAN IP (e.g. http://192.168.x.x:3001).
      </Text>
      <TextField
        value={url}
        onChangeText={setUrl}
        autoCapitalize="none"
style={{ marginBottom: space.md }}
      />
      <Button title="Save custom URL" onPress={() => save(url)} />
      <View style={{ marginTop: layout.section, gap: space.sm }}>
        {PRESETS.map((p) => (
          <Button
            key={p.url}
            title={p.label}
            variant="secondary"
            onPress={() => save(p.url)}
          />
        ))}
      </View>
    </ScrollView>
  );
}
