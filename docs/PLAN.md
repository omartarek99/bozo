# Bozo — Implementation Plan (M0)

**Status:** awaiting approval. No application code has been written yet, per §0 of `BOZO_SPEC.md`.
**Date:** 2026-11-30
**Spec:** [`BOZO_SPEC.md`](../BOZO_SPEC.md)

---

## 0. Read this first — 3 blockers and 1 stack deviation

These need your input. Everything else in this plan I can execute without you.

### B1 — `reference/` does not exist

The repo contains only `BOZO_SPEC.md`. There is no `reference/character-sheet.jpg` and no
`reference/website/` screenshots. M1 (sprites) is the foundation for every other milestone,
and §4 says "redraw Bozo as clean pixel art that matches the reference faithfully."

I cannot match an image I cannot see. Options:

| | Option | Consequence |
|---|---|---|
| **A** (recommended) | You drop `character-sheet.jpg` into `reference/` | I redraw faithfully as specced |
| **B** | I draw Bozo from the *written* description in §1 (teal/white body, antenna with glowing tip, dark screen face with yellow pixel eyes, headphone ear pieces, chest light, tank treads) and you approve/reject via `preview.html` | Proportions and palette will be my interpretation, not the sheet's. Expect 1–2 rounds of revision |

The website reference (`wizardshock.xyz`) is a live URL, so §6.1 is unaffected — I can open it
in the built-in browser when I reach M8.

### B2 — No Rust toolchain

`cargo` and `rustc` are not installed. Tauri 2 cannot build, and `cargo test` / `clippy` cannot run.
M2–M7 are blocked until this is fixed. On Windows this needs two things:

```powershell
winget install --id Rustlang.Rustup -e
```

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools -e --override "--quiet --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

(The second is the MSVC linker — Rust on Windows cannot link without it. WebView2 is already
present on Windows 11, so no action needed there.)

I will not run these for you: they are large system-wide installs. Say the word and I will, or
run them yourself and tell me when they're done.

### B3 — pnpm missing, no git repo, no GitHub remote

- `pnpm` is not installed. Node 24 ships Corepack, so this is a one-liner I can run myself
  (`corepack enable pnpm`) — no action needed from you.
- Not a git repository. I will `git init` and commit M0. I will **not** push (§0.5).
- **I need the GitHub `owner/repo`.** §6.3 hard-requires it for the download button
  (`/repos/{owner}/{repo}/releases/latest`), and §6.2 for the nav/footer links. Until you give me
  one I will put `BOZO_OWNER/bozo` placeholders behind a single constant
  (`apps/website/src/config.ts`) so it's a one-line change later.

### D1 — Stack deviation I need signed off (§2 says "don't change it without asking")

§2 says: *"Anthropic Messages API through the official TypeScript SDK, called from the Rust side or
a Tauri command, never with the key exposed to the webview."*

These three requirements cannot all hold at once. A Tauri command **is** Rust, and there is no
official Anthropic Rust SDK — the TypeScript SDK cannot run inside the Rust process.

| | Approach | Key safety | Installer cost | Verdict |
|---|---|---|---|---|
| **A** (recommended) | Rust Tauri command using `reqwest` + raw HTTPS/SSE against `api.anthropic.com` | Key never leaves the Rust process | +0 MB | **Take this** |
| B | Bundle a Node sidecar running the TS SDK | Key stays out of the webview | +~40 MB — **breaks the <15 MB budget in §5.8** | Reject |
| C | TS SDK in the webview | **Violates §5.8** ("key never reaches the webview") | +0 MB | Reject |

Option A keeps both non-negotiables (key out of the webview, installer under 15 MB) and gives up
only the SDK convenience layer. Raw HTTP is the documented path for languages without an official
SDK. **I'll proceed with A unless you tell me otherwise.**

---

## 1. Verified API facts (checked against live docs today, not recalled)

§0.3 says don't guess these. What I verified at
`platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool` and
`.../build-with-claude/structured-outputs`:

| Item | Verified value |
|---|---|
| API version header | `anthropic-version: 2026-10-21` |
| Default model (§2) | `claude-haiku-5-5` — confirmed in web search `supportedModels` **and** structured-outputs `supportedModels` |
| Setting model (§2) | `claude-sonnet-5-5` — confirmed in both |
| Web search tool | **three** versions exist: `web_search_20250305` (basic), `web_search_20260209` (dynamic filtering), `web_search_20260318` (adds `response_inclusion`). Name is always `web_search` |
| Which to use | `web_search_20260318`, `max_uses: 3` (§5.4's cap). Dynamic filtering needs Claude 4.6+, and Haiku 5.5 qualifies. If a model ever 400s asking for it, set `allowed_callers: ["direct"]` — the API error names the fix |
| Do **not** also declare | `code_execution` — dynamic filtering provisions it internally; a second environment confuses the model |
| Search cost | $10 / 1,000 searches on top of tokens — goes in the onboarding copy and the website FAQ ("uses your own key") |
| Sources for §5.3 link chips | `citations[].type == "web_search_result_location"` → `url`, `title`, `cited_text` (≤150 chars). Citations are **always on** for web search |
| Multi-turn gotcha | Each `web_search_result` carries `encrypted_content` that must be **sent back byte-identical**, or the next request 400s. See §3 "History" below — this shapes the SQLite schema |
| Thinking | Haiku 5.5: adaptive, on by default — omit `thinking`. `budget_tokens` is a **400**. Effort defaults to `medium` |
| Also must handle | `stop_reason: "pause_turn"` (resend the assistant message unchanged) and `web_search_tool_result_error` (arrives as **HTTP 200**, `content` becomes a single object instead of a list) |

### The one real design tension in §5.3 + §5.4

§5.3 wants token-by-token streaming. §5.4 wants a structured
`{reply, emotion, action}`. Combining `output_config.format` with a **server** tool like
`web_search` is not documented either way, and web search's always-on citations are a known
conflict area for constrained output. So I will not bet the chat loop on it:

- **Primary:** stream plain text (citations and bubble work naturally), and declare a client tool
  `set_feeling(emotion, action)` with `strict: true` and `tool_choice: "auto"`, with the system
  prompt telling Bozo to call it once per reply. This is exactly §5.4's "use tool/JSON output so
  it's reliable, and fall back to `neutral` + `none` if parsing fails."
- **Fallback** if the model skips the tool too often: a second ~free Haiku call with
  `output_config.format` classifying emotion/action from the exchange (no web search in that call,
  so no conflict).
- I'll measure which during M3 and record the result in `docs/ARCHITECTURE.md`. This needs a live
  API key to measure — see Q4.

---

## 2. Architecture

```
┌─────────────────────────── Bozo.exe (Tauri 2, single instance) ──────────────────────────┐
│                                                                                          │
│  WEBVIEW (WebView2) — React 18 + TS + Vite — NEVER sees the API key                      │
│  ┌────────────────────┐  ┌──────────────────┐  ┌─────────────┐  ┌─────────────────────┐  │
│  │ PetWindow          │  │ ChatPanel        │  │ Settings    │  │ Onboarding          │  │
│  │ Canvas2D sprite    │  │ stream + chips   │  │ window      │  │ first-run wizard    │  │
│  │ smoothing=false    │  │ TTS controls     │  │             │  │                     │  │
│  │ integer scale 2–4× │  └──────────────────┘  └─────────────┘  └─────────────────────┘  │
│  └─────────┬──────────┘                                                                  │
│            │                                                                             │
│  ┌─────────▼───────────────────────┐   ┌──────────────────────────────────────────────┐   │
│  │ behavior FSM (hand-written,     │   │ Zustand stores                               │   │
│  │ typed, pure, unit-tested)       │◄──┤ ui · settings · chat · audio                 │   │
│  │ Idle Wandering Sitting Sleeping │   └──────────────────────────────────────────────┘   │
│  │ Greeting Listening Thinking     │                                                      │
│  │ Talking Reacting Dancing        │   ┌──────────────────────────────────────────────┐   │
│  │ Dragged Hidden                  │   │ speechSynthesis (TTS) + 8-bit beep           │   │
│  └─────────────────────────────────┘   │ onboundary/onend → drives `talk` frames      │   │
│                                        └──────────────────────────────────────────────┘   │
│  ═══════════════════ Tauri IPC (commands ↑ / events ↓) ═══════════════════════════════   │
│                                                                                          │
│  RUST (src-tauri) — owns every secret and every OS call                                  │
│  ┌──────────────────┐ ┌───────────────────┐ ┌────────────────┐ ┌─────────────────────┐   │
│  │ claude.rs        │ │ audio.rs          │ │ media.rs       │ │ window.rs           │   │
│  │ reqwest + SSE    │ │ WASAPI loopback   │ │ GSMTC via      │ │ per-pixel hit test, │   │
│  │ web_search       │ │ RMS + onset + BPM │ │ `windows`      │ │ ignore_cursor_events│   │
│  │ stream→events    │ │ ≤30 Hz events     │ │ title/artist   │ │ work area, DPI      │   │
│  └──────────────────┘ └───────────────────┘ └────────────────┘ └─────────────────────┘   │
│  ┌──────────────────┐ ┌───────────────────┐ ┌────────────────┐ ┌─────────────────────┐   │
│  │ keyring crate    │ │ idle.rs           │ │ tray.rs        │ │ log.rs              │   │
│  │ Credential Mgr   │ │ GetLastInputInfo  │ │ menu + icon    │ │ rotating, redacted  │   │
│  └──────────────────┘ └───────────────────┘ └────────────────┘ └─────────────────────┘   │
│  plugins: global-shortcut · autostart · store · sql · updater · opener · single-instance │
└──────────────────────────────────────────────────────────────────────────────────────────┘
                │                                             │
                ▼ HTTPS (CSP allows this host only)           ▼ local only
        api.anthropic.com                      %APPDATA%: settings.json · bozo.db · logs
```

```
packages/sprites  ──┬──►  apps/desktop   (same atlas, same player)
 bozo-sheet.png     │
 bozo-anims.json    └──►  apps/website
 player/*.ts
```

**Key boundaries**

- The API key lives only in Windows Credential Manager and in Rust process memory. It is never an
  IPC payload, never in the store, never logged.
- The webview never calls `api.anthropic.com` directly; CSP blocks it anyway.
- The sprite atlas + player is one package consumed twice, so the pet and the site cannot drift (§3).

**History (shaped by the `encrypted_content` rule above)**

SQLite stores, per message: `role`, display text, and the **raw JSON content blocks** as received.
Replaying the last 20 messages (§5.4) resends those blocks byte-identical so search context
survives; the UI renders from the display text. Storing only text would 400 the next request.

---

## 3. Repo layout

Exactly §3, with the per-area detail I'll create:

```
bozo/
├─ apps/
│  ├─ desktop/
│  │  ├─ src/                    # React: components/, fsm/, stores/, sprite/, tts/
│  │  └─ src-tauri/
│  │     ├─ src/                 # main.rs, claude.rs, audio.rs, media.rs,
│  │     │                       # window.rs, idle.rs, tray.rs, secrets.rs, log.rs
│  │     ├─ capabilities/        # Tauri 2 permissions (least privilege)
│  │     └─ tauri.conf.json
│  └─ website/                   # Astro: src/pages/index.astro, components/, styles/
├─ packages/
│  └─ sprites/
│     ├─ src/                    # editable source frames (PNG)
│     ├─ dist/bozo-sheet.png
│     ├─ dist/bozo-anims.json
│     ├─ palette.json
│     ├─ player/                 # shared TS sprite player (two layers: body + face)
│     ├─ tools/pack.ts           # frames → atlas + JSON
│     └─ preview.html            # M1 approval gate
├─ reference/                    # ← needs character-sheet.jpg (B1)
├─ docs/                         # PLAN ARCHITECTURE PRIVACY RELEASE QA
├─ .github/workflows/            # release.yml (tauri-action), website.yml, ci.yml
├─ pnpm-workspace.yaml
└─ README.md  HANDOFF.md
```

---

## 4. Milestones

Dependency-ordered. **M1 and M8 need no Rust**, so they can proceed while B2 is being fixed.

| # | Milestone | Blocked by | Exit criteria |
|---|---|---|---|
| M0 | Plan | — | You approve this file |
| M1 | Sprites | **B1** | Atlas + JSON + shared player; `preview.html` plays every animation in §4's table and every face; you approve the art |
| M2 | Pet window | **B2** | Transparent, frameless, always-on-top, per-pixel click-through, sits on the work area, draggable with `fall_land`, idle FSM with no dead ends, tray, single instance, position persisted |
| M3 | Chat + Claude | M2, Q4 | Key onboarding → Credential Manager, streaming chat, web search with source chips, emotion/action reactions, 200-message history, every §5.4 error path |
| M4 | Voice out | M3 | TTS toggle (off by default), voice picker, pitch 1.4 / rate 1.05, beep, `talk` synced to `onboundary`/`onend`, Stop |
| M5 | Music | M2 | WASAPI loopback, beat-synced `dance`, now-playing bubble once per track, off-switch that truly stops the thread, <2% CPU measured |
| M6 | Packaging | M2–M5, Q1, Q2 | NSIS `.exe` <15 MB, per-user, no admin, autostart, updater + `latest.json`, Actions release on tag `v*` |
| M7 | Voice in *(stretch)* | M4 | Push-to-talk, local whisper tiny.en downloaded on first use with progress, audio never leaves the machine |
| M8 | Website | M1, Q1 | All 7 sections, live sprites, GitHub-release download logic, Lighthouse ≥95 perf/a11y/SEO mobile, deploy workflow |
| M9 | Polish & QA | all | Bug bash, `/security-review` + `/code-review` pass, a11y pass, README + PRIVACY + RELEASE + QA + HANDOFF |

I'll commit after each milestone and report what works / how to run it / what's next (§0.5, §0.6).

---

## 5. Skills I'll use, and the gaps

§0.2 asks me to list these. What's actually installed here:

| Need (§0.2) | Available | Plan |
|---|---|---|
| Claude API / Anthropic SDK | ✅ `claude-api` | **Already used** for §1 above. Will reload at M3 |
| Security review | ✅ `security-review` | Run at M9 over key handling, CSP, IPC surface |
| Code review | ✅ `code-review`, `simplify` | After M3, M5, and at M9 |
| Running/driving the app | ✅ `run` | M2 onward |
| Web app testing | ✅ built-in browser (`mcp__Claude_Browser__*`) | Study `wizardshock.xyz` at M8; drive the site; Playwright for the committed tests |
| Repo bootstrap | ✅ `init` | CLAUDE.md at M9 |
| Data viz | ✅ `dataviz` | Not applicable |
| **Frontend design / UI** | ❌ none installed | Best practice + the Wizardshock reference + my own pixel-UI conventions |
| **Pixel art / sprite work** | ❌ none installed | Hand-authored PNG frames + a `pack.ts` atlas packer I write; `preview.html` is the review gate |
| **Tauri / Rust / desktop** | ❌ none installed | Official Tauri 2 docs (already consulted for the plugin list) + `clippy`/`cargo test` |
| **Accessibility** | ❌ none installed | `axe-core` in the Playwright suite, manual keyboard pass, `prefers-reduced-motion` |
| **git / GitHub Actions / release** | ❌ none installed | `tauri-action` docs; hand-written workflows |

### Parallelization (§0.4)

After M1 the desktop app and the website are independent, with clean file ownership
(`apps/desktop` vs `apps/website` vs `packages/sprites`). I'd run M8 as a separate session owning
only `apps/website` while I hold the desktop. **I won't spawn anything without your go-ahead** —
say so when you approve and I'll set it up.

---

## 6. Risks

| | Risk | Likelihood | Mitigation |
|---|---|---|---|
| R1 | **`cpal` WASAPI loopback** (§2) — cpal's loopback support on Windows is thinner than its docs suggest | High | Spike it first thing in M5. If it fights back, drop to the `wasapi` crate directly (same WASAPI loopback, explicit API). Analysis maths are crate-independent and unit-tested either way |
| R2 | **Per-pixel click-through** needs the cursor position even when Bozo doesn't have focus | Medium | Poll `GetCursorPos` from Rust at ~60 Hz (microseconds per call) and toggle `set_ignore_cursor_events`; avoids a `WH_MOUSE_LL` hook, which is an AV-flag magnet |
| R3 | **Structured output + web search** compatibility is undocumented | Medium | Already designed around it (§1 above): client tool primary, second-call classifier fallback |
| R4 | **Installer <15 MB** with NSIS + WebView2 bootstrapper | Low | Tauri NSIS typically lands 3–6 MB. Keep whisper (~75 MB) as a first-use download, never bundled. Measure in M6 and report the number |
| R5 | **SmartScreen** on an unsigned installer | Certain | Pipeline accepts a cert via secrets later; until then document "More info → Run anyway" in the website FAQ (§5.8) |
| R6 | **Full-screen detection** (hide during games/video, `docs/QA.md`) | Medium | `SHQueryUserNotificationState` + foreground-window bounds vs monitor bounds; needs real manual QA |
| R7 | **Taskbar edge cases** — left/top taskbar, auto-hide, multi-monitor, 125/150% DPI | Medium | Drive everything off the monitor work area, never hard-coded corners. It's a QA checklist line, not an assumption |
| R8 | **Art quality without the sheet** (B1) | High while B1 is open | Blocked on your answer |
| R9 | Unit-testing `speechSynthesis` and WebView2 voices | Medium | Thin injectable adapter; test the adapter, manual-QA the real voices (system voices vary per machine) |

---

## 7. Open questions

Q1 and Q4 block milestones; the rest have working defaults.

| | Question | My default if you don't answer |
|---|---|---|
| **Q1** | GitHub `owner/repo`? (**blocks M6 release + M8 download button**) | `BOZO_OWNER/bozo` behind one constant |
| **Q2** | Generate the Tauri updater keypair now? It produces a private key + password that go in **your** GitHub secrets — I'd generate it and tell you where to paste, never commit it | Scaffold the workflow with the secret names wired and leave key generation as a documented step in `RELEASE.md` |
| **Q3** | **B1**: ship me the character sheet, or draw from the written description? | Blocked — I'll start M1 on the written description only if you pick B |
| **Q4** | For M3 I need a live Anthropic key to verify streaming, web search, source chips and the emotion tool end-to-end. Use yours in a local env var (never committed, never logged), or do I build against a recorded-fixture harness and you do the live pass? | Build with fixtures + a `BOZO_DEV_API_KEY` env path so you can do the live pass yourself |
| **Q5** | Hosting for M8 — GitHub Pages or Netlify? (§2 says either) | GitHub Pages — one less account, same repo as the releases |
| **Q6** | M7 (whisper push-to-talk) is marked stretch. In scope for v1, or defer to `HANDOFF.md`? | Defer to HANDOFF; revisit if M2–M6 land early |

---

## 8. What happens on your approval

1. `corepack enable pnpm`, scaffold the workspace, commit.
2. M1 sprites → `preview.html` → **stop for your art approval** (§7's gate).
3. Then M2 onward, committing and reporting at each milestone, in the order above.

I will not `git push` at any point unless you ask (§0.5).
