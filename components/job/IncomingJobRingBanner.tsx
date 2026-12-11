import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, ArrowRight } from "lucide-react-native";
import { useIncomingJobStore } from "@/store/incomingJobStore";
import {
  markJobAsAccepted,
  markJobAcceptQueued,
  respondOrQueueDispatch,
  rollbackJobAccept,
  silenceRingForAcceptAttempt,
} from "@/services/jobAssignmentAlert";
import { isQueuedOfflineResult, newIdempotencyKey, transitionJob } from "@/services/jobsService";
import { useAuthStore } from "@/store/authStore";
import { toast } from "@/store/toastStore";
import { haptic } from "@/lib/haptics";
import { colors, radius, space, icon, layout } from "@/constants/theme";

export function IncomingJobRingBanner() {
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const employee = useAuthStore((s) => s.employee);
  const isRinging = useIncomingJobStore((s) => s.isRinging);
  const incoming = useIncomingJobStore((s) => s.incoming);
  const [accepting, setAccepting] = useState(false);

  if (!isRinging || !incoming) {
    return null;
  }

  async function handleAccept() {
    if (accepting) return;
    setAccepting(true);
    void haptic.tap();

    const jobId = incoming?.jobId;
    const requestId = incoming?.requestId;

    // Mute the ring only while the attempt is in flight; marking and
    // the dispatch response wait for the ERP's answer (or an explicit
    // offline-queue write), so a definitive failure restores the ring
    // instead of leaving a false "accepted" behind.
    const snapshot = await silenceRingForAcceptAttempt();
    try {
      // Hardening C7: the accept carries an idempotency key so a retry
      // (or an offline-queue replay of the same tap) can't double-apply.
      let acceptResult: unknown;
      let queued = false;
      if (jobId && employee?.id) {
        acceptResult = await transitionJob(
          jobId,
          {
            action: "accept",
            actor: employee.name ?? "Technician",
            technicianId: employee.id,
          },
          newIdempotencyKey("accept")
        );
        if (isQueuedOfflineResult(acceptResult)) {
          queued = true;
          // Queued, not accepted: no cache write, no dispatch response
          // yet — both happen when the queued accept lands on drain.
          await markJobAcceptQueued(jobId, requestId);
        } else {
          // Confirmed: mark + auto-respond to pending dispatch
          // requests (queued for retry if that response fails).
          await markJobAsAccepted(jobId, requestId, employee.id);
        }
      } else if (requestId && employee?.id) {
        // Request-only dispatch: respond, or queue the response offline.
        const outcome = await respondOrQueueDispatch(requestId, {
          employeeId: employee.id,
          actionStatus: "accepted",
          notes: "En route",
          etaMinutes: 15,
        });
        queued = outcome === "queued";
        if (!queued) await markJobAsAccepted(undefined, requestId, employee.id);
      }

      void haptic.success();
      // Hardening C6: if the accept never reached the ERP it is QUEUED,
      // not accepted — the toast must say so (the alarm still silences:
      // the technician has taken the job, and the queue will deliver).
      if (queued) {
        toast("Accept queued on this phone — not sent yet. It'll send when you're back online.", "error");
      } else {
        toast("Job accepted! Alarm silenced.", "success");
      }

      await qc.invalidateQueries({ queryKey: ["jobs"] });
      await qc.invalidateQueries({ queryKey: ["requests"] });

      if (jobId) {
        try {
          router.push(`/jobs/${jobId}`);
        } catch (routeErr) {
          console.warn("[IncomingJobRingBanner] navigation error:", routeErr);
        }
      }
    } catch (err: unknown) {
      // Definitive failure: un-mark, restore cache + ring (verified
      // against the ERP by the watcher re-check inside rollback).
      await rollbackJobAccept(jobId, requestId, employee?.id, snapshot);
      void haptic.error();
      const msg = err instanceof Error ? err.message : "Could not accept job";
      toast(msg, "error");
    } finally {
      setAccepting(false);
    }
  }

  function handleOpenDetails() {
    void haptic.tap();
    if (incoming?.jobId) {
      router.push(`/jobs/${incoming.jobId}`);
    } else {
      router.push("/(tabs)/requests");
    }
  }

  return (
    <View
      style={[
        styles.overlay,
        {
          top: Math.max(insets.top, 12) + 6,
        },
      ]}
      pointerEvents="box-none"
    >
      <View style={styles.card} accessibilityLiveRegion="assertive">
        <View style={styles.topRow}>
          <View style={styles.badgeRow}>
            <View style={styles.iconCircle}>
              <BellRing size={icon.control} strokeWidth={icon.stroke} color="#fff" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.alertHeader}>NEW JOB ASSIGNED</Text>
              <Text style={styles.alertSubheader}>
                Beeping & ringing until accepted
              </Text>
            </View>
          </View>

          <View style={styles.alarmBadge}>
            <Text style={styles.alarmBadgeText}>LOUD ALARM</Text>
          </View>
        </View>

        <View style={styles.bodyWrap}>
          <Text style={styles.titleText} numberOfLines={2}>
            {incoming.title || "Dispatch Assignment"}
          </Text>
          {incoming.body ? (
            <Text style={styles.bodyText} numberOfLines={2}>
              {incoming.body}
            </Text>
          ) : null}
        </View>

        <View style={styles.actionsRow}>
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Accept job now"
            onPress={handleAccept}
            disabled={accepting}
            style={[styles.acceptBtn, accepting && { opacity: 0.7 }]}
          >
            {accepting ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <>
                <Check size={icon.control} color="#fff" strokeWidth={3} />
                <Text style={styles.acceptBtnText}>ACCEPT JOB</Text>
              </>
            )}
          </PressableScale>

          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="View job details"
            onPress={handleOpenDetails}
            style={styles.detailsBtn}
          >
            <Text style={styles.detailsBtnText}>View</Text>
            <ArrowRight size={icon.inline} strokeWidth={icon.stroke} color={colors.text} />
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: "absolute",
    left: layout.screen,
    right: layout.screen,
    zIndex: 99999,
    elevation: 99999,
  },
  card: {
    backgroundColor: "#161D26",
    borderRadius: radius.lg,
    padding: layout.rowPadding,
    borderWidth: 1.5,
    borderColor: "#E67E22",
    shadowColor: "#E67E22",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 12,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: space.sm,
    marginBottom: space.sm,
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    flex: 1,
  },
  iconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    flexShrink: 0,
    backgroundColor: "#E67E22",
    alignItems: "center",
    justifyContent: "center",
  },
  alertHeader: {
    fontSize: 14,
    fontWeight: "900",
    color: "#F39C12",
    letterSpacing: 0.6,
  },
  alertSubheader: {
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.textDim,
    fontWeight: "600",
  },
  alarmBadge: {
    paddingVertical: space.xs,
    paddingHorizontal: space.sm,
    borderRadius: radius.full,
    backgroundColor: "rgba(231, 76, 60, 0.2)",
    borderWidth: 1,
    borderColor: "#E74C3C",
  },
  alarmBadgeText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: "#FCA5A5",
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bodyWrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.md,
  },
  titleText: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: "800",
    marginBottom: 2,
  },
  bodyText: {
    color: colors.textMuted,
    fontSize: 14,
    lineHeight: 20,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    flexWrap: "wrap",
  },
  acceptBtn: {
    flexGrow: 1,
    flexBasis: 150,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    minHeight: 54,
  },
  acceptBtnText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  detailsBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    flexGrow: 1,
    flexBasis: 96,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    minHeight: 54,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailsBtnText: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "800",
  },
});
