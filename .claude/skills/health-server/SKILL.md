---
name: health-server
description: Check the live server's health from the machine it runs on. Reads the cron log and the places cron failures hide (the PHP error log, the web server's access log and cron mail), the live data folder (run state, today's feeds, the site banner, snapshot folders, the archive's index and final scores), and whether the files deployed to the live and update folders match main. Read-only. Use when asked whether the live site or the cron is healthy, why the live data looks stale, whether the archive is missing a day, or whether a deploy is complete.
argument-hint: "[ref] [--days N] [--no-build]"
model: opus
effort: max
allowed-tools: Read, Grep, Glob, Bash(node .claude/skills/health-server/scripts/health.mjs:*), Bash(git fetch:*), Bash(git show:*), Bash(git diff:*), Bash(git log:*), Bash(git rev-parse:*), Bash(crontab -l), Bash(tail:*), Bash(ls:*), Bash(cmp:*), Bash(diff:*)
---

# Live server health

Arguments: $ARGUMENTS

This skill runs on the live server itself, in this checkout, which is also where batches are built. It only reads. Never:
- copy, deploy, move or delete anything in the live or update folders
- edit the crontab, or anything in `data/`, `players/` or `auth.json`
- request `update.php`, `fetch_service.php` or `fetch.php` over HTTP, because each one runs the scrapers or acts on the live data
- print what `auth.json` holds

The repo is public, and the docs leave hosts and server paths out on purpose. The report shows local paths and masks hosts. Keep both out of anything tracked: code, docs and commit messages.

## 1. Run the survey

Update the remote refs first, so the deploy check compares against the current main. Skip this when offline, and say so:

    git fetch --quiet origin

Then run the survey, passing the arguments through:

    node .claude/skills/health-server/scripts/health.mjs $ARGUMENTS

- `[ref]` or `--ref <ref>`: what the live files should match. Defaults to `origin/main`.
- `--days N`: how far back the history sections look. Defaults to 7.
- `--no-build`: skips the reference build, so the front end is checked by version only.
- `--update <dir>`, `--lib <path>`, `--log <file>`, `--php-log <file>`: overrides for when discovery fails. The report's Paths section says which one it needs.

The survey finds everything itself. The cron line gives the update URL, its `lib` value and the log file. The web server config maps that URL to the update folder. The live folder is `lib` beside it, the same path `update.php` builds.

The reference build takes a few seconds. The survey archives the ref into a temp folder, builds it there with this checkout's `node_modules`, compares, and deletes the folder. `dist/` and the working tree are never touched.

## 2. Reading the report

The report starts with a verdict and an **Attention** list:
- **FAIL** means broken now. The site can't load, the cron isn't running or is overdue, the latest run failed, or PHP logged a fatal error in the last 24 hours.
- **WARN** means degraded, or something to follow up.

Older history in the window is listed in the sections, but only flagged within the last 48 hours.

**Cron.** The cron calls `update.php` every minute, and `update.php` throttles itself (docs/app-and-server.md, "Cadence"). So the log gets one line per run that did work: a snapshot path, a `Complete` line, or a step's error.
- A day the schedule lists no games needs nothing but its schedule. Its one run ends complete once it has it, and no other run comes until midnight. An older `update.php` went on to the pick lists, which the feed answers with an error on such a day, so an error after the schedule step on a day without games counts as a complete run, and the "Last run" line says so.
- Errors are grouped by kind. A failure streak that retries every minute means the failed-run gate never engaged. That happens when a run dies before `startRun()` (docs/deployment.md, "What the deploy copies, and in what order").
- The per-day table lists gaps over 75 minutes between midnight and the day's last start. A game day with no runs at all is a day the cron was off, and a day without games reads "no games". Gaps aren't flagged on their own, because an Update from the admin page resets the hourly clock without writing to the cron log. A gap is a real miss when the access log shows a silence across it, or the PHP log shows an error inside it.
- **PHP error log.** PHP doesn't display errors on this server, so a fatal error in `update.php` or `fetch_lib.php` writes nothing to the cron log. It only shows up in PHP's own log. The survey keeps the entries that name the live or update folder. A "Failed opening required" fatal for `fetch_lib.php` around a deploy usually means the cron ran while files were being copied.
- **Cron calls.** The web server's access log has a line for every cron call that reached it, so it is the record of every call. A silence over 15 minutes means cron itself didn't fire, because the machine slept or cron stopped, or that curl failed, which cron mail then shows. Cron can fire the job twice in one minute, though rarely; cron mail sometimes holds two copies of one call's message, which isn't a second call. The throttle absorbs an extra call, and "Minutes with two or more runs" in the cron log section flags the rare case where both got through. When another cron line appends to the same log, the log can't tell the lines' runs apart, so the section says the log is shared and leaves that check out.
- **Cron mail.** The cron line runs `curl -sS`, so cron mails only what curl prints when a call fails. A `curl: (N)` line means the call never reached the web server. Without `-sS`, curl's progress meter gets mailed on every call and the spool grows without end; the survey says so when mail that holds no error still arrives every minute. A run of failed calls mails every minute too, and that is the errors themselves.

