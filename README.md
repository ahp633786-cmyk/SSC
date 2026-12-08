# SSC Ranker Pro

A bilingual (English + Hindi) mock test platform for SSC exams: CGL, CHSL, MTS, GD, JE, CPO, Steno and Selection Post.
Students take real-exam-style timed tests and get All India, state and category ranks. Coaches sell test series.
Admins approve coaches and set the revenue split.

| Part | Folder | Built with |
| --- | --- | --- |
| Website | `apps/web` | Next.js 15, React 19, Tailwind, TanStack Query, Zustand, next-intl |
| API (backend) | `apps/api` | NestJS 11, Prisma, PostgreSQL 16, Redis 7 |
| Shared code | `packages/*` | Database schema, input rules (Zod), scoring, translations |
| Android app | `mobile` | Capacitor |
| Servers | `infra`, `docker-compose.yml` | Docker, Caddy (automatic HTTPS) |

---

## Try it on your computer (about 15 minutes, no coding)

### 1. Install three free programs (one time only)
- **Docker Desktop**: https://www.docker.com/products/docker-desktop/ . Install it, open it, and wait until it says "Engine running".
- **Node.js 22 LTS**: https://nodejs.org/
- **Git**: https://git-scm.com/downloads

### 2. Download the code
Open **Terminal** (Mac) or **PowerShell** (Windows) and run:
```
git clone https://github.com/ahp633786-cmyk/SSC.git
cd SSC
```

### 3. Create your settings file
```
node scripts/setup-env.mjs
```
This creates a file named `.env` with fresh secret keys. Never upload `.env` anywhere or share it.

### 4. Start everything
```
docker compose up --build
```
The first run downloads and builds everything. It takes 5 to 10 minutes.
It is ready when the messages stop and you see `Nest application successfully started`.
Leave this window open while you test.

### 5. Open the website
Go to **http://localhost:3000** in Chrome. Hindi is at **http://localhost:3000/hi**.

Demo accounts (all use the password `Demo@12345`):

| Who | Email | What to try |
| --- | --- | --- |
| Student | `student@demo.local` | Dashboard > **Start test** > choose **English + Hindi** > answer > **Submit test** > see your score and rank |
| Admin | `admin@demo.local` | Opens the **Admin portal**: overview numbers, approve new coaches, search and suspend users, see and unpublish tests, orders with CSV download, discount coupons, revenue split and the audit log. |
| Coach | `coach@demo.local` | Opens **Coach studio**: bulk upload questions from a CSV file, generate questions with AI, build a test and publish it. The student then sees it on their dashboard. |

Things worth testing in the exam room:
- Keys **1 to 4** pick an option, **N** next, **P** previous, **M** mark for review.
- Refresh the page in the middle of a test. Your answers and the timer continue where they were.
- Turn off Wi-Fi for a moment. Answers are kept on the device and sent when you are back online.

### Coach studio: bulk upload and AI
- **Bulk upload**: Coach studio > Bulk upload > **Download template**. Fill it in Excel or Google Sheets (English, Hindi or both), save as **CSV UTF-8**, upload, press **Check file**, then **Import**. Rows with mistakes are listed with their row number and skipped.
- **AI questions** need an Anthropic API key:
  1. Create a key at https://console.anthropic.com/ (Settings > API keys).
  2. Open the `.env` file in the SSC folder with Notepad and set `ANTHROPIC_API_KEY=` to your key. Save.
  3. Restart the API: `docker compose up -d --force-recreate api`
  4. Coach studio > AI questions: choose exam, subject, topic and how many, then **Generate**. Drafts appear under **Review drafts** in about a minute. Nothing is added to your bank until you press **Accept**.
- **Create test**: give it a name, time and marks, tick the questions, then **Save and publish**.

### Paid tests with Razorpay (test mode, no real money)
1. At https://dashboard.razorpay.com switch to **Test Mode**, then **Account & Settings > API Keys > Generate Test Key**.
2. Open `.env` in Notepad and set `RAZORPAY_KEY_ID=rzp_test_...` and `RAZORPAY_KEY_SECRET=...`. Save.
3. Restart the API: `docker compose up -d --force-recreate api`
4. As the coach, create a test, untick **Free test**, set a price and **Save and publish**.
5. As the student, open the test from the dashboard (**Test series**), press **Check price**, then **Pay**. In the Razorpay window choose **Netbanking**, any bank, then **Success**.
6. The test unlocks. See the GST invoice under **My purchases**, the coach's share under Coach studio > **Your earnings**, and totals on the admin **Revenue split** page.

