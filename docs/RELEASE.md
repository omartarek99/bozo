# Releasing Bozo

Tagging is the whole process. `.github/workflows/release.yml` builds the
installer on a Windows runner, signs the update artifacts and opens a draft
release.

---

## One-time setup

### 1. Point Bozo at your repository

The repository is a placeholder until you set it. Replace `BOZO_OWNER/bozo` in:

- `apps/desktop/src-tauri/tauri.conf.json` → `plugins.updater.endpoints`

That URL is where running copies of Bozo look for updates. The workflow itself
needs no change — it uses `${{ github.repository }}` automatically.

### 2. Add the signing secrets

The updater only installs releases signed with your private key. Without these
secrets the build still succeeds, but `latest.json` carries no signature and
every installed copy will **refuse** the update.

The keypair already exists, generated outside the repository:

| | |
|---|---|
| Private key | `C:\Users\admin\.bozo-keys\bozo-updater.key` |
| Public key | `C:\Users\admin\.bozo-keys\bozo-updater.key.pub` |
| Public key in config | already pasted into `tauri.conf.json` |

In **Settings → Secrets and variables → Actions → New repository secret**, add:

| Secret | Value |
|---|---|
| `TAURI_SIGNING_PRIVATE_KEY` | the entire contents of `bozo-updater.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | empty (the key was generated without one) |

```powershell
Get-Content C:\Users\admin\.bozo-keys\bozo-updater.key | Set-Clipboard
```

**Back up that private key somewhere safe.** Lose it and you cannot ship
another update to anyone who already installed Bozo — they would have to
uninstall and reinstall by hand. It is deliberately outside the repository so
it can never be committed.

To generate a fresh pair instead:

```powershell
cd apps\desktop; corepack pnpm exec tauri signer generate -w $HOME\.bozo-keys\bozo-updater.key --password "" --ci
```

Then copy the new `.pub` contents into `plugins.updater.pubkey`.

---

## Shipping a version

### 1. Set the version

It lives in `apps/desktop/src-tauri/tauri.conf.json`. The workflow **fails the
build** if the tag and that version disagree — a mismatch would produce an
installer whose updater never offers itself, which is a miserable thing to
discover after release.

```powershell
cd C:\Users\admin\Downloads\bozo; node -e "const f='apps/desktop/src-tauri/tauri.conf.json',j=require('fs');const c=JSON.parse(j.readFileSync(f,'utf8'));c.version='1.0.0';j.writeFileSync(f,JSON.stringify(c,null,2)+'\n')"
```

### 2. Commit, tag and push

```powershell
git add -A; git commit -m "Release v1.0.0"
```

```powershell
git tag v1.0.0
```

```powershell
git push origin main --tags
```

### 3. Publish the draft

The workflow opens the release as a **draft** so you can read it before anyone
gets it. On the repository's Releases page, check that both of these are
attached, then press **Publish release**:

- `Bozo_1.0.0_x64-setup.exe`
- `latest.json`

Publishing is what makes the updater offer it. Until then, nothing changes for
anyone.

---

## Checking it worked

1. Install the `.exe` on a machine that has never run Bozo. It should install
   **without an admin prompt** — the bundle is per-user.
2. Bozo appears at the bottom-right, standing on the taskbar, and waves.
3. Release a higher version, then open **Settings → Startup & updates → Check
   for updates** on the older install. It should offer the new version, and
   refuse to install anything whose signature does not verify.

---

## Building locally

Produces the same installer as CI, in
`apps/desktop/src-tauri/target/release/bundle/nsis/`.

```powershell
cd C:\Users\admin\Downloads\bozo\apps\desktop; corepack pnpm exec tauri build
```

To produce signed update artifacts as well:

```powershell
$env:TAURI_SIGNING_PRIVATE_KEY = "$HOME\.bozo-keys\bozo-updater.key"; $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = ""; corepack pnpm exec tauri build
```

---

## Code signing

Bozo is **not** code-signed, so Windows SmartScreen shows "Windows protected
your PC" on first run. Users choose **More info → Run anyway**.

To fix it properly you need an OV or EV certificate from a CA (roughly
$200–600/year). Once you have one, add these secrets and Tauri signs the
installer automatically — no workflow change needed:

| Secret | Value |
|---|---|
| `WINDOWS_CERTIFICATE` | the `.pfx`, base64-encoded |
| `WINDOWS_CERTIFICATE_PASSWORD` | its password |

An EV certificate clears SmartScreen immediately; an OV one builds reputation
over time and downloads.

## Website

For a new empty GitHub repository, replace `OWNER/REPOSITORY` with its name and run these
commands from the Bozo checkout. This publishes the current commit on `main`.

```powershell
git remote add origin https://github.com/OWNER/REPOSITORY.git
git push -u origin HEAD:main
```

1. In the GitHub repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
2. Choose **Actions → Website → Run workflow** on the default branch. The workflow runs the
   browser tests, builds the site for the configured Pages URL and deploys it. Later changes on
   the default branch deploy automatically.
3. Publish the desktop release with its Windows x64 installer attached. The site refreshes the
   version, size, published date and installer link from GitHub. While the API or installer is
   unavailable, the download links lead to that repository's Releases page.

The workflow sets `PUBLIC_BOZO_REPOSITORY` to its own `owner/repo` and obtains
`BOZO_SITE_URL` from Pages. For another static host, set those variables to the release
repository and the site's full URL (including any subdirectory), run
`corepack pnpm --filter @bozo/website build`, and deploy `apps/website/dist/`.

With no repository configured, a local build serves the matching installer, if present,
from `apps/desktop/src-tauri/target/release/bundle/nsis/`. The label identifies it as
a local build. Without that file the page still works and explains the missing download.

## Offline Windows releases

Use PowerShell 7 and Visual Studio Build Tools with the x64 VC redistributable files.
The Tauri build hook stages a pinned CPU runtime, licenses and Qwen model under
the ignored offline directory. Only the build machine needs network access.
The signed Windows release job checks a 650 MiB installer limit. The installer
carries the WebView2 bootstrapper, not Microsoft's offline WebView2 installer
(about 180 MB, which pushed v0.2.0 to 668 MiB): Windows 11 and current Windows 10
already have WebView2, and the bootstrapper downloads it only where it is missing.
Test a clean install on a PC that has WebView2, with networking off, no Ollama process and no API key. Open chat,
send a question and quit Bozo. Confirm its local model process exits.
