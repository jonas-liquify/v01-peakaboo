# Friends Map — Setup

Expo (React Native) app + Supabase backend. See [PLAN.md](PLAN.md) for the architecture.

## Prerequisites

- Node 20+ (you have v24)
- A Supabase project (see below)
- For running on a device: the **Expo Go** app, or a custom dev build (needed once we add
  background location / maps in later phases).

## 1. Supabase project

1. Create a project (free tier is fine).
2. Apply the schema: run the SQL in [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql)
   in the Supabase SQL editor (or via the Supabase CLI / MCP).
3. **Auth → URL Configuration**: add the app's redirect URL to the allow-list so magic links
   work on device:
   - `friendsmap://` (production / dev build)
   - During Expo Go development the redirect is an `exp://…` URL printed by `npx expo start`;
     add that too while testing, or test the auth flow in a dev build.
4. Copy the project credentials into `.env` (see next section).

## 2. Environment variables

```bash
cp .env.example .env
```

Fill in from **Supabase → Project Settings → API**:

```
EXPO_PUBLIC_SUPABASE_URL=https://<your-ref>.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=<anon / publishable key>
```

`.env` is git-ignored; `.env.example` is the tracked template.

## 3. Run

```bash
npm install
npx expo start
```

Then press `i` (iOS simulator), `a` (Android emulator), or scan the QR code with Expo Go.

## Project structure

```
src/
  app/
    _layout.tsx          # root: theme + auth provider + auth-gated Stack
    (auth)/sign-in.tsx   # magic-link sign-in
    (tabs)/
      index.tsx          # Map (placeholder — Phase 2)
      friends.tsx        # Friends (placeholder — Phase 1)
      profile.tsx        # Profile + mode selector + sign out
  lib/
    supabase.ts          # Supabase client (AsyncStorage session)
    auth.tsx             # AuthProvider, useAuth, magic-link deep-link handling
  constants/theme.ts     # colors / spacing
supabase/
  migrations/0001_init.sql
```

## Roadmap

Phase tracking lives in [PLAN.md](PLAN.md). Current status: **Phase 0 complete**
(scaffold, auth, schema). Next: Phase 1 (friends) and Phase 2 (location + map).
