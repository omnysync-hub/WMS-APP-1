# Workman Field Companion — scenario catalogue (comprehensive test coverage map)

Written 2026-12-08 from the app source at `main` (testID commit
`7181c4ca`; flows 01–05 at `d0a5686`). This catalogue enumerates **every
screen, journey and state** in the technician app
(`com.workmanservices.technician`), the edge cases that matter for each,
and how each is covered. Flows 06–19 were authored from this catalogue.

## How to read this

- **Coverage** — exactly one primary type per scenario:
  - `Auto-Maestro` — scripted in a `maestro/*.yaml` flow; runs on
    Route B (physical phone) per the runbook.
  - `Auto-Robo` — covered only by the Firebase Test Lab Robo crawl
    (exploratory, **no assertions** — a breadth net, not a check).
  - `Manual-only` — cannot be automated safely/honestly on a farm;
    the reason is stated per row. These form the manual checklist.
  - `N/A` — the thing does not exist in the app (source-verified);
    recorded so nobody re-asks for it.
- **Safety contract** (inherited from flows 01–05): every Auto-Maestro
  flow is **non-destructive** — no submit / save / accept / start /
  capture control is ever tapped, credentials come only from
  `MAESTRO_USERNAME` / `MAESTRO_PASSWORD`, and every flow must pass on
  a device with **no GPS fix and no enrolled face**. Scenarios whose
  real execution writes production data are Manual-only *by design*,
  even when a demo account would absorb the write — a suite that
  mutates state cannot be re-run idempotently.
- **Data** — what must exist for the scenario to be reachable.
  "Seeded demo job" = `JOB-2026-0028` (InProgress, 1 service + 1
  material line, assigned to demo.technician, seeded 2026-12-08).

## Coverage summary

| Area | Scenarios | Auto-Maestro | Auto-Robo | Manual-only | N/A |
| --- | --- | --- | --- | --- | --- |
| Auth & session | 12 | 5 | 0 | 6 | 1 |
| Attendance | 15 | 11 | 0 | 4 | 0 |
| Home (dashboard) | 6 | 6 | 0 | 0 | 0 |
| Jobs list & detail | 25 | 18 | 1 | 6 | 0 |
| Finish job | 13 | 8 | 0 | 5 | 0 |
| Expenses | 13 | 10 | 0 | 3 | 0 |
| Bike meter | 8 | 6 | 0 | 2 | 0 |
| Alerts / requests | 5 | 3 | 0 | 2 | 0 |
| Leaves | 6 | 5 | 0 | 1 | 0 |
| Profile & face enrollment | 4 | 2 | 0 | 2 | 0 |
| Navigation & resilience | 8 | 8 | 0 | 0 | 0 |
| **Total** | **115** | **82** | **1** | **31** | **1** |

The single Auto-Robo row is deliberate: Robo is an uncontrolled
crawler (see the FTL pack in `README.md` — it can tap real controls,
so it runs **only** against the demo account and its results are
reviewed, never asserted). Everything assertable is in Maestro.

---

