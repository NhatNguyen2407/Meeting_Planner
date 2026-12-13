# Hangout Planner

Hangout Planner helps groups share availability, find a time that works, and plan hangouts with RSVPs. The web and Android apps support Vietnamese and English.

## Plan a day together

Open **Events** to see each day’s agenda in time order. **Add next stop** suggests the latest finish time that day. For an event with no end time, the suggestion assumes one hour. You can edit the time before saving. Suggestions stop at midnight. **Places from this group** fills in a venue and its map link from up to five distinct places, starting with recent visits and then upcoming plans.

Use the share icon on a stop to send a link like `/g/<group-id>?event=<event-id>`. The message includes the title, date, time and location. Notes stay out of the message. **Anyone with the link can see the group, including notes, and join it to RSVP.** Share only with people you want in the group. In local mode the link works only in the same browser profile.

## Try the group tools

Join the group, tap **Group** and open **Group tools**. The three main tabs are unchanged. These are the same features on the website and Android.

| Goal | How it works |
| --- | --- |
| Find a spontaneous hangout | Use **Free right now** for 30, 60, 120 or 180 minutes. Only group members see this temporary signal. Stop sharing at any time. It leaves your saved calendar unchanged. |
| Decide what to do | **Group Match** offers private like/pass picks, undo and an explicit save. After at least two people respond, voters see the options every respondent liked. A **Poll** shows totals, supports changing a vote and surfaces tied winners. The creator controls closing and reopening. |
| Collect ideas | Save places with a cost level and optional map link. **Surprise me** uses the budget cap, unvisited places, shared matches and the group's available times. **Bucket list** tracks completed group goals. |
| Find a time | Suggestions check whole 15-minute start intervals over the next 30 days. Busy time takes priority, missing availability contributes nothing and booked times are skipped. A **Rain check** appears on a future event when two people decline, or one in a group of one or two. Pick a new time and review before saving. Existing RSVPs stay in place. |
| Plan ahead | Generate a trip of 2–7 days with 1–3 stops per day, or 2–12 weekly, fortnightly or monthly hangouts. Review, adjust or skip stops before adding them together. Generated dates remain individually editable in Events. Monthly dates return to their original day after a shorter month. |
| Share costs | Record what you paid and who should share it. Bills split in whole đồng or US cents, with leftover units assigned in stable member ID order. Repayment suggestions are per currency and move no money. |
| Look back | Attach a caption and optional photo to a past event. Members can view the resized image on demand. **Hangout Wrapped** summarizes past plans, known durations, places, goals and milestones. It does not verify attendance. Names require individual consent. Decide what to include before downloading or sharing. |

Group members can choose an accent in **Privacy & appearance**. This is separate from each device’s Light, Dark or System setting. Some controls require a network connection on Android. No payment service, analytics service, third-party recommendation API or new app dependency is required.

### Privacy and calendar subscriptions

- An invite lets people read the group and join. Restricting availability to members hides it from guests until they join. Expenses, private picks and memory photos stay out of guest reads. People may still infer choices from shared matches in a small group. In local mode, people with access to the browser's storage can inspect its contents.
- Only share photos with permission. The clients re-encode supported images as small JPEGs without the original location metadata. Photos are capped at 150,000 bytes each and fetched separately. A group can have 500 tool entries in total. Browser quota may be lower.
- With Supabase, create a private URL in **Privacy & appearance → Calendar sync**, then subscribe to it by URL in your calendar app. This is a read-only iCalendar feed of **Going** events for that member and group. It includes titles, times and locations. It omits notes and other people's schedules. Times are local to the calendar. With no end time it assumes one hour. The calendar provider controls updates.
- Treat the URL like a password. Anyone with the URL can view that feed. It uses an independent token, never the recovery code. Replace it to invalidate a lost link or revoke it to stop access. Archiving pauses the feed. Calendar apps may keep earlier copies.
- Open `/?privacy` for the data notice. Open `/?delete` for profile deletion and recovery. **Forget on this device** removes this device’s access only. To delete, recover the profile if needed and type the exact `@username`. Deleting removes memberships, availability, RSVPs, private votes, photos and tool entries created by that profile. Shared groups and events remain. Other members’ bills may show a former member without a name. A lost recovery code cannot be reissued anonymously.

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

**Existing installations with global profiles and archived groups** should run only the second transaction, starting with `begin;` immediately before `create table hangout_private.planner_members` through its closing `commit;` in [schema.sql](supabase/schema.sql), once. Check that `select to_regprocedure('public.group_tools(text,jsonb)');` returns null before applying it. A non-null result means the tools are already installed. Keep `hangout_private` outside the Data API's exposed schemas. The new group features use member-scoped RPCs through the same storage adapter. The SQL keeps existing groups, profiles and events.

**New installations** use the full file instead.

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

### Pilot access and future subscriptions

The pilot is open by default. All features are free and no payments are collected. The database calculates access and enforces write limits. Only a database administrator can manage the private policy and expiring passes. No frontend flag grants a pass.

| Access | Available when the pilot is off |
| --- | --- |
| Free | Scheduling, events, instant availability, polls, matching, places, goals, a basic recap, two accents and up to 10 memories |
| Trip | Free features plus itinerary creation and shared expenses for one group |
| Plus | All features for groups the sponsor belongs to, including recurring plans, all accents, advanced recap options, calendar subscription and up to 100 memories |

An expired pass does not erase saved plans or bills. Keep `hangout_private.planner_policy.pilot` enabled until there is a purchase verification and refund process. A future trusted service must verify purchases before adding or expiring rows in `hangout_private.planner_passes`. Never put a service role key, billing secret or signing key in either app.

### Test a deployment

Use two separate browser profiles and a disposable group. Create distinct usernames, join both, save overlapping availability and check the group count. Have each user choose a different set of favorites with one common pick. Confirm a guest cannot open member tools. Try a recurring plan with a collision, an uneven bill and a past-event photo. Confirm a calendar URL only shows Going events, and that its old URL stops working after rotation. Check archive and restore. Test permanent deletion only on a disposable profile.

## Deploy to a free static host

1. On Cloudflare Pages, connect your repository and select the directory containing `package.json` as the project root.
2. Set the build command to `npm run build`, the output directory to `dist`, and the Node.js version to 22.12 or later. Add the two `VITE_SUPABASE_…` variables to the hosting project's build environment.
3. Deploy and open a group invite URL directly to check that `/g/<id>` resolves. Cloudflare Pages serves `index.html` for client-side routes when the build has no top-level `404.html`. If deploying elsewhere, configure the equivalent rewrite to `index.html`. [Cloudflare Pages routing](https://developers.cloudflare.com/pages/configuration/serving-pages/#single-page-application-spa-rendering)
