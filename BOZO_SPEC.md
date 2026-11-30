# BOZO — Desktop Companion + Download Website
### Build spec for Claude Code (read this whole file before writing any code)

---

## 0. Your role and how to work

You are a **senior full-stack + desktop software engineer** building a production-quality product, not a demo. Work in this order:

1. **Plan first.** Start in plan mode. Read this entire spec, inspect `reference/`, then produce `docs/PLAN.md` with: architecture diagram (text), repo layout, milestones, risks, and open questions. **Stop and show me the plan before writing code.**
2. **Use every relevant skill.** Before each milestone, list the skills available in this environment (run `/skills` or check `.claude/skills/` and `~/.claude/skills/`) and load the ones that apply. At minimum, look for and use skills for: **frontend design / UI**, **web app testing**, **pixel art / image / sprite work**, **Tauri / Rust / desktop**, **Claude API / Anthropic SDK**, **git / GitHub Actions / release**, **accessibility**, and **security review**. If a skill needed for a step isn't installed, say so in one line and continue with best practice.
3. **Check the docs. Don't guess.** Look up current versions in the official docs for: Tauri 2 plugins, the Anthropic Messages API, the **web search tool** (its exact `type` / version string), and model names. Never hard-code an API detail from memory without checking it.
4. **Parallelize where it helps.** The desktop app and the website are independent after Milestone 1. Use subagents, or an agent team if one is enabled, with clear file ownership: one owns `apps/desktop`, one owns `apps/website`, one owns `packages/sprites`, and a read-only reviewer.
5. **Commit after every milestone** with clear messages. Never commit secrets. Never `git push` unless I ask.
6. At the end of each milestone, write a short status: what works, how to run it, what's next.

---

## 1. Product summary

**Bozo** is a tiny pixel-art robot that lives on the user's Windows desktop. Bozo sits on top of the other windows, plays idle animations, chats with the user (powered by Claude, with live web search), reacts emotionally to what the user says, can speak replies out loud, and dances to music playing on the computer.

Bozo ships as a **downloadable Windows installer (.exe)**. A **one-page pixel-art website** in the same robotic style presents Bozo and links to the download.

**Character:** Bozo is the teal/white robot in `reference/character-sheet.jpg`. It has an antenna with a glowing tip, a dark screen face with yellow pixel eyes, headphone-style ear pieces, a small chest light and tank treads. The product name and on-screen name is **Bozo**. The "K-95" label on the sheet is a model-number easter egg, used on the website and the About screen only.

Personality: cheerful, a little clumsy, curious and helpful. Short, playful replies with light robot flavor ("Beep! Found it."). Never mean, and never overdoes the gimmick.

---

## 2. Tech stack (fixed — don't change it without asking)

| Area | Choice | Why |
|---|---|---|
| Desktop shell | **Tauri 2** (Rust backend + WebView2) | Installer around 10 MB instead of about 100 MB with Electron, low RAM, native APIs |
| Desktop UI | **React 18 + TypeScript + Vite** | |
| Sprite rendering | **HTML Canvas 2D**, `imageSmoothingEnabled = false`, integer scaling | Crisp pixels |
| State | **Zustand** for UI state; an explicit **finite state machine** (XState or a hand-written typed FSM) for Bozo's behavior | |
| AI | **Anthropic Messages API** through the official TypeScript SDK, called **from the Rust side or a Tauri command**, never with the key exposed to the webview. Default model `claude-haiku-5-5` (fast and cheap); `claude-sonnet-5-5` as a setting. Use the **server-side web search tool** (check the current tool type string in the docs). | |
| Secrets | API key stored in **Windows Credential Manager** via the Rust `keyring` crate | |
| Voice out (TTS) | **Web Speech API `speechSynthesis`** with system voices, pitch and rate tuned to sound robotic, plus a short pixel "beep" before each line | Free, offline, no extra download |
| Voice in (STT) | **Stretch goal (M7):** push-to-talk with local `whisper.cpp` (`whisper-rs`, tiny.en model, downloaded on first use) | |
| System audio | Rust: **`cpal` WASAPI loopback** capture of the default output device, then RMS energy plus onset/beat detection | Music reactions |
| Now playing | Rust: Windows **`GlobalSystemMediaTransportControlsSessionManager`** via the `windows` crate (title, artist, playing/paused) | |
| Local storage | Settings in JSON (`tauri-plugin-store`); chat history in SQLite (`tauri-plugin-sql`), last 200 messages | |
| Tauri plugins | `global-shortcut`, `autostart`, `store`, `sql`, `updater`, `opener`, `single-instance`, tray icon | |
| Website | **Astro** (static) + TypeScript + vanilla CSS; no UI framework unless needed | Fast, simple to host |
| Hosting | Website on **GitHub Pages or Netlify**; installers on **GitHub Releases** | |
| CI/CD | **GitHub Actions**: `tauri-action` on `windows-latest` builds the installer, uploads it to a Release and generates the updater `latest.json`; a second workflow deploys the website | |
| Tests | Vitest (TypeScript), `cargo test` (Rust), Playwright (website) | |
| Lint/format | ESLint + Prettier, `cargo fmt` + `clippy` | |