## Auth & session — `app/(auth)/login.tsx`, `app/index.tsx`, `store/authStore.ts`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| A1 | Valid sign-in lands a technician on Home | Push registration + face-cache warm-up run after login; location dialogs may interleave | Auto-Maestro | 01 | Demo account |
| A2 | Empty username + empty password → inline error, no request | Error text: "Enter your username (or phone/email) and password." under a "Could not sign in" banner | Auto-Maestro | 06 | None |
| A3 | Username filled, password empty → same inline error | Password-only-empty takes the same client-side branch | Auto-Maestro | 06 | None |
| A4 | Wrong credentials → "Could not sign in" banner, form re-enabled | Flow uses a **non-existent** username so the demo account's lockout counter is never touched; exact detail text is server-owned, only the banner title is asserted | Auto-Maestro | 06 | None |
| A5 | Locked account: "Account locked" banner, live countdown, inputs + button disabled | Needs the server to lock a *disposable* account; forcing it on demo.technician would lock the whole suite out | Manual-only | — | Disposable account + office to unlock |
| A6 | Deactivated account: "Access disabled" banner | Needs a deactivated disposable account | Manual-only | — | Disposable deactivated account |
| A7 | Device-bound account: "Already signed in elsewhere" banner | Needs the same account live on a second device | Manual-only | — | Second phone + disposable account |
| A8 | Biometric unlock ("Unlock with fingerprint") | Farm devices have no enrolled fingerprint; Route B phone would need a real enrolled finger + the stored session | Manual-only | — | Route B phone with enrolled fingerprint |
| A9 | Relaunch with a live session → straight to tabs, no login form | Session survives `stopApp`/`launchApp` (SecureStore-backed) | Auto-Maestro | 07 | Signed-in state from 01 |
| A10 | Expired / revoked session lands back on login | Only the server can expire or revoke (`SESSION_REVOKED`); cannot be forced from the device | Manual-only | — | Admin resets/revokes the demo session mid-run |
| A11 | Sign out | **No sign-out control exists anywhere in the app** (source-verified: profile has no logout; sessions end by expiry/revocation only) | N/A | — | Product decision if one is ever wanted |
| A12 | Connection settings (switch-tenant / custom API URL) | Rendered only under `__DEV__`; absent from the preview/release build the suite targets | Manual-only | — | Dev build only |

