import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from "react-native";
import { SyncStatusBanner } from "@/components/ui/SyncStatusBanner";
import { SectionHeader } from "@/components/ui/SectionHeader";
import { LoadingCards } from "@/components/ui/Skeleton";
import { PressableScale } from "@/components/ui/PressableScale";
import { TextField } from "@/components/ui/TextField";
import { Redirect, useFocusEffect } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import {
  Bike,
  Camera,
  CheckCircle2,
  Image as ImageIcon,
  Sun,
  Sunset,
  X,
} from "lucide-react-native";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { InlineBanner } from "@/components/ui/InlineBanner";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import {
  MeterReadingsApi,
  getLastMeterBike,
  meterErrorMessage,
  setLastMeterBike,
  type MeterPeriod,
  type MeterReading,
} from "@/services/meterReadings";
import { useAuthStore } from "@/store/authStore";
import {  colors, radius, space, type, input as inputToken, layout, icon, motion } from "@/constants/theme";
import { formatPktTime, pktServerTodayKey } from "@/lib/pktTime";
import { downscaleJpegDataUrl } from "@/lib/photoDownscale";

/**
 * Bike Fuel Meter (Field Companion):
 * the rider submits two readings per bike per day — "morning" (start of
 * day) and "afternoon" (return) — each with a photo of the meter and the
 * typed odometer km. Today's starting reading is pre-filled from
 * yesterday's ending reading (server carry-forward) and stays editable;
 * submitting saves it as today's explicit morning reading. The ERP turns
 * the day's distance into the auto petrol expense (km × Settings rate).
 * One reading per bike + day + period: the server rejects duplicates, so
 * a wrong reading is corrected by a manager in the ERP.
 *
 * The bike registration itself comes from the ERP: when HR has assigned
 * the rider a bike in HRM → Assets with a recorded registration, the
 * server returns it with the day's readings and the field below is
 * pre-filled and locked — the assigned registration is the truth and
 * cannot be changed in the app (the server also stamps it onto every
 * reading, whatever a client sends). With no assigned bike it falls
 * back to the last number the rider typed, as before.
 */

const MAX_PHOTO_CHARS = 2_700_000; // mirrors the ERP cap for proof photos

async function captureMeterPhoto(fromCamera: boolean): Promise<string | null> {
  if (fromCamera) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Camera permission", "Allow camera access to take the meter photo.");
      return null;
    }
  } else {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Photo permission", "Allow photo access to choose the meter photo.");
      return null;
    }
  }
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 0.45,
    base64: true,
  };
  const result = fromCamera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];
  if (!asset.base64) {
    throw new Error("The photo could not be read. Please retake it.");
  }
  // Hardening B13 (scoped): downscale before the size check — a 12 MP
  // odometer shot used to hard-fail the ERP-mirrored cap and force a
  // retake; at 1600px the digits stay legible and the photo fits.
  const dataUrl = downscaleJpegDataUrl(
    `data:${asset.mimeType || "image/jpeg"};base64,${asset.base64}`
  );
  if (dataUrl.length > MAX_PHOTO_CHARS) {
    throw new Error("The photo is too large. Retake it so the meter fills the frame.");
  }
  return dataUrl;
}

interface PeriodDraft {
  km: string;
  photo: string | null;
}

const EMPTY_DRAFT: PeriodDraft = { km: "", photo: null };