**Target OS:** Windows 10 (version 1809 or later) and Windows 11, x64. Keep the code cross-platform-friendly, but macOS and Linux builds are out of scope for v1.

---

## 3. Repository layout (monorepo, pnpm workspaces)

```
bozo/
├─ apps/
│  ├─ desktop/            # Tauri app (src/ = React, src-tauri/ = Rust)
│  └─ website/            # Astro site
├─ packages/
│  └─ sprites/            # Single source of truth for all Bozo art + animation data
│     ├─ src/*.aseprite or *.png   # editable source frames
│     ├─ dist/bozo-sheet.png       # packed sprite atlas
│     ├─ dist/bozo-anims.json      # frame rects, durations, anchors
│     └─ player/                   # tiny TS sprite player used by BOTH apps
├─ reference/             # character-sheet.jpg + design reference screenshots
├─ docs/                  # PLAN.md, ARCHITECTURE.md, PRIVACY.md, RELEASE.md
└─ .github/workflows/
```

The **same sprite atlas and player** power the desktop pet and the website, so Bozo looks and moves the same everywhere.

---

## 4. Sprites and animation (do this first; everything depends on it)

The character sheet is an AI-generated **reference image**, not a clean sprite sheet. It's a JPG with uneven sizes and some artifacts. **Redraw Bozo as clean pixel art** that matches the reference faithfully: proportions, palette, antenna, ear pieces, treads and chest light.

**Format**
- Base frame **48×48 px**, transparent PNG, with the anchor point at the bottom center (the treads).
- Limited palette pulled from the reference (about 12–16 colors). Save it as `packages/sprites/palette.json`.
- Display at integer scale (default **3×**; user setting 2×/3×/4×). Never smooth or blur.
- **Two layers:** a *body* layer (pose) plus a *face* layer (the screen expression), drawn on top at a per-frame face anchor. Any expression can then combine with any pose, e.g. a happy face while walking.

**Face expressions** (from the sheet): `neutral` (two yellow bars), `happy ^‿^`, `surprised O_O`, `sad T_T`, `sleepy z_z`, `squint >_<`, `angry`, `annoyed -_-`, `thinking`, plus `blink` (2 frames) and `loading` (a scanning line, used while Claude is thinking).

**Body animations** (from the sheet, plus additions):

| Animation | Frames | Notes |
|---|---|---|
| `idle` | 4, loop | Gentle 1px bob; antenna tip pulses |
| `walk_right` / `walk_left` | 6, loop | Left is a mirrored right; treads roll |
| `wave` | 4 | Greeting and goodbye |
| `sit` | 3 in, then loop | Relaxed |
| `jump` | 5 | With a shadow on the ground |
| `point` | 3 | Used when presenting search results |
| `think` | 4, loop | Hand on chin; used while waiting for Claude |
| `sleep` | loop | Sitting, floating "z" particles |
| `pickup` | 6 | Lifts the tiny crate (easter egg / random idle) |
| `dance` | 8, loop | **New.** Head bob plus arm swing; frame timing driven by detected beats |
| `listen` | loop | **New.** Ear pieces glow and the antenna blinks to the music |
| `drag` | 2 | Dangling while the user drags Bozo |
| `fall_land` | 3 | Dropped from a drag: squash and recover |
| `talk` | 2-frame mouth/screen flicker | While TTS is speaking |

Props from the sheet: a crate, a wrench and a mini laptop. Use them for random idle moments (fixing himself with the wrench, typing on the laptop while a search runs).

Export a sprite **preview page** (`packages/sprites/preview.html`) that plays every animation and expression, so I can check the art before you continue.

---

## 5. Desktop app — exact requirements

