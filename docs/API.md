# Prototype API

Base path: `/api`. JSON request/response bodies. Authenticated endpoints require `Authorization: Bearer <token>`. Demo endpoints are disabled when `DEMO_MODE=false`. The server does **not** provide production authentication.

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | public | Service status |
| POST | `/auth/demo` | demo | `{ "role": "admin" }` or `{ "role": "citizen" }`; returns token and user |
| POST | `/auth/otp` | public | `{ "phone": "919876543210" }`; live WhatsApp delivery by default, or explicit demo mock mode |
| POST | `/auth/verify` | public | `{ "phone": "919876543210", "code": "<received code>" }`; returns token and citizen |
| GET | `/auth/otp-status` | office | OTP mode and whether sender/provider settings are present (not a provider health check) |
| GET/PATCH | `/me` | signed in | Read/update own profile (`name`, `email`, `ward`, `address`) |
| GET | `/meta` | public | Categories, statuses and departments |
| GET | `/dashboard` | staff | Scoped totals, category and ward counts |
| GET/POST | `/complaints` | signed in / citizen | Scoped list or create complaint |
| GET/PATCH | `/complaints/:id` | owner or scoped staff / staff | Read or update status, department and remarks |
| GET | `/citizens` | office | List citizens |
| GET/POST | `/events` | public / office | Public published events, or all for office; create |
| DELETE | `/events/:id` | office | Delete event |
| GET/POST | `/announcements` | public / office | Published announcements, or all for office; create |
| DELETE | `/announcements/:id` | office | Delete announcement |
| GET/POST | `/links` | public / office | Enabled links, or all for office; create |
| DELETE | `/links/:id` | office | Delete link |
| GET/PATCH | `/profile` | public / office | Read/update office profile |

Complaint creation requires `title`, `category` (from `/meta`), `description`, `ward` and `location`; `latitude` and `longitude` are optional. The server generates an ID and an initial activity entry. Update accepts `status`, `department`, `remarks` (citizen-visible) and `internalRemarks` (staff-only). Each update appends an activity entry. `GET /complaints` supports `q`, `status`, `ward`, `category`, and `department` query parameters. API errors return `{ "error": "..." }` with an appropriate HTTP status.

Events require `title` and accept `date`, `time`, `venue`, `description`, `public`, and `published`; only events with both flags true are available without office authorization. Links require `title` and an `https://` or `tel:` URL. Production validation and full CRUD are not yet implemented.

## Provider and media endpoints

- `POST /devices` with `{ "token": "<token>", "provider": "fcm" }` registers an Android FCM token; use `"provider": "expo"` for an iOS Expo push token. Omitting the provider defaults to `fcm` for older clients. `DELETE /devices` with `{ "token": "<token>" }` removes it. The client offers opt-in registration on physical Android and iOS development/production builds. Tokens must not be logged or returned in user profiles.
- `POST /complaints/:id/images?kind=submission` attaches up to five `images` multipart files to the owning citizen's complaint; `?kind=resolution` is for authorized staff. JPEG/PNG only, max 5 MB per file and 20 megapixels, five per type. Files are decoded and re-encoded and stored privately on disk. Responses include image IDs.
- `GET /complaints/:id/images/:imageId` requires a bearer token for the complaint owner or authorized staff. Image metadata is included in complaint details; files are not publicly served.

By default, including in demo mode, `/auth/otp` verifies the Settings office number against the configured Meta phone-number ID before sending an authentication template; `/auth/verify` checks the generated, expiring, single-use code. An explicit `WHATSAPP_OTP_MODE=mock` with `DEMO_MODE=true` accepts `123456` and sends no message. Mock mode cannot run outside demo mode. Numbers must include country code; a leading plus, spaces, parentheses and hyphens are normalized before sending. Provider failure returns 502; no code is exposed to the client. Demo mode remains deliberately insecure. The OTP challenge store is process-local; see README before considering deployment.

## Branding

- `GET /branding` is public and returns `{ "name": "Mayor Connect", "logoId": null }` by default. With an uploaded logo, `logoId` is a random identifier. `GET /branding/logo/:id` publicly serves the current PNG/JPEG, and returns 404 for an old or absent logo. Both responses are `no-store`; do not upload a confidential image.
- `PATCH /branding` is office-only and accepts `{ "name": "..." }` (1–50 characters). `POST /branding/logo` is office-only and accepts exactly one multipart image in `images` (JPEG/PNG, maximum 5 MB); it is decoded and re-encoded before storage. `DELETE /branding/logo` restores the default logo. Successful changes are persisted in JSON or MySQL and the previous file is removed after the change succeeds. Local media storage must be shared between API instances.
- These controls change the displayed in-app branding, not the installed launcher name or icon. Those are build-time settings in `mobile/app.json` and require a native rebuild.

## Gallery, contact and nearby places

- `GET /gallery` lists published carousel entries. Office bearer tokens also see drafts. `GET /gallery/:id/image` returns a published JPEG/PNG publicly; draft images require office authentication. Public responses should not be treated as private complaint media.
- `POST /gallery` (office only) accepts multipart `images` (exactly one JPEG/PNG, max 5 MB), optional `title` (retained for compatibility but not displayed), and `published` (`true` or `false`). `PATCH /gallery/:id` (office only) accepts `title`, `published` (boolean), and/or `move` (`up`/`down`). `DELETE /gallery/:id` removes the entry and its file after a successful response.
- `GET /contact` returns `{ "whatsappNumber": "..." }` or an empty string. `PATCH /contact` is office-only and accepts the country-code-prefixed number, with an optional leading `+`, or an empty string to disable the chat link. It selects the intended sender for live OTP, but does not itself register the number or configure the Meta credentials and template.
- `POST /nearby-places` is citizen-only, rate limited and accepts `{ "latitude": 19.1, "longitude": 72.8, "type": "hospital" }`. Supported types: `hospital`, `pharmacy`, `police`, `fire_station`, `park`, `school`, `tourist_attraction`, `local_government_office`. The server sends the coordinates to Google Places API (New), using `GOOGLE_PLACES_API_KEY`, with a 5 km radius. The response returns places and attributions and is marked `no-store`. A missing key returns 503; provider failure returns 502. No location is saved by the API.
