# Sikka Inventory Management System

Mobile-first ERP inventory management built with Next.js App Router, Tailwind CSS, MongoDB Atlas, Mongoose, Zod, SWR and HTTP-only JWT sessions.

## Requirements

- Node.js 20.9 or later
- MongoDB Atlas database (replica set / shared cluster, required for MongoDB transactions)
- A Vercel account for deployment

## Local setup

1. Use the root `.env.local` template and replace `<db_password>` with the Atlas database user's password. URL-encode special characters in the password.
2. Keep `MONGODB_DB=Sikka_inventory`, set `JWT_SECRET` to a random secret of at least 32 characters, and fill `ADMIN_PASSWORD` with a password of at least 12 characters. The Atlas URI must not include a database path because Mongoose selects the database with `MONGODB_DB`.
3. Install packages, create the MongoDB collections and indexes, then seed the first administrator:

   ```sh
   npm install
   npm run db:init
   npm run seed:admin
   npm run dev
   ```

4. Open `http://localhost:3000/api/health/db` and confirm `success: true` and the database and collection names, then open `http://localhost:3000/login`.

The seed command is safe to repeat: it skips an existing admin unless you explicitly pass `npm run seed:admin -- --reset` to replace that admin's password. It also seeds the default quantity types and the Good, Damage and Rejection categories. Do not commit `.env.local`.

Signed-in sessions use an HTTP-only persistent cookie with a one-year lifetime. Closing the browser or device does not sign a user out; users sign out with the Sign out button. Keep the same `JWT_SECRET` across deployments so existing sessions remain valid. An administrator password reset, account deletion/deactivation, or role change invalidates that user's existing session.

### Login troubleshooting

If sign-in reports a server error, confirm `.env.local` contains `MONGODB_URI`, `MONGODB_DB`, and a `JWT_SECRET` of at least 32 characters. Next.js loads the root `.env.local` at startup; restart `npm run dev` after changing it. The shared database helper also loads the root environment for standalone scripts. URL-encode special characters in the MongoDB password, do not put a colon or port in the hostname of a `mongodb+srv://` URI, and allow the server's IP in Atlas Network Access. Login failures are logged on the server with URI credentials redacted; the browser receives only a generic server error for infrastructure failures.

## MongoDB Atlas

1. Create a MongoDB project and cluster. Use a replica-set-enabled Atlas cluster because outward stock checks use transactions.
2. Create a database user with a strong password. URL-encode special characters in the password used in the connection URI.
3. Configure Network Access for the intended deployment. For production, prefer Vercel Static Egress or another restricted egress setup over a permanent `0.0.0.0/0` rule.
4. Copy the Atlas driver URI, replace the username and password placeholders, omit the database path, and set it as `MONGODB_URI`. URL-encode special characters in the password and do not put a colon or port in the `mongodb+srv://` hostname. Set `MONGODB_DB=Sikka_inventory` separately.
5. To repair legacy Stack Card edit-history entries, first run `node scripts/fix-edit-history.js` for a dry run, then run `node scripts/fix-edit-history.js --apply`. The script reads `MONGODB_URI` and `MONGODB_DB` from the process environment or the root `.env.local`; for production, provide the production values in the environment (or temporarily use a protected production-only env file) and run the same dry run before `--apply`. The script only fills missing audit fields and never removes history rows.
6. Run `npm run db:init` to create every model collection and synchronize its indexes. The command can be repeated safely.

Collections: users, plants, materials, binranges, qtytypes, categories, transactions and stock_locks. Stock levels are derived from transactions; `stock_locks` only serializes concurrent writes for the same plant/BIN/material/category and never stores a stock quantity.

### Uppercase legacy text

Text typed into application fields is uppercased as it is entered (including pasted text); search, username/login ID, email, password, URL, fixed dropdown choices and User Management names are excluded. API validation and MongoDB model setters also uppercase persisted user-entered text, except User Management names and user-name audit fields, which retain the entered case. Before migrating existing records, review a dry run:

```sh
npm run text:migrate-uppercase -- --dry-run
npm run text:migrate-uppercase -- --apply
```

`--apply` first copies each affected collection to a timestamped `*_uppercase_backup_*` collection, then updates records. The migration stops without writing if uppercase conversion would violate a unique index; resolve the listed collisions and run the dry run again. Review any reported duplicate transaction groups before proceeding. Keep the backup collections until the migration is verified. The same web UI handler runs in the browser, installed PWA and Capacitor Android WebView.

## Vercel deployment

1. Push the project to a Git provider and import it in Vercel.
2. Set the project root to the repository root. Vercel detects the Next.js framework and uses `npm run build`.
3. Add `MONGODB_URI`, `MONGODB_DB`, and `JWT_SECRET` to Vercel Project Settings → Environment Variables for Production (and Preview only if needed). Replace the URI's `<db_username>` and `<db_password>` placeholders with the Atlas database user's credentials, URL-encode special characters in the password, and do not include a database path. For the first admin seed, also set `ADMIN_FULLNAME`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.
4. Deploy. The application stores no uploaded files on disk; plant logos are resized to JPEG and stored as base64 in MongoDB.
5. To seed the first admin against production, run the seed script from a trusted local environment with the production values exported as environment variables; these take precedence over `.env.local`. The script skips an existing admin unless `--reset` is passed.

   ```sh
   npm run seed:admin
   ```

6. Sign in, create plant records, BIN ranges, materials and supervisor accounts, then assign each user's pages and plants.

6. Redeploy after setting or changing Vercel environment variables. Keep the JWT secret and admin password private; remove the one-time `ADMIN_*` values from Vercel once seeding is complete if they are no longer needed.

## Progressive Web App

