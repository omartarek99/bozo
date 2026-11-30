# Bozo — Privacy

What Bozo does with your data, in plain terms. This describes the software as
built; anything not yet implemented is marked as such.

**Short version:** Bozo has no servers. There is no account, no telemetry, and
no analytics. The only thing that ever leaves your computer is the text of a
conversation you started — and if you run a local model, not even that.

---

## Which brain you chose changes this page

Bozo can think in two ways, and you pick one on first run.

| | Where your messages go | Cost |
|---|---|---|
| **A local model** (Ollama, LM Studio) | **Nowhere.** They never leave the computer | Free |
| **Claude** | `api.anthropic.com`, on your own key | Billed to you |
| **A hosted endpoint you chose** (Groq, OpenRouter, your own gateway) | That provider, on your own key | Their terms |

Settings always shows which one is active.

### If you run a local model

Nothing leaves your computer at all. Bozo talks to a program already running
on your own machine — by default Ollama on `http://localhost:11434` — and that
program does the thinking locally. No key, no account, no network request
leaves the machine, and it works with the internet unplugged.

The tradeoff is stated on the setup screen: Bozo **cannot search the web** this
way, because web search is a service Anthropic runs. He is instructed to say he
cannot look something up rather than guess at it.

If you point Bozo at a *hosted* OpenAI-compatible endpoint instead, your
messages go to whoever runs it, under their privacy terms, not this document's.

## What leaves your computer on the Claude path

**Only this:** when you send Bozo a message, the following goes to
`api.anthropic.com` and nowhere else:

- the text you typed
- up to the last 20 messages of that conversation, for context
- Bozo's system prompt (his personality and today's date)
- your Anthropic API key, as the request's authentication header

That's the complete list. Anthropic's handling of it is governed by their
own terms and privacy policy, and the usage is billed to your account.

**Web search.** Bozo can search the web to answer a question, capped at three
searches per message. The search runs on Anthropic's infrastructure, not from
your computer, so search engines never see your IP address. Your question — or
a query derived from it — is what gets searched.

**Nothing else is transmitted.** Not your username, not your machine name, not
what else is open, not what music is playing, not how often you use the app.
Bozo contacts exactly one host, `api.anthropic.com`, and the webview's Content
Security Policy blocks it from contacting any host at all.

## Your API key

Stored in **Windows Credential Manager** under `xyz.bozo.desktop`, through the
operating system's own credential API. There are two slots — one for Anthropic,
one for a hosted OpenAI-compatible endpoint — and a local model uses neither.

- It is written and read only by Bozo's Rust process.
- It is never sent to the part of Bozo that draws the window, so a bug in the
  interface cannot leak it.
- It is never written to the settings file, and never written to a log.
- The interface can learn only two things about it: whether one exists, and its
  last four characters, so a settings field can show `····EEEE`.

Remove it at any time from Settings, or from Windows Credential Manager
directly (Control Panel → Credential Manager → Windows Credentials).

## What stays on your computer

| | Where | Notes |
|---|---|---|
| Chat history | `bozo.db`, SQLite, in Bozo's app data folder | The most recent 200 messages. "Clear history" deletes them immediately |
| Settings | `settings.json`, in Bozo's app data folder | Scale, activity level, voice and music toggles, window position. No secrets |
| Logs | app data folder | Diagnostics only: no message content, no keys |

None of these are synced, uploaded or shared.

## Voice

**Speaking.** Bozo reads his replies aloud using the voices already installed
in Windows, through the system speech engine. It is off until you turn it on,
in the chat panel or in Settings.

Nothing is uploaded for this. Bozo hands the reply text to Windows and Windows
produces the sound. Which voices exist, and whether any particular one uses an
online service, is a Windows setting rather than a Bozo one — the voices listed
in Settings are whatever your machine reports. The startup beep is synthesised
on the spot, not a file.

One thing worth knowing: what gets spoken is a tidied version of the reply.
URLs are read as the word "link" and code blocks are announced rather than
recited, because otherwise a search answer takes half a minute of punctuation
to read out. The text on screen is never changed.

**Listening (M7, optional, not yet built).** The design commitment: speech
recognition runs entirely on your computer with a local Whisper model
downloaded on first use. Recorded audio is never uploaded and never written to
disk. If that ever stops being true, this document changes first.

## Music reactions

Bozo listens to your computer's audio output so he can dance in time to it.

**What he listens to.** The **output** device — what your speakers are
playing — captured through Windows loopback. **Never your microphone.** Bozo
does not open, and does not ask for, any recording device. Settings names the
exact output device he is listening to.

**What happens to the sound.** Each 21-millisecond slice is reduced to a single
loudness number, used to decide whether a beat just landed, and then discarded.
No audio is buffered beyond that slice, and none of it is **recorded, written
to disk, or sent anywhere**. There is no code in Bozo that can save or transmit
audio — what leaves the audio thread is three numbers: loudness, whether a beat
landed, and an estimated tempo.

**Track names.** Bozo reads the title and artist from the Windows media
session — the same information the volume flyout shows, published by Spotify,
your browser and so on — so he can say "Ooh, *{title}*!". Read-only: he never
controls playback, and the track name never leaves your computer.

**Switching it off.** The toggle in Settings, or "Music reactions" in the tray,
**stops the capture thread and releases the device**. It does not idle in the
background. You can confirm this in Windows: the microphone-and-speaker
indicator for Bozo disappears.

## Children and sensitive use

Bozo relays whatever you type to a general-purpose AI model. He is not a
counsellor, a doctor or a lawyer, and he is not designed for children.

## Changes

This file is versioned with the source. Its history is the honest record of
what changed and when.

**Questions or something that looks wrong:** open an issue on the repository.
