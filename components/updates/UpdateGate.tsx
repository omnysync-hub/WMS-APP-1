import { useEffect, useRef, useState, type ReactNode } from "react";
import * as Updates from "expo-updates";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { UpdateScreen } from "./UpdateScreen";

/**
 * Launch-time OTA gate (Muhammad, 2026-12-08): when the app opens and a
 * newer over-the-air update exists, show the professional update screen,
 * download the update, and reload straight into it — fast, and with a
 * hard guarantee that the user is NEVER blocked by it:
 *
 *  - Runs ONCE per cold start, around the whole app, before any screen
 *    mounts. Never mid-session.
 *  - The availability check races a 4s budget. Slow network, no network,
 *    server error, or simply "no update" all fall through to the app
 *    immediately — and nothing is lost, because the native
 *    checkAutomatically (ON_LOAD) flow still applies a downloaded
 *    update on a later launch.
 *  - The download races a 60s budget; the reload a 10s one. ANY failure
 *    at ANY step dismisses the update screen and opens the app on the
 *    current version, silently. No error UI exists for this flow.
 *  - Anti-loop guard: the attempted update id + timestamp are persisted
 *    BEFORE the download starts. If the same update is offered again
 *    within 10 minutes (reload failed, or the new bundle rolled back),
 *    the gate skips straight into the app instead of looping the
 *    download/reload cycle at the technician.
 *  - Dev builds and updates-disabled builds skip the gate entirely —
 *    zero behaviour change there.
 *
 * Persistence note: the guard lives in expo-secure-store because that
 * is this app's existing key-value store (sessionToken.ts) — the app
 * has no AsyncStorage dependency, and this flow adds none.
 */

const CHECK_TIMEOUT_MS = 4_000;
const FETCH_TIMEOUT_MS = 60_000;
const RELOAD_TIMEOUT_MS = 10_000;
const RETRY_GUARD_WINDOW_MS = 10 * 60_000;
const GUARD_KEY = "wms_ota_gate_attempt";

/** Race a promise against a budget; rejection == "proceed without it". */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("ota-gate-timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

type AttemptGuard = { id: string; at: number };

async function readAttemptGuard(): Promise<AttemptGuard | null> {
  try {
    const raw = await SecureStore.getItemAsync(GUARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AttemptGuard>;
    if (typeof parsed.id === "string" && typeof parsed.at === "number") {
      return { id: parsed.id, at: parsed.at };
    }
    return null;
  } catch {
    return null;
  }
}

function writeAttemptGuard(id: string) {
  SecureStore.setItemAsync(
    GUARD_KEY,
    JSON.stringify({ id, at: Date.now() } satisfies AttemptGuard),
  ).catch(() => {});
}

function shortId(id: string): string {
  return id.length > 8 ? id.slice(0, 8) : id;
}

function currentVersionLabel(): string {
  const version = Constants.expoConfig?.version;
  const head = version ? `v${version}` : "Workman";
  return Updates.updateId ? `${head} · ${shortId(Updates.updateId)}` : `${head} · built-in`;
}

type Phase =
  | { kind: "checking" }
  | { kind: "updating"; stage: "downloading" | "applying"; newId: string }
  | { kind: "done" };

export function UpdateGate({ children }: { children: ReactNode }) {
  // Constants are fixed for the life of the process — evaluate once.
  const gateActive = Updates.isEnabled && !__DEV__;
  const [phase, setPhase] = useState<Phase>(() =>
    gateActive ? { kind: "checking" } : { kind: "done" },
  );
  const ranRef = useRef(false);

  useEffect(() => {
    if (!gateActive || ranRef.current) return;
    ranRef.current = true;
    let cancelled = false;
    const finish = () => {
      if (!cancelled) setPhase({ kind: "done" });
    };

    void (async () => {
      try {
        const check = await withTimeout(
          Updates.checkForUpdateAsync(),
          CHECK_TIMEOUT_MS,
        );
        if (cancelled) return;
        // Not available / rollback directive: the native ON_LOAD flow
        // owns those paths — just open the app.
        if (!check.isAvailable) return finish();

        const newId = check.manifest.id;
        const guard = await readAttemptGuard();
        if (cancelled) return;
        if (
          guard &&
          guard.id === newId &&
          Date.now() - guard.at < RETRY_GUARD_WINDOW_MS
        ) {
          return finish();
        }

        // Persist BEFORE downloading: even a kill mid-download must not
        // re-offer this same update the moment the app reopens.
        writeAttemptGuard(newId);
        setPhase({ kind: "updating", stage: "downloading", newId });

        const fetched = await withTimeout(
          Updates.fetchUpdateAsync(),
          FETCH_TIMEOUT_MS,
        );
        if (cancelled) return;
        // Failure / rollback fetch results land here as isNew === false.
        if (!fetched.isNew) return finish();

        setPhase({ kind: "updating", stage: "applying", newId });
        await withTimeout(Updates.reloadAsync(), RELOAD_TIMEOUT_MS);
        // reloadAsync resolving means the reload is imminent; the docs
        // warn that code after it may not run. If it somehow did not
        // take effect, fall through to the app (the downloaded update
        // then applies on the next cold start) rather than sit here.
        return finish();
      } catch {
        // Check/download/reload error or any timeout: open the app on
        // the current version. The user never sees an update failure.
        return finish();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [gateActive]);

  if (phase.kind === "done") return <>{children}</>;
  if (phase.kind === "checking") {
    return <UpdateScreen stage="starting" currentLabel={currentVersionLabel()} />;
  }
  return (
    <UpdateScreen
      stage={phase.stage}
      currentLabel={currentVersionLabel()}
      newLabel={shortId(phase.newId)}
    />
  );
}