export default function MeterScreen() {
  const employee = useAuthStore((s) => s.employee);
  const isTechnician = employee?.role === "technician";
  // Hardening C8: meter readings are FILED under this date — use the
  // server-anchored PKT day, not the device clock's.
  const date = pktServerTodayKey();

  const [viewingPhoto, setViewingPhoto] = useState<string | null>(null);
  const [bikeRegNo, setBikeRegNo] = useState("");
  const [busy, setBusy] = useState<MeterPeriod | null>(null);
  const [capturing, setCapturing] = useState<MeterPeriod | null>(null);
  const [drafts, setDrafts] = useState<Record<MeterPeriod, PeriodDraft>>({
    morning: EMPTY_DRAFT,
    afternoon: EMPTY_DRAFT,
  });

  const query = useQuery({
    queryKey: ["meter-readings", date, employee?.id],
    enabled: !!employee?.id && isTechnician,
    queryFn: () => MeterReadingsApi.listForDate(date),
    retry: false,
  });

  useFocusEffect(
    useCallback(() => {
      getLastMeterBike().then((last) => {
        if (last) setBikeRegNo((current) => current || last);
      });
    }, [])
  );

  const readings = query.data?.readings ?? [];
  const suggestedStarts = query.data?.suggestedStarts ?? {};
  const bikeDays = query.data?.bikes ?? [];

  // The bike HR assigned to this rider (HRM → Assets), when any. With a
  // recorded registration the field is pre-filled with it and locked —
  // permanently: there is no in-app override (owner's instruction,
  // 2026-12-01). If the assignment is wrong, HR corrects it in the ERP.
  const assignedBike = query.data?.assignedBike ?? null;
  const assignedReg = assignedBike?.registration ?? null;
  const bikeLocked = !!assignedReg;
  useEffect(() => {
    if (assignedReg) setBikeRegNo(assignedReg);
  }, [assignedReg]);

  const bike = bikeRegNo.trim().toUpperCase();
  const submittedFor = (period: MeterPeriod): MeterReading | undefined =>
    readings.find((r) => r.bikeRegNo === bike && r.period === period);
  const bikeDay = bikeDays.find((b) => b.bikeRegNo === bike);

  // Pre-fill the morning (starting) reading from yesterday's ending
  // reading whenever the bike is known and the rider hasn't typed or
  // submitted a morning reading yet. Fully editable — it's a starting
  // point, not a lock.
  const carriedStart = bike ? suggestedStarts[bike] : undefined;
  const morningSubmitted = submittedFor("morning");
  useEffect(() => {
    if (carriedStart == null || morningSubmitted) return;
    setDrafts((d) =>
      d.morning.km.trim() === "" ? { ...d, morning: { ...d.morning, km: String(carriedStart) } } : d
    );
  }, [carriedStart, morningSubmitted]);

  const takePhoto = async (period: MeterPeriod, fromCamera: boolean) => {
    try {
      setCapturing(period);
      const photo = await captureMeterPhoto(fromCamera);
      if (photo) {
        setDrafts((d) => ({ ...d, [period]: { ...d[period], photo } }));
      }
    } catch (e: any) {
      Alert.alert("Photo", e?.message || "Could not capture the photo.");
    } finally {
      setCapturing(null);
    }
  };

  const submit = async (period: MeterPeriod) => {
    const draft = drafts[period];
    if (!bike) {
      Alert.alert("Bike required", "Enter the bike registration number first.");
      return;
    }
    const km = Number(draft.km);
    if (draft.km.trim() === "" || !Number.isFinite(km) || km < 0) {
      Alert.alert("Odometer required", "Type the odometer reading (km) shown in the photo.");
      return;
    }
    if (!draft.photo) {
      Alert.alert("Photo required", "Take a photo of the meter before submitting.");
      return;
    }
    try {
      setBusy(period);
      await MeterReadingsApi.submit({
        bikeRegNo: bike,
        period,
        odometerKm: km,
        photo: draft.photo,
        readingDate: date,
      });
      await setLastMeterBike(bike);
      setDrafts((d) => ({ ...d, [period]: EMPTY_DRAFT }));
      await query.refetch();
      Alert.alert("Saved", `${period === "morning" ? "Morning" : "Afternoon"} reading saved for ${bike}.`);
    } catch (e: any) {
      Alert.alert("Could not save", meterErrorMessage(e, "The reading was not saved. Try again."));
    } finally {
      setBusy(null);
    }
  };

  if (employee && !isTechnician) return <Redirect href="/(tabs)/attendance" />;

  const renderPeriodCard = (period: MeterPeriod) => {
    const isMorning = period === "morning";
    const submitted = bike ? submittedFor(period) : undefined;
    const draft = drafts[period];
    const Icon = isMorning ? Sun : Sunset;

    return (
      <Card key={period} entranceDelay={isMorning ? 0 : motion.stagger} style={{ marginBottom: layout.stack }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginBottom: space.sm }}>
          <Icon color={colors.high} size={icon.row} strokeWidth={icon.stroke} />
          <Text style={{ color: colors.text, fontWeight: "800", fontSize: 16, lineHeight: 22, flex: 1 }}>
            {isMorning ? "Morning — Start of Day" : "Afternoon — Return"}
          </Text>
        </View>

        {submitted ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            {submitted.photo ? (
              <PressableScale onPress={() => setViewingPhoto(submitted.photo)} accessibilityLabel={`View ${period} meter photo full size`}>
                <Image
                  source={{ uri: submitted.photo }}
                  style={{ width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }}
                />
              </PressableScale>
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
                <CheckCircle2 color={colors.success} size={icon.inline} strokeWidth={icon.stroke} />
                <Text style={{ color: colors.success, ...type.caption }}>Submitted</Text>
              </View>
              <Text style={{ color: colors.text, fontWeight: "900", fontSize: 16, marginTop: 2 }}>
                {Number(submitted.odometerKm ?? 0).toLocaleString()} km
              </Text>
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                {formatPktTime(submitted.createdAt)} · Wrong reading? Ask a manager to correct it.
              </Text>
            </View>
          </View>
        ) : (
          <>
            <TextField
              placeholder="Odometer (km) *"
              placeholderTextColor={colors.placeholder}
              value={draft.km}
              onChangeText={(v) => setDrafts((d) => ({ ...d, [period]: { ...d[period], km: v } }))}
              keyboardType="numeric"
              style={inputStyle}
            />
            {isMorning && carriedStart != null ? (
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: space.sm }}>
                Starting reading carried over from yesterday&apos;s ending reading
                ({Number(carriedStart ?? 0).toLocaleString()} km) — it is pre-filled above and you can
                correct it if the meter shows different.
              </Text>
            ) : null}
            {draft.photo ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.md }}>
                <Image
                  source={{ uri: draft.photo }}
                  style={{ width: 64, height: 64, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }}
                />
                <PressableScale
                  onPress={() => setDrafts((d) => ({ ...d, [period]: { ...d[period], photo: null } }))}
                  style={retakeButton}
                >
                  <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14 }}>Retake</Text>
                </PressableScale>
              </View>
            ) : (
              <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Take Photo"
                    variant="secondary"
                    size="md"
                    loading={capturing === period}
                    icon={<Camera color={colors.text} size={icon.control} strokeWidth={icon.stroke} />}
                    onPress={() => void takePhoto(period, true)}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    title="Gallery"
                    variant="secondary"
                    size="md"
                    disabled={capturing === period}
                    icon={<ImageIcon color={colors.text} size={icon.control} strokeWidth={icon.stroke} />}
                    onPress={() => void takePhoto(period, false)}
                  />
                </View>
              </View>
            )}
            <View style={{ marginTop: space.md }}>
              <Button
                title={`Submit ${isMorning ? "Morning" : "Afternoon"} Reading`}
                loading={busy === period}
                onPress={() => void submit(period)}
              />
            </View>
          </>
        )}
      </Card>
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={
        <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />
      }
    >
      <ScreenHeader
        title="Bike Meter"
        subtitle="Submit the morning reading when you take the bike out and the afternoon reading when you return it. Photo of the meter + odometer km, both required."
      />

      <Card style={{ marginBottom: space.md }}>
        <Text style={{ color: colors.text, ...type.label, marginBottom: space.sm }}>Bike Registration No *</Text>
        <TextField
          placeholder="e.g. LEA-1234"
          placeholderTextColor={colors.placeholder}
          value={bikeRegNo}
          onChangeText={setBikeRegNo}
          autoCapitalize="characters"
          editable={!bikeLocked}
          style={bikeLocked ? { ...inputStyle, opacity: 0.6 } : inputStyle}
        />
        {assignedBike ? (
          <View style={{ marginTop: space.sm }}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>
              Your bike: {assignedReg ?? assignedBike.name}
              {assignedReg && assignedBike.name && assignedBike.name.toUpperCase() !== assignedReg
                ? ` · ${assignedBike.name}`
                : ""}
            </Text>
            {assignedReg ? (
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                Assigned to you by HR — your readings are recorded against this
                bike. If this is not the bike you are using, ask HR to update
                your assignment.
              </Text>
            ) : (
              <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>
                HR has not recorded this bike&apos;s registration number yet, so type it
                above — once HR adds it to the asset record it will be filled in
                automatically.
              </Text>
            )}
          </View>
        ) : null}
      </Card>

      {query.isLoading ? (
        <LoadingCards label="Loading meter readings…" count={2} />
      ) : query.isError ? (
        <View>
          <InlineBanner
            title="Couldn't load today's readings"
            detail={meterErrorMessage(query.error, "Your meter readings are temporarily unavailable.")}
            tone="error"
          />
          <Button title="Try again" onPress={() => void query.refetch()} />
        </View>
      ) : (
        <>
          {renderPeriodCard("morning")}
          {renderPeriodCard("afternoon")}

          {bikeDay && (bikeDay.distanceKm != null || bikeDay.petrolAmount != null) ? (
            <Card style={{ marginBottom: layout.stack }}>
              <Text style={{ color: colors.text, ...type.label, marginBottom: space.sm }}>Today — {bike}</Text>
              {bikeDay.distanceKm != null ? (
                <Text style={{ color: colors.textMuted, ...type.subtitle }}>
                  Distance: {Number(bikeDay.distanceKm ?? 0).toLocaleString()} km
                  {bikeDay.carriedStartKm != null && !bikeDay.morning
                    ? ` (start carried from yesterday: ${Number(bikeDay.carriedStartKm ?? 0).toLocaleString()} km)`
                    : ""}
                </Text>
              ) : null}
              {bikeDay.petrolAmount != null ? (
                <Text style={{ color: colors.text, fontWeight: "800", marginTop: space.xs }}>
                  Auto petrol expense: PKR {Number(bikeDay.petrolAmount ?? 0).toLocaleString()}
                  {bikeDay.petrolRatePerKm != null ? ` (${bikeDay.distanceKm} km × Rs ${bikeDay.petrolRatePerKm}/km)` : ""}
                </Text>
              ) : null}
            </Card>
          ) : null}

          <SectionHeader title="Today's readings" />
          {readings.length === 0 ? (
            <EmptyState icon={<Bike size={icon.empty} color={colors.primary} strokeWidth={icon.stroke} />} title="No readings yet today" message="Your submitted meter readings will appear here." />
          ) : (
            readings.map((r, index) => (
              <Card key={r.id} entranceDelay={Math.min(index, 5) * motion.stagger} style={{ marginBottom: layout.stack, flexDirection: "row", alignItems: "center", gap: space.md, padding: layout.rowPadding }}>
                {r.photo ? (
                  <PressableScale onPress={() => setViewingPhoto(r.photo)} accessibilityLabel={`View ${r.period} meter photo full size`}>
                    <Image
                      source={{ uri: r.photo }}
                      style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }}
                      resizeMode="cover"
                    />
                  </PressableScale>
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, lineHeight: 20 }}>
                    {r.bikeRegNo} · {r.period === "morning" ? "Morning" : "Afternoon"}
                  </Text>
                  <Text style={{ color: colors.textDim, fontSize: 13, marginTop: 2 }}>{formatPktTime(r.createdAt)}</Text>
                </View>
                <Text maxFontSizeMultiplier={1.25} style={{ color: colors.text, fontWeight: "900", textAlign: "right", fontVariant: ["tabular-nums"] }}>{Number(r.odometerKm ?? 0).toLocaleString()} km</Text>
              </Card>
            ))
          )}
        </>
      )}
      <Modal visible={!!viewingPhoto} transparent animationType="fade" onRequestClose={() => setViewingPhoto(null)}>
        <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center", padding: layout.screen }}>
          <PressableScale
            onPress={() => setViewingPhoto(null)}
            accessibilityLabel="Close meter photo"
            style={{ alignSelf: "flex-end", minHeight: 48, minWidth: 48, alignItems: "center", justifyContent: "center" }}
          >
            <X size={24} strokeWidth={2.4} color="#fff" />
          </PressableScale>
          {viewingPhoto ? (
            <Image source={{ uri: viewingPhoto }} style={{ flex: 1 }} resizeMode="contain" />
          ) : null}
        </View>
      </Modal>
    </ScrollView>
  );
}

const inputStyle = inputToken;

const retakeButton = {
  minHeight: 48,
  justifyContent: "center",
  backgroundColor: colors.surfaceElevated,
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: radius.md,
  paddingHorizontal: space.md,
  paddingVertical: space.sm,
} as const;
