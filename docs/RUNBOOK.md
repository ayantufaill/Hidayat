# Hidayat: operations runbook

For whoever deploys or looks after www.hidayat.pk. Commands assume a shell on
a machine that can reach the database, with `psql` 15+ installed.

## Where things run

| Piece | Where | Notes |
|---|---|---|
| Website (React app) | Vercel | Built from this repository; needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` |
| Database, login, file storage | Self-hosted Supabase on a Hostinger VPS (Mumbai) | API at supabase.hidayat.pk |
| Domain and DNS | Cloudflare | |
| Lecture videos | YouTube (unlisted) | |
| Server functions (Edge Functions) | Same Supabase server | Deploy with `scripts/deploy-functions.sh` |

Secrets (database password, service role key, JWT secret, dashboard login)
live only in the server's `.env`, Vercel's settings and a password manager.
Never in this repository, never in chat.

## Release: database updates plus website

Do the whole release on **staging first**, test it, then repeat on live in
one short, quiet window (late night PKT).

### 1. Back up

```sh
. /etc/hidayat-backup.env          # sets DATABASE_URL, BACKUP_DIR, ...
sh scripts/backup-db.sh
sh scripts/restore-check.sh "$BACKUP_DIR"/hidayat-<latest>.dump
```

Do not continue until the restore check prints row counts.

### 2. Run the SQL files, in this order

`ON_ERROR_STOP=1` makes psql stop at the first error. Each of the four LMS
files runs inside one transaction, so a failure there changes nothing. The
fatwa file is not one transaction, but it deletes or rewrites no data. All
files are safe to run again.

```sh
# 2a. Fatwa fixes: run the read-only PART 0 queries at the top by hand first
#     and compare with the notes in the file, then:
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/fatwa_fixes_2026-11-16.sql

psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/lms_security_2026-12-18.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/lms_performance_2026-12-18.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/lms_enrolment_2026-12-18.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f sql/lms_screens_2026-12-21.sql
```

What to look for:

- `lms_performance` prints how many access rules it rewrote and which
  tables it left alone because the change would make a rule refer to itself.
  A skipped `profiles` is expected; keep the output.
- `lms_enrolment` leaves payments that already share a transaction ID as
  they are and only refuses new ones. The admin enrolment list marks the old
  ones with a red warning for staff to check.
- `lms_screens` prints whether it set request time limits or left the
  server's own limits alone.

The LMS files end with `NOTIFY pgrst, 'reload schema'`, so the API sees new
functions straight away. After the fatwa file run it yourself:
`psql "$DATABASE_URL" -c "NOTIFY pgrst, 'reload schema'"`.

### 3. Deploy the website

In Vercel, deploy branch `lms-scale` (or merge it to `main` first). Then
open the site in a private window and check:

- Home, Dar-ul-Ifta categories (نماز should list about 7,000 fatwas), one fatwa page
- Courses list and one course page while logged out (outline visible, videos locked)
- Log in as a test student: enrol in a free course, watch a lecture past 25%, reload, progress kept
- My Courses dashboard loads
- Admin: course enrolments list, filters, approve one pending test enrolment
- Certificate verify page with a real certificate number

### 4. Watch for an hour

Look for errors in the browser console and at the database:

```sh
psql "$DATABASE_URL" -c "SELECT pid, now() - query_start AS running, state, left(query, 80)
  FROM pg_stat_activity WHERE state <> 'idle' ORDER BY running DESC LIMIT 15;"
```

## Rollback

There is no undo script for the database changes; the plan is:

- **Website broken:** in Vercel, open Deployments, pick the previous
  production deployment and choose *Instant Rollback*. Takes seconds. The
  old website still works with the new database except where it relied on
  the security holes (for example self-enrolling without paying), which stay
  closed.
- **One database function misbehaves:** fix it forward. Every function is
  `CREATE OR REPLACE`, so a corrected version can be run on its own.
- **Database badly broken:** restore the backup from step 1. Anything
  written after it (new enrolments, payments, questions) is lost, so note
  the time and tell staff. Stop the website first (Vercel: pause the
  project or put up the maintenance page), then:

  ```sh
  pg_restore --clean --if-exists --no-owner -d "$DATABASE_URL" \
    --schema=public "$BACKUP_DIR"/hidayat-<pre-release>.dump
  ```

  Restore `auth` too only if accounts were damaged.

## Nightly backups

Set up once on the VPS (as root):

```sh
install -m 600 /dev/null /etc/hidayat-backup.env   # then fill DATABASE_URL, BACKUP_REMOTE ...
crontab -e
# 30 2 * * * . /etc/hidayat-backup.env && sh /opt/hidayat/scripts/backup-db.sh >> /var/log/hidayat-backup.log 2>&1
```

Monthly: copy a recent dump to a laptop with Docker and run
`sh scripts/restore-check.sh <file.dump>`.

Uploaded files are on the server disk, not in the database; sync that folder
with rclone too (see the header of `scripts/backup-db.sh`).

## Load test (staging only)

The script refuses hidayat.pk addresses.

```sh
# accounts.json: [{"email": "...", "password": "..."}] for test students on staging
SUPABASE_URL=<staging> ANON_KEY=<staging anon key> node loadtest/make-tokens.mjs accounts.json > loadtest/tokens.json
k6 run loadtest/lms-load.js -e SUPABASE_URL=<staging> -e ANON_KEY=<staging anon key> \
  -e TOKENS_FILE=loadtest/tokens.json -e TARGET_VUS=2000
```

Pass: under 1% failed requests and 95% of requests within 0.8 s. Watch the
VPS CPU and memory while it runs.

## When something goes wrong

| Symptom | First check |
|---|---|
| Site slow for everyone | The `pg_stat_activity` query above. A query running for seconds is the suspect; requests are cut off at 3 s (visitors) / 8 s (signed in). VPS CPU and memory in the Hostinger panel. |
| Students see "Something went wrong" | Browser console on their page; database log for the same minute. |
| A video will not play | Open the YouTube link directly. Unlisted videos must allow embedding. |
| "This transaction ID has already been used" | Working as intended: the same EasyPaisa/NayaPay payment was entered twice. Staff check both payments in the admin enrolment list (red warning). |
| Scholar cannot log in after being added | They use *Forgot Password* on the login page with the email the admin entered. |
| Database down | `docker ps` on the VPS; restart the Supabase stack with `docker compose up -d` in its folder. |

## Automated checks

Every push to GitHub runs the unit tests, a production build and the
database security tests (`.github/workflows/ci.yml`). Locally:

```sh
npx vitest run
npm run build
sh scripts/test-sql-security.sh      # needs Docker
```
