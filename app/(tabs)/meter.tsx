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
import { ArrowRight, Bike, X } from "lucide-react-native";
import { FieldLabel, IconTile, LinkRow, PhotoButtons, ValueRow } from "@/components/ui/Look";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Card } from "@/components/ui/Card";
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
import { colors, radius, space, layout, icon, motion } from "@/constants/theme";
import { formatPktTime, pktServerTodayKey } from "@/lib/pktTime";
import { downscaleJpegDataUrl } from "@/lib/photoDownscale";

/**
 * Bike Fuel Meter (Field Companion):
 * the rider uploads ONE reading per bike per day — the evening reading
 * on return (period "afternoon" in the API, kept for compatibility),
 * with a photo of the meter and the typed odometer km. The evening
 * reading is also the next morning's first reading, so the morning card
 * is read-only: it shows today's starting km carried automatically from
 * yesterday's evening reading (server carry-forward via suggestedStarts /
 * bikeDay.startKm) and needs no upload. The only exception is the first
 * ever day on a bike, when there is no previous evening reading to carry
 * from — then a one-time morning entry (photo + km) bootstraps the chain.
 * The ERP turns the day's distance (evening − start) into the auto petrol
 * expense (km × Settings rate). One reading per bike + day + period: the
 * server rejects duplicates, so a wrong reading (e.g. evening 2100 typed
 * instead of 1200) is reversed by the accountant/manager in the ERP and
 * the rider then re-enters the corrected reading here. As a guard against
 * exactly that typo, submitting an evening reading more than
 * EVENING_CONFIRM_DISTANCE_KM above the start asks for confirmation, and
 * an evening reading below the start is blocked outright.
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

// Evening distance (evening − start) above this asks the rider to recheck
// the digits before submitting — catches the classic extra-digit typo
// (start 1100, evening typed 2100 instead of 1200 = 1000 km). This is a
// confirm prompt only, not a cap: the ERP's petrolMaxKmPerDay setting
// (default 500) still caps the expense server-side and is not exposed to
// the app, so the prompt threshold is fixed here.
const EVENING_CONFIRM_DISTANCE_KM = 300;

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

  const [helpOpen, setHelpOpen] = useState(false);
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

  // Today's starting km is automatic: yesterday's evening reading carried
  // forward by the server (suggestedStarts, mirrored on the bike day as
  // carriedStartKm / startKm). The morning card only shows it — the rider
  // uploads just the evening reading, which becomes tomorrow's start.
  // An explicit morning reading exists only on the first ever day (the
  // one-time bootstrap below) or from before this flow; when present it
  // is the start. With neither, it is the first day on this bike.
  const morningSubmitted = bike ? submittedFor("morning") : undefined;
  const carriedStart = bike
    ? suggestedStarts[bike] ??
      bikeDay?.carriedStartKm ??
      (morningSubmitted ? undefined : bikeDay?.startKm ?? undefined)
    : undefined;
  const startKm =
    morningSubmitted != null
      ? Number(morningSubmitted.odometerKm)
      : carriedStart ?? null;
  const isFirstDay = !!bike && !morningSubmitted && carriedStart == null;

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

  const doSubmit = async (period: MeterPeriod, km: number, photo: string) => {
    try {
      setBusy(period);
      await MeterReadingsApi.submit({
        bikeRegNo: bike,
        period,
        odometerKm: km,
        photo,
        readingDate: date,
      });
      await setLastMeterBike(bike);
      setDrafts((d) => ({ ...d, [period]: EMPTY_DRAFT }));
      await query.refetch();
      Alert.alert(
        "Saved",
        period === "morning"
          ? `First morning reading saved for ${bike}. From tomorrow, just upload the evening reading — the morning start will be automatic.`
          : `Evening reading saved for ${bike}. It will be tomorrow morning's starting reading automatically.`
      );
    } catch (e: any) {
      Alert.alert("Could not save", meterErrorMessage(e, "The reading was not saved. Try again."));
    } finally {
      setBusy(null);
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
    if (period === "afternoon" && startKm != null) {
      // The meter only goes up: an evening reading below today's start
      // can only be a typo (or yesterday's evening reading was wrong —
      // that is reversed in the ERP, not fixed by typing a lower number).
      if (km < startKm) {
        Alert.alert(
          "Evening reading too low",
          `The evening reading (${km.toLocaleString()} km) is less than today's starting reading (${startKm.toLocaleString()} km). Please recheck the meter and type the correct reading. If the starting reading itself is wrong, ask the accountant/manager to reverse yesterday's evening reading in the ERP first.`
        );
        return;
      }
      const distanceKm = km - startKm;
      if (distanceKm > EVENING_CONFIRM_DISTANCE_KM) {
        Alert.alert(
          "Check the evening reading",
          `That is ${distanceKm.toLocaleString()} km today (start ${startKm.toLocaleString()} km → evening ${km.toLocaleString()} km), which is unusually high. Please recheck the digits in the photo before submitting.`,
          [
            { text: "Recheck", style: "cancel" },
            {
              text: "Submit anyway",
              onPress: () => void doSubmit(period, km, draft.photo as string),
            },
          ]
        );
        return;
      }
    }
    if (period === "morning") {
      // First-day bootstrap only (the card is read-only otherwise). If the
      // evening reading somehow went in first, the morning start cannot
      // be above it.
      const eveningSubmitted = submittedFor("afternoon");
      if (eveningSubmitted && km > Number(eveningSubmitted.odometerKm)) {
        Alert.alert(
          "Morning reading too high",
          `The morning reading (${km.toLocaleString()} km) is more than today's evening reading (${Number(eveningSubmitted.odometerKm).toLocaleString()} km). Please recheck the meter and type the correct reading.`
        );
        return;
      }
    }
    await doSubmit(period, km, draft.photo);
  };

  if (employee && !isTechnician) return <Redirect href="/(tabs)/attendance" />;

  const eveningSubmitted = bike ? submittedFor("afternoon") : undefined;

  const renderForm = (period: MeterPeriod) => {
    const isMorning = period === "morning";
    const draft = drafts[period];
    // Live evening distance preview / guard, from today's automatic start
    // (yesterday's evening reading, or the first-day morning reading).
    const draftKm = draft.km.trim() === "" ? null : Number(draft.km);
    const eveningDistance =
      !isMorning && draftKm != null && Number.isFinite(draftKm) && draftKm >= 0 && startKm != null
        ? draftKm - startKm
        : null;

    return (
      <View key={period}>
        <FieldLabel>{isMorning ? "Morning odometer (km)" : "Evening odometer (km)"}</FieldLabel>
        <TextField
          accessibilityLabel={isMorning ? "Morning odometer in km" : "Evening odometer in km"}
          placeholder={startKm != null ? `More than ${startKm.toLocaleString()}` : "The number on the meter"}
          placeholderTextColor={colors.placeholder}
          value={draft.km}
          onChangeText={(v) => setDrafts((d) => ({ ...d, [period]: { ...d[period], km: v } }))}
          keyboardType="numeric"
        />
        {eveningDistance != null && startKm != null ? (
          eveningDistance < 0 ? (
            <Text style={{ ...noteText, color: colors.high }}>Less than this morning ({startKm.toLocaleString()} km). Check the digits again.</Text>
          ) : eveningDistance > EVENING_CONFIRM_DISTANCE_KM ? (
            <Text style={{ ...noteText, color: colors.high }}>{eveningDistance.toLocaleString()} km today is a lot. Check the digits; you will be asked to confirm.</Text>
          ) : (
            <Text style={{ ...noteText, color: colors.focus }}>{eveningDistance.toLocaleString()} km today</Text>
          )
        ) : null}

        <FieldLabel>Photo of the meter</FieldLabel>
        {draft.photo ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <Image source={{ uri: draft.photo }} style={{ width: 68, height: 68, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }} />
            <Button title="Retake" variant="outline" size="md" onPress={() => setDrafts((d) => ({ ...d, [period]: { ...d[period], photo: null } }))} />
          </View>
        ) : (
          <PhotoButtons busy={capturing === period} onCamera={() => void takePhoto(period, true)} onGallery={() => void takePhoto(period, false)} />
        )}
        <Button
          title={isMorning ? "Submit First Morning Reading" : "Submit Evening Reading"}
          loading={busy === period}
          disabled={eveningDistance != null && eveningDistance < 0}
          onPress={() => void submit(period)}
          style={{ marginTop: layout.rowPadding }}
        />
      </View>
    );
  };

  const reading = (label: string, km: number | null, note: string, tone: string) => (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>{label}</Text>
      <Text maxFontSizeMultiplier={1.2} style={{ color: km != null ? colors.text : colors.textDim, fontSize: 25, lineHeight: 34, fontWeight: "700", fontVariant: ["tabular-nums"] }}>{km != null ? km.toLocaleString() : "\u2013"}</Text>
      <Text style={{ color: tone, fontSize: 14, lineHeight: 20, textAlign: "center" }}>{note}</Text>
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: layout.screen, paddingTop: layout.screenTop, paddingBottom: layout.screenBottom }}
      refreshControl={
        <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.focus} colors={[colors.focus]} progressBackgroundColor={colors.surfaceElevated} />
      }
    >
      <ScreenHeader
        clean
        title="Bike Meter"
        subtitle={eveningSubmitted ? "Today is done." : isFirstDay && query.data ? "First day on this bike: send the morning and the evening reading." : "Only the evening reading is needed."}
      />

      {bikeLocked ? (
        <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: layout.rowPadding, marginBottom: layout.stack }}>
          <IconTile><Bike size={icon.row} strokeWidth={icon.stroke} color={colors.focus} /></IconTile>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "700" }}>{assignedReg}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20 }}>Your bike{assignedBike?.name && assignedBike.name.toUpperCase() !== assignedReg ? `, ${assignedBike.name}` : ""}</Text>
          </View>
          <StatusBadge label="Set by HR" tone="low" />
        </Card>
      ) : (
        <View style={{ marginBottom: layout.stack }}>
          <FieldLabel first>Bike number</FieldLabel>
          <TextField accessibilityLabel="Bike number" placeholder="e.g. LEA-1234" placeholderTextColor={colors.placeholder} value={bikeRegNo} onChangeText={setBikeRegNo} autoCapitalize="characters" />
          {assignedBike ? <Text style={noteText}>Your bike: {assignedBike.name}. HR has not saved its number yet, so type it here.</Text> : null}
        </View>
      )}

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
          <Card style={{ flexDirection: "row", alignItems: "center", padding: layout.rowPadding }}>
            {morningSubmitted
              ? reading("Morning", startKm, "Submitted", colors.focus)
              : reading("Morning", startKm, startKm != null ? "Filled by itself" : bike ? "Waiting for you" : "Type the bike number", startKm != null ? colors.focus : colors.high)}
            <ArrowRight size={icon.control} color={colors.textDim} />
            {reading("Evening", eveningSubmitted ? Number(eveningSubmitted.odometerKm ?? 0) : null, eveningSubmitted ? "Submitted" : "Waiting for you", eveningSubmitted ? colors.focus : colors.high)}
          </Card>

          {isFirstDay ? renderForm("morning") : null}
          {eveningSubmitted ? null : renderForm("afternoon")}

          {bikeDay && (bikeDay.distanceKm != null || bikeDay.petrolAmount != null) ? (
            <Card style={{ marginTop: layout.stack, paddingVertical: space.xs }}>
              {bikeDay.distanceKm != null ? <ValueRow label="Distance today" value={`${Number(bikeDay.distanceKm).toLocaleString()} km`} /> : null}
              {bikeDay.petrolAmount != null ? (
                <ValueRow
                  divided={bikeDay.distanceKm != null}
                  label={bikeDay.petrolRatePerKm != null ? `Petrol money (${bikeDay.distanceKm} km \u00d7 PKR ${bikeDay.petrolRatePerKm})` : "Petrol money"}
                  value={`PKR ${Number(bikeDay.petrolAmount).toLocaleString()}`}
                />
              ) : null}
            </Card>
          ) : null}

          <Card style={{ marginTop: layout.stack, paddingVertical: space.xs }}>
            <LinkRow title="Wrong start or wrong bike?" open={helpOpen} onPress={() => setHelpOpen((v) => !v)} />
            {helpOpen ? (
              <View style={{ gap: space.sm, paddingBottom: space.md }}>
                <Text style={helpText}>Each evening reading becomes the next morning&apos;s start, so the morning needs no upload. Only the first day on a bike needs both.</Text>
                <Text style={helpText}>Wrong reading or start: ask the accountant or manager to reverse it in the software, then enter the right one here.</Text>
                <Text style={helpText}>Wrong bike: ask HR to change the bike set for you.</Text>
              </View>
            ) : null}
          </Card>

          <SectionHeader small title="Today's readings" />
          {readings.length === 0 ? (
            <Text style={{ color: colors.textDim, fontSize: 15, lineHeight: 21 }}>No readings yet today</Text>
          ) : (
            readings.map((r, index) => (
              <Card key={r.id} entranceDelay={Math.min(index, 5) * motion.stagger} style={{ marginBottom: layout.stack, flexDirection: "row", alignItems: "center", gap: space.md, padding: layout.rowPadding }}>
                {r.photo ? (
                  <PressableScale onPress={() => setViewingPhoto(r.photo)} accessibilityLabel={`View ${r.period === "morning" ? "morning" : "evening"} meter photo full size`}>
                    <Image
                      source={{ uri: r.photo }}
                      style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.surfaceElevated }}
                      resizeMode="cover"
                    />
                  </PressableScale>
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ color: colors.text, fontWeight: "800", fontSize: 14, lineHeight: 20 }}>
                    {r.bikeRegNo} · {r.period === "morning" ? "Morning" : "Evening"}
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

const noteText = { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: space.sm } as const;
const helpText = { color: colors.textMuted, fontSize: 14, lineHeight: 20 } as const;
