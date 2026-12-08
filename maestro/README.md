# Workman Field Companion — device testing runbook (Maestro + Firebase Test Lab)

Free, $0/month device testing for the technician app
(`com.workmanservices.technician`, repo root app). Written 2026-12-08.
Everything here is **prep**: the flows are authored against the real app
source, but no flow has run on a device yet, because there is no APK —
the EAS build is gated on the missing `EXPO_TOKEN`. The day the preview
APK exists, start at "First live session" below.

## The flows

| File | Journey | Writes? |
| --- | --- | --- |
| `01-login.yaml` | Cold start → login form → sign in as demo technician → Home tab renders | No (sign-in only) |
| `02-attendance.yaml` | Attendance tab → duty screen renders → opens the check-in/out camera flow and **cancels out** | No — never captures, never submits a punch |
| `03-jobs-browse.yaml` | Jobs list renders → open first job detail → back | No (read-only) |
| `04-finish-job-dry.yaml` | In-progress job → Finish Job screen renders (photos / services / stock / money & discount sections) → Back | No — **never taps submit** |
| `05-expense-form.yaml` | Expenses tab → Log expenses form renders → category picker opens/closes unchanged → Back | No — **never taps Save** |

Safety contract for anyone editing these: demo account only, no submit /
save / accept / start / capture control is ever tapped, and every flow
must be able to pass on a device with **no GPS fix and no enrolled face**.

## Selectors — read this before touching a flow

The app gained **26 `testID` props** in commit `7181c4ca` (2026-12-08;
full inventory in the device-testing SETUP.md), and the flows have
been switched over. They now select by:

- **`id:` testID selectors for every interaction** — tab taps
  (`tab-jobs`, `tab-attendance`, `tab-expenses`), button taps
  (`login-submit`, `job-finish`, `attendance-checkin` /
  `attendance-checkout`, `job-card-details`), input focus
  (`login-username`, `login-password`), the category picker
  (`expense-category`), and presence-only assertions for the
  never-tapped controls (`finish-submit`, `expense-save`,
  `face-capture` — waited on, never tapped).
- **Visible text for content assertions** — headings, state labels
  and section titles are asserted as text on purpose: the assertion
  is that the copy rendered, not merely that a control exists.
- **Visible text where no testID exists** — filter chips, OS
  permission dialogs, native alert buttons, picker options, and the
  login-screen gate (`visible: "Sign in"`) in the shared preamble.

If you add a control to a covered screen, give it a testID in source
and switch the flow step to `id:` in the same change.

## Credentials

Flows read credentials from the environment — nothing is hardcoded:

```sh
export MAESTRO_USERNAME=demo.technician
export MAESTRO_PASSWORD='<the demo password issued by Muhammad/HR>'
```

The demo accounts were created 2026-11-16; the password was issued
out-of-band and is **not** in this repo — ask Muhammad/HR. Never commit
it, never put it in a flow file.

⚠️ **Device binding:** the ERP binds a mobile account to one device
session. `demo.technician` logging in on a *new* test device can hit
"Already signed in elsewhere". Before a farm run (and whenever the test
device changes), an admin/HR must reset the demo account's mobile
session in the ERP, and the account must be `active` with mobile access
enabled. Reuse the same device configuration across runs where possible.

## Tooling (free)

Maestro is free and open source. Install the CLI on any Mac/PC:

```sh
# macOS / Linux
curl -Ls "https://get.maestro.mobile.dev" | bash
# needs a Java 17+ runtime; verify with:
maestro --version
```

`maestro studio` (bundled) opens an interactive inspector — use it in
the first live session to confirm selectors on the real build.

## Route B (do this first): Maestro on a physical phone

Any Android phone plugged into any PC/Mac over USB. This is the
scripted route and the fastest way to a first green run.

1. On the phone: enable Developer options → USB debugging; install the
   preview APK once it exists.
2. Pre-grant permissions so OS dialogs never interrupt the flows
   (the app asks for location at login and camera in Attendance):

   ```sh
   adb shell pm grant com.workmanservices.technician android.permission.ACCESS_FINE_LOCATION
   adb shell pm grant com.workmanservices.technician android.permission.ACCESS_COARSE_LOCATION
   adb shell pm grant com.workmanservices.technician android.permission.CAMERA
   adb shell pm grant com.workmanservices.technician android.permission.POST_NOTIFICATIONS
   ```

3. Run the suite in order (state carries between flows; only
   `01-login.yaml` clears app state):

   ```sh
   maestro test -e MAESTRO_USERNAME=demo.technician \
                -e MAESTRO_PASSWORD='<password>' \
                maestro/
   ```

   Or a single flow: replace `maestro/` with e.g. `maestro/03-jobs-browse.yaml`.

