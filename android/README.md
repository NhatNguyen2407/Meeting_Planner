# Hangout Planner for Android

A Jetpack Compose client for the existing Hangout Planner service. Android 8.0 or later is required. The app uses the same profiles, group IDs, schedules, and events as the web app. Paste a web invite from **Join with a link**, or use an Android invite intent. Use the private profile recovery code to open the same profile on another device.

## Try the agenda in 0.3.0

In **Events**, open a day’s **Add next stop** action to start after the latest planned finish. **Places from this group** lets you reuse a venue and map link. Each event has its own share button. Event links grant access to the entire group. Recipients can see the event before joining and must join to RSVP.

If Android opens a web invite in the browser, copy the link and paste it into **Join with a link** in the app. This also works when the website still runs an older version that opens the group without highlighting the event.

## Build and test

Use JDK 21 and Android SDK Platform 36 with Build Tools 36.0.0. Set these build-time environment variables with the existing project URL and frontend publishable key.

- `HANGOUT_SUPABASE_URL`
- `HANGOUT_SUPABASE_PUBLISHABLE_KEY`

Run `./gradlew :app:testDebugUnitTest :app:assembleDebug`. The APK is written to `app/build/outputs/apk/debug/app-debug.apk`. To test on a connected device, run `adb install -r app/build/outputs/apk/debug/app-debug.apk`. Use the Supabase frontend publishable key for this client.

## Release preparation

The debug APK is for device testing. For Play distribution, choose a release signing key, build a signed Android App Bundle, and add the Play signing certificate to the web host's Android App Links association. Verify installed links and web fallback. Add profile deletion in the app and a web deletion request path before Play submission, then complete data-safety and reviewer materials.

Group schedules retain the web app's local date and time model. A group should agree on one time zone when planning across regions. Changes require a server connection. If a save fails, the form retains its draft while open so you can retry.
