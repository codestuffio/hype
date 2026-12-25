# HYPE

**Chat asks for a thing. Codex builds it. It appears on the overlay, live, on stream.**

A Twitch overlay where viewers request a widget in chat, the community votes on
which request to build, and **OpenAI Codex writes that widget live while the
stream is running** — then hot-reloads it onto every viewer's screen.

The build is the entertainment. You can't screenshot it.

```
viewer:  !hype a live scoreboard for the mario kart race
             │
             ▼
overlay:  ┌ HYPE ─────────────────────────────┐
          │ ▓▓▓▓▓▓▓▓░░░░░  4★  a live score…  │   ← everyone votes
          └────────────────────────────────────┘
             │  top-voted request wins
             ▼
build:    Codex → plans → writes widget.html → validates → deploys
             │
             ▼
overlay:  ┌ MARIO KART RACE ────────────────┐
          │ 1  Mario      LEADER  LAP 3/3     │   ← live on every screen
          │ 2  Yoshi        +0.8s  LAP 3/3     │
          │ 3  Peach        +2.1s  LAP 3/3     │
          └───────────────────────────────────┘
chat:     "here's the code Codex just wrote 👇"
```

## Status

Paused since 2026-11-02 (status written 2026-12-25). HYPE was built for the
[Codex x TwitchCon Hackathon](https://twitchcon-codex.devpost.com/) between
2026-10-31 and the 2026-11-02 deadline and submitted on Devpost. Nothing has
been worked on since, and it is not deployed anywhere.

**This repository does not run as published.** It holds one commit from
2026-10-31, and that commit is incomplete:

- `server/src/build/` (the `codex exec` wrapper, the prompt, the build service
  and the output validator with its tests) is missing. The `build/` line in
  `.gitignore` matched it, so it was never committed. `server/src/main.ts`
  imports `./build/service.ts`, so `pnpm dev` and `pnpm dev:demo` cannot start
  from a fresh clone.
- The work done after 2026-10-31, including the changes to the Twitch chat
  connection made on submission day, was never pushed. It exists only in the
  author's local working copy.
- The `codex:probe` script in `package.json` points to `scripts/codex-probe.ts`,
  which does not exist.
- `.hackathon.json` still records the project as planned and not submitted.

The sections below describe the project as it was built and submitted. The
commands in them were not run for this status note.

### Resuming

1. Change the `build/` line in `.gitignore` so it no longer matches
   `server/src/build/` (for example anchor it as `/build/`), then commit that
   directory and the unpushed changes from the local working copy. Scan the
   changes for secrets before committing.
2. Update the dependencies, which are pinned at their October 2026 versions,
   and run `pnpm test`, `pnpm typecheck` and `pnpm check`.
3. Remove the `codex:probe` script or add the file it points to.
4. Update `.hackathon.json` with the submission details and the result.
5. Decide whether HYPE stays a local demo. It was built to run on the
   streamer's own machine; running it on a public host is new work that needs
   its own review.

There is no roadmap and no issue tracker for this repository. `IDEA.md` is the
idea document written before the build.

---

## Why this, and not another poll bot

The brief warns against rebuilding the examples (Twitch Plays, live polls,
dice rollers). Those are an hour of work each, so there will be many of them.

HYPE is different in a way that's hard to fake:

- **Codex is the product, not the tooling.** The shipped thing *is* an agent
  taking an open-ended request and producing working code for it on stage. It
  is not "we used an LLM to write some glue".
- **It's fun to watch.** Design is a judged criterion, and the brief asks
  literally *"is it easy to use and fun to watch?"* A build race with a live
  vote bar is watchable by construction.
- **It's genuinely useful.** Tabletop, speedrun, IRL and esports streams all
  have a "we wish we had a ___ for this" moment. HYPE turns that moment into
  the show instead of an interruption.
- **Every widget ships with the Codex thread that wrote it**, so "how well
  does it use Codex?" has a demonstrable answer — the thread id is printed in
  chat and stored with the widget.

---

## How it works

| Piece | Role |
|---|---|
| **Overlay extension** | Transparent iframe over the video. Shows the vote bar, the live widget, and a "Codex is building…" panel fed by the agent's real event stream. |
| **Panel extension** | The streamer's controls: build mode on/off, accent colour, request list, build log. |
| **Orchestrator** (`server/src/hype/`) | Request queue, vote tallying, build promotion, current widget. No Twitch or Codex specifics, so it is unit tested in isolation. |
| **Build service** (`server/src/build/`) | Runs `codex exec` per request in an isolated temp workspace seeded with a template, parses the JSONL event stream into progress, validates the output, deploys it. |
| **Template library** (`templates/`) | 8 widget templates — scoreboard, poll, countdown, dice, wheel, bracket, chat meter, marathon — behind one documented prop contract. |
| **Twitch integration** (`server/src/twitch/`) | EventSub WebSocket for chat, the Send Chat Message API for replies. |

### The chat protocol

| Message | Effect |
|---|---|
| `!hype <idea>` | Opens a build request. It appears on the overlay as a vote card. |
| `!vote` | Votes for the request that is currently leading. |
| `!vote <id>` | Votes for a specific request. The id is the first 4 characters shown on the overlay. |

A request is built once it reaches `VOTES_TO_BUILD` votes (3 by default).
The winning request is compiled by Codex, validated, and deployed to the
overlay. The generated source is posted into chat so viewers can read what
the agent actually wrote.

---

## The Codex integration

This is the part that matters. The build service runs the agent like this:

```bash
codex exec --json --skip-git-repo-check --ephemeral -s workspace-write "<prompt>"
```

| Need | Mechanism |
|---|---|
| Non-interactive agent run | `codex exec` |
| Sandboxed writes | `-s workspace-write` |
| Live progress for the overlay | `--json` → JSONL: `thread.started`, `item.started`, `item.completed`, `turn.completed` |
| **The Codex session ID the submission asks for** | `thread.started` → `thread_id` (a UUID), captured automatically per build |
| The generated file | the agent writes `widget.html` in its sandboxed workspace |

The prompt asks Codex to **adapt an existing, working template** rather than
write a widget from scratch. That keeps builds fast (~25s), keeps every widget
visually consistent with the others, and keeps the generated code small
enough to deploy safely.

### Safety

Agent-generated HTML is deployed to every viewer's browser, so it is checked
before it goes live (`server/src/build/validate.ts`):

- must be an HTML document with a script and a `window.HYPE_WIDGET` API
- rejected if it uses `eval`, `new Function`, `document.write`,
  `window.parent`/`window.top`, cookies, or web storage
- rejected if it loads any external resource
- rejected if it exceeds 256 KB
- rendered inside an iframe with `sandbox="allow-scripts"` and a strict CSP

---

## Running it

A fresh clone cannot start the server until `server/src/build/` is published.
See [Status](#status).

### Requirements

- Node 22+
- pnpm 11
- The [Codex CLI](https://github.com/openai/codex) on `PATH` (only for real builds)
- A Twitch application and a channel (only for live chat)

### Quick start — no Twitch account needed

```bash
pnpm install
pnpm dev:demo      # http://127.0.0.1:8787
```

Open the URL. The page shows a simulated Twitch chat on the left, the real
overlay running in a mock stream in the middle, and the Codex build log on the
right. Type `!hype a live scoreboard for the mario kart race`, then `!vote`
three times.

Demo mode uses a static builder so nothing depends on credentials. To use the
real agent locally:

```bash
export OPENAI_API_KEY=sk-...
pnpm dev           # real Codex builds, no Twitch
```

### Live on Twitch

```bash
cp .env.example .env      # then fill it in
pnpm dev
```

Set `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `TWITCH_BROADCASTER_ID` and
`TWITCH_SENDER_ID` from [dev.twitch.tv](https://dev.twitch.tv/console/apps).
HYPE then subscribes to chat via EventSub and posts its replies back into
chat.

To install the extension:

1. Create an extension at [dev.twitch.tv/console/extensions](https://dev.twitch.tv/console/extensions)
   (type: **Overlay** for the overlay, **Panel** for the panel).
2. Set the Base URI to your HYPE server's URL and the Panel Viewer Path to
   `overlay.html` (or `panel.html`).
3. Add the server's host to the extension's **Allowlist for URL Fetching
   Domains** so the extension may reach the API.
4. Move the version to **Hosted Test** and activate it on your channel.

Extensions do not need to pass review to be used on your own channel, so this
works on a weekend.

---

## Layout

```
hype/
├── extension/            # the Twitch extension
│   ├── overlay.html/.js  # the overlay that sits on the video
│   ├── panel.html/.js    # the streamer's controls
│   ├── overlay.css       # shared overlay styles
│   ├── shared.js         # SSE client + theme helpers
│   └── demo.html/.js     # local demo page with a simulated chat
├── server/
│   └── src/
│       ├── hype/         # the orchestrator (queue, votes, promotion)
│       ├── build/        # codex exec wrapper, prompt, validator (not in the repository, see Status)
│       ├── twitch/       # EventSub client + chat API
│       └── http/         # the HTTP/SSE server
├── templates/            # the widget template library
└── packages/core/        # shared types + chat command parsing
```

---

## Development

```bash
pnpm test        # 68 unit, HTTP and browser tests
pnpm typecheck
pnpm check       # Biome
```

Browser tests need a Chromium build:

```bash
pnpm exec playwright install chromium
```

There is also an end-to-end check that runs a **real** Codex build and
verifies the generated widget passes validation:

```bash
node --experimental-strip-types server/test/build.integration.ts
```

---

## Licence

MIT. See [LICENSE](./LICENSE).
