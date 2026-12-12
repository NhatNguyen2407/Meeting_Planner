# Hangout Planner

Hangout Planner helps groups share availability, find a time that works, and plan hangouts with RSVPs. The web and Android apps support Vietnamese and English.

## Plan a day together

Open **Events** to see each day’s agenda in time order. **Add next stop** suggests the latest finish time that day. For an event with no end time, the suggestion assumes one hour. You can edit the time before saving. Suggestions stop at midnight. **Places from this group** fills in a venue and its map link from up to five distinct places, starting with recent visits and then upcoming plans.

Use the share icon on a stop to send a link like `/g/<group-id>?event=<event-id>`. The message includes the title, date, time and location. Notes stay out of the message. **Anyone with the link can see the group, including notes, and join it to RSVP.** Share only with people you want in the group. In local mode the link works only in the same browser profile.

## Run locally

Use Node.js 22.12 or later. Run these commands from the repository root.

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. If either Supabase environment variable is unset, the app uses browser localStorage and shows “Local mode: data does not sync across devices.” Groups made in this mode are saved in that browser profile. Create a new group after setting up Supabase to share it across devices.

```sh
npm run build
npx vitest run
```

## Android

The Kotlin and Jetpack Compose project lives in [android/](android/README.md). It connects to the same Supabase backend as the web app.

Open `/android-preview.html` to explore the Android design or `/android-preview.html#events` to try the agenda. This English-language demo uses sample data and simulates sharing. Vite includes it in the web build.

## Connect Supabase

1. Create a Supabase project and open its **SQL Editor**. Run the full contents of [supabase/schema.sql](supabase/schema.sql) once in the new project. Keep the project's Data API enabled. [Supabase dashboard](https://supabase.com/dashboard/)
2. Copy the project's URL and public publishable key or legacy `anon` key. Assign them to the variables listed in [.env.example](.env.example). These variables are embedded in the frontend at build time, so use the key intended for browser clients. [Supabase API keys](https://supabase.com/docs/guides/api/api-keys)
3. Export the two values in your shell before running or building locally, then restart Vite if it is already running.

   ```sh
   export VITE_SUPABASE_URL='https://YOUR_PROJECT_REF.supabase.co'
   export VITE_SUPABASE_ANON_KEY='YOUR_PUBLIC_KEY'
   npm run dev
   ```

4. Create a new group, copy its invite link, and open it in a different browser profile. Changes saved in one profile are reflected when the other profile loads the group.

Choose one unique `@username` for your profile and a display name when joining each group. The app remembers the profile and language in the browser. Keep your private profile code so you can use the same username on a different device. In local mode, profiles and groups are limited to the current browser.

The random group ID in the invite link grants access to view and join that group. Supabase row-level security scopes group reads and changes to this link and verifies profiles for member changes. **My groups** shows groups you created or joined. Group members and creators can archive or restore a group. Archived groups keep their availability, events, and RSVPs for reference and become editable again when restored.

Availability and event times are stored as entered. If your group spans time zones, agree on one time zone before choosing dates and times.

## Deploy to a free static host

1. On Cloudflare Pages, connect your repository and select the directory containing `package.json` as the project root.
2. Set the build command to `npm run build`, the output directory to `dist`, and the Node.js version to 22.12 or later. Add the two `VITE_SUPABASE_…` variables to the hosting project's build environment.
3. Deploy and open a group invite URL directly to check that `/g/<id>` resolves. Cloudflare Pages serves `index.html` for client-side routes when the build has no top-level `404.html`. If deploying elsewhere, configure the equivalent rewrite to `index.html`. [Cloudflare Pages routing](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering)
