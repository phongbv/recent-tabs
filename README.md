# Recent Tabs Switcher

Switch browser tabs in most-recently-used order with Ctrl+Tab / Ctrl+Shift+Tab, with thumbnail
previews. A Manifest V3 extension for Chrome, Edge, Brave and other Chromium browsers, plus a small
Rust helper for Windows that makes Ctrl+Tab available to the extension.

```
extension/              the browser extension
  _locales/             UI text in English and Vietnamese (chrome.i18n)
  icons/src/            icon sources (icon.svg for 32px+, icon-small.svg for 16/24px)
native-host/            Ctrl+Tab helper for Windows, written in Rust (no external crates)
  src/main.rs           native messaging host + keyboard hook
  src/installer.rs      self-installer (double-click) and --uninstall
  build.rs              embeds the icon, version info and app manifest into the exe
docs/                   website (GitHub Pages): download page and privacy policy
store-assets/           Chrome Web Store screenshots and promo tiles (npm install && npm run generate)
tools/package.js        builds extension zips for the stores and for "Load unpacked"
tools/smoke-test-helper.ps1  installs, exercises and uninstalls the built helper (used by the release workflow)
.github/workflows/      release.yml (helper exe + extension zip on every v* tag), pages.yml (website)
```

## Install (users)

Follow the website: `https://<github-user>.github.io/<repo>/`.

1. Add the extension (Chrome Web Store, or the release zip with **Load unpacked**).
2. Download `recent-tabs-host.exe` and open it. It asks once, then installs for the current Windows
   user (no admin rights) into `%LOCALAPPDATA%\RecentTabsSwitcher`, registers itself with Chrome,
   Edge, Brave and Chromium, and adds itself to **Settings > Apps > Installed apps**.
3. Nothing else to do: the extension notices the helper and its setup page says "Ctrl+Tab is ready".

The extension ID is always `mhcmmegbbdnhjlljkppijapjbeemdpal` (fixed by the manifest `key`).
The helper only accepts connections from that ID.

## Keys

| Keys | Action |
|---|---|
| Ctrl+Tab (tap) | Previous tab in most-recently-used order; tap again to flip back |
| Ctrl+Shift+Tab (tap repeatedly) | Walk back through history: after visiting a → c → d → e, presses go d → c → a. The order stays fixed until you switch tabs some other way |
| Hold Ctrl, press Tab / Shift+Tab | The key you started with moves further back, the other key moves forward again; thumbnails appear after 150 ms (configurable) |
| Release Ctrl | Switch to the selected tab |
| Mouse | Hovering a tab moves the highlight to it, and a left-click switches to it. The highlight follows the pointer, so releasing Ctrl (or Alt, after Alt+Q) while the pointer is over a tab switches to that tab |
| Esc (while holding Ctrl) | Cancel |
| Alt+Q / Alt+W | Same switcher / jump to previous tab, without the native helper |
| Toolbar icon | Opens the same switcher |
| Inside the switcher | Type to search titles and addresses; arrow keys or Tab move the highlight; Enter switches; Delete or middle-click closes the highlighted tab; Esc clears the search, then closes the switcher |

The switcher shows tabs newest to oldest, starting with the current tab. A mouse pointer resting under the
popup when it opens is ignored; the highlight only follows the pointer once it moves.

## Language

