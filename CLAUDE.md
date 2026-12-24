# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

YouCam is a Windows-only (WebView2, NSIS installer) Tauri 2 app: a frameless, shaped, always-on-top webcam window for streamers, plus a "screen light" window and a settings window. The frontend is TypeScript + Vite with no UI framework. Almost all logic runs in TypeScript through `@tauri-apps/api`. The Rust side ([src-tauri/src/main.rs](src-tauri/src/main.rs)) only registers the single-instance, global-shortcut and opener plugins, allows the pages the camera, starts the camera window's move when it is dragged, keeps its aspect ratio while it is resized by its edges ([resize.rs](src-tauri/src/resize.rs)), and quits the app when the `main` window is destroyed. A second launch emits `youcam:second-instance`, which `main.ts` answers by showing its window.

## Commands

```
pnpm install
pnpm dev         # tauri dev: Vite on port 1420 (strictPort) + the app
pnpm build       # typecheck and tauri build: installer in src-tauri/target/release/bundle/nsis/
pnpm typecheck   # tsc --noEmit (strict, noUnusedLocals/Parameters)
```

There is no test suite and no linter. `pnpm typecheck` is the check to run after TS changes. Rust changes are compiled by `pnpm dev`/`pnpm build`, or check them with `cargo check` in `src-tauri/`.

`cache/` (gitignored) holds NW.js downloads left over from before the move to Tauri. It is not used.

## Architecture

### Three windows, one owner

The windows are Vite pages listed in [vite.config.ts](vite.config.ts):

| Label | Page | Script |
|---|---|---|
| `main` | `index.html` | [src/main.ts](src/main.ts) and [src/main/](src/main/): camera, menu, tray, shortcuts |
| `light` | `light.html` | [src/light.ts](src/light.ts): screen light |
| `settings` | `settings.html` | [src/settings.ts](src/settings.ts): settings UI |

Only `main` is declared in [tauri.conf.json](src-tauri/tauri.conf.json). [src/main/windows.ts](src/main/windows.ts) creates `light` and `settings` at runtime with `new WebviewWindow(...)`. [src-tauri/capabilities/default.json](src-tauri/capabilities/default.json) grants permissions to all three labels. Any new window API call (or a new window label) needs its permission added there, or it fails at runtime.

`main` owns all camera-window settings. They are in one object, `settings` in [src/main/store.ts](src/main/store.ts), each persisted under its own `localStorage` key. A table there has every setting's initial value and check. Wherever a change comes from (menu, key, settings window), it goes through:

- `set(key, value)`: checks and saves the value, then calls what `main.ts` registered for that setting with `applyWith()`.
- `keep(key, value)`: the same without applying it.
- `changed()`: something the menu or the settings window shows has changed. `set()` and `keep()` call it. Changes made together are told once, to the listeners added with `onChange()`.

The settings window is only a view, synced through Tauri events defined in [src/options.ts](src/options.ts):

1. When `settings` loads, it emits `SETTINGS_READY`.
2. `main` emits `STATE`, built by `currentState()` in `main.ts`, and again after every change.
3. `settings` sends user edits as `CHANGE` events (the `Change` union). `main` applies them in `applyChange()`.

`light` also listens to `STATE`, but only for the language. Its own colour, position and fullscreen state live in its own `localStorage` keys. All windows share one origin, so they share `localStorage`.

**Adding a setting** touches several places:
- `options.ts`: the `Settings` interface and the choices list. `Change` derives from `Settings` automatically.
- `main/store.ts`: its initial value and check.
- `main.ts`: what applies it, in `applyWith()`.
- `main/menu.ts`, if it belongs in the menu.
- `settings.html` and `settings.ts`: the control.
- `i18n.ts`: its words.

### Resizing by the edges

Dragging an edge is Windows' own resizing: the page only hears of a size once it is on screen, too late to correct it without a jump. So [resize.rs](src-tauri/src/resize.rs) answers Windows' `WM_SIZING` with the nearest size that has the ratio. [src/main/window.ts](src/main/window.ts) tells it the ratio with the `keep_ratio` command whenever `aspectRatio` changes. With Shift or Ctrl held it lets go of the ratio and emits `youcam:resized-freely`, on which `main.ts` sets `aspectRatio` to `"None"`.

### Menu and tray

The right-click menu and the tray menu are the same `Menu`, described by `menuItems()` in [src/main/menu.ts](src/main/menu.ts). Tauri menus live on the Rust side, so a new one replaces the old one (which is closed) whenever what the menu shows has changed. Describe a menu as plain objects in one `Menu.new()`: making the items one by one costs a round trip each. Making or closing a menu while one is open freezes the app for good (tauri-apps/tauri#16847), so all of it, `popup()` included, goes through `queued()`. The screen light does the same with its own menu.

### Background effects

[src/background.ts](src/background.ts) runs MediaPipe selfie segmentation on downscaled frames, using the CPU delegate on purpose: the GPU delegate is quicker per frame, but compiles shaders for seconds at every start and takes the GPU a game next to YouCam needs. The model is [assets/models/selfie_segmenter.tflite](assets/models/selfie_segmenter.tflite). [src/main/effect.ts](src/main/effect.ts) loads this module with a dynamic `import()` only while an effect is on, so keep it out of static imports. MediaPipe's LICENSE and NOTICE are bundled into the installer from its package via `bundle.resources`.

MediaPipe sends usage figures to Google unless it can't reach it, and has no option for that. The content security policy in [tauri.conf.json](src-tauri/tauri.conf.json) (`connect-src`) is what stops it, and keeps the READMEs' promise that nothing is uploaded. A new host the app talks to has to be added there. The policy only applies to a built app, not to `pnpm dev`.

### i18n

[src/i18n.ts](src/i18n.ts) holds the `en` dictionary (the source of truth for `MessageKey`) and `tr`. `tr` is typed `Record<MessageKey, string>`, so a key missing from `tr` fails `pnpm typecheck`. Every user-facing string needs both languages.

- `t(key, params)` fills in `{name}` placeholders.
- `option(group, value)` translates a setting value such as `shape.Hexagon`. A value with no key (for example `720p`) is shown as is.
- Static text in `settings.html` carries keys in `data-i18n`, `data-i18n-title` and `data-i18n-aria` attributes, which `settings.ts` fills in.
- The `"system"` language follows `navigator.language`, which is Windows' display language.

## Conventions

- Commit subjects are plain imperative sentences describing the user-visible change, with no type prefix. For example: "Add Turkish, picked in the settings or followed from Windows".
- A release is its own commit whose subject is just the version (for example `2.1.0`). It bumps the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock`. `tauri.conf.json` reads the version from `package.json`.
- [README.md](README.md) is Turkish and [README_EN.md](README_EN.md) is English. They mirror each other, so a feature or shortcut change goes into both.
