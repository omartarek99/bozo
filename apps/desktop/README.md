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

The window is transparent, frameless, always on top and skipped in the taskbar,
which would normally mean it swallows every click across its whole rectangle.
Instead:

1. `PetStage` draws a frame and asks the shared player for that frame's
   silhouette (`currentMask()`).
2. It uploads the mask to Rust with `set_hit_mask`, along with the sprite's
   origin and scale, whenever the frame changes — about ten times a second.
3. A Rust thread samples the cursor at 60 Hz, converts it to sprite
   coordinates, tests the mask, and toggles `set_ignore_cursor_events`.

So only Bozo's opaque pixels catch the mouse; everything else clicks through to
whatever is underneath. The webview never learns where the cursor is on screen,
and the hot path never crosses the IPC boundary.

Placement uses the monitor **work area**, not the monitor bounds, which is what
puts Bozo on top of the taskbar and makes a left-docked, top-docked or
auto-hidden taskbar work without special cases.

## Where the logic lives

| | |
|---|---|
| `src/fsm/machine.ts` | Pure behaviour reducer. No clock, no DOM, no Tauri |
| `src/fsm/useBozo.ts` | The only place that feeds it real time and real events |
| `src/components/PetStage.tsx` | Canvas, dragging, silhouette upload |
| `src/stores/settings.ts` | Persisted settings, with migration |
| `src-tauri/src/pet.rs` | Window geometry, click-through, drag, fall |
| `src-tauri/src/sys.rs` | Win32: work area, cursor, system idle time |
| `src-tauri/src/tray.rs` | Tray icon and menu |

The machine is a pure function so "no dead ends" (§5.2) is provable rather than
hoped for: `machine.test.ts` drives every state, leaves it alone for twenty
simulated minutes, and asserts it either comes home to idle or is waiting on an
event that is shown to release it.

## Security

The webview has a strict CSP and a least-privilege capability set. Window
geometry, the cursor watch and — from M3 — the Anthropic API key and every call
that uses it stay in Rust. The key is never an IPC payload, never in the
settings file, and never logged.
