# Recent Tabs Switcher

Switch browser tabs in most-recently-used order with Ctrl+Tab / Ctrl+Shift+Tab, with thumbnail
previews. A Manifest V3 extension for Chrome, Edge, Brave and other Chromium browsers, plus a small
Rust helper for Windows that makes Ctrl+Tab available to the extension.

```
extension/              the browser extension (load this folder unpacked)
  icons/src/            icon sources (icon.svg for 32px+, icon-small.svg for 16/24px)
native-host/            Ctrl+Tab helper for Windows, written in Rust
  src/main.rs           helper source (no external crates)
  build.cmd             builds recent-tabs-host.exe (needs Rust)
  install.cmd           registers the helper for the current user
  uninstall.cmd         removes the registration
store-assets/           Chrome Web Store screenshots and promo tiles
  generate.js           regenerates them (npm install, then npm run generate)
```

## Install

1. Put `recent-tabs-host.exe` in `native-host\`: build it with `native-host\build.cmd`, or download
   a prebuilt release.
2. Run `native-host\install.cmd` (no admin needed). It registers the helper for the current user
   in Chrome, Edge, Brave and Chromium. Nothing else is required: the exe only uses system DLLs.
3. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, choose `extension`.
   The extension ID is always `mhcmmegbbdnhjlljkppijapjbeemdpal` (fixed by the manifest `key`).
   The helper only accepts connections from that ID.
4. Open the extension's options: it should say "Native helper 1.0.0 is running".

## Keys

| Keys | Action |
|---|---|
| Ctrl+Tab (tap) | Previous tab in most-recently-used order; tap again to flip back |
| Ctrl+Shift+Tab (tap repeatedly) | Walk back through history: after visiting a → c → d → e, presses go d → c → a. The order stays fixed until you switch tabs some other way |
| Hold Ctrl, press Tab / Shift+Tab | The key you started with moves further back, the other key moves forward again; thumbnails appear after 150 ms (configurable) |
| Release Ctrl | Switch to the selected tab |
| Esc (while holding Ctrl) | Cancel |
| Alt+Q / Alt+W | Same switcher / jump to previous tab, without the native helper |

The switcher shows tabs newest to oldest, starting with the current tab.

## How Ctrl+Tab works

Chrome doesn't let extensions bind Ctrl+Tab, so a small native program does it. The browser starts
`recent-tabs-host.exe` through native messaging when the extension loads. It installs a low-level
keyboard hook and, **only while that same browser is the foreground window**, swallows
Ctrl+Tab / Ctrl+Shift+Tab and tells the extension. It also reports Ctrl release and Esc. It reads
and sends nothing else, and exits when the browser closes. Unticking "Use Ctrl+Tab" in the options
stops the helper, and the browser's normal Ctrl+Tab comes back.

## Building the helper

Install Rust from https://rustup.rs (the `x86_64-pc-windows-gnu` toolchain works without Visual
Studio), then run `native-host\build.cmd`. The crate uses Rust edition 2024, the latest edition
supported by stable Rust.

## Uninstall

Remove the extension, then run `native-host\uninstall.cmd`.