### 5.1 The pet window
- A transparent, frameless, **always-on-top** window that is skipped in the taskbar and sized just around Bozo plus speech-bubble space.
- **Click-through on transparent pixels.** Only Bozo's opaque pixels and open UI panels catch the mouse. Do a per-pixel hit test against the current frame's alpha, and toggle `set_ignore_cursor_events` as the cursor moves.
- By default Bozo **stands on top of the taskbar** (use the work area from the monitor API) in the bottom-right. Multi-monitor and DPI-aware.
- **Draggable** anywhere. When released in mid-air, he falls back down (`fall_land`). The last position is remembered.
- Never steals focus from the user's active app unless the chat is open.

### 5.2 Behavior state machine
States: `Idle`, `Wandering`, `Sitting`, `Sleeping`, `Greeting`, `Listening` (to the user typing), `Thinking` (waiting for Claude), `Talking`, `Reacting` (an emotion), `Dancing` (music), `Dragged`, `Hidden`.
- **Idle loop:** every 8–20 s (random), pick a weighted random action: walk a short distance along the taskbar, sit, look toward the mouse cursor, blink, use the wrench, pick up the crate (rare).
- **Sleepy:** after 5 min with no user input (system idle time from Rust), go to `sleep`. Wake with a `surprised` face when the user moves the mouse near him.
- **Greeting:** `wave` + `happy` on app start and the first time each day.
- **Hover:** looks at the cursor. **Click:** a small jump and a random short line. **Double-click:** opens the chat.
- All transitions are interruptible and must never leave Bozo stuck in an animation.

### 5.3 Chat box
- Opens with a double-click on Bozo, the tray menu, or the global hotkey **Ctrl+Shift+B** (configurable).
- A small pixel-styled panel (about 340×420) attached next to Bozo that flips sides near screen edges. It has a scrolling history, an input field, Send, a mic button (only if STT is enabled) and a speaker toggle.
- **Streams** responses token by token. Bozo plays `think` / `loading` while waiting and `talk` while text streams.
- When web search is used, show **sources** as small pixel "link chips" that open in the default browser. Bozo plays `point` when presenting them.
- Short answers also appear in a **speech bubble** above Bozo, so the chat doesn't have to stay open.
- Esc closes the panel. History persists (last 200 messages) and has a "Clear history" button.

### 5.4 AI behavior (Claude)
- Every reply comes back as structured output: `{ "reply": string, "emotion": "happy|surprised|sad|sleepy|angry|annoyed|thinking|neutral|excited", "action": "none|wave|jump|dance|point|sit" }`. Use tool/JSON output so it's reliable, and fall back to `neutral` + `none` if parsing fails.
- Bozo **reacts emotionally to the user's message**: the `emotion` goes to the face layer and the `action` goes to the body.
- Web search is always available as a tool, and Claude decides when to use it. Cap at 3 searches per message.
- System prompt: Bozo's personality (section 1), today's date, short answers by default (2–4 sentences) unless the user asks for detail, and cite sources when search was used.
- Send the last 20 messages as context.
- **Errors:** no key means a friendly onboarding bubble; offline means a `sad` face and "My antenna can't reach the internet"; a rate limit or 5xx means retry with backoff and then a clear message. Never crash.

### 5.5 Voice
- **TTS (required):** a toggle in the chat panel and in settings, off by default. Bozo speaks each reply with `speechSynthesis`. The user picks a voice from the installed system voices; default pitch is about 1.4 and rate about 1.05 for a robotic feel. A short 8-bit beep sound plays before speaking. The `talk` animation is synced to the `onboundary` / `onend` events. A Stop button cancels speech.
- **STT (stretch, M7):** hold the mic button (or a hotkey) to talk. Local Whisper does the transcription, the text fills the input, and it auto-sends. The model downloads on first use with a progress bar. Audio never leaves the machine.

### 5.6 Music reactions
- A Rust background thread captures **system output audio via WASAPI loopback** (not the microphone). It computes RMS energy and onset/beat detection and estimates BPM, then emits events to the frontend at about 30 Hz at most.
- When sustained music is detected (energy above a threshold for 3 s or more, or the media session reports `Playing`), Bozo goes to `Dancing`. Frame timing follows the beats, the antenna flashes on beats, and the ear pieces glow with the volume level.
- When a track starts, read the **now-playing** title and artist from the Windows media session and show a bubble: "♪ Ooh, *{title}*! Beep-boop!" (at most once per track).
- Music stops → after 4 s, back to idle with a contented `happy` face.
- A setting turns music reactions off entirely. When it's off, the audio thread **stops**.
- **Privacy:** audio is analyzed in memory only. It is never recorded, stored or sent anywhere. Say this in Settings and in `docs/PRIVACY.md`.
- Budget: under 2% CPU on a mid-range laptop while analyzing.

