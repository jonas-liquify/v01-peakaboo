# Friends Map — Architektur- & Umsetzungsplan

> Social-Proximity-App: Freunde adden, Push-Benachrichtigung bei Annäherung im einstellbaren Umkreis, mit Privacy-Modi (Stealth / Travel / Party).
> Stack: **Expo (React Native)** für iOS + Android, **Supabase** (Postgres + PostGIS, Auth, Realtime, Edge Functions) als Backend.

---

## 1. Kernkonzept der Proximity-Logik

Das ist das Herz der App. Wichtigste Designentscheidung: **Radius ist eine Einstellung des Beobachters, Sichtbarkeit (Stealth) eine Einstellung des Ziels.**

Für ein geordnetes Paar *(Beobachter A, Ziel B)* wird A über die Nähe von B benachrichtigt, wenn **alle** gelten:

1. A und B sind befreundet (`accepted`).
2. `distance(A, B) <= A.effective_radius` — der Radius richtet sich nach **A's Modus**.
3. B ist **sichtbar** (B nicht im Stealth-Modus).
4. Übergang von "fern" → "nah" (Hysterese/Debounce, siehe unten) — nicht bei jedem Standort-Ping.

### Was die Modi dadurch bedeuten

| Modus    | Wirkung                                                                                  |
|----------|------------------------------------------------------------------------------------------|
| **Normal** | Standard-Radius (z.B. 2 km). Sichtbar.                                                  |
| **Party**  | Kleiner Radius (z.B. 250 m). Sichtbar. → "Wer ist gerade hier in der Bar / auf dem Festival?" |
| **Travel** | Großer Radius (z.B. 50 km). Sichtbar. → "Welcher Freund ist gerade in derselben Stadt?" |
| **Stealth**| Ich werde **unsichtbar** → andere bekommen *keine* Benachrichtigung über mich, **ich** bekomme aber weiterhin alle. |

Stealth wirkt asymmetrisch genau wie gewünscht: `B.visible = false` ⟹ A wird nicht über B benachrichtigt, **aber** B beobachtet weiterhin und wird über sichtbare Freunde benachrichtigt.

Effektiver Radius = `custom_radius_m` falls gesetzt, sonst der Default des aktiven Modus.

---

## 2. Datenmodell (Supabase / Postgres + PostGIS)

```
profiles            id (=auth.uid), username (unique), display_name, avatar_url, created_at
friendships         id, requester_id, addressee_id, status (pending|accepted|blocked), created_at
                    -- eine Zeile pro Anfrage; akzeptiert = bidirektional gültig
user_presence       user_id (pk), mode (normal|party|travel|stealth), custom_radius_m (nullable),
                    sharing_enabled (bool), updated_at
locations           user_id (pk), geog geography(Point,4326), accuracy_m, updated_at
                    -- nur der LETZTE Standort; kein Verlauf (Privacy)
push_tokens         id, user_id, expo_token, platform, updated_at
proximity_state     observer_id, target_id, is_near (bool), last_notified_at, last_distance_m
                    -- PK (observer_id, target_id); für Hysterese & Anti-Spam
proximity_events    id, observer_id, target_id, distance_m, created_at  -- Log/History
```

**Radien-Defaults** (in einer Config-Tabelle oder als Konstanten): Party 250 m · Normal 2 km · Travel 50 km.

**Row-Level-Security (RLS) — zentral für Datenschutz:**
- `locations`: Nutzer dürfen **nur die eigene** Zeile schreiben. **Niemand** liest fremde Rohstandorte direkt — die Distanzberechnung passiert ausschließlich serverseitig (Edge Function / SQL mit `security definer`).
- `friendships`: nur die beiden beteiligten Nutzer.
- `proximity_events`: nur der jeweilige `observer_id`.
- `profiles`: öffentlich lesbar nur Felder, die zum Finden/Adden nötig sind (username, display_name, avatar).

PostGIS-Extension aktivieren (`create extension postgis`). Räumlicher Index: `gist(geog)`.

---

## 3. Proximity-Engine (serverseitig)

**Ablauf bei jedem Standort-Update:**

1. App ruft Edge Function `report-location` (oder RPC) mit `{lat, lng, accuracy}`.
2. Function upsertet `locations` für den Nutzer (= B, "hat sich bewegt").
3. SQL-Funktion `check_proximity(user_id)` berechnet in **beide Richtungen** per `ST_DWithin`:
   - **B beobachtet:** für jeden befreundeten, **sichtbaren** A: ist `distance <= B.radius`?
   - **A beobachtet B:** für jeden befreundeten A (bei dem **B sichtbar** ist): ist `distance <= A.radius`?
4. Für jedes Paar mit Übergang "fern→nah": `proximity_state` updaten + Push an den Beobachter über `push_tokens` (Expo Push API).

