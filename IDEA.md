# Codex × TwitchCon — Project Idea

**Event:** [Codex x TwitchCon Hackathon](https://twitchcon-codex.devpost.com/)
**Deadline:** Nov 2, 2026 @ 2:00pm PT (submission period opened Oct 23, 2026 10:00am PT)
**Judging:** Nov 5 → Nov 15 (winners announced live at TwitchCon San Diego, Nov 15)
**Prizes:** $10k / $6k / $4k / 2×$2.5k. Top 5 get stage time at the Codex Booth.
**Judging criteria (equally weighted):** Innovation/Idea · Potential Impact · Technological implementation (how well it uses Codex) · Design

---

## Constraints that shape the idea

1. **Must connect to Twitch** — chat, overlay, API, EventSub, or Extension. A Twitch app that never touches Twitch is dead on arrival.
2. **Must be built with OpenAI Codex** and the submission includes the **Codex session ID** of the build thread.
3. **Video ≤ 3 minutes**, on YouTube, publicly visible, must show *real footage of the project running on Twitch* **and** footage of how it was built with Codex.
4. **Repo link** on GitHub/GitLab/Bitbucket with setup instructions and **no committed API keys**.
5. **New project** — must be created during the submission period (on/after Oct 23, 2026).
6. **Individuals only** — companies/organizations are ineligible. (A team of individuals is fine; one is the Representative.)
7. **Repo may be public or private.** Private is fine on GitHub/GitLab if shared with the hackathon contact address.

### The key strategic read

Judges ask *"how well does it use Codex?"* Two possible answers:

- **Weak (most entries):** "We used Codex to write the code." Codex is a build-time convenience, invisible in the product.
- **Strong:** Codex is a *runtime component of the shipped project* — the product itself is powered by an agent that does something a normal chatbot can't.

The strong reading is also the only way to score well on **Innovation** and **Design**, because the thing the agent does becomes something you can *watch happen on stream*. Judges love a demo they can't predict.

---

## The idea: **HYPE — the live "build me this" overlay**

> **Chat asks for a thing. Codex builds it. It appears on the overlay, live, in ~30 seconds. Viewers vote on what gets built next.**

### The premise

A Twitch stream is the one place where a request can arrive *live*, mid-conversation, and be acted on immediately. Today, if a viewer says "we need a scoreboard for this tournament," the streamer either ignores it or pauses the show to build one. **HYPE makes the build part of the entertainment.**

### How it works

1. **A viewer types a request in chat** — any message starting with `!hype` (e.g. `!hype a live scoreboard for the Mario Kart race`).
2. **The Extension posts it as a "Hype Card"** in an **overlay extension** over the video: the request, the viewer's name, and a live voting bar.
3. **Chat votes** by reacting / typing `!vote`. The top request becomes the **active build**.
4. **Codex runs on a build server.** It receives the request plus a repo of **pre-built, tested mini-app templates** (a scoreboard, a poll widget, a countdown timer, a randomizer, a chat-dad-joke generator, a "who's winning" tracker) and **writes a fresh variant of the template live** — new labels, new logic, new styling to match the request.
5. **The new widget hot-reloads into the overlay** on every viewer's screen. The overlay shows a "Codex is building…" progress state with the actual diff/plan being generated.
6. **After the build lands**, the bot posts the source code into chat as a **code block** so viewers can read what Codex wrote, and the widget starts a "live on stream" life of its own.

### Why this wins on each criterion

| Criterion | How HYPE answers it |
|---|---|
| **Innovation/Idea** | No one is shipping "chat-triggered live agent codegen on a Twitch overlay." Existing Twitch extensions are static widgets; existing codegen tools are dev-time tools. This composes them into a *performance*. |
| **Potential Impact** | Every stream type benefits: tabletop (dice/bet resolver/encounter generator), speedruns (splits, timers), IRL (compass, count-up), esports (polls, brackets). It converts a streamer's "we wish we had X" into a 30-second wow moment — and it makes the *asking* part of the show. |
| **Technological implementation** | The hardest and most interesting part of the project is the part that only an agent can do: Codex doing a **constrained, verifiable edit** to a template library, live, with a sandbox, a validation pass, and a hot-reload. This is where the build log is genuinely impressive. |
| **Design** | The overlay has three states (collecting → building → live) and a vote bar that moves. It's *fun to watch* — the third criterion is literally "is it fun to watch," and a build race with live votes is watchable by construction. |

### The "how well does it use Codex" answer

This is the part to nail in the writeup. The answer is not "we used Codex to write it." It's:

> **The product is an agent. It receives an open-ended natural-language request, selects a base template, writes a purpose-built variant, validates it in a sandbox, and hot-deploys it to a live overlay — all while 500 people watch. Codex is not a feature of HYPE; HYPE is what happens when you put Codex on stage.**

And the build log is the proof: every generated widget ships with the exact Codex thread that made it, and the "how it was built" footage in the video is the *same* agent that ran during the live demo.

---

## Architecture

```
                        ┌──────────────────────────────────────────┐
                        │            Twitch Extension              │
                        │  Overlay ext  +  Panel ext (config/log) │
                        └───────┬──────────────────────┬───────────┘
                                │ Twitch.ext.onContext│ chat via EventSub
                                ▼                      ▼
┌───────────────┐   REST/WS   ┌────────────────────────────────────────┐
│  Build server │◄───────────│        HYPE orchestrator (Node/TS)     │
│  - sandboxed  │             │  - request queue + voting              │
│  - runs Codex │             │  - template registry                   │
│  - validates  │             │  - hot-reload bus (SSE/WebSocket)      │
└───────┬───────┘             └───────┬──────────────────────┬─────────┘
        │ Codex CLI/SDK                  │ build queue         │
        ▼                               ▼                      ▼
┌───────────────┐              ┌─────────────────┐   ┌────────────────────┐
│  Codex agent  │              │  Request store  │   │  Twitch API        │
│  (per-request)│              │  (SQLite/Postgres)│  │  (chat messages)   │
└───────────────┘              └─────────────────┘   └────────────────────┘
```

**Components**

1. **Extension (overlay + panel)** — vanilla JS + Extension Helper (`twitch-ext.min.js`). Overlay renders the vote bar + current widget iframe. Panel lets the streamer pick templates, colors, "build mode" on/off, and see the build log.
2. **Orchestrator** — Node + TypeScript + Express/Fastify. Holds request queue, vote tallies, template registry, and an SSE bus for hot-reload.
3. **Build service** — spawns the Codex agent per request in an isolated temp dir seeded with the template library. Codex writes the variant. A validation step (syntax check + a Playwright smoke test that mounts the widget) runs before deploy. On failure, the request fails gracefully and the next one is promoted.
4. **Template library** — 6–10 small, well-factored widget templates (scoreboard, poll, countdown, dice/bet resolver, randomizer, wheel-of-names, chat-mood meter, marathon timer). Each is a single self-contained HTML file with a documented prop contract. *This library is the project's real IP and where the design effort goes.*
5. **Twitch integration** — EventSub WebSocket for `channel.chat.message` + `channel.channel_points.custom_reward.redemption` (a "hype" channel point to boost a request). Send Chat Message API to post results/code.

**Suggested stack:** TypeScript everywhere, Node 22, `pnpm` workspace, Express + `ws`, SQLite via `better-sqlite3`, Zod for the prop contract, Vitest for unit tests, Playwright for the widget smoke test.

---

## Fallback ladder (in case the live-codegen proves too slow)

Cut scope in this order; the product stays coherent at every rung.

| Rung | What you drop | What you show |
|---|---|---|
| **3 (full)** | — | Live request → Codex writes variant → hot-reload |
| **2** | Codex runs *pre-recorded*, but the overlay/voting/lifecycle is live | Requests still collect and vote live; build replays a real Codex run |
| **1** | No live codegen; Codex builds *static* widget variants offline | Pick a pre-generated widget from chat; voting + hot-reload + hot-swap still live |
| **0** | Also drop voting | Request → widget appears (with the Codex-generated source shown in chat) |

Even at rung 0 the project is a valid, demoable Twitch Extension with a distinctive hook. This is the safety net.

---

## Risk register

| Risk | Severity | Mitigation |
|---|---|---|
| **Codex build latency** too slow for a live stream | High | Build async; show a "building" state; build the *next* request while the current one plays. Rungs 2→0 if needed. |
| **Chatbot verification** is paused (docs say reviews on hold) | High | Don't rely on the verified-bot badge. Use an App Access Token + `channel:bot` scope so it still renders with a bot badge; worst case it posts as a normal account. |
| **Extension review** doesn't finish before Nov 2 | High | **Submit as a locally-hosted/unlisted extension** — dev.twitch.tv console supports `Local Test` and `Hosted Test` with a URL. Judges test via the repo + video. Do not plan on passing Extension review on a 2-day timeline. |
| **Extension CSP** blocks external assets | Medium | Keep all widget assets inline/self-hosted; use the console's allowlists for any CDN. |
| **Codex API key** exposure | Medium | Key lives only on the build server, never in the Extension bundle or repo. `.env` is gitignored; README documents `OPENAI_API_KEY`. |
| **Twitch OAuth complexity** in 44h | Medium | Use App Access Token for reading chat; User token only for the Send Chat Message API with broadcaster auth. Keep scope list minimal. |
| **No Twitch account / channel to demo on** | Medium | Use a free account, and **record the demo on a real channel** so the video shows a real Twitch URL. |
| **Widget XSS / sandbox escape** | Medium | Widgets render in a sandboxed iframe; validate generated code in an isolated sandbox before deploy; CSP on the widget host. |

---

## Build plan (reverse-scheduled from Nov 2, 2:00pm PT)

Given the deadline is ~44h out from this writeup, the plan front-loads a **demoable skeleton** and layers the agent on top.

| When | Milestone |
|---|---|
| **T+0–1h** | Read `IDEA.md`, scaffold repo + monorepo, get Twitch dev app + credentials. Write the Extension Helper hello-world and get it running in Local Test. |
| **T+1–4h** | Extension shell: overlay renders a static widget + a vote bar driven by local mock data. Orchestrator with SSE hot-reload. **Demoable today.** |
| **T+4–8h** | Real Twitch wiring: EventSub chat subscription, request parsing (`!hype`), chat messages back. Vote tallies. |
| **T+8–16h** | **Template library v1**: 4–5 templates with a shared prop contract + a validator. This is the highest-value work; it makes rungs 0–1 real. |
| **T+16–24h** | Build service: spawn Codex per request in a temp workspace, parse output, validate, deploy. Start with a *fixed* prompt and a single template. |
| **T+24–32h** | Multi-template live codegen + sandbox + smoke test. Graceful failure. Panel UI (build log, template picker, controls). |
| **T+32–38h** | **Record the 3-minute video.** Do this *before* polishing. Reserve buffer for re-record. |
| **T+38–42h** | README, description, repo hygiene (no secrets), license. Register on Devpost, enter submission, upload video. |
| **T+42–44h** | **Submit early.** Verify the submission page shows every field. Do not wait for the last hour. |

### Submission checklist

- [ ] Repo URL (public or private-shared) with full source, assets, and run instructions
- [ ] No API keys in the repo; `.env.example` present; `.gitignore` covers `.env`
- [ ] Public YouTube video, ≤3 min, showing the project running on a real Twitch channel
- [ ] Video shows how it was built with Codex (the Codex CLI/agent session in the terminal)
- [ ] Written description: features, functionality, and **how you used Codex**
- [ ] Codex session ID for the thread where most of the build happened (`/status` in Codex)
- [ ] Submission entered on Devpost before Nov 2, 2:00pm PT

---

## Why this idea and not the obvious ones

The rules explicitly warn: *"don't just rebuild the examples above"* (Twitch Plays, live polls, dice rollers, sports overlays). Those ideas can each be built by one person in an hour, so they will be numerous and will lose on Innovation.

HYPE's moat is different: it is hard to fake, it is impossible to screenshot, it is genuinely entertaining to watch, and it puts a real agent doing real work in the middle of a live show. It also has an unusually clean answer to all four judging criteria, and a fallback ladder that keeps it submittable if the agent work doesn't land.

---

## Verified technical facts (checked 2026-10-31)

The riskiest assumption — *can Codex run non-interactively as a runtime component?* — is **confirmed working**. Codex CLI `0.156.1` is installed at `/opt/homebrew/bin/codex`.

```bash
codex exec --json --skip-git-repo-check -s workspace-write --ephemeral "<prompt>"
```

Verified behaviors:

| Need | Mechanism | Observed output |
|---|---|---|
| Non-interactive agent run | `codex exec "<prompt>"` | `OpenAI Codex v0.156.1 / model: gpt-6-astra` |
| **The hackathon's required Codex session ID** | `--json` first event | `{"type":"thread.started","thread_id":"01a19446-14e7-7e41-99af-01a58bc39aff"}` — a UUID, exactly the "session ID" the submission asks for (`/status` in Codex) |
| Sandboxed file writes | `-s workspace-write` | Agent ran `printf ... > widget.html`; file written correctly |
| Stream build progress to the overlay | `--json` JSONL events | `thread.started` → `turn.started` → `item.started`/`item.completed` (`agent_message`, `command_execution`) → `turn.completed` (with token usage) |
| Capture final answer | `-o file`, `--output-schema <FILE>` | Structured final response |

This means the overlay can show the *actual* agent trajectory — "planning… writing… done" — live, which is the most watchable part of the demo and exactly what the "how well does it use Codex" criterion rewards.

**Implementation note:** `codex exec` must run **outside** the DSH file sandbox (it needs its app-server socket). On the build server this is a non-issue; locally it needs `danger-full-access` or a normal macOS terminal.

**Twitch Extension facts confirmed from docs:**
- Overlay extension = transparent iframe over the video; panel extension = box below the video. Both are plain webpages that must load `https://extension-files.twitch.tv/helper/v1/twitch-ext.min.js`.
- Extension CSP is restrictive: `connect-src` allows only self + `api.twitch.tv` + `wss://pubsub-edge.twitch.tv` + console allowlists. → the EBS host **must** be added to the console's "Allowlist for URL Fetching Domains", or the extension should talk only to Twitch and get its data from PubSub.
- **PubSub** (via the Extension Helper) lets the EBS push real-time state to all viewers at once — ideal for the hot-reload bus, and it avoids per-viewer polling.
- PubSub limits: 1 msg/sec/channel, 5 KB. Design the hot-reload payload to fit.
- Extensions can be in **Local Test** (base URI `https://localhost:8080/`, needs the `allow insecure localhost` Chrome flag or mkcert) or **Hosted Test**. Do not plan on Extension *review* completing before the deadline.
- Chatbot **verification reviews are paused** — don't depend on the verified-bot badge. Use an App Access Token plus the `channel:bot` scope so the bot still renders with a bot badge and appears under "Chat Bots" in the chatters list.
- Chat rate limits: 20 msgs/30s for a normal account (100 if the bot is the broadcaster or a mod), 1 msg/sec/channel.

---

## Open questions to resolve early

1. **Does the demo channel need a real Twitch account, and can it host a Hosted-Test extension?** Confirm early — this is a hard blocker for the video. A free account is enough; the extension does not need review to be visible on your own channel in Hosted Test.
2. **Minimum viable template count?** 3 is enough to demo; 6–8 makes the demo look generous.
3. **Hot-reload transport:** PubSub (push, Twitch-native, 1 msg/sec) vs. SSE from the EBS (simpler, but needs the EBS host on the extension's `connect-src` allowlist). Decide by T+4h — PubSub is the more "Twitch-native" answer and probably reads better to judges.
4. **Widget sandboxing:** generated widgets should render in their own sandboxed iframe. Decide whether the widget host is the same origin as the extension (simple, but then the extension CSP applies) or a separate allowlisted origin (cleaner isolation).