### 5.7 Tray, settings and onboarding
- **Tray icon** (Bozo's head). Menu: Chat, Hide/Show Bozo, Mute voice, Music reactions on/off, Settings, About, Quit.
- **Settings window** (pixel-styled):
  - Anthropic API key (masked, with a Test button), model choice
  - Voice: on/off, voice picker, pitch, rate
  - Music reactions on/off and sensitivity
  - Scale 2×/3×/4×, always on top, start with Windows, hotkey
  - Behavior: activity level (calm / normal / hyper), sleep timeout
  - Clear chat history; reset position
- **First run:** Bozo drops in, waves, and walks the user through pasting an Anthropic API key, with a link to console.anthropic.com and a note that usage is billed to their own account. The key is validated with a tiny test call and stored in Credential Manager.
- **Single instance** only. **Auto-update** via the Tauri updater with GitHub Releases, signed update artifacts, and a prompt before installing.

### 5.8 Non-functional requirements
- **Installer:** NSIS `.exe` (`Bozo_Setup_x.y.z_x64.exe`) under 15 MB. Per-user install, with no admin rights needed. A WebView2 bootstrapper is included.
- **Performance at idle:** under 1% CPU and under 120 MB RAM. Pause rendering when Bozo is hidden or the screen is locked.
- **Security:** strict CSP. The API key never reaches the webview or the logs. No telemetry. Only call `api.anthropic.com`.
- **Accessibility:** the chat is fully keyboard-operable, readable font sizes (pixel font for headings, a readable pixel-ish font for body text), and a "reduce motion" option.
- **Logging:** rotating log file in the app data folder, with no message content or keys.
- **Code signing:** set up the pipeline so a certificate can be added later. Until then, document the SmartScreen "More info → Run anyway" step on the website FAQ.

---

## 6. Website — exact requirements

### 6.1 Design direction
- **Reference:** https://www.wizardshock.xyz/?ref=onepagelove (plus any screenshots in `reference/website/`). Open it and study it; use the built-in browser or browser tools if available. Borrow its **structure and feel**: a minimal one-page site, a bold logo-led hero with a short lore heading, then a sequence of large character showcase blocks with **animated pixel sprites** as the stars, each with a short playful description, very little navigation, and a simple footer. **Do not copy its art, logo or text.**
- **Aesthetic:** robotic + pixel art, matching Bozo's palette. Use a dark "terminal/screen" background with the teal and yellow accents from the sprite palette, pixel borders (CSS `box-shadow` steps or `border-image`), chunky pixel buttons with a press-down state, subtle scanline/CRT overlay (it can be turned off, and respects `prefers-reduced-motion`), and pixel fonts (e.g. "Press Start 2P" or "Silkscreen" for headings, "VT323" or similar for body text, self-hosted).
- Use the **live sprite player** from `packages/sprites`: Bozo animates on the page rather than appearing in static screenshots.

### 6.2 Sections (in order)
1. **Nav (minimal):** Bozo logo wordmark, links to Features · FAQ · GitHub, and a small **Download** button.
2. **Hero:** big pixel logo "BOZO", a tagline ("A tiny robot buddy for your desktop."), Bozo walking in and waving, a primary **Download for Windows** button with version and size, and a secondary "See what he can do" link.
3. **Feature showcase:** alternating large blocks in the Wizardshock style, each with a live sprite animation plus a short playful copy:
   - Hangs out (idle / sit / sleep)
   - Answers anything (chat + web search; `point` + `think`)
   - Has feelings (expression carousel cycling through every face)
   - Talks back (voice; `talk` animation + a "play sample" beep)
   - Loves music (`dance`; a hover or click demo makes him dance to a built-in chiptune loop, muted until clicked)
4. **"Boot sequence" / how it works:** 3 steps as terminal-style lines: Download → Paste your Claude API key → Say hi.
5. **Interactive toy:** a small sandbox where visitors click buttons to trigger Bozo's animations and expressions.
6. **FAQ:** Is it free? (The app is free; AI usage uses your own Anthropic key.) Is my data private? (Audio is processed locally; chats go only to Anthropic.) Windows SmartScreen warning? Which Windows versions? How do I uninstall?
7. **Footer:** © Bozo, a K-95 model-number easter egg, links to GitHub, Privacy and the Releases page.

### 6.3 Download button logic
- At build time **and** on the client, fetch the latest release from the GitHub API (`/repos/{owner}/{repo}/releases/latest`). Show the version, file size and release date, and link directly to the `.exe` asset. If that fails, link to the Releases page.
- Detect the OS. On non-Windows, show "Windows only for now" and offer a "notify me" mailto link or the GitHub watch link.

### 6.4 Website non-functional
- Static output; Lighthouse **≥ 95** for Performance, Accessibility and SEO on mobile.
- Fully responsive (360 px to 1920 px) with integer sprite scaling at every breakpoint.
- Open Graph image (a pixel Bozo banner), favicon (Bozo's head) and meta tags.
- `prefers-reduced-motion` stops looping animations and the scanlines.

---

## 7. Milestones (stop after each and report)

| # | Milestone | Done when |
|---|---|---|
| M0 | **Plan** | `docs/PLAN.md` approved by me |
| M1 | **Sprites** | Atlas, JSON and shared player built; `preview.html` shows every animation and face; I approve the look |
| M2 | **Pet window** | Transparent, click-through, on the taskbar, draggable, idle FSM, tray, single instance |
| M3 | **Chat + Claude** | Key onboarding, streaming chat, web search with sources, emotion/action reactions, history |
| M4 | **Voice out** | TTS toggle, voice picker, talk sync, beep |
| M5 | **Music** | Loopback capture, beat-synced dance, now-playing bubbles, toggle, CPU budget met |
| M6 | **Packaging** | Signed-update-ready NSIS installer under 15 MB, autostart, updater, GitHub Actions release on tag `v*` |
| M7 | **Voice in (stretch)** | Push-to-talk with local Whisper |
| M8 | **Website** | All sections, live sprites, download logic, Lighthouse targets, deploy workflow |
| M9 | **Polish & QA** | Bug bash, reviewer pass (security + accessibility), README, PRIVACY, RELEASE docs |

---

## 8. Testing and acceptance

- **Unit tests:** FSM transitions (no dead ends), beat detector on sample audio buffers, structured-reply parser plus its fallback, settings migrations.
- **Rust tests:** audio analysis maths; credential store round-trip (behind a feature flag).
- **Playwright** for the website: download button resolves to a `.exe`, the sandbox triggers animations, no console errors, axe accessibility check passes.
- **Manual QA checklist** in `docs/QA.md`, covering: multi-monitor, 125%/150% DPI, taskbar on the left or top, auto-hidden taskbar, full-screen apps (Bozo should hide during full-screen games and video), sleep/wake, no internet, bad API key, Spotify/YouTube/VLC music detection, uninstall leaves nothing behind except the user's opted-in data.

**The final product is accepted when:**
1. Running `Bozo_Setup_x.y.z_x64.exe` on a clean Windows 11 PC installs without admin rights, and Bozo appears on the taskbar and waves.
2. Bozo idles, wanders, sits and sleeps on his own without ever getting stuck.
3. Asking "what's the weather in Doha today?" triggers a web search, gives a short answer with source chips, and Bozo shows a fitting expression.
4. "I'm so sad today" makes Bozo look sad, and his reply is kind.
5. With voice on, Bozo reads replies aloud and his screen animates while he speaks.
6. Playing music in Spotify or YouTube makes Bozo dance in time and comment on the track title.
7. The website is live, matches the pixel-robot style, animates Bozo, and its Download button fetches the latest installer from GitHub Releases.
8. All CI workflows pass, and no secrets are in the repo.

---

## 9. Deliverables

- The `bozo/` monorepo with all source code, tests and CI.
- A GitHub Release `v1.0.0` with `Bozo_Setup_1.0.0_x64.exe` and the updater `latest.json` (I'll push and tag; give me the exact commands).
- The deployed website (or exact deploy steps if it needs my account).
- Docs: `README.md` (dev setup, build, release), `docs/ARCHITECTURE.md`, `docs/PRIVACY.md`, `docs/RELEASE.md`, `docs/QA.md`.
- A short `HANDOFF.md`: what's done, known issues, and the top next ideas (macOS build, more outfits, a shared hosted key with accounts, and so on).

**Begin with M0: read `reference/`, check the docs mentioned above, list the skills you'll use, and write `docs/PLAN.md`. Don't write app code until I approve the plan.**
