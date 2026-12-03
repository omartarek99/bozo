# Bozo — Handoff

Where the project stands, what is not finished, and what I would do next.

---

## State

Eight of the ten milestones in `BOZO_SPEC.md` are done. The app builds, installs
and runs; the website builds, tests and is ready to deploy.

| | | |
|---|---|---|
| M0 | Plan | Done |
| M1 | Sprites | Done — 17 animations / 73 frames, 13 expressions |
| M2 | Pet window | Done — click-through verified against the real Win32 window |
| M3 | Chat + Claude | Done — **never run against a live Anthropic key** |
| M4 | Voice out | Done — speech engine verified; audibility unconfirmed |
| M5 | Music | Done — loopback verified; 0.54% CPU against a 2% budget |
| M6 | Packaging | Done — signed installer, **3.29 MB** against a 15 MB budget |
| M7 | Voice in | **Not started** (stretch) |
| M8 | Website | Done — mobile Lighthouse 100/100/100/100 |
| M9 | Polish & QA | Done |

**Tests:** 61 frontend, 56 Rust (2 ignored, hardware-bound), 15 sprite, 6 site —
plus axe accessibility at 360px and 1920px on the site and a clean axe pass on
both app windows.

---

## What is genuinely unverified

Be sceptical of anything below until you have seen it yourself.

1. **No live Anthropic API call has ever been made.** Everything up to the
   network boundary is tested, and the free path was proven end to end against
   a mock endpoint, but §8's acceptance tests 3 and 4 — the Doha weather
   question and "I'm so sad today" — have not been run for real. This is the
   single biggest unknown.
2. **Nobody has heard Bozo speak.** The speech engine was driven directly and
   produced word-boundary events on a real Windows voice, so the plumbing
   works, but that sound actually leaves the speakers is unconfirmed.
3. **Nobody has watched him dance to real music.** Loopback capture is proven
   against the real device and the beat maths is tested against synthetic click
   tracks, but not against Spotify.
4. **The CPU figure was measured with nothing playing.** 0.54% is honest for an
   idle capture thread; the cost with audio flowing could be higher.
5. **The installer has never been installed.** It builds, is correctly
   per-user, and its signature verifies — but it has not been run on a clean
   machine.

`docs/QA.md` is the checklist for all of this.

---

## Blocking anything shipping

1. **The repository is a placeholder.** `BOZO_OWNER/bozo` appears in
   `apps/desktop/src-tauri/tauri.conf.json` (updater endpoint). The website
   takes its repo from the `PUBLIC_BOZO_REPOSITORY` environment variable,
   which CI sets from `github.repository`.
2. **The signing private key is not on the build machine.** It was rotated and
   lives on the admin machine. Before a release, put it in the
   `TAURI_SIGNING_PRIVATE_KEY` secret — `docs/RELEASE.md` has the steps.
   `cargo test updater::` fails loudly if the key and the configured public key
   ever disagree, which is the failure that would otherwise be invisible until
   a user complained.
3. **No licence has been chosen.** `README.md` says so.

---

## Known gaps and rough edges

- **Full-screen detection is not implemented.** §5.1 and the QA checklist want
  Bozo to hide during full-screen games and video. He does not. This is the
  largest missing behaviour.
- **M7, push-to-talk, does not exist.** Marked stretch in the spec. The design
  stands: local Whisper via `whisper-rs`, tiny.en downloaded on first use,
  audio never leaving the machine.
- **The `laptop` idle animation is serviceable rather than lovely.** It took
  two passes and still reads as a block beside him.
- **The emotion arrives late on the Claude path.** Bozo streams his reply and
  only changes expression at the end, because that is the order the model
  writes in. It is not wrong, but it is not quite the reaction the spec
  imagines.
- **No logging to a rotating file yet.** §5.8 asks for one; there is none, so
  diagnosing a user's problem means asking them to reproduce it.
- **Settings has no hotkey editor.** The hotkey is stored and used, but only
  editable by hand in `settings.json`.
- **Chat history is not migrated across schema changes.** There is one version
  and no second one yet; `migrate()` in the settings store handles settings,
  but the SQLite schema has no equivalent path.

---

## Next, in the order I would do them

1. **Run `docs/QA.md` against a real machine with a real key.** Everything else
   is guesswork until this happens.
2. **Set the repository and ship v0.1.0 as a draft.** The pipeline is built and
   untested end to end; find out now, not during a real release.
3. **Full-screen detection.** `SHQueryUserNotificationState` plus a
   foreground-window bounds check. Bozo sitting on top of a game is the most
   likely reason someone uninstalls him.
4. **The rotating log file.** The first support question will be unanswerable
   without it.
5. **M7, push-to-talk**, if the voice features prove popular.

## Further out

- **macOS.** The Rust is cross-platform-friendly but `sys.rs`, `audio.rs` and
  `media.rs` are Win32; each needs a sibling. The sprites and the FSM port for
  free.
- **More outfits.** The sprite system composes from parts, so a hat or a
  different chest plate is a new part, not a new sprite sheet.
- **A hosted key with accounts.** This would remove the onboarding step that
  loses most users, at the cost of Bozo needing a server and this project
  needing a privacy policy with teeth. The local-model path exists partly so
  this never becomes necessary.
- **Idle chatter.** He has a personality and a voice, and currently only speaks
  when spoken to.

---

## Things worth knowing before you change anything

- **The behaviour machine is pure on purpose** (`src/fsm/machine.ts`). If you
  give it a clock or a DOM, the dead-end proof in `machine.test.ts` stops
  meaning anything.
- **Chat history stores raw API content blocks, not text.** Search results
  carry an `encrypted_content` blob that must be replayed byte-identical or the
  next request is rejected. Do not "simplify" it to strings.
- **A turn ending in `set_feeling` leaves a dangling `tool_use`.** The next
  user turn must open with the matching `tool_result`; `history.test.ts` pins
  this.
- **Sprites are composed from parts, not drawn per frame.** Edit
  `src/parts.ts`, then `node tools/pack.ts`. `preview.html` shows everything.
- **Colour lives only in `palette.json`.** The pixel sources store palette keys.
- **Two Rust tests are `#[ignore]`d** because they touch real hardware: WASAPI
  loopback and the Windows credential store. Run them on a desktop with
  `cargo test -- --ignored`.
