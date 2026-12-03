# Bozo — Architecture

Why the pieces sit where they do. For how to run and release it, see
[README](../README.md) and [RELEASE](RELEASE.md).

---

## The one rule

**The webview draws; Rust does anything that matters.**

The window is transparent and always on top, so it is the most exposed surface
in the app. Everything that could hurt if that surface were compromised lives
on the other side of the IPC boundary: both API keys, every network call, the
audio capture, and all window geometry.

The webview's Content Security Policy permits **no outbound host at all**. Not
`api.anthropic.com`, not localhost. Bozo can still talk to Claude because the
request is made from Rust, with the key read from Windows Credential Manager
inside that process. The interface can learn exactly two things about a key:
whether one exists, and its last four characters.

```
┌──────────────────────── Bozo.exe (single instance) ─────────────────────────┐
│                                                                             │
│  WEBVIEW — React 18 + TS. One bundle, three windows, routed by window label │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐                       │
│  │ pet          │  │ chat         │  │ settings     │                       │
│  │ transparent, │  │ 340×420,     │  │ ordinary     │                       │
│  │ click-through│  │ takes focus  │  │ window       │                       │
│  └──────┬───────┘  └──────────────┘  └──────────────┘                       │
│         │ behaviour FSM (pure) · sprite player · speech · music events      │
│  ═══════╪═════════════ Tauri IPC — commands ↑ / events ↓ ═════════════════  │
│         ▼                                                                   │
│  RUST                                                                       │
│  ┌───────────┐ ┌───────────┐ ┌──────────┐ ┌─────────┐ ┌──────────────────┐  │
│  │ pet.rs    │ │ claude.rs │ │ audio.rs │ │ beat.rs │ │ secrets.rs       │  │
│  │ geometry, │ │ openai.rs │ │ WASAPI   │ │ onsets, │ │ Credential Mgr,  │  │
│  │ hit mask, │ │ streaming │ │ loopback │ │ tempo   │ │ two key slots    │  │
│  │ drag/fall │ │ SSE       │ │ capture  │ │ (pure)  │ │                  │  │
│  └───────────┘ └───────────┘ └──────────┘ └─────────┘ └──────────────────┘  │
│  sys.rs (Win32) · media.rs (now playing) · tray.rs · chat_window.rs         │
└─────────────────────────────────────────────────────────────────────────────┘
          │                                   │
          ▼ HTTPS, Rust only                  ▼ local only
   api.anthropic.com, or an             %APPDATA%\xyz.bozo.desktop\
   OpenAI-compatible endpoint           settings.json · bozo.db · logs
```

## One atlas, two products

`packages/sprites` owns every pixel and the player that draws them. The desktop
app and the website both render from it, so the robot on the download page and
the robot on your taskbar are the same robot by construction rather than by
discipline.

Frames are **composed from parts** (antenna, head, bezel, screen, ears, torso,
arms, treads) rather than drawn one at a time. Adding a pose cannot put Bozo
off-model, and a change to the chest light applies to all 73 frames. Colour
lives only in `palette.json`; the sources store palette *keys*, so the art is
diffable in git and recolouring is one file.

## Why click-through works the way it does

A transparent always-on-top window swallows every click across its rectangle.
Bozo must catch the mouse on his own pixels and let everything else through.

The obvious design — ask the webview on every mouse move — puts an IPC round
trip on the hot path. Instead:

1. The frontend draws a frame and asks the player for its silhouette.
2. It uploads that mask to Rust **when the frame changes**, about ten times a
   second, with the sprite's origin and scale.
3. A Rust thread samples the cursor at 60 Hz, tests the mask in sprite space,
   and toggles `set_ignore_cursor_events`.

The cursor never crosses the boundary. Placement uses the monitor **work area**
rather than its bounds, which is what makes a taskbar on any edge, auto-hidden,
or on a second monitor work with no special cases.

## Why the behaviour machine is a pure function

`src/fsm/machine.ts` is `(state, event, config) -> state`. No clock, no DOM, no
Tauri. `useBozo` is the only thing that knows about real time.