**Data.** The survey reads the live data the way the app and the cron read it.
- "Site banner now" applies the app's own rules, from `getDataStatus` in src/dataProcessor.ts and App.tsx, so it says what visitors see. With no games listed, the page says so and shows no banner, whatever `process.json` holds.
- On a day without games the pick lists and book files stay as the last day with games left them, since the run stops at the schedule. The page shows none of them that day, so their age isn't flagged.
- "Next run" applies `update.php`'s gate to say when a run is due. A run more than five minutes overdue is flagged. None is due once the next one would fall after the gate stops the day's runs, a minute ahead of the last start.
- A team still listed after its game started means the feed hadn't redrawn when the last pull landed.
- "No draw stamp" means the deployed `fetch_lib.php` predates the stamp, so the rollover check for an earlier day's list can't run yet.
- Every listed player needs `players/<id>.json`. One missing file stops the whole page from loading.
- **Books** are the ones the book list beside the live scraping library doesn't turn off, with each one's mode on the "Book list" line. A list the library can't read stops every run at the books. A live folder without one runs a scraper from before the list, so the checkout's stands in, and the deploy check shows what's behind. A book that's off isn't checked, since nothing updates its file.
- **Snapshots.** Each `data/<date>/<HHMM>` folder is named for a game's ET start and written by the runs before it (docs/app-and-server.md, "What lands on disk"). The first folder of the day waits for the first run after 3 a.m. A folder still missing after its game started can't be recovered by the cron. A day without games has no folders, and saves no schedule of its own, so the survey reads its games from the week held by a schedule saved on one of the six days before it. Backfilling is described in docs/deployment.md, under "Beginning a season"; a backfilled book is marked in the folder's `backfill.json`.
- **Archive.** Every day with a snapshot needs a final scores file, and the archive's index, `data/days.json`, has to list each such day that was a regular season or playoff day (docs/app-and-server.md, "The archive"). This covers every day, not just the window, and is flagged whatever its age, because a missing day stays out of the archive until it's filled. A day whose games the cron is still following isn't flagged. A day without final scores is one the cron missed while its games were on: Update on the admin page fetches it again, a few days per Update. An index that leaves out a final day, or lists a day without one, is put right by any Update, which rebuilds it from the day folders.

**Deploy.** The live files are held against the ref, never against this working tree, because unreleased work on `development` isn't meant to be live.
- The update folder only needs `update.php`. The seeder files stay local, so they're compared only when present.
- The live folder is compared without `data/`, `players/` and `auth.json`, which a deploy never copies.
- The bundler names a script after the folder it was built in as well as its contents. So assets are matched by content, and `index.html` is compared with the live names swapped in.
- Leftover assets from older builds are harmless.
- `/deploy` installs exactly what the lockfile pins, while the reference build here uses this checkout's `node_modules`. When those differ, the report notes it, and a "same version, different build" front end is that drift, not a different commit.
- The copy list follows the order in docs/deployment.md: the front-end assets, then `index.html`, then the scraping library and the book list, then `update.php`, then the rest.

**Server.** This covers free disk space, the size of the web server's log folder and the cron mail spool. With `-sS` in the cron line the spool only grows when curl fails.

## 3. Dig into what's flagged

Stay read-only. Useful moves:
- The cron log lines around a time: `tail -n 60 <cron log>`, or Grep for the date.
- What differs in a deployed file: `git show <ref>:public/<file> | diff - <live folder>/<file>`. For `update.php`, use `timspicks_update/update.php` and the update folder's copy.
- A snapshot folder: `ls <live folder>/data/<date>/<HHMM>`.
- A PHP error in full: Grep the PHP error log for its message. Entries can span several lines.

## 4. Report

Keep it short. Lead with the verdict and the one or two facts behind it, then give:
1. The issues, most severe first. For each, say what it means for the site and what fixes it.
2. The copy list in deploy order, if there is one. Deploying is the user's call, so offer the steps, or `/deploy`, which does all of them, and never run either.
3. Anything the survey couldn't check, such as a skipped build, a missing ref or a log it couldn't find.
4. Informational notes last, in a line or two: disk, log sizes, older history.

A day without games is a normal state, not an issue, so it never goes in the issues list. Mention it only where it explains the report, as the reason a day has one run and no snapshots.

Don't paste the whole report back, and keep hosts out of the reply. The survey already masks them.
