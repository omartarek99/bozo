# Bozo

A tiny pixel-art robot that lives on your Windows desktop. He idles, wanders
and dozes off, chats with you, reads his replies aloud, and dances to whatever
you're playing.

> Model K-95. Everyone calls him Bozo.

---

## What he does

| | |
|---|---|
| **Hangs out** | Sits on top of the taskbar. Wanders, sits, blinks, fixes himself with a wrench, naps after five idle minutes. Drag him anywhere and he falls back down |
| **Answers things** | Chat for free with a local model and choose Web search for answers with clickable sources. Claude is optional. |
| **Has feelings** | Reads the mood of what you said and shows it. Say something sad and he looks sad |
| **Talks** | Reads replies aloud in a Windows voice, pitched up to sound like a small robot. Off by default |
| **Loves music** | Listens to your speakers, finds the beat, dances in time, and says hello to each new track |

## Getting started

Download `Bozo_x.y.z_x64-setup.exe` from
[Releases](https://github.com/omartarek99/bozo/releases/latest). It installs
per-user, so no admin prompt.

The Windows installer is unsigned. You can compare its SHA-256 checksum with
the one on the corresponding GitHub release.

Double-click Bozo to open chat.

- **Free, on this computer.** Install and open [Ollama](https://ollama.com/download/windows).
  Pick a local model or use **Download Qwen and chat** (about 1 GB).
  Press Enter or **Send** to chat offline. **Web search** sends your current
  question to [Purili](https://puri.li/developer) and shows numbered sources.
  Both features work without an account or API key.
- **Claude.** Connect an [Anthropic API key](https://console.anthropic.com/settings/keys)
  for paid chat with automatic web search.

You can switch later in Settings.

## Privacy, briefly

Ordinary local chats stay on your computer. Web search sends only the current
question to Purili. With Claude, your message and the recent conversation
go to `api.anthropic.com`, on your own key. He listens to your **speakers**,
never your microphone, and that audio becomes a loudness number and is thrown
away. [The full version](docs/PRIVACY.md).

---

## Development

Needs [Node 22+](https://nodejs.org), [Rust](https://rustup.rs) and the MSVC
build tools (`winget install Microsoft.VisualStudio.2022.BuildTools` with the
"Desktop development with C++" workload). pnpm comes from Corepack, which ships
with Node.

```powershell
corepack pnpm install
```

```powershell
node packages/sprites/tools/pack.ts
```

```powershell
corepack pnpm --filter @bozo/desktop app:dev
```

The first run compiles the Rust side and takes a few minutes; later runs are
seconds.

### Website

From the repository root, run `corepack pnpm --filter @bozo/website dev` to meet Bozo in a browser.
For a production preview, run `corepack pnpm --filter @bozo/website build`, then
`corepack pnpm --filter @bozo/website preview`. Open the local URL printed by Astro.

The site uses the desktop atlas, player and privacy policy. A local build can serve the matching
NSIS installer from the desktop bundle directory. Published builds get their download from the
repository's latest GitHub Release. See [website deployment](docs/RELEASE.md#website) for setup.

### Tests

```powershell
corepack pnpm --filter @bozo/desktop test
```

```powershell
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

```powershell
node --test packages/sprites/src/atlas.test.ts
```

For the website, run `corepack pnpm --filter @bozo/website test:install` once and
`corepack pnpm --filter @bozo/website test`. The Playwright suite builds its own static
site under a project subpath and uses release fixtures. Set `BOZO_BROWSER_CHANNEL=chrome`
to use an installed Google Chrome instead of downloading Chromium.

To run a mobile Lighthouse audit against the production preview, use
`npx --yes lighthouse@13.6.0 http://localhost:4321/ --only-categories=performance,accessibility,seo`.

Two Rust tests are `#[ignore]`d because they touch real hardware: WASAPI
loopback capture and the Windows credential store. Run them on a desktop with
`cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml -- --ignored`.

### Layout

```
packages/sprites    All of Bozo's art, the animation data, and the sprite
                    player that both the app and the website render with
apps/desktop        The Tauri 2 app: React frontend, Rust backend
apps/website        The one-page site (M8)
docs                PLAN, PRIVACY, RELEASE, ARCHITECTURE, QA
```

Each package has its own README with the detail.

### How it fits together

The Rust side owns everything the webview must never touch: window geometry,
the cursor watch that makes Bozo click-through outside the canvas, the
audio capture, and both API keys. The webview draws and asks; it cannot reach
the network at all, because the Content Security Policy permits no outbound
host.

Bozo's behaviour is a **pure reducer** — no clock, no DOM, no Tauri — which is
why "he never gets stuck in an animation" is something the tests can prove
rather than something we hope is true.

### Releasing

See [docs/RELEASE.md](docs/RELEASE.md). Short version: set the version, tag it
`v1.0.0`, push, and GitHub Actions builds and signs the installer.

## Licence

Not yet chosen.