## Attendance — `app/(tabs)/attendance.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| T1 | Duty screen renders: header, subtitle, geofence card | Geofence label variants: zone name / "No assigned site" / "No active zones" / "Loading sites…" | Auto-Maestro | 02 | Demo account |
| T2 | Off Duty state: grey hero, "Check In (Clock In)" offered | First state of the day | Auto-Maestro | 02 (state branch) | No punch today |
| T3 | Checked In state: green hero, "Check Out (Clock Out)" offered, Latest Punch + Hours on Duty shown | One pair per day — no second check-in offered | Auto-Maestro | 02 (state branch) | Checked in today |
| T4 | Checked Out state: amber hero, "Attendance complete for today — no more punches needed.", no punch button | Terminal state of the day | Auto-Maestro | 02 (state branch) | Full pair today |
| T5 | Check-in tap → face camera opens → **Cancel** leaves without a punch | Camera permission dialog on fresh devices handled | Auto-Maestro | 02 | Face enrolled |
| T6 | Check-out tap → face camera opens → **Cancel** | Same shape as T5 | Auto-Maestro | 02 | Checked in |
| T7 | "Face not set up" alert → Cancel (or "Set up face") | Fires before the camera when the account has no enrollment | Auto-Maestro | 02 (optional branch) | Unenrolled account variant |
| T8 | "Far from site" / "Away from site" alerts → Cancel | "Continue"/"Continue anyway" is **never** tapped (it proceeds to a real punch) | Auto-Maestro | 02 (optional branch) | GPS fix outside the geofence |
| T9 | No GPS fix → "Location needed" result, no camera | The normal farm-device outcome; a valid pass | Auto-Maestro | 02 | No GPS (farm default) |
| T10 | "You're offline" banner | Punches are never queued — check-in needs a live connection by design | Manual-only | — | Route B phone + airplane mode (cloud devices can't toggle real radios) |
| T11 | Punch history expand/collapse ("Show punch history" → "Attendance Logs") | Empty history still renders the section heading | Auto-Maestro | 19 | Any |
| T12 | Correction request form opens ("Wrong punch? Request a correction") and closes without sending | "Send correction request" is a write — never tapped; the form also carries the "not switched on yet" note when the office system lacks support | Auto-Maestro | 19 (gated on a punch existing today) | ≥1 punch today |
| T13 | Backup verification (work-password) screen | Reached only after repeated face-match failures push the flow out of the camera | Manual-only | — | Enrolled face + deliberate mismatches |
| T14 | Successful face punch (check-in and check-out) | Needs a real enrolled face, a live GPS fix inside a geofence, and it **writes** attendance | Manual-only | — | Real technician phone at a real site |
| T15 | Face-cache load failure banner ("Couldn't load your saved face") + "Try Check in again" | Needs a corrupted cache or a mid-flow connection drop | Manual-only | — | Route B + connection sabotage |

## Home (dashboard) — `app/(tabs)/dashboard.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| H1 | Home renders: greeting, "Here is your field work at a glance." | Greeting name is dynamic — static neighbours asserted instead | Auto-Maestro | 01, 18 | Demo account |
| H2 | Stat cards render: New / Accepted / Today / This week | Counts are data-dependent — presence asserted, values never asserted | Auto-Maestro | 18 | Any |
| H3 | "Money & materials" cards: Issued job value + Payment target | PKR figures are estimates until finish | Auto-Maestro | 18 | Any |
| H4 | "Open all jobs" shortcut navigates to the Jobs tab | — | Auto-Maestro | 18 | Any |
| H5 | Bell opens Alerts (Requests) with unread count | Badge count is data-dependent | Auto-Maestro | 18 (render), 14 (screen) | Any |
| H6 | Pull-to-refresh re-fetches without error | Error state shows "Dashboard unavailable" banner instead of crashing | Auto-Maestro | 18 | Any |

## Jobs list & detail — `app/(tabs)/index.tsx`, `app/jobs/[id].tsx`, modals

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| J1 | Jobs list renders: "Hi, <name>" header + subtitle | Name is dynamic — subtitle asserted | Auto-Maestro | 03 | Demo account |
| J2 | Empty state "No jobs right now" (+ "Pull down to refresh, or try another filter.") | Legitimate pass when nothing is assigned / a filter matches nothing | Auto-Maestro | 03, 08 | None / filter-dependent |
| J3 | Filter chip: All | Default selection | Auto-Maestro | 08 | Any |
| J4 | Filter chip: Assigned | — | Auto-Maestro | 08 | Any |
| J5 | Filter chip: Accepted | — | Auto-Maestro | 08 | Any |
| J6 | Filter chip: In progress | Matches `InProgress` only | Auto-Maestro | 08 | Seeded demo job |
| J7 | Filter chip: Partially completed | Groups Paused + PartiallyCompleted statuses | Auto-Maestro | 08 | Any |
| J8 | Filter chip: Completed | Uses the technician "done" status set | Auto-Maestro | 08 | Any |
| J9 | Pull-to-refresh on the list | — | Auto-Maestro | 08 | Any |
| J10 | Job search | **There is no search field on the jobs list** (source-verified) — the "no results" case is the per-filter empty state, covered by J2/J3–J8 | Auto-Maestro | 08 | — |
| J11 | Job detail renders: SERVICES + Job Billing & Total | Title is the dynamic job number — sections asserted instead | Auto-Maestro | 03, 09 | Seeded demo job |
| J12 | Detail for a job in a status with no seeded demo data (Assigned / Accepted / Paused / Completed) | Robo may wander into one if data exists; no assertions | Auto-Robo | FTL Robo | Matching job in that status |
| J13 | PARTS & MATERIALS section + Save Inventory + Request inventory (started jobs only) | Section is hidden until the job has started — absence on an Assigned job is correct behaviour | Auto-Maestro | 09 | Seeded demo job |
| J14 | "Add service" entry (InProgress only) | Hidden in other statuses | Auto-Maestro | 09, 10 | Seeded demo job |
| J15 | Toolbar per status: Accept (Assigned) / Start (Accepted) / Resume (Paused) / Finish + Pause (InProgress) | Presence asserted by testID; **none of these buttons is ever tapped** by a flow (all write) | Auto-Maestro | 09 | Seeded demo job (InProgress pair) |
| J16 | Accept a job (card button or toolbar) | **Write.** The double-fire guard is source-verified (audit C3), but executing accept needs a disposable Assigned job and an office reset to re-run | Manual-only | — | Disposable Assigned job |
| J17 | Batch select mode: "Select jobs" → checkboxes → "Cancel select" | Selecting is local state only; "Accept N" is never tapped | Auto-Maestro | 08 (gated) | ≥1 Assigned job |
| J18 | Start / Resume GPS gate (`withGps` may raise location alerts) | **Write** + needs a real GPS fix | Manual-only | — | Accepted/Paused job at a site |
| J19 | Pause modal opens → reason guard ("Reason required") → Back | "Pause Job" submit is never tapped with a reason filled; the empty-reason tap is client-side validation only (source-verified pre-mutation) | Auto-Maestro | 10 | Seeded demo job |
| J20 | Add-services screen opens → Back | "Save services to job" never tapped; "Job not started" state is the not-started variant | Auto-Maestro | 10 | Seeded demo job |
| J21 | Inventory-request screen opens → Back | Submitting a request is a write — never tapped | Auto-Maestro | 10 | Seeded demo job |
| J22 | Discount status banners on detail (pending / approved / declined) | Needs an office decision cycle on a real request | Manual-only | — | Job with a decided discount request |
| J23 | Rate-change status banner on detail | Needs an office decision cycle | Manual-only | — | Job with a decided rate-change request |
| J24 | "Waiting for customer feedback" gate banner | Appears only while the office owes a feedback call | Manual-only | — | Job in the feedback-gate state |
| J25 | FOC / no-collection banner on detail ("You collect" = 0 variant) | Needs an FOC or office-collected job | Manual-only | — | FOC job assigned to demo |

## Finish job — `app/jobs/complete-modal.tsx`, `app/jobs/discount-modal.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| F1 | Finish screen renders: header, photos, services, money sections | Reached only from an InProgress job's "Finish & take payment" | Auto-Maestro | 04 | Seeded demo job |
| F2 | "Parts used" section renders when the job has material lines | Absent (correctly) for service-only jobs | Auto-Maestro | 04 | Seeded demo job (has 1 material line) |
| F3 | Submit stays in its disabled form: "Add a photo to submit" with zero photos | `finish-submit` asserted by testID + label text; never tapped in any state | Auto-Maestro | 04, 11 | Seeded demo job |
| F4 | "Take photo" opens the camera → Back returns to the form | OS camera UI varies by device — branch is fully optional-tolerant | Auto-Maestro | 11 | Seeded demo job |
| F5 | "From gallery" opens the system picker → Back | Picker UI varies; Back must land back on "Finish job" | Auto-Maestro | 11 | Seeded demo job |
| F6 | Payment method chips: Cash / Online / Cheque / No payment | Pure local state until submit | Auto-Maestro | 11 | Seeded demo job |
| F7 | Remarks field accepts text ("What did you do?") | Text is discarded on Back — nothing is written | Auto-Maestro | 11 | Seeded demo job |
| F8 | "Ask for discount" → discount modal renders → empty-value guard ("Enter a value") → "Go back" | Guard is client-side (source-verified pre-send); "Send request" with valid input is a write — never done | Auto-Maestro | 11 (gated on the link being visible) | Seeded demo job (billable) |
| F9 | Discount modal: over-limit value → "Discount limit exceeded"; missing reason → "Reason required" | Both client-side; reaching the reason guard needs a valid in-limit value typed but **not** sent — the flow stops at the first guard (F8) to stay obviously safe; the rest are one live-session calibration away | Manual-only | — | First live session pins the exact guard order |
| F10 | FOC job: discount hidden on Finish; discount modal shows "FOC job — nothing to discount" | Needs an FOC job on the demo account | Manual-only | — | FOC job seeded for demo |
| F11 | Rate-change proposal form (open → same-rate error → note-required error → cancel) | The open control has no testID and no unique text (source inspection could not pin a stable selector); submitting is a write regardless | Manual-only | — | First live session pins the selector; then promote to Maestro |
| F12 | Submit & close (real completion, incl. photo upload per P8) | **Write** — completes a production job; needs a disposable job + office verification of the resulting bill | Manual-only | — | Disposable InProgress job |
| F13 | Finish on a job the office collects (FOC/office-collected money section variant, "Money to Collect (none)") | Needs such a job seeded | Manual-only | — | Office-collected job seeded for demo |

## Expenses — `app/(tabs)/expenses.tsx`, `app/expenses/new.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| E1 | Expenses tab renders: header, "Record an expense", sections | Load-error state offers "Try again" | Auto-Maestro | 05, 18 | Demo account |
| E2 | Empty states: "No expenses yet" / "No commission yet" | Data-dependent — asserted optionally | Auto-Maestro | 18 | Fresh demo data |
| E3 | Log-expenses form renders (Expense 1 card, Category / Amount / What for? / receipt photos) | — | Auto-Maestro | 05 | Any |
| E4 | Category picker opens, options render ("Petrol (Fuel)"…), closes **unchanged** | Closing re-selects the current value (Food) — no state change | Auto-Maestro | 05 | Any |
| E5 | Validation: completely empty form → Save → "Enter at least one expense" | Source-verified: empty rows are filtered and the error throws **before any POST** | Auto-Maestro | 12 | Any |
| E6 | Validation: amount `0` → "Every expense amount must be greater than zero" | Also thrown pre-POST | Auto-Maestro | 12 | Any |
| E7 | Validation: amount `1.234` (3 decimals) → "Use a valid amount with up to 2 decimal places" | Regex-validated pre-POST | Auto-Maestro | 12 | Any |
| E8 | Validation: category "Other" with a <3-char note → "Describe each other expense in at least 3 characters" | Pre-POST; flow branch is optional because the picker order is data-independent but the branch is destructive to the row state it probes | Auto-Maestro | 12 (optional branch) | Any |
| E9 | "Add another expense" → "Expense 2" card appears | Pure local state | Auto-Maestro | 12 | Any |
| E10 | "Remove" on a row → back to a single row | Removing the last row resets it to a blank draft (source behaviour) | Auto-Maestro | 12 | Any |
| E11 | Receipt photo attach: camera/gallery entry points open and cancel | "Photo limit" (10) and permission alerts are device paths; attach itself is local until Save | Manual-only | — | Route B phone (picker UIs vary too much across farm devices for a stable script) |
| E12 | Real save (single + multi-row, incl. partial-failure honesty) | **Write** — posts real claims to production; idempotency behaviour is covered by the ERP-side audit tests, not by UI automation | Manual-only | — | Office-approved demo expense window |
| E13 | Offline save → "queued, NOT saved yet" honesty toast | Needs airplane mode mid-flow | Manual-only | — | Route B phone + airplane mode |

## Bike meter — `app/(tabs)/meter.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| M1 | "Bike Meter" screen renders with the both-required subtitle | Morning + afternoon cards | Auto-Maestro | 13 | Demo account |
| M2 | Assigned bike → plate pre-filled and **locked** ("Your bike: …", "Assigned to you by HR…") | The ERP stamps the assigned registration server-side regardless of input | Auto-Maestro | 13 (branch A) | Demo account with an assigned bike |
| M3 | No assigned bike → plate field editable ("e.g. LEA-1234") | — | Auto-Maestro | 13 (branch B) | Demo account without a bike |
| M4 | Submit guard: no bike → "Bike required" alert | Fires before any network call (source-verified order: bike → odometer → photo) | Auto-Maestro | 13 (branch B) | No bike + no reading yet today |
| M5 | Submit guard: no odometer → "Odometer required" | — | Auto-Maestro | 13 | Reading not yet submitted today |
| M6 | Submit guard: no photo → "Photo required" | Draft km typed locally is never submitted without the photo; the flow erases it afterwards | Auto-Maestro | 13 | Reading not yet submitted today |
| M7 | Submitted reading shows its photo; tap → full-size viewer → close | Only exists after a real submission today | Manual-only | — | A submitted demo reading |
| M8 | Real reading submission (morning + afternoon) | **Write** — creates the day's meter record and feeds petrol auto-expense | Manual-only | — | Office-approved demo window |

## Alerts / requests — `app/(tabs)/requests.tsx` (hidden tab, reached via the bell)

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| R1 | Alerts screen renders: "Alerts" + "New jobs, parts ready, and discount updates" | Reached via the Jobs/Home bell (the tab itself is hidden, `href: null`) | Auto-Maestro | 14 | Demo account |
| R2 | Empty state "No pending requests." | The steady state for the demo account | Auto-Maestro | 14 | No pending requests |
| R3 | A pending request card renders its Accept / Decline / Acknowledge actions | Buttons are presence-asserted only — every one of them **writes** | Auto-Maestro | 14 (gated) | A pending request for demo |
| R4 | Responding to a request (accept / decline / acknowledge) | **Write** — accept also marks the job accepted; needs the office to raise a disposable request and verify the result | Manual-only | — | Office-raised disposable request |
| R5 | Unread badge on the Jobs header bell and the Home bell agree | Counts are server-driven; presence asserted in 14/18, exact equality is a data-timing question | Manual-only | — | A pending unread request |

## Leaves — `app/(tabs)/leaves.tsx`, `app/leaves/apply.tsx`, `app/leaves/[id].tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| L1 | Leave Portal renders: Annual / Casual / Sick / Unpaid balances + calendar | Balances are data-dependent — cards asserted, numbers never asserted | Auto-Maestro | 15 | Demo account |
| L2 | Apply form renders (date fields, "Why do you need leave?") | Reached via the "Apply for leave" action | Auto-Maestro | 15 | Any |
| L3 | Apply validation: no dates → "Dates required" | Client-side, pre-submit (source-verified) | Auto-Maestro | 15 | Any |
| L4 | Apply validation: past start date → "Start date has passed"; malformed date → "Check the dates"; end before start → "Check the date range" | All client-side; the flow exercises the past-date guard and stops — a valid future range is never submitted | Auto-Maestro | 15 (past-date branch) | Any |
| L5 | Existing leave request detail opens → Back | Only when the demo account has a request | Auto-Maestro | 15 (gated) | ≥1 leave request |
| L6 | Real leave submission | **Write** — creates a request for manager approval | Manual-only | — | Office-approved demo window |

## Profile & face enrollment — `app/(tabs)/profile.tsx`, `app/enrollment/index.tsx`

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| P1 | Profile renders: identity card (name, role, designation · department) + "Face for attendance" card | Name/role are data-dependent — the face card is the stable assert | Auto-Maestro | 16 | Demo account |
| P2 | Enrollment screen renders one of its states: "You're enrolled" / "Face Already Registered" / "Re-Registration Unlocked" / "Not enrolled yet" | Which banner shows depends on the server-side enrollment + the admin re-registration flag | Auto-Maestro | 16 | Any enrollment state |
| P3 | Enrollment / re-enrollment photo capture sequence | Needs a real face in front of a real camera; farm cameras have no face — the sequence cannot complete | Manual-only | — | Real phone + the demo person's face |
| P4 | Re-registration locked explanation (admin has not unlocked) | State-dependent text on both Profile and the enrollment screen | Manual-only | — | Admin toggles `allowFaceReenrollment` off for demo |

## Navigation & resilience

| # | Scenario | Edge cases | Coverage | Flow | Data |
| --- | --- | --- | --- | --- | --- |
| N1 | Every tab reachable and renders: Home / Jobs / Expenses / Meter / Attendance / Leaves / Profile | Meter, Leaves and Profile tabs have **no testID** — tapped by label (follow-up: add `tab-meter`, `tab-leaves`, `tab-profile`) | Auto-Maestro | 17 | Demo account |
| N2 | Rapid tab switching (full cycle, twice, no dwell) | No crash, no stuck spinner, final tab renders its header | Auto-Maestro | 17 | Any |
| N3 | Double-tap on a job card's Details → **one** detail screen (one Back returns to the list) | If a double-push ever regresses, the final list assert fails — that failure is the test working | Auto-Maestro | 17 | Seeded demo job |
| N4 | Double-tap on tab icons / filter chips | Idempotent by construction; asserted via stable end-state | Auto-Maestro | 17, 08 | Any |
| N5 | Kill the app mid-journey (on a job detail) → relaunch → session alive, lands on a tab screen, **not** on login | `stopApp`/`launchApp` without `clearState` | Auto-Maestro | 17 | Signed-in state |
| N6 | Back-button behaviour from every modal/screen returns to the right parent | Pause / discount / add-services / inventory-request → job detail; Finish → job detail; expense form → Expenses tab; enrollment → Profile | Auto-Maestro | 10, 11, 12, 15, 16 | Seeded demo job |
| N7 | Cold start while logged out → login form (no flash of tab content) | `clearState` start | Auto-Maestro | 01, 06 | None |
| N8 | Requests screen is reachable **only** via the bell (hidden tab) | Direct tab-bar absence is by design (`href: null`) | Auto-Maestro | 14 | Any |

---

## Honest limits — what a device farm cannot automate

These are not gaps in effort; they are properties of cloud devices.
Each has a manual checklist item instead (Route B phone + a person):

1. **Real face verification** (T14, T13, P3) — farm cameras see a
   virtual scene or nothing; there is no enrolled human face, and the
   liveness/blink challenge is designed to defeat recordings.
   *Manual:* on the cheapest fleet phone, enroll the demo face, then
   check in and out at a real site; confirm both punches in the ERP.
2. **Real GPS movement / geofence behaviour** (T8's other half, J18) —
   cloud devices sit at a fixed or absent fix; driving between sites,
   GPS drift and the "Allow all the time" background-location prompt
   cannot be rehearsed. *Manual:* walk the site boundary with the
   demo phone; confirm the Far/Away alerts and the on-shift-only
   tracking start/stop.
3. **Incoming call / SMS interruption mid-journey** — no farm device
   receives a real call mid-flow. *Manual:* call the test phone
   during a Finish draft and during a punch; confirm the draft/state
   survives and nothing submits itself.
4. **True offline radio behaviour** (T10, E13) — Test Lab devices
   cannot toggle real radios; Maestro has no airplane-mode control.
   Offline queueing, the honesty toasts and the dashboard dead-letter
   banner are verified by code audit + *manual* airplane-mode runs on
   Route B.
5. **Push notifications arriving** (job-assignment ring/alert) — FCM
   delivery to farm devices is not guaranteed or observable in-flow.
   *Manual:* office assigns a job to the demo account while the phone
   is in hand; confirm the alert, sound and the Requests badge.
6. **Biometrics** (A8) — no enrolled fingerprint on farm hardware.
7. **Battery / thermal / multi-hour soak** — a 10-minute farm run
   says nothing about a full shift of location tracking. *Manual:*
   one full-day carry test on the weakest fleet phone before rollout.
8. **The exact guard order inside multi-guard forms** (F9) and the
   **rate-change open control** (F11) — selectors/order could not be
   pinned from source alone; the first live session calibrates them
   in Maestro Studio and this catalogue gets updated.

## Follow-ups this catalogue creates

1. Add testIDs: `tab-meter`, `tab-leaves`, `tab-profile`, the Jobs
   bell (`jobs-requests-bell`), the finish amount input
   (`finish-amount`), the rate-change open control — then switch the
   affected flow steps from label/point selectors to `id:`.
2. Seed (office/HR, all on the demo account): an FOC job (F10/F13/J25),
   a disposable Assigned job for a supervised accept run (J16), and a
   pending Alerts request (R3/R4).
3. After the first live session, re-check every `optional:` branch in
   flows 06–19 — optionals that always skip are hiding missing data
   or selector drift, and should be promoted or deleted.
