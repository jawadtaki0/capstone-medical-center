<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.svg">
  <img alt="Cedar Medical Center" src=".github/readme/hero-light.svg" width="100%">
</picture>

<p align="center">
  <a href="https://cmc-cedar.site"><img alt="Live site" src="https://img.shields.io/badge/live-cmc--cedar.site-0b6a8a?style=for-the-badge"></a>
  <a href="https://github.com/jawadtaki0/capstone-medical-center/tags"><img alt="Release" src="https://img.shields.io/badge/release-v1.0.2-003a4f?style=for-the-badge"></a>
  <img alt="Tests" src="https://img.shields.io/badge/tests-1%2C862%20passed%20%C2%B7%200%20failed-1f8a5b?style=for-the-badge">
  <img alt="Node" src="https://img.shields.io/badge/node-%E2%89%A522-3c873a?style=for-the-badge">
</p>

<p align="center">
  <a href="#cedar-in-motion">Cedar in motion</a> ·
  <a href="#take-the-tour">Take the tour</a> ·
  <a href="#how-it-fits-together">Architecture</a> ·
  <a href="#results">Results</a> ·
  <a href="#run-it-locally">Run it</a> ·
  <a href="#security">Security</a>
</p>

Cedar is a CSC599 capstone at the Lebanese American University. It connects two halves of a small medical center that usually live in separate systems:

- **The patient website** ([cmc-cedar.site](https://cmc-cedar.site)), where visitors check published hours, request a Clinic session, and, once signed in, manage bookings and open released Lab reports for themselves and their children.
- **Cedar Staff**, a Windows app where Reception, Clinic, Lab and Admin staff run the day: patient records, bookings and check-in, Lab orders and report release, and an activity history.

The two halves stay in step. A request made on the website reaches Reception in Cedar Staff, and a report released in the Lab appears under the right child's profile on the website. Both sides work in English and Arabic.

> [!NOTE]
> Every patient, booking and report in this repository and its screenshots is fictional. Public doctor names and weekly hours follow the center's confirmed schedule.

---

## Cedar in motion

Moving an appointment is the hardest job Cedar does. The website and Cedar Staff run on different machines with different databases, and the connection between them can drop halfway through a move. The animation shows what happens then: the patient keeps their original time until Staff has committed the move, and a retry never moves the booking twice.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/cedar-in-motion-dark.svg">
  <img alt="Animated walk-through: a reschedule request travels from the website to the public API and to Cedar Staff; the connection drops after the commit, Staff reconnects and returns the saved outcome, and the website shows the new time" src=".github/readme/cedar-in-motion-light.svg" width="100%">
</picture>

<details>
<summary><b>Why it works</b> (the same story as a sequence diagram)</summary>

```mermaid
sequenceDiagram
    autonumber
    actor P as Patient
    participant W as Website
    participant A as Public API
    participant S as Cedar Staff
    participant DB as Local MongoDB
    P->>W: Move 09:00 to 11:30
    W->>A: Reschedule request
    A->>A: Queue under request ID
    A-->>W: Pending (09:00 still shown)
    S->>A: Open authenticated WebSocket
    A->>S: Deliver queued request
    S->>DB: One transaction: reserve 11:30, release 09:00, save outcome
    S--xA: Connection lost before the reply arrives
    S->>A: Reconnect
    A->>S: Redeliver the same request
    S->>DB: Find saved outcome by request ID
    S->>A: Return saved outcome (no second move)
    A-->>W: Committed
    W-->>P: Appointment now 11:30
```

If 11:30 fills up first, Staff records a rejected outcome and the patient keeps 09:00. A queued move expires at the earliest of the online change cutoff (two hours before the original appointment by default), the start of the new session, or the request's own expiry.

</details>

---

## Take the tour

Pick a role. Each one opens a short walk through what that person does in Cedar.

<details>
<summary>🧑‍🍼 <b>I'm a parent booking for my family</b></summary>

1. Choose **My account**, enter an email address and open the activation link within 30 minutes. Pick a username and a password of at least 12 characters.
2. Add a profile for each child you book for. Every booking and report stays under the profile it belongs to.
3. Choose a service, a date and a published session, select the profile and send the request. It shows **Awaiting confirmation** until Reception confirms it.
4. To move it, choose **Reschedule**. Your original time stays in place until the center confirms the new one. You can also cancel online until the change cutoff.
5. To see Lab reports, verify your phone number. Reception sends a code on WhatsApp and you type it on the website. Released reports then appear under the right profile, ready to download as a PDF.

<img alt="Family profiles in My account" src=".github/readme/family-profiles.png" width="460">

</details>

<details>
<summary>💬 <b>I just have a question</b></summary>

Open **Ask Cedar** on any page. It answers questions about hours, services, doctors and, once you sign in, your own bookings and released reports, in English or Arabic. You can type, or tap through a guided lookup such as _Hours → Laboratory → pick a date_.

Ask Cedar only uses published information and your own records. It will not give personal medical advice, it sends anything it can't answer to Reception, and its **Urgent help** button is always one tap away.

<img alt="Ask Cedar guided hours lookup" src=".github/readme/ask-cedar.png" width="420">

</details>

<details>
<summary>🗂️ <b>I work at Reception</b></summary>

- **Booking requests** lists new website requests, reschedules and cancellations. Check the session and the patient, then confirm or decline.
- Before registering someone, Cedar checks for a possible duplicate and offers the existing record instead.
- Book walk-ins, check patients in and run the day's queue.
- Booking confirmations go out as WhatsApp messages that Cedar prepares in English or Arabic and you send yourself.
- **Staff AI** answers typed requests such as _today's bookings_ or _move this booking_. A change only happens after you review it and press confirm.

<img alt="Staff AI reschedule review" src=".github/readme/staff-ai-review.png" width="520">

</details>

<details>
<summary>🧪 <b>I work in the Lab</b></summary>

Register an order against an existing patient, pick tests from the catalogue, record specimen collection, enter results and finalize the PDF. An authorized colleague releases it. A corrected report becomes a new version with its own history, and a released report can be withdrawn.

The report reaches the website only when the patient's account has a verified email and phone and the profile is linked to the Staff record. The patient then gets an email asking them to sign in.

<img alt="Lab order with a released corrected report" src=".github/readme/laboratory.png" width="520">

</details>

<details>
<summary>🛡️ <b>I'm an administrator</b></summary>

- Manage staff accounts, roles and the clinics each person may work in. Administrative roles sign in with an authenticator app.
- Edit and publish the weekly timetable and one-off date changes to the website.
- **Activity & History** shows every booking and Lab change within your scope, who made it, and whether it came from the Staff app, the website or Staff AI. Admins can export it.
- **Website Operations** opens on the website with a five-minute code from Cedar Staff. It shows the reschedule queue, outcome trends over 7, 14 or 30 days, email delivery and Staff sync status, and failed emails with masked recipients that can be retried once.

<img alt="Activity & History" src=".github/readme/activity-history.png" width="100%">

</details>

<details>
<summary>👩‍💻 <b>I'm a developer</b></summary>

Jump to [How it fits together](#how-it-fits-together), [Inside the code](#inside-the-code) and [Run it locally](#run-it-locally).

</details>

---

## What Cedar does

```mermaid
mindmap
  root((Cedar))
    Patient website
      Published hours and schedule
      Doctors directory
      Guest and account booking
      Family profiles
      Reschedule and cancel
      Lab reports as PDF
      English and Arabic
    Cedar Staff
      Patient registry and duplicate check
      Booking requests and check-in
      Daily queue
      Lab orders and report release
      Schedule publishing
      Activity and History
      Staff accounts and MFA
    Assistants
      Ask Cedar on the website
      Staff AI in the Windows app
      Same on-device model
    Notifications
      Email through Amazon SES
      WhatsApp drafts sent by staff
```

<table>
<tr>
<td width="50%" valign="top">

**For patients**

|     |                                                                    |
| --- | ------------------------------------------------------------------ |
| 📅  | Published Clinic sessions, Lab and Audiometry hours in Beirut time |
| 👨‍👩‍👧  | One account, a profile for each family member                      |
| 🔁  | Reschedule without losing your current time                        |
| 📄  | Released Lab reports, only for your profiles                       |
| 💬  | Ask Cedar in English and Arabic                                    |
| ✉️  | Emails for activation, recovery, ready reports and booking changes |

</td>
<td width="50%" valign="top">

**For staff**

|     |                                                  |
| --- | ------------------------------------------------ |
| 🗂️  | Registry with duplicate review                   |
| ✅  | Confirm, decline, reschedule and cancel bookings |
| 🧪  | Lab orders, versions, release and withdrawal     |
| 🗓️  | Publish timetables and date changes              |
| 🕘  | Activity & History with CSV export               |
| 🤖  | Staff AI that waits for your confirmation        |

</td>
</tr>
</table>

### Screens

| Reschedule on the website                                                      | Lab report in Cedar Staff                                               |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| <img alt="Reschedule screen" src=".github/readme/reschedule.png" width="100%"> | <img alt="Lab screen" src=".github/readme/laboratory.png" width="100%"> |

---

## How it fits together

Cedar runs in two places. The website and its API are hosted, and Cedar Staff runs on one Windows computer at the center with its own database. Staff always starts the connection, so the clinic computer never has to accept traffic from the internet.

```mermaid
flowchart LR
    subgraph Hosted["☁️ Hosted"]
        direction TB
        WEB["Patient website<br/>React + Vite on Vercel"]
        BMODEL["E5 small model<br/>in the visitor's browser"]
        WEB -. Ask Cedar .-> BMODEL
        API["Public API<br/>Node + Express on Render"]
        ATLAS[("MongoDB Atlas<br/>accounts, requests,<br/>published schedule, reports")]
        WEB -- HTTPS --> API
        API --> ATLAS
    end
    subgraph Clinic["🏥 Clinic computer"]
        direction TB
        APP["Cedar Staff<br/>Electron on Windows"]
        SAPI["Staff API<br/>Node + Express, loopback only"]
        LOCAL[("Local MongoDB<br/>replica set")]
        MODEL["E5 small model<br/>on disk"]
        APP -- IPC --> SAPI
        SAPI --> LOCAL
        SAPI --> MODEL
    end
    SES["✉️ Amazon SES"]
    SAPI -- "publish schedules and reports" --> API
    SAPI -- "WebSocket for reschedules" --> API
    SAPI -- "sync requests and cancellations" --> API
    API --> SES
    SAPI --> SES
```

### A booking's life

```mermaid
stateDiagram-v2
    [*] --> Requested: Patient or guest sends a request
    Requested --> Confirmed: Reception confirms
    Requested --> Declined: Reception declines
    Requested --> Cancelled: Patient cancels
    Confirmed --> ReschedulePending: Patient asks to move
    ReschedulePending --> Confirmed: Move committed (new time)
    ReschedulePending --> Confirmed: Rejected or expired (old time kept)
    Confirmed --> Cancelled: Eligible cancellation
    Declined --> [*]
    Cancelled --> [*]
    note right of ReschedulePending
        The original booking stays confirmed.
        Online cancellation is blocked
        until the move is settled.
    end note
```

### A Lab report's path

```mermaid
flowchart LR
    A["🧾 Order<br/>registered"] --> B["🧪 Specimen<br/>collected"] --> C["📝 Results<br/>entered"] --> D["✅ Report<br/>released"]
    D --> E{"Verified, linked<br/>profile?"}
    E -- no --> F["Stays in Cedar Staff"]
    E -- yes --> G["Published to the<br/>website"] --> H["✉️ Report-ready email"] --> I["🔐 Access checked,<br/>PDF opened"]
```

### Data model

Family profiles live inside their account, and report versions live inside their Lab order, because each is read with its parent. Bookings, patients and PDFs are referenced by ID so different workflows can point at the same record.

```mermaid
erDiagram
    PATIENT_ACCOUNT ||--|{ PROFILE : "holds (self and children)"
    PROFILE ||--o{ WEBSITE_REQUEST : "makes"
    WEBSITE_REQUEST ||--o| BOOKING : "becomes after confirmation"
    PROFILE ||--o{ HOSTED_REPORT : "can open"
    PATIENT ||--o{ BOOKING : "has"
    SESSION ||--o{ BOOKING : "holds places for"
    PATIENT ||--o{ LAB_ORDER : "has"
    LAB_ORDER ||--|{ REPORT_VERSION : "contains"
    REPORT_VERSION ||--o| HOSTED_REPORT : "published as"
    PROFILE }o--o| PATIENT : "verified link"
    STAFF_ACCOUNT ||--o{ ACTIVITY_ENTRY : "performs or confirms"
    BOOKING ||--o{ ACTIVITY_ENTRY : "recorded in"
    LAB_ORDER ||--o{ ACTIVITY_ENTRY : "recorded in"
```

<details>
<summary><b>All collections</b></summary>

| Database | Collection                                     | Holds                                                     |
| -------- | ---------------------------------------------- | --------------------------------------------------------- |
| Hosted   | `patient_accounts`                             | Sign-in details, sessions and linked family profiles      |
| Hosted   | `patient_account_signups`                      | Accounts waiting for activation                           |
| Hosted   | `website_requests`                             | Booking requests, their owner profile and tracking status |
| Hosted   | `reschedule_requests`                          | Queued moves, their outcomes and email state              |
| Hosted   | `hosted_lab_profiles`                          | Profiles eligible to receive published reports            |
| Hosted   | `hosted_lab_reports`                           | Released report copies for an account and profile         |
| Hosted   | `public_publication_state`                     | The published schedules and directory                     |
| Hosted   | `security_events`                              | Audit of administrator email retries                      |
| Local    | `accounts`, `staff_profiles`, `staff_sessions` | Staff identity and signed-in sessions                     |
| Local    | `operational_scopes`, `operational_grants`     | Clinics and the staff assigned to them                    |
| Local    | `patients`                                     | The patient registry                                      |
| Local    | `bookings`, `booking_changes`                  | Appointments and their change history                     |
| Local    | `website_request_inbox`                        | Website requests copied to Staff                          |
| Local    | `reschedule_receipts`                          | Saved reschedule outcomes by request ID                   |
| Local    | `lab_catalogue`, `lab_orders`, `lab_reports`   | Tests, orders and report files                            |
| Local    | `ledger`                                       | Activity entries the application can only read and add    |

</details>

---

## The two assistants

Both assistants use the multilingual E5 small model through Transformers.js, with no cloud AI service. **Ask Cedar** loads it in the visitor's browser. **Staff AI** loads it from disk on the clinic computer. Neither one makes up an answer: they find the matching task and then read Cedar's own data.

```mermaid
flowchart TD
    Q["Question"] --> R{"Clear request<br/>a rule can handle?"}
    R -- yes --> ANS["Answer from published data<br/>or the signed-in account"]
    R -- no --> N{"Names one service and<br/>hints at its hours?"}
    N -- no --> REC["Safe next step:<br/>Reception or another date"]
    N -- yes --> M["Rank with the local model"]
    M --> AG{"Model agrees with the rule<br/>and scores ≥ 0.855?"}
    AG -- yes --> ANS
    AG -- no --> REC
    Q --> MED{"Personal medical advice?"}
    MED -- yes --> REF["Refuse and show Urgent help"]
```

On the 28 supported development questions, Ask Cedar never gave a wrong answer. It answered 14 and sent the other 14 to a safe next step:

```mermaid
pie showData
    title Ask Cedar on 28 supported questions
    "Correct direct answer" : 11
    "Correct one-tap suggestion" : 3
    "Safe next step (Reception, another date)" : 14
```

Staff AI was checked with 14 packaged prompts in English and Arabic. Thirteen behaved as intended and one fell back to a date-based lookup. When it prepares a reschedule, the booking API requires the reviewed session version and records who confirmed it.

---

## Results

Evaluated release: [`v1.0.1`](https://github.com/jawadtaki0/capstone-medical-center/tree/v1.0.1). Release `v1.0.2` changes only dependency versions and passes the same suite.

### Requirements

<details open>
<summary><b>9 of 9 functional requirements met · 6 of 8 non-functional met, 2 partly met</b></summary>

| ID   | Requirement                                                   |                                         Status                                          |
| ---- | ------------------------------------------------------------- | :-------------------------------------------------------------------------------------: |
| FR1  | Published hours, Clinic requests, Reception confirmation      |                                           ✅                                            |
| FR2  | Own and linked child profiles with their bookings and reports |                                           ✅                                            |
| FR3  | Find or register a patient with duplicate review              |                                           ✅                                            |
| FR4  | Lab order, specimen, release and patient PDF access           |                                           ✅                                            |
| FR5  | Reschedule and cancel without losing the original place       |                                           ✅                                            |
| FR6  | Email notices and staff-sent WhatsApp drafts                  |                                           ✅                                            |
| FR7  | Ask Cedar in English and Arabic, no medical advice            |                                           ✅                                            |
| FR8  | Staff AI within permissions, confirmation before changes      |                                           ✅                                            |
| FR9  | Activity & History and Website Operations                     |                                           ✅                                            |
| NFR1 | Ownership and permissions checked on every request            |                                           ✅                                            |
| NFR2 | No double booking of the last place; each move applied once   |                                           ✅                                            |
| NFR3 | Append-only activity log                                      |    🟡 The ledger is append-only, but the history screen also reads editable records     |
| NFR4 | English and Arabic, right to left, Beirut time                |                                           ✅                                            |
| NFR5 | Guided lookup without loading the model, p95 ≤ 100 ms         |                                           ✅                                            |
| NFR6 | Original appointment kept while a move is pending             |                                           ✅                                            |
| NFR7 | API p95 ≤ 200 ms, PDF download p95 ≤ 1 s                      |                                           ✅                                            |
| NFR8 | Model startup ≤ 30 s on the reference connection              | 🟡 19.26 s in the controlled test; the public-site download did not finish within 180 s |

</details>

### Speed

How much of each time budget the p95 used, measured on one laptop over loopback. Lower is better and 100 means the budget was used up.

```mermaid
xychart-beta
    title "p95 as a share of its budget (%)"
    x-axis ["Booking API", "Report API", "PDF API", "PDF download", "Guided lookup", "Model startup"]
    y-axis "Budget used (%)" 0 --> 100
    bar [6.7, 5.7, 9.7, 24.0, 90.5, 64.2]
```

<details>
<summary><b>Raw timings</b></summary>

| Check                                        | Samples |    Median |       p95 |     Budget |
| -------------------------------------------- | ------: | --------: | --------: | ---------: |
| Booking list API                             |      12 |  10.56 ms |  13.44 ms |   ≤ 200 ms |
| Report list API                              |      12 |  10.11 ms |  11.33 ms |   ≤ 200 ms |
| Released PDF API                             |      12 |  14.56 ms |  19.41 ms |   ≤ 200 ms |
| Click to completed PDF download              |      10 | 200.00 ms | 240.16 ms | ≤ 1,000 ms |
| Guided Laboratory hours lookup               |       8 |  35.75 ms |  90.49 ms |   ≤ 100 ms |
| Model startup, empty cache, 100 Mbps / 20 ms |       1 |           |   19.26 s |     ≤ 30 s |

The model, tokenizer and browser runtime total about 151 MiB. The laptop was a Windows 11 machine with an Intel Core i7-8565U and 16 GB of RAM, running Node.js 22.20.0, MongoDB 8.2.1 and Chrome driven by Playwright.

</details>

### Tests

```mermaid
xychart-beta
    title "Passing tests by workspace (v1.0.1)"
    x-axis ["Public API", "Website", "Staff app", "Staff API"]
    y-axis "Passed" 0 --> 900
    bar [144, 845, 166, 707]
```

| Run                                   | Build      |    Passed | Failed | Skipped |
| ------------------------------------- | ---------- | --------: | -----: | ------: |
| **Full workspace suite**              | **v1.0.1** | **1,862** |  **0** |   **3** |
| Full suite after dependency updates   | v1.0.2     |     1,862 |      0 |       3 |
| Same code before the test corrections | v1.0-final |     1,836 |     26 |       3 |

The 26 failures in `v1.0-final` were all in the tests themselves (a harness setting, a fixture, a selector or an outdated expectation). `v1.0.1` fixed the tests and left the application code unchanged. The three skips are assistant comparisons that only run against the live site.

Beyond the automated tests, I walked through the deployed site with a fictional family: account activation, booking, rescheduling, cancellation and two Lab report releases. Both reports appeared under the right profiles and both emails arrived. Three other people also completed the main patient tasks on the website without help.

---

## Security

| Area            | What Cedar does                                                                                                                                                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Passwords       | Patients: at least 12 characters, stored with scrypt. Staff: Argon2id, and a password used before is refused. Sign-in attempts are limited per account and per address.                                                                  |
| Second factor   | Administrative staff roles need an authenticator app. Used codes are rejected, and backup codes work once.                                                                                                                               |
| Sessions        | Tokens are long random values stored only as hashes, and they expire. Patient sessions last up to 8 hours in an HttpOnly, Secure cookie. Staff sessions end after 10 idle minutes or 8 hours, and a role change signs the person out.    |
| Ownership       | Every profile, booking and report request is checked against the signed-in account. A report ID alone opens nothing.                                                                                                                     |
| Clinic computer | The Staff API listens only on loopback and rejects unexpected hosts and origins. The Electron interface is sandboxed and can call only listed operations.                                                                                |
| Audit           | The activity ledger can only be read and added to; MongoDB refuses updates and deletes.                                                                                                                                                  |
| Dependencies    | `v1.0.2` cleared all three critical npm advisories. Seven remain: six moderate in the Windows installer tools, whose only fix is an older major version, and one high in `tar`, which has no fixed release in its current major version. |

---

## Inside the code

```mermaid
pie showData
    title Application code by part (75,804 non-blank lines in v1.0-final)
    "Staff app" : 23431
    "Staff API" : 21525
    "Website" : 20779
    "Public API" : 8129
    "Shared" : 1940
```

```text
apps/
├── web/         Patient website (React + Vite), Ask Cedar, Vercel functions
├── api/         Public API (Express): accounts, requests, reschedule queue, hosted reports
├── staff/       Cedar Staff (Electron + React): main process, preload, renderer
└── staff-api/   Staff API (Express): auth, registry, bookings, Lab, publishing, Staff AI
shared/          Contracts and rules both sides use: roles, capacity, publication, messages
```

| Layer      | Technology                                                  |
| ---------- | ----------------------------------------------------------- |
| Interfaces | React 19, Vite 8                                            |
| Desktop    | Electron 44, electron-builder                               |
| APIs       | Node.js 22, Express 5, `ws`                                 |
| Data       | MongoDB 8 (Atlas for hosted, a local replica set for Staff) |
| Assistants | Transformers.js with multilingual E5 small (quantized ONNX) |
| Email      | Amazon SES                                                  |
| Hosting    | Vercel (website), Render (public API)                       |
| Testing    | Node.js test runner, Playwright                             |

---

## Run it locally

You need Windows, Node.js 22 or newer and MongoDB Server 8.2. Use fictional data only.

<details>
<summary><b>🌐 Website and public API</b></summary>

Copy `apps/api/.env.example` to `apps/api/.env` and set `MONGODB_URI` and `MONGODB_DB_NAME`. Keep credentials out of Git.

```powershell
npm install
npm run seed:schedule --workspace @medical-center/api
npm run dev
```

Open `http://localhost:5173`. Vite proxies `/api` to the API on port 4000. The seed runs only once, so later edits are never overwritten.

</details>

<details>
<summary><b>🖥️ Cedar Staff</b></summary>

Cedar Staff uses its own MongoDB replica set on port 27018 and never touches an existing MongoDB service. Its private files live in `%LOCALAPPDATA%\CapstoneStaffDev`.

```powershell
npm run staff:prepare -- --demo-loopback   # once
npm run staff:db -- --demo-loopback        # keep running
```

In a second terminal, create the first Admin and start the API:

```powershell
npm run staff:bootstrap -- --demo-loopback
npm run staff:bootstrap -- --demo-loopback --reveal   # shows the one-time installation code
npm run staff:api -- --demo-loopback
```

In a third terminal, start the app, or package it and create a desktop shortcut:

```powershell
npm run staff:app -- --demo-loopback
npm run staff:package
npm run staff:shortcut -- --demo-loopback --runtime <folder> --app <app.exe>
```

The **Start Cedar Staff** shortcut starts the database and API if they aren't running and opens the app. `--demo-loopback` allows plain HTTP only on the same computer; without it, the app requires HTTPS.

</details>

<details>
<summary><b>🧪 Tests</b></summary>

Start the Staff database first, then run every workspace's tests:

```powershell
npm run test --workspaces --if-present
```

Packaged desktop checks:

```powershell
npm run staff:package
npm run test:electron --workspace @medical-center/staff -- --packaged
```

Integration tests only touch the synthetic `capstone_staff_test` database and must run one at a time.

</details>

---

## How it was built

```mermaid
timeline
    title Cedar, autumn 2026
    Sep 28 - Oct 1 : Project setup : Home, schedule and doctors directory
    Oct 2 - 13 : Staff accounts : MFA, password change and recovery
    Oct 20 - 27 : Schedule management : Publishing to the website
    Oct 27 - Nov 3 : Patient registry : Booking, website requests and queues
    Nov 14 - 23 : Patient accounts : Lab workflow and report email
    Nov 26 : Ask Cedar and Staff AI
    Nov 27 - 30 : Activity history and operations : Rescheduling : v1.0-final
    Dec 2 : v1.0.1 corrected tests : v1.0.2 dependency updates
```

Each step was built around one workflow I could test from start to finish, then merged into `main` through a pull request.

---

## Limits

- Cedar Staff runs on a single computer. Several computers on a network, remote access and a real clinic installation have not been tested.
- There is no formal usability study with patients or clinic staff yet.
- On the public site, the Ask Cedar model download is slow. Guided lookups work without it.
- The Windows package is unsigned.

---

<p align="center">
  CSC599 Capstone · Lebanese American University · Fall 2026<br>
  Built by Jawad Taki · Supervised by Dr. Seifedine Kadry
</p>

<sub>Specialty icons and avatars are used under the licenses recorded in their asset folders. The licensed hero photo used on the live site is not included in this repository.</sub>
