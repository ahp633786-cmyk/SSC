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
| Admin | `admin@demo.local` | Opens **Revenue split**. Change the coach % with a reason, or give one coach a special %. Every change is saved in the history. |
| Coach | `coach@demo.local` | Can log in. The coach studio screens are not built yet (the API is ready). |

Things worth testing in the exam room:
- Keys **1 to 4** pick an option, **N** next, **P** previous, **M** mark for review.
- Refresh the page in the middle of a test. Your answers and the timer continue where they were.
- Turn off Wi-Fi for a moment. Answers are kept on the device and sent when you are back online.

### 6. Stop it
Press `Ctrl + C` in the window. To start again later, run `docker compose up` (no `--build` needed unless the code changed).
To wipe all test data and start fresh: `docker compose down -v`.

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
- Coach studio screens (question bank, test builder, AI generation review). The API for them exists.
- Email, SMS and WhatsApp sending are stubs.
- Background job queue (AI jobs currently run inside the API process).
- Admin screens other than the revenue split, such as coach approval and metrics (the API exists).
