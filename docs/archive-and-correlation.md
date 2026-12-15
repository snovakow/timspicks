# The archive and the correlation lifts

The correlation lifts the app ships are not written by hand. They are fitted to
the day-by-day archive the server keeps, by a run inside the app. This is the
order things have to happen in, and the traps that make a regeneration look like
it worked when it did nothing.

## Two different kinds of generated data

|  | the archive | the fitted lifts |
| --- | --- | --- |
| Holds | per game day, the slot snapshots of the pick lists and odds, and the day's scores; an index of the days | two correlation lifts fitted to that archive, and what they were fitted on |
| Written by | the cron, as each day's games end; Update on the admin page fills in a day it missed | pasted in by hand from a console dump |
| Owned by | the server | the repo |
| In git | no — the archive is gitignored | yes, it is committed source |

So a regeneration has two halves that are easy to confuse: the **archive**
gaining game days, and refitting the **lifts** to whatever the archive already
holds. Only the second one changes a committed file.

## The seasons

Recording began on 2026-04-09, late in the 2025-26 regular season, so the
archive holds nothing earlier. The earlier seasons are listed for reference
only. Each archived day takes its season and format from the score feed, so this
table is a record, not a setting.

| season | format | dates | in the archive |
| --- | --- | --- | --- |
| 2023-24 | regular | 2023-10-10 to 2024-04-18 | no |
| 2023-24 | playoff | 2024-04-20 to 2024-06-24 | no |
| 2024-25 | regular | 2024-10-04 to 2025-04-17 | no |
| 2024-25 | playoff | 2025-04-19 to 2025-06-17 | no |
| 2025-26 | regular | 2025-10-07 to 2026-04-16 | from 2026-04-09 |
| 2025-26 | playoff | 2026-04-18 to 2026-06-14 | yes |
| 2026-27 | regular | 2026-09-29, the opener, scheduled to end 2027-04-10 | yes, so far |

## Step 1 — check the archive is whole

The archive grows by itself: a day joins once all its games are official, so
there is nothing to fetch by hand before a refit. The one gap it can't close
alone is a day the cron missed while its games were on. That day stays out until
**Update** on the admin page fetches its scores, and `/health-server` lists every
day like that.

A local archive and the live one drift independently. A run on the development
server reads the checkout's own data folder, whose index lists only the days
whose snapshots and final scores the checkout holds, so check what that index
actually holds:

```sh
python3 -c "
import json, collections
days = json.load(open('public/data/days.json'))
print(len(days), 'days,', days[0]['date'], 'to', days[-1]['date'])
for (season, fmt), n in sorted(collections.Counter((d['season'], d['format']) for d in days).items()):
    print(season, fmt, n)
"
```

## Step 2 — refit the lifts

1. Set `analyze` to `'GENERATE'` in `src/features.ts`. That arms a single
   fitting run, fired once after the page's data has initialized.
2. `npm run dev`, open the page, and wait for the odds tables to appear. The
   run does not start until the live data has loaded, because it runs off the
   same initialization path.
3. The console logs one object: the two lifts, then the first and last day they
   were fitted on and how many days and player-days that covers.
4. Copy that object as text — in the browser devtools, right-click it and choose
   **Copy object**. Expanding and selecting it by hand gives you the devtools'
   display form, not valid JSON.
5. Paste into `src/correlationData.ts`, replacing the whole exported object
   literal. Keep the comment and the exported type above it — the pasted JSON is
   only the object.
6. **Set `analyze` back to `'OFF'`.** This is a release gate: the `/commit` scan
   refuses to proceed while it is anything else. Leaving it on is the single
   easiest mistake to make here, because nothing in the app misbehaves.
7. `npx tsc --noEmit`, `npx eslint src/`, `npm run build`.

## Check what the run saw