On your computer the payment is confirmed directly with Razorpay, so no webhook is needed. On the live site also add the webhook (see "Deploy to Hostinger") as a backup.

### Super admin portal
Log in as `admin@demo.local` / `Demo@12345`. You land on **Admin dashboard**.
- **Analytics**: Users (total, active, new registrations, retention, growth charts), Coaches (approval queue, revenue report with CSV), Revenue (daily, weekly, monthly, annual, by coach, category and exam), System (active sessions, live test takers, server health, API traffic, AI usage and cost).
- **Users**: search, suspend, restore and delete accounts. Delete wipes personal details but keeps orders and invoices for tax records.
- **Exams & categories**: add, edit, hide or delete exams (they appear on the home page within a minute), test categories and question tags, in English and Hindi.
- **Finance**: Payments (search, refund all or part of an order), Refunds, Transactions (the money ledger), GST report (monthly CGST/SGST/IGST by state, CSV for your CA) and Coach payouts (create a payout with TDS, send the money from your bank, then mark it paid with the UTR number).
- Every change is recorded in the **Audit log**.

### 6. Stop it
Press `Ctrl + C` in the window. To start again later, run `docker compose up` (no `--build` needed unless the code changed).
To wipe all test data and start fresh: `docker compose down -v`.

### Update to the newest version
In your SSC folder run `git fetch origin` then `git reset --hard origin/main`, then `docker compose up --build`. Your `.env` file is kept.

### If something goes wrong
- **"Cannot connect to the Docker daemon"**: open Docker Desktop and wait for "Engine running".
- **"port is already allocated"**: another program uses port 3000 or 4000. Close it, or restart your computer.
- **Page does not load**: wait one more minute, the API may still be starting. Then refresh.

---

## Deploy to Hostinger

Use a Hostinger **VPS** plan (KVM 2 or higher) with the **Ubuntu 24.04 + Docker** template. Shared hosting cannot run this app.

1. In your domain's DNS, add an **A record** for your domain that points to the VPS IP address.
2. Connect to the VPS (Hostinger panel > VPS > **Browser terminal**) and run:
   ```
   git clone https://github.com/ahp633786-cmyk/SSC.git && cd SSC
   node scripts/setup-env.mjs
   nano .env
   ```
3. In `.env`, set at least:
   - `DOMAIN=yourdomain.in` (without https://)
   - `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_RAZORPAY_KEY_ID` from the Razorpay dashboard
   - `ANTHROPIC_API_KEY` for AI question generation
   - `SMTP_URL` for emails

   Save with `Ctrl + O`, then `Enter`, then `Ctrl + X`.
4. Start it:
   ```
   docker compose --env-file .env -f infra/docker-compose.prod.yml up -d --build
   ```
   Caddy gets the HTTPS certificate automatically. Open `https://yourdomain.in`.
5. In the Razorpay dashboard, add the webhook URL `https://yourdomain.in/api/v1/webhooks/razorpay` with the secret `RAZORPAY_WEBHOOK_SECRET` from your `.env`. Enable `payment.captured` and `order.paid`.
6. To update later: `git pull && docker compose --env-file .env -f infra/docker-compose.prod.yml up -d --build`.

The production stack does not create the demo accounts. Create your real admin with:
```
docker compose --env-file .env -f infra/docker-compose.prod.yml exec api node apps/api/dist/scripts/create-admin.js you@example.com 'A-Strong-Password-123'
```

## Android app
See [mobile/README.md](mobile/README.md). The app opens your live website, so website updates reach the app at once.

---

## For developers

```
corepack enable
pnpm install
docker compose up -d postgres redis
pnpm --filter @srp/db migrate:deploy && pnpm db:seed
pnpm dev
```

| Command | What it does |
| --- | --- |
| `pnpm typecheck` | TypeScript checks for every package |
| `pnpm test` | Unit tests (scoring, pricing, revenue split, shuffle) |
| `pnpm i18n:check` | Makes sure English and Hindi have the same keys |

Security basics already in place: Argon2id passwords, 15-minute access tokens kept in memory, rotating refresh tokens in httpOnly cookies with CSRF protection, server-owned exam timer, payment confirmation only through the signed Razorpay webhook, a tamper-evident audit log, and encryption of sensitive fields.

### Not built yet
- Editing a single question or test after saving (create a new one for now).
- Email, SMS and WhatsApp sending are stubs.
- Background job queue (AI jobs currently run inside the API process).
