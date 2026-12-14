# Hangout Planner

**Find a time that works for everyone.**

Hangout Planner is a group scheduling application that helps people coordinate hangouts without the back-and-forth of asking when everyone is available. Members share their availability, compare schedules, identify the best time slots, and organise events in one shared space.

The project includes a responsive web application and a native Android client, both backed by the same Supabase database.

## Overview

- **Shared group scheduling** - Create groups and invite people through a shareable link.
- **Availability management** - Let each member mark time slots as free, busy, or unsure.
- **Group availability overview** - Compare schedules, inspect daily timelines, and find dates that work for the most people.
- **Event planning** - Create and manage events with dates, times, locations, map links, notes, and RSVP responses.
- **Profile portability** - Use a private recovery code to access the same profile on another device.
- **Group management** - View joined groups and archive or restore groups when plans are no longer active.
- **Cross-platform experience** - Use the web app or Android app with the same group data.
- **Personalisation** - Switch between Vietnamese and English, and choose light, dark, or system appearance where supported.

## Applications

| Client | Technology | Location |
| --- | --- | --- |
| Web | React, TypeScript, Vite | Repository root |
| Android | Kotlin, Jetpack Compose | [android/](android/) |
| Backend | Supabase, PostgreSQL, Row Level Security | [supabase/schema.sql](supabase/schema.sql) |

Both clients use the same Supabase project and data model. The web client can also run in local mode when Supabase is not configured.

## Getting started

### Requirements

- Node.js **22.12 or later**
- npm
- A Supabase project for shared, cross-device data

### 1. Clone the repository

```bash
git clone https://github.com/NhatNguyen2407/Meeting_Planner.git
cd Meeting_Planner
npm install
```

### 2. Configure Supabase

1. Create a Supabase project.
2. Open the project's **SQL Editor**.
3. Execute the complete SQL script in [supabase/schema.sql](supabase/schema.sql).
4. Keep the Supabase Data API enabled.
5. Copy the project URL and its public publishable key (or legacy `anon` key).

The schema creates the application tables, database functions, indexes, and Row Level Security (RLS) policies.

### 3. Configure environment variables

Create a `.env.local` file in the repository root:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_KEY
```

These values are exposed to the browser at build time. Use only a Supabase publishable key or legacy `anon` key - **never put a service-role key in frontend environment variables**.

The expected variable names are also documented in [.env.example](.env.example).

### 4. Run the web application

```bash
npm run dev
```

Vite prints the local development URL in the terminal.

### 5. Build and test

```bash
npm run build
npx vitest run
```

The production web build is generated in `dist/`.

## Local mode

Supabase is optional for exploring the web application.

When either `VITE_SUPABASE_URL` or `VITE_SUPABASE_ANON_KEY` is missing, the web client automatically uses browser `localStorage`.

In local mode:

- Groups, profiles, availability, events, and RSVPs are stored in the current browser profile.
- Data does not synchronise between browsers or devices.
- The application displays a local-mode notice.
- Existing local data is separate from data stored in Supabase.

Configure Supabase and create a new group to use shared, cross-device data.

> The Android application requires a configured Supabase backend; it does not use the web client's local-storage mode.

## Android application

The native Android client is built with Kotlin and Jetpack Compose. It connects to the same Supabase backend and supports the shared group scheduling workflow.

### Requirements

- JDK 21
- Android SDK Platform 36
- Android Build Tools 36.0.0

Android 8.0 (API 26) or later is required to run the application.

### Configure the backend

Provide the following environment variables to the Gradle build:

```env
HANGOUT_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
HANGOUT_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLIC_KEY
```

Use the same Supabase project and public client key configured for the web application.

### Build and test

Run the following commands from the `android/` directory:

```bash
./gradlew :app:testDebugUnitTest :app:assembleDebug
```

On Windows, use `gradlew.bat` instead of `./gradlew`.

The debug APK is generated at:

```text
app/build/outputs/apk/debug/app-debug.apk
```

To install it on a connected Android device:

```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

For additional Android-specific instructions and release preparation notes, see [android/README.md](android/README.md).

## How it works

### 1. Profiles and groups

A user creates a profile with a unique username and receives a private recovery code. The code allows the same profile to be recovered on another device.

A profile can create a group or join an existing one through its invite link. Members can use a display name within each group.

### 2. Availability

Each member records availability for selected dates using three statuses:

- **Free** - Available during the selected time range.
- **Busy** - Not available during the selected time range.
- **Unsure** - Availability has not been confirmed.

The group overview aggregates member schedules and identifies dates with the highest number of people available for a selected time window. A member is counted as free only when their availability covers the entire requested window.

### 3. Events and RSVPs

Members can organise events with a title, date, start and end time, location, optional map link, and notes. Group members can respond with:

- Going
- Maybe
- Can't attend

Upcoming and past events are organised separately, and event responses are visible to the group.

### 4. Archiving

Groups can be archived and restored. Archived groups remain available for reference, including their schedules, events, and RSVPs, while editing is disabled.

## Architecture

```text
Meeting_Planner/
├── src/                         # React web application
│   ├── components/              # Calendar, availability, events, and profile UI
│   ├── lib/                     # Storage, Supabase client, themes, and scheduling logic
│   ├── pages/                   # Home and group workspaces
│   └── main.tsx                 # Application entry point
│
├── android/                     # Native Android application
│   └── app/src/
│       ├── main/java/            # Compose UI, ViewModel, repository, and domain logic
│       └── test/java/            # Android unit tests
│
├── public/                      # Static assets and Android web preview
├── supabase/
│   └── schema.sql               # Database schema, functions, and RLS policies
│
├── .env.example                 # Web environment variable template
├── package.json
└── vite.config.ts
```

### Backend and access control

Supabase provides the shared PostgreSQL database and API.

The database uses Row Level Security (RLS) and application-specific request headers to scope group access and verify profile ownership. Profile recovery credentials are stored as hashes in the database. The public group invite ID acts as the credential for viewing and joining that group.

**Treat group invite links and profile recovery codes as sensitive information.** Anyone with a valid group invite link can view and join that group. Keep recovery codes private and do not commit credentials or secret keys to the repository.

## Deployment

The web application can be deployed to Cloudflare Pages or another static hosting provider that supports single-page applications.

Recommended Cloudflare Pages settings:

| Setting | Value |
| --- | --- |
| Root directory | Repository root |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node.js version | 22.12 or later |

Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the hosting provider's build environment.

Configure the host to serve `index.html` for client-side routes. This is necessary for direct access to group URLs such as `/g/<group-id>`.

For Android distribution, the debug APK is intended for testing. A production release requires signing configuration, a signed Android App Bundle, and the release preparation steps documented in [android/README.md](android/README.md).

## Technical notes

- Availability and event dates/times use the group's entered local date and time values. The application does not automatically convert schedules between time zones. Groups spanning multiple time zones should agree on a shared time zone.
- The web client supports Vietnamese and English. The Android client also provides language and appearance settings.
- The web unit tests can be run with `npx vitest run`; Android unit tests are run through Gradle.
- The Android release checklist currently identifies profile deletion and Android App Links verification as remaining preparation before Play distribution.

## Project status

Hangout Planner is an actively developed project. The repository contains the web client, Android client, Supabase schema, and automated tests. Deployment and release readiness should be evaluated separately for each target platform.

---

<p align="center">
  Built to make getting together a little easier.
</p>