The pasted object records what the lifts were fitted on, so compare its last day
and day count with the archive before trusting it. A run on the development
server reads the checkout's own copies of the archive and the slot snapshots,
which can lack days the live folder holds. A day without its snapshots drops out
of the fit without an error; the day count is the only sign. `/analyze` fits
the lifts to the full archive and names any shipped value that differs.

## What bounds the fit, regardless of the archive

Three choices decide what a run actually sees. None of them are obvious from the
output:

- **A hardcoded earliest date.** Archived days before it are skipped no matter
  how far back the archive goes, so adding older days can change nothing at all.
- **The Books setting the page starts with.** A player counts only when enough
  books price them for an average, so changing that default changes which
  players the fit sees.
- **One price per player a day.** Each player counts once a day, at their
  average price in the day's first slot that lists them with one. Later slots
  add only players not counted before.

## If the refitted lifts come out identical

That is the expected result, not a failure, whenever **both** inputs are
unchanged: the same archived days and the same fitting code. The fit is
deterministic, so an identical paste leaves `git status` clean and is a decent
confirmation that the process ran correctly end to end.

So before concluding a run did nothing, check which of the two you actually
changed:

- Added game days to the archive? The lifts and the days they cover should move.
- Changed how the lifts are fitted, or one of the bounds above? The lifts should
  move.
- Changed the points table, or how the lifts value a ticket? Nothing should
  move. The fit counts only who scored together and at what prices, and applying
  the lifts is a separate step that the committed values don't depend on.
- Neither — only armed the run and ran it? Byte-identical output is correct.

## What the lifts measure

Each lift is how many times as often two players from one game both scored as
their odds say — teammates for one lift, opponents for the other — measured
against the same day's pairs from different games. Those pairs can't be
correlated, so they carry only the books' margin, and comparing within a day
cancels it. The margin drifts from day to day, so pooling the raw counts across
days instead reads below 1 even with no correlation at all. The days are pooled
by Mantel-Haenszel.

The fit uses every listed pair, though the picks come from near the top of the
lists. `/analyze` checks whether the lifts hold there: on 2026-10-17, over
the archive through 2026-10-15, the near-top pairs' lifts did not differ
significantly from the rest.

## Backfilled prices in the archive

Most book files in the slot snapshots were captured before the games. Some were
filled in afterwards from closing lines, and the snapshot folder's
`backfill.json` marks those books. As of 2026-12-15:

| books | where |
| --- | --- |
| bet365 | every slot from 2026-04-09, where the archive starts, until it was first fetched with the other books |
| betScore | every slot from 2026-04-09 until it was fetched with the other books again; its prices fetched before then weren't kept |
| betDraftKings, betFanDuel, betMGM, betRivers | every slot on 2026-09-29 and 2026-09-30, missed while the cron was off |
| betMGM | 2026-10-12's 1300 slot, whose capture came back empty; prices taken after the game |

The lift fit reads them like any other price. A closing price makes a player's
expected chance sharper, and each day's teammate and opponent pairs are still
measured against that day's pairs from different games, so neither side gains. The
app's other replays read them too. But a closing price knows late news, such as a
scratch, that a captured one didn't, so `/analyze` never times one, flags every
result that reads them, and checks each result on the days whose prices were all
captured. Until there are enough of those days, no sportsbook result changes its
conclusion. Its report's header lists exactly which books and days hold them.

Adding a book to the Avg, or taking one out, changes the prices the fit reads on
every archived day, so the lifts need a refit, for an added book once its
backfill is in both archives.

## Checklist

- [ ] `/health-server` lists no day with snapshots and no final scores
- [ ] Confirmed what the local index holds
- [ ] `analyze` set to `'GENERATE'`, page loaded, data visible before the dump
      appeared
- [ ] The dump's last day and day count match the archive
- [ ] Remembered the lifts should change only if an input really changed
- [ ] Pasted as JSON via **Copy object**, the comment and type export preserved
- [ ] `analyze` back to `'OFF'`
- [ ] Type-check, lint and build clean
- [ ] If the diff is empty, confirmed that an input really did change