The site is installable on Android Chrome/Edge, Windows Chrome/Edge, and iOS/iPadOS Safari over HTTPS. The web manifest is `public/manifest.json`; its icon, Windows tile, favicon, Apple touch icon, and common iOS startup-image assets are generated from `public/logo.jpg`:

```powershell
npm run pwa:assets
```

Chrome/Edge show an **Install Sikka Inventory** prompt when the browser supports installation; the event is captured before client hydration, and Android Chrome also shows menu instructions if the browser does not offer a prompt. On iPhone/iPad Safari, use **Share → Add to Home Screen**. Installed PWAs suppress install prompts.

The service worker serves navigations from the network and uses stale-while-revalidate only for static assets. It never caches authenticated API data. When the browser is offline, navigation shows the Retry page and the app displays an Offline banner. The app-version endpoint is checked on open and every 30 minutes; deployments identified by Vercel commit SHA offer **New version available - Refresh**. Updates to the website do not require reinstalling.

Stack Card PDFs are fully rendered into a server-side Buffer and delivered as authenticated file downloads, avoiding partial PDF streams. The Node.js PDF routes trace PDFKit's standard-font modules and the custom handwriting font. Desktop browsers and PWAs fetch and validate the PDF response before saving a Blob; Android native builds use DownloadManager to stream directly to Downloads. On iPhone/iPad, PDF files are sent to the system share sheet, where the user can choose Save to Files, Print, Mail, or another app. PWA storage permissions are controlled by each browser/OS; a website cannot retain permanent storage permission.

## Android app (Capacitor)

The Android wrapper uses package ID `com.sikka.inventory`, Capacitor 8, Android 7.0+ (min SDK 24), and targets API 36 (Android 16). Capacitor 9 requires API 26, so version 8 is the newest line that keeps Android 7 support. The Android Gradle Plugin and wrapper use the Capacitor 8 migration versions (8.13.0 / 8.14.3). The app opens `https://inventory.sikkaind.com` directly, so web deployments update the installed app automatically; native changes (permissions, download handling, or minimum supported app version) require a new APK/AAB. `MIN_REQUIRED_APK_VERSION_CODE` and `APK_DOWNLOAD_URL` can enforce and link to a native update; leave the minimum at `1` unless a new APK is required.

Stack Card preview is rendered as responsive HTML (not an embedded PDF viewer). In the Android Capacitor app, Inventory fetches 20 cards and 20 ledger rows at a time to limit WebView memory use; browser behavior remains unchanged. PDF export still uses the complete server-side ledger and shared row calculations. Authenticated Stack Card PDF routes return an attachment and are excluded from service-worker handling. Capacitor downloads HTTPS PDFs directly with Android DownloadManager, preserving WebView cookies and streaming to Downloads without a JavaScript Blob/base64 transfer. The app confirms completion and offers an Open action. Android 7–9 requests WRITE_EXTERNAL_STORAGE only when needed; Android 10+ uses DownloadManager without storage permission. Browser PWAs use direct attachment downloads; iPhone/iPad shares the PDF file to the system share sheet, with an in-app PDF viewer fallback. New-window requests are blocked safely in the Android WebView.

Build and install an unsigned-for-release debug APK for device testing:

```powershell
npx cap sync android
.\android\gradlew.bat -p .\android assembleDebug
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r android\app\build\outputs\apk\debug\app-debug.apk
```

WebView debugging is enabled in debug builds only. With USB debugging enabled, open `chrome://inspect/#devices` in desktop Chrome to inspect the app WebView. Native logs can be filtered with:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" logcat -s SikkaInventory SikkaDownloads chromium
```

To create a release signing key once, run this from the repository root and follow the hidden password prompts:

```powershell
keytool -genkeypair -v -keystore android\app\sikka-release.jks -alias sikka-release -keyalg RSA -keysize 4096 -validity 10000
```

Back up the `.jks` file and both passwords in separate secure locations. They are required for every future update and must never be committed or sent in chat. `.jks`, `.keystore`, `.apk` and `.aab` files are ignored by Git.

To build the signed release APK and Play Store AAB, run:

```powershell
npx cap sync android
.\scripts\build-android-release.ps1
```

The script asks for the keystore path, alias and passwords without echoing the passwords or saving them in the project. Outputs:

- `android\app\build\outputs\apk\release\app-release.apk`
- `android\app\build\outputs\bundle\release\app-release.aab`

Install on a connected Android phone with USB debugging enabled:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r android\app\build\outputs\apk\release\app-release.apk
```

To share it, send `app-release.apk` as a **document** in WhatsApp. For every new APK, increase `versionCode` in `android\app\build.gradle`; publish the APK at the configured download URL and raise `MIN_REQUIRED_APK_VERSION_CODE` on Vercel only when the old native app must be blocked. Web UI and API changes do not need an APK rebuild.

## Validation and tests

```sh
npm test
npx tsc --noEmit
npm run build
```

The focused tests cover opening/inward/outward running balances, over-outward rejection (including a back-dated movement that would invalidate a later balance), dashboard category totals, weight conversion and permission boundaries. Full API/database acceptance testing requires a configured Atlas URI and seeded test data.

## Application structure

- `src/app/(app)`: authenticated dashboard, data master, inventory, report and user-management pages.
- `src/app/api`: individually addressable App Router endpoints for authentication, masters, transactions and reports.
- `src/components`: page-specific sections, tabs, responsive lists, and separate form/modal components.
- `src/models`: one Mongoose model per collection.
- `src/lib`: cached database connection, auth, permission, validation, stock, weight and export helpers.
- `scripts/seed-admin.js`: environment-driven first-admin and lookup-data seed.
