# Mayor Connect — Mumbai

A runnable **prototype** Mayor–citizen engagement platform: React/Vite admin dashboard, Expo SDK 58 citizen app and a shared Express API. Sample data are fictional and do not represent an official Mumbai government service.

> **Not production-ready.** The service integrations require your own infrastructure and credentials. Authentication, push delivery, and database scaling still have important limitations below. Do not store real citizen data or deploy as a public service without addressing them.

## Local demo

Requires Node.js 22+ (Node 24.12+ is recommended for all current dependency engine requirements), npm, and an Internet connection for package installation.

```sh
npm install
npm run dev
```

Open the Vite URL (usually `http://localhost:5173`) and select **Explore demo dashboard**. Vite proxies `/api` to port 4000. By default the API uses ignored local `server/data.json`; stop the API and delete the file to reset the demo. Demo admin login is intentionally open. OTP defaults to live WhatsApp delivery and requires the sender and Meta configuration below; without it, the API reports that delivery is not configured. For offline testing only, set `WHATSAPP_OTP_MODE=mock` with `DEMO_MODE=true` to accept `123456` without sending a message.

```sh
npm test       # automated API and mocked WhatsApp tests
npm run build  # admin bundle
```

## Citizen app

```sh
cd mobile
npm install
cp .env.example .env
# Set EXPO_PUBLIC_API_URL to the reachable API origin, without /api.
npx expo start
```

A phone cannot reach the computer through its own `localhost`: use a reachable HTTPS API origin. The API origin is bundled into the app and is not secret. Use **Explore as a demo citizen**, or configure WhatsApp OTP as described below, to try the sample workflow. The app supports complaint creation, optional location and up to five JPEG/PNG photographs, complaint tracking, profile editing, city content and partially translated English/Hindi/Marathi primary labels. Photo upload is a separate operation after complaint creation: if it fails, the complaint remains saved and the app reports the failure.

## App branding

Office users can open **Settings → App name and logo** to change the name shown in the citizen app and admin panel, and upload or remove a JPEG/PNG logo (maximum 5 MB). The app loads branding before login and refreshes it when reopened. The logo is public; do not upload sensitive images. Uploads use the configured media directory, which must be shared by all API instances and backed up with the database. Default branding is “Mayor Connect”.

The name and icon shown by the phone's launcher are configured separately in `mobile/app.json` and are part of the native build. Changing them requires rebuilding and distributing the app; the Settings controls do not alter installed launcher icons or names.

## MySQL persistence and migration

Create an empty MySQL 8 database with `utf8mb4` character set and a restricted user with `CREATE`, `SELECT`, `INSERT`, `UPDATE`, and `DELETE` permissions on that database. Copy the root `.env.example` to `.env` and set `DATABASE_URL` (URL-encode special characters in credentials). Restart `npm run dev` from the repository root. `/api/health` reports `storage: mysql` when connected.

The active schemas are `database/002_relational.sql`, `database/003_citizen_connect.sql`, and `database/004_branding.sql`: separate InnoDB tables hold citizens, wards, departments, complaint categories, complaints, activity entries, media metadata, devices, events, links, announcements the office profile, mayor gallery metadata, WhatsApp contact and app branding. Complaint ownership and related records use foreign keys. Complaint lists display the citizen's **current** name and phone from the user record rather than keeping a historical copy. The old `database/001_initial.sql` is an unused earlier proposal.

**Upgrading from the previous MySQL document adapter:** stop every old API instance first and back up both the database (including `app_state`) and the private upload directory. On first startup the new adapter creates `mc_*` tables and imports the existing `app_state` row inside a transaction. It marks the import complete only after it succeeds. The original `app_state` table is retained as a backup but becomes **stale** after migration; do not start an old server against this database again. Verify your data and backups before deleting the old table manually. If no legacy row exists, the adapter initializes demo data in demo mode, or empty data in non-demo mode. A local `server/data.json` is not imported automatically. If import fails, startup fails and the original table is left intact; fix the data or restore from backup before retrying.

