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

If sign-in reports a server error, confirm `.env.local` contains `MONGODB_URI`, `MONGODB_DB`, and a `JWT_SECRET` of at least 32 characters. URL-encode special characters in the MongoDB password and allow the server's IP in Atlas Network Access. The API logs only safe configuration/database diagnostics and returns JSON to the browser.

## MongoDB Atlas

1. Create a MongoDB project and cluster. Use a replica-set-enabled Atlas cluster because outward stock checks use transactions.
2. Create a database user with a strong password. URL-encode special characters in the password used in the connection URI.
3. Configure Network Access for the intended deployment. For production, prefer Vercel Static Egress or another restricted egress setup over a permanent `0.0.0.0/0` rule.
4. Copy the Atlas driver URI, replace the username and password placeholders, omit the database path, and set it as `MONGODB_URI`. URL-encode special characters in the password. Set `MONGODB_DB=Sikka_inventory` separately.
5. No manual collections or migrations are required. Mongoose creates collections and compound indexes on first use.
6. Run `npm run db:init` to create every model collection and synchronize its indexes. The command can be repeated safely.

Collections: users, plants, materials, binranges, qtytypes, categories, transactions and stock_locks. Stock levels are derived from transactions; `stock_locks` only serializes concurrent writes for the same plant/BIN/material/category and never stores a stock quantity.

## Vercel deployment

1. Push the project to a Git provider and import it in Vercel.
2. Set the project root to the repository root. Vercel detects the Next.js framework and uses `npm run build`.
3. Add `MONGODB_URI`, `MONGODB_DB`, and `JWT_SECRET` to Vercel Project Settings → Environment Variables for Production (and Preview only if needed). For the first admin seed, also set `ADMIN_FULLNAME`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.
4. Deploy. The application stores no uploaded files on disk; plant logos are resized to JPEG and stored as base64 in MongoDB.
5. To seed the first admin against production, run the seed script from a trusted local environment with the production values in `.env.local`; the script skips an existing admin unless `--reset` is passed.

   ```sh
   npm run seed:admin
   ```

6. Sign in, create plant records, BIN ranges, materials and supervisor accounts, then assign each user's pages and plants.

6. Redeploy after setting or changing Vercel environment variables. Keep the JWT secret and admin password private; remove the one-time `ADMIN_*` values from Vercel once seeding is complete if they are no longer needed.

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