The popup, options and setup pages are available in **English** and **Vietnamese** (`extension/_locales/`).
The language is picked automatically and locally, in order: the browser's language preferences
(`navigator.language`, which is often more accurate than Chrome's display-language setting), then the
system time zone as a last resort, then English. Nothing is sent anywhere to make this decision.
To add another language, copy `extension/_locales/en/messages.json` into a new
`extension/_locales/<code>/` folder, translate the `message` values, and add it to the `MESSAGES` map
and `pickLocale()` in `extension/shared.js`.

Note: the extension's own name and shortcut descriptions, as shown in `chrome://extensions`, always
follow Chrome's UI display language instead — that part is controlled by Chrome itself and can't be
overridden from extension code.

The Chrome Web Store *listing* (name, description, screenshots) is translated separately, in the
Developer Dashboard's Store listing tab — see below.

## Options

Open the extension's options page (right-click the toolbar icon > Options):

- **Ctrl+Tab on/off** and how long Ctrl must be held before the thumbnails appear (0, 150, 300 or 500 ms).
- **Tabs to show:** every window, or only the current one.
- **Switch on release:** switch when the Alt+Q modifier is released.
- **Thumbnails:** on or off, and quality (320, 480 or 640 px wide). Previews are kept in session storage only.
- The current Alt+Q / Alt+W shortcuts, with a link to change them, and whether the Ctrl+Tab helper is running.

## How Ctrl+Tab works

Browsers don't let extensions bind Ctrl+Tab, so a small native program does it. The browser starts
`recent-tabs-host.exe` through native messaging when the extension loads. It installs a low-level
keyboard hook and, **only while that same browser is the foreground window**, swallows
Ctrl+Tab / Ctrl+Shift+Tab and tells the extension. It also reports Ctrl release and Esc. It reads
and sends nothing else, and exits when the browser closes. Unticking "Use Ctrl+Tab" in the options
stops the helper, and the browser's normal Ctrl+Tab comes back.

Started any other way, the exe installs itself (`--quiet` skips the dialogs) or, with
`--uninstall`, removes itself.

## First run

When the extension is installed and the helper isn't, it opens `setup.html` by itself. The page has
the "Get the helper" button, which opens the install section of the GitHub Pages site
(`HELPER_PAGE` + `#install`) in a new tab. The page polls the helper every two seconds and switches to
"Ctrl+Tab is ready" as soon as the exe has been run, with no browser restart. Until the helper is
installed, the toolbar icon shows an orange `!` and the options page links back to the setup page.

## Development

- **Helper:** install Rust from https://rustup.rs (the `x86_64-pc-windows-gnu` toolchain works
  without Visual Studio), then run `native-host\build.cmd`. Double-click the result to install it.
  The crate uses Rust edition 2024, the latest edition supported by stable Rust.
- **Extension:** `chrome://extensions` > Developer mode > **Load unpacked** > `extension`.

## Releasing

1. Raise `version` in `extension/manifest.json` (and in `native-host/Cargo.toml` if the helper
   changed), commit, then tag and push: `git tag v1.0.1 && git push origin v1.0.1`.
2. The **Release** workflow (`.github/workflows/release.yml`) builds `recent-tabs-host.exe`, runs
   `tools/smoke-test-helper.ps1` against it (install, native messaging round trip, uninstall), builds
   `recent-tabs-switcher-extension.zip`, and attaches both to a GitHub release. The website always links
   to the latest release.

To try a build without publishing, run the workflow by hand: **Actions > Release > Run workflow**. It
builds and tests everything and keeps the files as a downloadable workflow artifact.

## Website

The site in `docs/` is deployed by `.github/workflows/pages.yml` on every push to `main` that changes
`docs/`. One-time setup: repository **Settings > Pages > Build and deployment > Source: GitHub Actions**.
The site finds the repository from its `<user>.github.io/<repo>` address, so it needs no configuration.
Once the extension is in the Chrome Web Store, set `STORE_URL` in `docs/index.html`, and set `HELPER_PAGE`
in `extension/shared.js` to the site address (`https://<user>.github.io/<repo>/`). The setup page then
downloads the latest release exe directly.

## Publishing to the Chrome Web Store / Edge Add-ons

The stores take a zip, not a `.crx`. Build it with Node:

- First upload: `node tools/package.js path\to\key.pem`. The zip includes the private key as
  `key.pem`, so the store keeps the ID `mhcmmegbbdnhjlljkppijapjbeemdpal` that the native helper
  accepts. Upload it once, then delete it.
- Every later upload: `node tools/package.js` (no key).

### Store listing languages

The listing text (name, summary, detailed description, screenshots) is translated per language in the
Developer Dashboard, separately from the extension's own `_locales/` translations above:

1. Open the item in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole) > **Store listing**.
2. Find the language list near the top of the form and add **Tiếng Việt (Vietnamese)**.
3. Switch to that language and paste in translated text for each field (see `store-assets/listing-vi.md`
   for ready-to-paste copy). Screenshots can stay the same image for every language unless you want
   localized captions.
4. Save and submit for review. The store shows each user the listing in their own browser language,
   falling back to the default language (English) otherwise.

Use `https://<github-user>.github.io/<repo>/privacy.html` as the listing's privacy policy.
Zips are written to `dist/` (ignored by git).

## Uninstall

Remove the extension, then remove **Recent Tabs Switcher (Ctrl+Tab helper)** from
**Settings > Apps > Installed apps** (or run `recent-tabs-host.exe --uninstall`).