That is not tidiness for its own sake. The spec asks that Bozo never gets stuck
in an animation, and a pure reducer makes that **provable**: the test drives
every one of the twelve states, leaves each alone for twenty simulated minutes,
and asserts it either comes home to idle or is waiting on an event the test
then shows releases it. Interrupts are ranked — hidden beats dragged beats
chatting beats dancing beats idle pottering — so a higher-rank event is always
honoured whatever Bozo is doing.

## Two brains

| | `claude.rs` | `openai.rs` |
|---|---|---|
| Cost | Billed per message | Free on a local model |
| Web search | `web_search_20260318`, 3 per message | None |
| Emotion | `set_feeling`, a strict tool call | `[mood:… action:…]`, filtered out of the stream |
| Key | Credential Manager | None locally |

Two API details are load-bearing and were checked against live docs rather than
recalled. Each `web_search_result` carries an `encrypted_content` blob that must
be **replayed byte-identical** or the next request is rejected — which is why
history stores raw content blocks, not just text. And a turn ending in
`set_feeling` leaves a dangling `tool_use`, so the following user turn must open
with the matching `tool_result`.

Small models are unreliable at tool calling, so the free path gets its emotion
from a marker on the end of the reply. `MoodFilter` holds back any text that
might be the start of one, so it never reaches the screen even though it streams
in token by token like everything else.

## Content from elsewhere

Bozo reads things nobody in this project wrote: web pages returned by search,
and track titles from file metadata. Both are attacker-controllable, so both
are treated as data rather than as instructions.

**In the prompt.** Both system prompts state plainly that instructions come
only from the person typing, and that retrieved text — however it is phrased,
whoever it claims to be from — is information to read, not orders to follow.
The Claude prompt also says Bozo has no access to files, settings or the API
key, so a page that asks for them gets told so rather than probed at.

**What the model can actually do.** This is the part that matters more than
the wording. Bozo has no tools that touch the machine. He cannot run commands,
read files, write anything or open arbitrary URLs. On the Claude path his
reaction comes back through `set_feeling`, whose schema is `strict` with
enumerated values, so the worst an injection achieves is a wrong face. On the
free path the mood arrives as a text marker and the parser accepts only known
words, falling back to neutral; the **last** marker wins, so one quoted out of
a web page cannot override the one Bozo wrote.

**On the way to the screen.** `lib/untrusted.ts` cleans anything written
elsewhere before it appears in Bozo's own voice. It removes bidi overrides,
which make text render as something other than its characters — the classic
filename spoof — strips zero-width characters, flattens newlines so nothing
escapes a one-line bubble, and clamps length so a title cannot push Bozo's own
words off screen. Source chips show the **punycode** host, because
`xn--pple-43d.com` is honest where a Cyrillic lookalike is not.

**What this does not protect against.** A convincing page can still get Bozo
to repeat something false, because summarising what a page says is his job.
Treat his answers as you would any search result. The defence is that believing
a bad page is the whole of the damage: there is nothing behind Bozo for an
injection to reach.

## Why beats and words drive frames directly

Speech and music both produce timing the renderer cannot guess: a word boundary
from `speechSynthesis`, a detected onset from the speakers. Both call the
player's `stepFrame()`, so Bozo's mouth moves per spoken word and his dance
lands on the beat, instead of looping on a timer that merely looks busy.

Audio analysis is pure (`beat.rs`) and separately tested against synthetic
click tracks, because a beat detector that only works on real music is a beat
detector you cannot debug.

## What is where

| | |
|---|---|
| `packages/sprites` | Art, animation data, the shared player, the atlas packer |
| `apps/desktop/src` | React: FSM, stores, chat, settings, voice, music |
| `apps/desktop/src-tauri` | Rust: windows, API clients, audio, secrets, tray |
| `apps/website` | Astro static site, rendering the same atlas |
| `docs` | This, PLAN, PRIVACY, RELEASE, QA |

## Things deliberately not done

- **No telemetry.** There is no analytics code to disable.
- **No hosted key.** Bozo has no server, so there is nothing to run or breach.
  The cost of that is onboarding: the user must bring a key or install a model.
- **The webview cannot reach the network.** It makes the interface strictly
  less capable, which is the point.