## Route A: Firebase Test Lab (free Spark quota)

Test Lab's free Spark tier gives **15 test runs/day per project**
(10 virtual devices + 5 physical devices) at $0, no card. The app
already ships a `google-services.json`, so the Firebase project exists;
Test Lab runs under that same project on Spark.

**Honest mechanics:** Test Lab does *not* run Maestro. It runs
instrumentation tests (Espresso/UI Automator + a test APK) and **Robo**
crawls. So on this route there are two sub-options:

- **Robo crawl (zero-script, available the day the APK lands):**

  ```sh
  gcloud firebase test android run \
    --type robo \
    --app path/to/workman-preview.apk \
    --device model=Pixel6,version=33,locale=en,orientation=portrait \
    --timeout 600s
  ```

  Robo explores on its own. Without credentials it only reaches the
  login screen; to get past login, record a **Robo script** in the
  Firebase console (Test Lab → record Robo script: sign in with the
  demo account) and pass it with `--robo-script`. Robo still cannot do
  the face check-in — expect it to stop at the camera, which is the
  correct outcome.

- **Instrumentation:** a real Espresso/UI Automator suite is a bigger
  investment and is *not* part of this prep. The Maestro flows on
  Route B are the scripted coverage; Test Lab's role here is cheap
  extra devices + the Robo smoke pass.

Quota discipline: 5 physical runs/day is the scarce resource — spend
virtual runs first, physical runs only for the final check on a weak
device (see below).

## Which device to pick

The fleet's hangs show up on the **weakest** phones, so test there, not
on flagships:

- Route B: the cheapest Android phone the technicians actually carry.
- Test Lab: pick the lowest-spec models in the catalogue — old Android
  (API 29–31), 2–3 GB RAM class (e.g. Galaxy A-series / Pixel 3-class
  entries), `en` locale, portrait.
- Farm/emulator devices have **no real GPS fix and no face** — the
  flows are designed around that (Attendance stops before capture;
  Finish/Expense flows never submit). Don't "fix" a flow that stops
  there; stopping there is the test passing.

## First live session (the day the APK lands)

1. Build/install the preview APK (needs `EXPO_TOKEN` — the standing
   gate; then `eas build --platform android --profile preview`).
2. Reset `demo.technician`'s mobile session in the ERP (device binding).
3. Pre-grant permissions via adb (Route B list above).
4. Run `maestro test maestro/01-login.yaml`; fix any selector drift
   with `maestro studio` open beside the phone. Expect small timing /
   copy tweaks on this first pass — the flows were written from source,
   not from a running build.
5. Run the whole suite; then one Robo crawl on Test Lab for breadth.
6. Record results against the audit's device checklist
   (`~/workspace/audits/wms-app/app-audit-2026-12-08/REPORT.md`,
   "needs the device build to prove" section).

## Follow-ups (in priority order)

1. **Seeded data for flow 04:** `demo.technician` needs a job in
   `InProgress` status (with at least one material line and one
   service) or the finish-screen path stays gated off. Office/HR to
   assign one, or accept the gated pass.
2. **testIDs** — ✅ DONE 2026-12-08. Added to source in commit
   `7181c4ca` (26 IDs: login inputs + submit; `job-card-details`;
   `job-accept` / `job-start` / `job-resume` / `job-finish` /
   `job-pause`; `finish-photos` / `finish-services` / `finish-parts` /
   `finish-money` / `finish-submit`; `attendance-checkin` /
   `attendance-checkout`; `face-cancel` / `face-capture`;
   `expense-category` / `expense-amount` / `expense-note` /
   `expense-save`; tab bar `tab-home` / `tab-jobs` / `tab-expenses` /
   `tab-attendance` — full inventory in the device-testing SETUP.md).
   The flows were switched to `id:` selectors for all interactions in
   the follow-on commit; text remains only for content assertions and
   elements without testIDs. Not every ID is used by a flow:
   `job-accept` / `job-start` / `job-resume` / `job-pause` are never
   tapped by design (safety contract), `tab-home` needs no tap, and
   `expense-amount` / `expense-note` have no typing steps.
3. **Dynamic-text anchors:** the Home greeting ("Good day, <name>"),
   Jobs header ("Hi, <name>") and the job-detail title (job number)
   are data-dependent — flows already assert static neighbours instead;
   keep it that way when editing.
4. **Background-location prompt:** on some Android versions the login
   location preparation escalates to the system Settings screen for
   "Allow all the time". The adb pre-grant list avoids it on Route B;
   on Test Lab/Robo runs, expect the crawl to end there and treat that
   as a known device-farm artefact, not an app failure.
