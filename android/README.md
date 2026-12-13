# Hangout Planner for Android

A Jetpack Compose client for the existing Hangout Planner service. Android 8.0 or later is required. The app uses the same profiles, group IDs, schedules, and events as the web app. Paste a web invite from **Join with a link**, or use an Android invite intent. Use the private profile recovery code to open the same profile on another device.

## Try the group tools in 0.4.0

Install the [Planner tools database upgrade](../README.md#connect-supabase) before testing against an existing backend. Open a group and choose **Group → Group tools**. The menu includes private matching, polls, a places wishlist, surprise suggestions, multi-day trips, repeated hangouts, shared bills, goals, memories, yearly recaps and privacy settings. **Free right now** is also available directly on the Group tab. Group membership is required for the tools.

The Android photo picker grants access to the chosen image only. Recap images use the system save dialog. Calendar subscriptions use private, revocable URLs and do not read the device calendar. **Settings → Data & privacy** lets people forget their local profile or permanently delete their own profile by typing their username. Keep the recovery code before switching devices. The [web guide](../README.md#privacy-and-calendar-subscriptions) explains the data retained after deletion.

## Plan a day together

In **Events**, open a day’s **Add next stop** action to start after the latest planned finish. **Places from this group** lets you reuse a venue and map link. Each event has its own share button. Event links grant access to the entire group. Recipients can see the event before joining and must join to RSVP.

If Android opens a web invite in the browser, copy the link and paste it into **Join with a link** in the app. This also works when the website still runs an older version that opens the group without highlighting the event.

## Build and test

Use JDK 21 and Android SDK Platform 36 with Build Tools 36.0.0. Set these build-time environment variables with the existing project URL and frontend publishable key.

- `HANGOUT_SUPABASE_URL`
- `HANGOUT_SUPABASE_PUBLISHABLE_KEY`

Run `./gradlew :app:testDebugUnitTest :app:assembleDebug`. The APK is written to `app/build/outputs/apk/debug/app-debug.apk`. To test on a connected device, run `adb install -r app/build/outputs/apk/debug/app-debug.apk`. Use the Supabase frontend publishable key for this client.

## Release preparation

The debug APK is for device testing. Without an upload keystore, `./gradlew :app:bundleRelease` produces an unsigned bundle for inspection. To prepare a Play upload, set the two public backend variables above and the following four signing variables using a secure build environment.

- `HANGOUT_KEYSTORE_PATH` is an absolute path to the publisher’s upload keystore outside the repository.
- `HANGOUT_STORE_PASSWORD`, `HANGOUT_KEY_ALIAS` and `HANGOUT_KEY_PASSWORD` belong to that keystore.

Run `./gradlew :app:testDebugUnitTest :app:lintDebug :app:bundleRelease`. Check the signed bundle under `app/build/outputs/bundle/release/`. Use the Play app-signing certificate for the web host's Android App Links association. Test an installed Play build, pasted invite links, offline/retry behavior, rotation, photo picking, calendar subscriptions and both languages on real devices before a production rollout.

In Play Console, start with an internal test. Provide a public privacy notice, a working web deletion URL, a support contact, Data safety and content declarations, store assets and reviewer access. Check user-generated content reporting and moderation requirements before public release. Keep the pilot free until purchases can be verified and managed. This source does not publish to Play, charge people or create a production signing identity.

Group schedules retain the web app's local date and time model. A group should agree on one time zone when planning across regions. Changes require a server connection. If a save fails, the form retains its draft while open so you can retry.

## Gradle launcher notices

The launcher scripts were modified to remove comments. Their executable commands are unchanged. These notices apply to the Gradle launchers distributed in this directory.

- `gradlew` — Copyright © 2015-2021 the original authors.
- `gradlew.bat` — Copyright 2015 the original author or authors.

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

     https://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software
distributed under the License is distributed on an "AS IS" BASIS,
WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
See the License for the specific language governing permissions and
limitations under the License.

SPDX-License-Identifier: Apache-2.0
