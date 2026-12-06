# PowderHounds for Windows

The desktop edition uses a Rust/Tauri 2 host and the same Phaser game as the website. The game, maps, sound and pictures are embedded in the executable. It does not open a browser, start a local server, require an account or load the Powder Chase website.

## Download a test build

From the [PowderHounds Windows build workflow](https://github.com/Lpierzina/snowboard-weather-Ikon/actions/workflows/powderhounds-windows.yml), download `PowderHounds-Windows-x64` from a successful run. GitHub requires sign-in for Actions artifact downloads.

- Use the `*-setup.exe` to install for the current Windows user. It carries an offline Microsoft Edge WebView2 Runtime installer for machines that lack it.
- If WebView2 is already installed, you can run `PowderHounds.exe` directly after extracting the archive. `SHA256SUMS.txt` covers both executables.
- This is an unsigned test build; Windows may show an unrecognized-publisher prompt. No Steam account or Steam client is needed.

Use **Game → Toggle Fullscreen** (F11) and **Game → Quit PowderHounds** (Ctrl+Q). The existing in-game menus, keyboard and mouse controls remain the same. The desktop WebView keeps game settings in its own local profile, separate from the website. There is no mid-tour save or Steam Cloud integration yet.

## Build from source

On Windows x64, install Node.js 24 LTS, the stable `x86_64-pc-windows-msvc` Rust toolchain, Microsoft C++ Build Tools with **Desktop development with C++**, and WebView2. See the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows).

From the repository root:

```powershell
cd powderhounds-desktop
npm ci
npm run build
```

The executable is `src-tauri/target/release/powderhounds.exe`; the installer is in `src-tauri/target/release/bundle/nsis/`. Use `npm run build:exe` to skip making an installer. A Linux developer with Tauri’s WebKitGTK prerequisites can use `build:exe` for a native Linux smoke test; the distributed target is Windows x64.

The host stages the committed `powderhounds/` web build and verifies that it matches `powderhounds-src/`. If the source changed, run `npm run powderhounds:install` and `npm run powderhounds:build` from the repository root first. Building the desktop edition does not modify the web output.

## Before shipping on Steam

1. On a clean Windows PC, install the offline package, disconnect the network, and launch the game. Test display modes, audio, settings retention, both maps and both terrain detail settings.
2. Play the Kestrel tour and bonus run using a physical Xbox controller. Test USB, Bluetooth, vibration, and disconnect/reconnect. Repeat inside Steam with Steam Input both on and off. Browser Gamepad API support and haptics in WebView2 need real hardware verification.
3. Package the standalone executable for the Windows x64 Steam depot, check the WebView2 prerequisite on a clean Windows image, and test launch and updates on a private Steam branch. The Windows build workflow only creates downloadable test artifacts; it does not upload to Steam or publish a release.
