# @bozo/desktop

The Tauri 2 desktop app: a transparent, always-on-top pixel robot that sits on
your taskbar.

## Running it

From the repo root:

```powershell
corepack pnpm --filter @bozo/desktop app:dev
```

The first run compiles the Rust side and takes a few minutes; later runs are
seconds. For the frontend alone in a normal browser tab (no window effects, no
tray):

```powershell
corepack pnpm --filter @bozo/desktop dev
```

Build the installer:

```powershell
corepack pnpm --filter @bozo/desktop app:build
```

## Tests

```powershell
corepack pnpm --filter @bozo/desktop test
```

```powershell
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
```

## How the window works

PetStage measures the full sprite canvas when the window or canvas changes
size. Rust checks the pointer against its fractional bounds at 60 Hz. The
entire canvas accepts clicks, including the treads, at every display scale.
The rest of the transparent window passes clicks to the desktop.

Placement uses the monitor **work area**, not the monitor bounds, which is what
puts Bozo on top of the taskbar and makes a left-docked, top-docked or
auto-hidden taskbar work without special cases.

## Where the logic lives

| | |
|---|---|
| `src/fsm/machine.ts` | Pure behaviour reducer. No clock, no DOM, no Tauri |
| `src/fsm/useBozo.ts` | The only place that feeds it real time and real events |
| `src/components/PetStage.tsx` | Canvas, dragging, hit bounds |
| `src/stores/settings.ts` | Persisted settings, with migration |
| `src-tauri/src/pet.rs` | Window geometry, click-through, drag, fall |
| `src-tauri/src/sys.rs` | Win32: work area, cursor, system idle time |
| `src-tauri/src/tray.rs` | Tray icon and menu |

The machine is a pure function so "no dead ends" (§5.2) is provable rather than
hoped for: `machine.test.ts` drives every state, leaves it alone for twenty
simulated minutes, and asserts it either comes home to idle or is waiting on an
event that is shown to release it.

## Two brains

Bozo thinks with either Anthropic or any OpenAI-compatible endpoint, chosen on
first run and switchable in Settings.

| | `claude.rs` | `openai.rs` |
|---|---|---|
| Cost | Billed per message | Free on a local model |
| Web search | `web_search_20260318`, 3 per message | Optional Purili lookup with numbered sources |
| Emotion | `set_feeling` strict tool call | `[mood:… action:…]` marker, filtered out of the stream |
| Key | Credential Manager | None locally; one slot for hosted endpoints |

The free path's default is Ollama on `http://localhost:11434/v1`. The same code
covers LM Studio, llama.cpp, Groq and OpenRouter — only the base URL changes.

Small models are unreliable at tool calling, which is why the emotion comes back
as a marker there. `MoodFilter` holds back any text that might be the start of
one, so the marker never appears on screen even though it streams in token by
token like everything else.

## Security

The webview has a strict CSP and a least-privilege capability set. Window
geometry, the cursor watch, both API keys and every call that uses them stay in
Rust. A key is never an IPC payload, never in the settings file, and never
logged.