The existing API handlers still reconstruct the state from rows and serialize requests under a single MySQL lock. Changed rows are written transactionally, but this is **not a scalable query-per-operation repository**: it reads all records per request and can block all requests during slow work such as OTP delivery. Multi-instance concurrency and restart were tested locally against MariaDB 5.5; MySQL 8 itself has not been tested in this environment. Production work requires targeted queries, migrations with versioning, connection and workload testing, operational backups and monitoring.

For optional database tests, point `MYSQL_TEST_URL` at a **disposable server** whose user has permission to create and drop databases. The tests create and drop temporary databases:

```sh
MYSQL_TEST_URL='mysql://test_user:password@127.0.0.1:3306/' npm test
```

## Mayor photo carousel and WhatsApp contact

In the dashboard, open **Mayor Gallery** to upload a JPEG/PNG photograph (up to 5 MB), publish/unpublish it, change its order or delete it. Only published photos appear in the citizen app; no mayor photographs are bundled by default. Files use the same private storage directory as complaint images, but published gallery image endpoints are intentionally public. No captions are displayed. Existing titles remain in storage for compatibility. Gallery metadata, the office contact and branding are persisted in MySQL when configured. The API creates the `mc_gallery`, `mc_contact_settings` and `mc_branding` tables on startup; back up your database and media before upgrading.

Under **Settings → WhatsApp office contact**, enter the office's WhatsApp-enabled number including country code, e.g. `919876543210`; an optional leading `+` is removed. The citizen app displays a button that opens a WhatsApp chat with that number. Leave it blank to hide the button. The same number is the requested sender for live OTP. Entering a number alone does **not** register it with Meta or enable automated messaging; OTP delivery also requires the Meta Business configuration below.

## Nearby places from Google Maps

In Google Cloud, enable **Places API (New)** and billing, create a server-side API key restricted to that API and to your API server's IP addresses, then set `GOOGLE_PLACES_API_KEY` in the root `.env` and restart the server. Never place this key in the mobile app. The app's **Nearby places** action asks for foreground location permission only after the citizen taps search. It sends the current coordinates to the API and Google Places to find the chosen category within 5 km. Results are displayed with attribution and open in Google Maps; results and coordinates are not saved by the application. A missing key, rejected location permission, and provider failures are reported to the user. The server needs outbound HTTPS access to `places.googleapis.com` and usage incurs Google charges.

The provider call is covered by mocked tests; it has not been tested live without a configured Google account and key. Before releasing, review and satisfy the current Google Maps Platform policies, attribution requirements, privacy policy and terms-of-use requirements, including any third-party attributions, as well as your own location consent and retention obligations. Do not cache Places results beyond what Google permits.

## WhatsApp OTP configuration

Live WhatsApp OTP is the default, including in demo mode. To send OTPs from the number entered in **Settings → WhatsApp office contact**:

1. Register and verify that **same number** with a Meta WhatsApp Business account and an approved authentication template. A personal WhatsApp number by itself cannot send Cloud API messages.
2. In the root `.env`, set `WHATSAPP_OTP_MODE=live`, `WHATSAPP_PHONE_NUMBER_ID` (Meta's numeric ID, **not** the phone number), `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, and, if needed, `WHATSAPP_TEMPLATE_LANGUAGE` and `WHATSAPP_API_VERSION`. The token must be authorized both to read the phone number's `display_phone_number` and to send messages. Keep credentials server-side and restart the API after changing them. Set the office number with country code in the admin panel.
3. On each OTP request the server asks Meta for the display phone number of the configured ID and sends only if it matches the office number. The approved template must accept a code body parameter and a URL button code parameter. Enter the citizen's destination phone with country code, e.g. `+91 98765 43210` or `919876543210`.

The API reports missing configuration, sender mismatch, or provider errors rather than pretending to send. A successful response means Meta **accepted** the message, not that delivery is guaranteed. Tests mock Meta; real delivery has not been verified without a WhatsApp Business account, credentials, approved template, network access, and an eligible recipient. Server outbound HTTPS access to `graph.facebook.com` is required.

For an offline demo only, `WHATSAPP_OTP_MODE=mock` together with `DEMO_MODE=true` accepts `123456` and sends **no message**. Mock is rejected outside demo mode; live mode never falls back to the fixed code. For non-demo operation, also set `DEMO_MODE=false`, a random `JWT_SECRET` of at least 32 characters, and `DATABASE_URL`. Codes in live mode are randomly generated, expire after five minutes, allow five attempts and are single-use. Basic per-number cooldown and IP rate limits are provided.

**Important:** OTP challenges are stored in server memory. Restarting the API invalidates them and multiple instances cannot reliably verify each other's challenges. The rate limits are not sufficient for a public deployment; use a shared expiring store and distributed phone/IP abuse controls. Non-demo mode starts with no pre-provisioned office account, and there is currently **no production staff login or provisioning workflow**, so the dashboard cannot be used as an administrator in that mode. Demo admin login is disabled. Non-demo mode is not a deployment recommendation.

## Mobile push notifications

Complaint submission and status changes trigger best-effort notifications. Register a physical device via **Profile → Enable complaint notifications**, grant permission, and sign in with the same account that owns the complaint. Sign-out attempts to unregister the device. Foreground notifications are displayed; tapping a complaint notification opens the scoped complaint details after sign-in.

**Android (FCM):** create a Firebase project, enable Cloud Messaging, configure an Android application and supply its `google-services.json` using Expo's `android.googleServicesFile` in `mobile/app.json`. Build and install a physical Android development or production build; remote push is not supported in Expo Go. Configure Google application-default credentials for the API, for example `GOOGLE_APPLICATION_CREDENTIALS` pointing to a Firebase service-account file stored securely outside the repository. Android registers a native FCM token.

**iOS (Expo Push Service → APNs):** use an Apple Developer account and a physical iPhone. Link the mobile app to an EAS project (`eas init`), set your own unique `ios.bundleIdentifier`, enable Push Notifications for that identifier, and configure Apple signing and an APNs authentication key in EAS credentials. Set `EXPO_PUBLIC_EAS_PROJECT_ID` in `mobile/.env` to that EAS project UUID (or supply `extra.eas.projectId` in Expo config), then make and install an EAS development or production build. The `expo-notifications` config plugin supplies the push entitlement during native build. Once permission is granted the app registers an **Expo** token, not a raw APNs token; the API sends it to Expo's HTTPS push service, which forwards to APNs. The API needs outbound access to `exp.host`. If Expo push security is enabled, set `EXPO_ACCESS_TOKEN` on the API, never in the app. Do not commit Apple signing keys or service-account secrets.

Push sending is best effort, after the database transaction commits. There is no durable queue, retry, Expo receipt processing, invalid-token pruning, automatic token refresh, in-app inbox, or delivery guarantee. Re-enable notifications if the device token changes. Announcement/event pushes and WhatsApp status notifications are not implemented. Expo relay requests are covered by a mocked test, but real delivery has **not** been tested without an Apple account, APNs credentials, EAS project and physical device. FCM delivery also requires real Firebase credentials and a device.

## Private image storage

Complaint owners can upload submission images; authorized staff can upload resolution images from the complaint details. Each type allows up to five JPEG/PNG images, 5 MB each and 20 megapixels. The API decodes and re-encodes files, strips metadata, assigns random names and serves them only through authenticated, complaint-scoped endpoints. Set `UPLOAD_DIR` to a private writable persistent directory; the default is `server/uploads`. Keep this directory outside public/static hosting and back it up together with the database. Multi-instance deployments need shared storage; object storage, scanning, retention and cleanup of orphaned files are not implemented. For Android images, clients select files from the library; camera capture is not yet included.

## Other limitations

The role checks and user-scoped complaint access are prototype implementations, not a security audit. The admin has complaint search/status filtering, CSV export, activity history, and simple content create/delete, but not full staff/department management, comprehensive reports or all requested CRUD/filter/calendar views. There is no production deployment, monitoring, revocation, accessibility audit, or complete localization. See [API reference](docs/API.md) for the current routes.
