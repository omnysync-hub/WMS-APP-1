import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Image,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import {
  Gauge,
  Camera,
  Image as ImageIcon,
  CheckCircle2,
  Sun,
  Sunset,
  AlertCircle,
} from "lucide-react-native";
import {
  MeterReadingsApi,
  apiErrorMessage,
  getLastMeterBike,
  setLastMeterBike,
  type MeterPeriod,
  type MeterReading,
} from "@/services/meterReadings";
import { useAuthStore } from "@/store/authStore";

/**
 * Bike Fuel Meter Readings (fleet bikes):
 * the rider submits two readings per bike per day — "morning" (start of
 * day) and "afternoon" (return) — each with a photo of the meter and the
 * typed odometer km. Managers review them in the ERP (Workshops → Bike
 * Meter Readings). One reading per bike + day + period: the server
 * rejects duplicates, so a wrong reading is corrected by a manager.
 */

const MAX_PHOTO_CHARS = 2_700_000; // mirrors the ERP cap for proof photos

/** Today's Pakistan calendar day (UTC+5, no DST) as YYYY-MM-DD. */
function todayKey(): string {
  return new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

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
  const dataUrl = `data:${asset.mimeType || "image/jpeg"};base64,${asset.base64}`;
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

export default function BikeMeterScreen() {
  const employee = useAuthStore((s) => s.employee);
  const date = todayKey();

  const [bikeRegNo, setBikeRegNo] = useState("");
  const [readings, setReadings] = useState<MeterReading[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<MeterPeriod | null>(null);
  const [capturing, setCapturing] = useState<MeterPeriod | null>(null);
  const [drafts, setDrafts] = useState<Record<MeterPeriod, PeriodDraft>>({
    morning: EMPTY_DRAFT,
    afternoon: EMPTY_DRAFT,
  });

  const load = useCallback(async () => {
    try {
      setError(null);
      const { readings: mine } = await MeterReadingsApi.listForDate(date);
      setReadings(mine);
    } catch (e: any) {
      setError(apiErrorMessage(e, "Could not load today's readings."));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [date]);

  useFocusEffect(
    useCallback(() => {
      load();
      getLastMeterBike().then((last) => {
        if (last) setBikeRegNo((current) => current || last);
      });
    }, [load])
  );

  const bike = bikeRegNo.trim().toUpperCase();
  const submittedFor = (period: MeterPeriod): MeterReading | undefined =>
    readings.find((r) => r.bikeRegNo === bike && r.period === period);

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
      await load();
      Alert.alert("Saved", `${period === "morning" ? "Morning" : "Afternoon"} reading saved for ${bike}.`);
    } catch (e: any) {
      Alert.alert("Could not save", apiErrorMessage(e, "The reading was not saved. Try again."));
    } finally {
      setBusy(null);
    }
  };

  const renderPeriodCard = (period: MeterPeriod) => {
    const isMorning = period === "morning";
    const submitted = bike ? submittedFor(period) : undefined;
    const draft = drafts[period];
    const Icon = isMorning ? Sun : Sunset;

    return (
      <View key={period} className="bg-[#121215] border border-[#27272A] p-3.5 rounded-2xl mb-3">
        <View className="flex-row items-center gap-2 mb-2">
          <Icon color="#F59E0B" size={18} />
          <Text className="text-white text-sm font-bold">
            {isMorning ? "Morning — Start of Day" : "Afternoon — Return"}
          </Text>
        </View>

        {submitted ? (
          <View className="flex-row items-center gap-3">
            {submitted.photo ? (
              <Image
                source={{ uri: submitted.photo }}
                className="w-14 h-14 rounded-lg border border-[#27272A]"
              />
            ) : null}
            <View className="flex-1">
              <View className="flex-row items-center gap-1.5">
                <CheckCircle2 color="#0D7A5F" size={15} />
                <Text className="text-emerald-400 text-xs font-bold">Submitted</Text>
              </View>
              <Text className="text-white text-sm font-bold mt-0.5">
                {submitted.odometerKm.toLocaleString()} km
              </Text>
              <Text className="text-zinc-500 text-[11px]">
                {new Date(submitted.createdAt).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {" · "}Wrong reading? Ask a manager to correct it.
              </Text>
            </View>
          </View>
        ) : (
          <>
            <TextInput
              placeholder="Odometer (km) *"
              placeholderTextColor="#71717A"
              value={draft.km}
              onChangeText={(v) => setDrafts((d) => ({ ...d, [period]: { ...d[period], km: v } }))}
              keyboardType="numeric"
              className="bg-[#18181B] border border-[#27272A] text-white text-sm px-3 py-2.5 rounded-xl"
            />
            {draft.photo ? (
              <View className="flex-row items-center gap-3 mt-2.5">
                <Image
                  source={{ uri: draft.photo }}
                  className="w-16 h-16 rounded-lg border border-[#27272A]"
                />
                <TouchableOpacity
                  onPress={() => setDrafts((d) => ({ ...d, [period]: { ...d[period], photo: null } }))}
                  className="bg-[#27272A] px-3 py-2 rounded-xl"
                >
                  <Text className="text-white text-xs font-bold">Retake</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View className="flex-row gap-2 mt-2.5">
                <TouchableOpacity
                  onPress={() => takePhoto(period, true)}
                  disabled={capturing === period}
                  className="flex-1 flex-row items-center justify-center gap-2 bg-[#27272A] px-3 py-2.5 rounded-xl"
                >
                  {capturing === period ? (
                    <ActivityIndicator color="#fff" size="small" />
                  ) : (
                    <>
                      <Camera color="#fff" size={15} />
                      <Text className="text-white text-xs font-bold">Take Photo</Text>
                    </>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => takePhoto(period, false)}
                  disabled={capturing === period}
                  className="flex-row items-center justify-center gap-2 bg-[#27272A] px-3 py-2.5 rounded-xl px-4"
                >
                  <ImageIcon color="#fff" size={15} />
                  <Text className="text-white text-xs font-bold">Gallery</Text>
                </TouchableOpacity>
              </View>
            )}
            <TouchableOpacity
              onPress={() => submit(period)}
              disabled={busy === period}
              className="bg-[#0D7A5F] px-3 py-3 rounded-xl mt-3 items-center"
            >
              {busy === period ? (
                <ActivityIndicator color="#fff" size="small" />
              ) : (
                <Text className="text-white text-xs font-bold">
                  Submit {isMorning ? "Morning" : "Afternoon"} Reading
                </Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </View>
    );
  };

  return (
    <ScrollView
      className="flex-1 bg-[#09090B]"
      contentContainerStyle={{ padding: 16 }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            load();
          }}
          tintColor="#F59E0B"
        />
      }
    >
      <View className="flex-row items-center gap-2 mb-1">
        <Gauge color="#F59E0B" size={20} />
        <Text className="text-white text-base font-extrabold">Bike Fuel Meter Readings</Text>
      </View>
      <Text className="text-zinc-400 text-xs mb-4">
        {employee?.name ? `${employee.name} · ` : ""}
        {date} — submit the morning reading when you take the bike out and the afternoon reading
        when you return it. Photo of the meter + odometer km, both required.
      </Text>

      <View className="bg-[#121215] border border-[#27272A] p-3.5 rounded-2xl mb-3">
        <Text className="text-white text-sm font-bold mb-2">Bike Registration No *</Text>
        <TextInput
          placeholder="e.g. LEA-1234"
          placeholderTextColor="#71717A"
          value={bikeRegNo}
          onChangeText={setBikeRegNo}
          autoCapitalize="characters"
          className="bg-[#18181B] border border-[#27272A] text-white text-sm px-3 py-2.5 rounded-xl"
        />
      </View>

      {error ? (
        <View className="flex-row items-center gap-2 bg-[#2A1215] border border-[#7F1D1D] p-3 rounded-2xl mb-3">
          <AlertCircle color="#F87171" size={16} />
          <Text className="text-red-300 text-xs flex-1">{error}</Text>
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator color="#F59E0B" size="large" className="mt-8" />
      ) : (
        <>
          {renderPeriodCard("morning")}
          {renderPeriodCard("afternoon")}

          <Text className="text-white text-sm font-bold mt-2 mb-2">Today&apos;s Readings</Text>
          {readings.length === 0 ? (
            <Text className="text-zinc-500 text-xs">No readings submitted yet today.</Text>
          ) : (
            readings.map((r) => (
              <View
                key={r.id}
                className="flex-row items-center gap-3 bg-[#121215] border border-[#27272A] px-3 py-2.5 rounded-2xl mb-2"
              >
                {r.photo ? (
                  <Image
                    source={{ uri: r.photo }}
                    className="w-10 h-10 rounded-lg border border-[#27272A]"
                  />
                ) : null}
                <View className="flex-1">
                  <Text className="text-white text-xs font-bold">
                    {r.bikeRegNo} · {r.period === "morning" ? "Morning" : "Afternoon"}
                  </Text>
                  <Text className="text-zinc-500 text-[11px]">
                    {new Date(r.createdAt).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Text>
                </View>
                <Text className="text-white text-sm font-bold">{r.odometerKm.toLocaleString()} km</Text>
              </View>
            ))
          )}
        </>
      )}
    </ScrollView>
  );
}
