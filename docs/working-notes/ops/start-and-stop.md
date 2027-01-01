# Starting and stopping the api

**Status:** Active — live since 2026-12-27 (`09d761e`) and measured there (§ On the live site). The clean stop was seen there at the deploy after it. Step 5 of the plan that moves vyoh.gg onto the platform, but most of it helps the deploy of today.

**Read before** adding a job, a cron, or anything a service does by itself at a start.

## What was wrong

Every deploy kept the api away longer than it had to. Nest waits for `onModuleInit` before it listens, and six Steam jobs caught up in there: about 6 of the 10 seconds of a start on the box were mostly calls to Steam. And the api did not react to `docker stop`, because a container's first process ignores a signal that it does not listen to. Docker then killed it after ten seconds, with whatever it was answering.

| In the image, on the laptop, with an outside world that never answers | Before | After |
|---|---|---|
| Start until it listens, without migrations | 11.2 s | 0.9 s |
| `docker stop` while the jobs run | 10.1 s, code 137 | under 0.1 s, code 0 |

## How it works now

- **Work that starts by itself implements `OnListening`** (`src/background/background-work.service.ts`), and `main.ts` starts it once the api listens. The crons start with Nest, a moment earlier. All of it starts at once; before, the Riot sync and the live-game poller waited for the six Steam jobs. The first visitors can come before the jobs caught up, and see what was there before the deploy. A lint in `conventions.spec.ts` refuses Nest's own hooks for this.
- **Nest 12 (2026-12-28) starts everything in the same order as 11 did:** the database, the roster, the crons, and then the api listens. New is that Nest calls a module after every module that it imports, and inside one module a service after the ones that it needs. With what we have today, that only turns round the two rate limiters in `app.close()`. Only the scripts call that, and the two do not need each other.
- **A job that fails at the start is reported and ends nothing.** Before, a query that failed there ended the whole start.
- **None of it starts with `DEPLOY_CHECK=true` or with `EXAMPLE_SECRETS`.** The platform sets the first in the container that tries a new version beside the live one, and the second when it tests an image with made-up keys.
- **`src/stop.ts` ends the process with code 0,** at any moment of its start too, because `main.ts` imports it first. It takes no new requests, ends the live streams, gives the last requests five seconds, and cuts off the jobs, as every deploy did before. Nest's `enableShutdownHooks` is not used: it closes the database under the running jobs and waits for streams that never end. While the migrations run, before the api, the container still does not react to a stop.
- **A live stream comes back by itself only when the api is there again** by the time the browser retries, after a few seconds. When nginx answers 502 then, the browser gives up until the page is loaded again. That was so before, with a longer gap.
- **`/health` says which commit runs, on the api and on the page server.** The api answers 503 within 1.5 seconds when its database does not answer. It asks over a connection of its own, because in Prisma's pool the question waited behind slow queries and a busy api looked like one without a database. A Postgres with no free connection still looks like one that is away. Docker calls the container unhealthy then and `deploy.sh` turns red; nothing restarts because of it. The page server's answer is only about itself.
- **The api opens 8 connections** instead of 20: 7 for Prisma and 1 for `/health`.
- **The model for face detection sits beside its code** and is copied to `dist` like the fonts, so it is found from any folder.

## 7 connections against 20

Measured on the laptop with made-up data (6,300 matches, 230 games, 35 MB), the memory limits of `compose.prod.yaml`, two processors for the api and one for Postgres, and two pools of 20 to see the noise. 43 routes, each asked equally often. The middle value for one request:

| | 20 | 20, again | 7 |
|---|---|---|---|
| 4 at once | 65 ms | 65 ms | 65 ms |
| 12 at once | 186 ms | 189 ms | 185 ms |
| 48 at once | 514 ms | 486 ms | 488 ms |
| The home page's 10 questions, on a quiet server | 379 ms | 383 ms | 379 ms |
| The same with four processors for Postgres, as many as the box has | 382 ms | 384 ms | 384 ms |

Queries do wait more often for a connection with 7 (at 12 at once 1,895 of 2,001, against 354), but the api's own thread is what runs out first, so a request takes as long. The jobs did not run in this. Only the platform needs the smaller number, because its Postgres has 17 connections for the live version and the check together.

## What only the platform needs

The two variables, `deployNumber`, `/health` on the page server, the smaller pool, and the model in any folder. The rest helps every deploy by hand.

## On the live site

Measured on 2026-12-27 from the laptop, with at most two requests a second.

**A deploy kept the api away for 5.6 seconds, against 8.0 with the version before it** (both that evening, the old one deployed once more). The old api still had to be killed in both. The migrations are part of the 5.6 and leave it on the platform, where they run before the swap. All jobs since the deploy ended well.

**The pages were 1 to 5 ms slower after the deploy, and that does not come from this change.** In the last of three measurements the middle was 91 against 88 ms for the home page, 89 against 86 for `/steam` and 90 against 85 for `/status`. Side by side on the laptop, the version right before this change and the one right after it differ by at most 0.2 ms on 4 to 6.

Most of it came from the page server, which since `3b3a4d04` asked the api for the DDragon version on every page: 0.1 to 0.3 ms of 3 to 5.5 on the laptop, in turns with a second copy as control. It remembers that version for an hour now (`perf: ask for the ddragon version once an hour`), which brings the pages back to within 0.1 ms. The api is a little slower too, and that part was not looked into.

**The next deploy, `91d64b9` on the same evening:** both old containers stopped with code 0, within a second. The api was away for 6.6 seconds. Remembering the version cannot be seen from outside: the middle of five pages moved by at most 3 ms in either direction, and so did a plain file.

**Deploy from the usual checkout, not from a fresh clone.** `deploy.sh` warns about stale config by the date of a file, and in a clone every file is new.

To measure again, around a deploy:

```sh
node ~/.claude/tools/vyoh/live-check.mjs gap     # from before the deploy until after it
node ~/.claude/tools/vyoh/live-check.mjs pages   # at minute 13, 28, 43 or 58, once before and once after
```

## Tests

`pnpm --filter @vyoh/api test --project database` starts the built api as a process of its own, against a real Postgres in Docker, with every way out closed and its clock just before a moment at which crons are due. It has to call nobody and write nothing as a check and with example secrets, and stop with code 0 while its jobs run.