**Hysterese gegen Spam:** Eintritt bei `radius`, Austritt erst bei `radius * 1.2`. Zusätzlich Cooldown (`last_notified_at`, z.B. min. 30–60 Min zwischen Benachrichtigungen für dasselbe Paar). So gibt es kein Geflacker an der Radius-Grenze.

Performance ist unkritisch: pro Update nur Distanz zu den eigenen Freunden (typisch < ein paar hundert), mit GiST-Index trivial.

---

## 4. Mobile App (Expo / React Native)

**Zentrale Libraries:**
- `expo-location` — Vordergrund + **Background Location** (`startLocationUpdatesAsync` + TaskManager).
- `expo-task-manager` — Background-Task für Standort.
- `expo-notifications` — Push (Expo Push Service über FCM/APNs).
- `@supabase/supabase-js` — Auth, DB, Realtime.
- `react-native-maps` — Kartenansicht.
- Navigation: `expo-router`.

**Standort-Strategie (Akku!):**
- Vordergrund: häufiger (z.B. alle 30–60 s oder bei Bewegung).
- Hintergrund: `distanceInterval` (z.B. ab 100–250 m Bewegung) + `deferredUpdatesInterval`, statt Dauer-Tracking. Im Party-Modus dichter, im Travel-Modus gröber.
- Wenn `sharing_enabled = false`: gar kein Tracking.

**Screens (MVP):**
1. **Onboarding/Auth** — Login (Supabase Auth: E-Mail/Magic-Link oder Telefon), Permissions-Erklärung.
2. **Karte** — eigene Position + sichtbare Freunde in der Nähe, aktiver Modus als Umschalter.
3. **Freunde** — Liste, Anfragen, Adden via Username/QR-Code.
4. **Modus-Auswahl** — Normal / Party / Travel / Stealth (+ optional eigener Radius).
5. **Proximity-Alert** — wenn Push ankommt: "X ist in deiner Nähe" → Kontakt-Optionen (In-App-Nachricht / anstupsen / extern).
6. **Profil & Privacy** — Sharing an/aus, Account/Daten löschen.

---

## 5. Push-Pipeline

- Beim Login/Permission: Expo-Push-Token holen, in `push_tokens` speichern.
- Edge Function sendet an `https://exp.host/--/api/v2/push/send`.
- Später ggf. direkt FCM (Android) / APNs (iOS) für mehr Kontrolle.

---

## 6. Datenschutz, Recht & Store-Anforderungen

Das ist bei einer Standort-App **kein Nebenschauplatz** — bitte früh einplanen:

- **DSGVO:** Explizites Consent für Standortverarbeitung, Privacy Policy, Datenexport & vollständige Löschung. Datensparsamkeit: nur letzter Standort, kein Bewegungsprofil-Verlauf.
- **Apple App Store:** "Always"-Location-Permission muss klar begründet sein (Apple prüft streng). In-App-Erklärung *vor* dem System-Dialog. Privacy Nutrition Labels.
- **Google Play:** Background-Location-Deklaration + Demo-Video im Review-Prozess nötig; `FOREGROUND_SERVICE` + `ACCESS_BACKGROUND_LOCATION`.
- **Sicherheit:** Stealth muss serverseitig erzwungen werden (nie nur im Client ausblenden), sonst leakt der Standort. Rohstandorte nie an andere Clients ausliefern.

---

## 7. Roadmap (phasenweise)

- **Phase 0 — Setup:** Expo-Projekt, Supabase-Projekt, Schema + RLS, Auth-Grundgerüst.
- **Phase 1 — Social-Layer:** Profile, Freundschaftsanfragen, Freundesliste, Adden via Username/QR.
- **Phase 2 — Location:** Vordergrund- & Background-Tracking, `report-location`, Kartenansicht.
- **Phase 3 — Proximity-Engine:** `check_proximity` + Hysterese + Push-Versand. ⟵ Kernfeature.
- **Phase 4 — Modi:** Normal/Party/Travel/Stealth, Radius-Logik, UI-Umschalter.
- **Phase 5 — Kontakt-Flow:** Reaktion auf Alert (Nachricht/anstupsen).
- **Phase 6 — Privacy & Store:** Consent, Policy, Löschung, Permission-Flows, Store-Assets, Review-Vorbereitung.

---

## 8. Getroffene Entscheidungen

- **Login:** E-Mail Magic-Link (Supabase Auth, out-of-the-box, kostenlos, kein externer Provider nötig).
- **Freunde adden:** Username-Suche + QR-Code. Kein Adressbuch-Zugriff im MVP (datenschutzfreundlich).
- **Kontakt-Flow:** "Anstupsen" — ein Tap nach einem Alert sendet eine Push zurück ("X will dich treffen!"). Voll­wertiger Chat erst später.

## 9. Noch offen (unkritisch, später entscheidbar)

- Karten-Anbieter: Apple/Google Maps (via `react-native-maps`) vs. Mapbox.
- Exakte Default-Radien & ob Nutzer sie frei einstellen dürfen.
- Wahl des SMS-Providers.
