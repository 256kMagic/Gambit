# Build Maxwell on Windows

The local v0.90.0 installer keeps Maxwell running in the notification area when you close the window, as the Claude and Codex apps do, and adds temporary chats, a context meter, PDFs for Antigravity and OpenCode, and OpenCode usage, and includes 0.50.0 to 0.89.0. From 0.20.0, use **Settings → Updates**; from 0.47.0, **Update now** installs and reopens the app without any Setup pages. Otherwise close the app and run `Maxwell-Setup-0.90.0-x64.exe` to install it or update any installed Gambit from 0.17.2. Releases also carry the same installer as `Nyquest-Maxwell-Setup-0.90.0-x64.exe` and `Gambit-Setup-0.83.0-x64.exe`, the names that Nyquest Maxwell 0.48.0 to 0.62.0 and Gambit 0.47.0 and earlier look for.

For a portable build, extract the entire [Windows test ZIP](https://github.com/Nyquest-ai/maxwell/releases) to a new folder and follow [the second PC checklist](START-HERE.txt). You can run the app without a Node.js installation. Keep the extracted folders together.

These instructions use a standalone source checkout on Windows x64. Run PowerShell in the folder containing `package.json`, `build.cjs` and `src`. The repository contains source, lockfiles, theme icons and browser library notices. The Windows application and optional helpers are generated under `dist`.

## First build

Use Node.js 24.4 or a newer 24.x release with npm. The tests use Node's disposable temporary directories. Internet access is required to obtain npm dependencies and the pinned Electron runtime. Use a fresh checkout so the terminal staging step has an empty destination.

~~~powershell
node --version
npm.cmd ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Development dependency installation failed.' }

New-Item -ItemType Directory -Path .\dist\tools -Force | Out-Null
Copy-Item -LiteralPath .\tools\package.json, .\tools\package-lock.json -Destination .\dist\tools
npm.cmd ci --prefix .\dist\tools --ignore-scripts --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Terminal runtime installation failed.' }

node .\tool-reference.cjs
if ($LASTEXITCODE -ne 0) { throw 'Tool reference generation failed.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Windows build failed.' }
~~~

Open `dist\Maxwell\Maxwell.exe`. The build validates the application archive byte by byte. Keep `dist\Maxwell` next to `dist\tools`. The second lockfile installs the Windows node-pty runtime for interactive terminal sessions. From 0.62.0, `tools\prepare-installer.cjs` also copies the x64 runtime files (about 2.6 MB, no sources or debug symbols) into Setup, which installs them under `app\terminal`. Allow GitHub downloads during the first build so Electron can fetch its runtime.

To create the portable ZIP after a fresh source build, run `& .\tools\package-windows.ps1`. This writes a versioned archive and SHA-256 file under `dist\release`. It verifies the extracted file hashes and refuses to overwrite a previous archive. Use a fresh build directory without user files or logs.

For source development, `npm.cmd start` runs the app without packaging. Both modes use the same Windows-encrypted Maxwell profile under `%APPDATA%\Maxwell` (`%APPDATA%\RelayWorkspace` before 0.63.0, moved on first start). Close the other instance first. When packaging updates, `node .\build.cjs --stage` writes to `dist\Maxwell-next` and keeps `dist\Maxwell` intact. Add `--stage` after `--archive` for packaged tests that support staging.

## Provider setup

Open **Connections** in Maxwell. A build needs no API keys. To use a provider, sign in to its locally installed CLI, enter the corresponding API credentials in Connections, or configure a compatible local server. Browser tabs have independent sign-ins. See [Connect the services](docs/GUIDE.md#connect-the-services) and [Plugins & MCP](EXTENSIONS.md).

| Assistant | Executable | Optional absolute path override |
| --- | --- | --- |
| Codex | `codex.exe` | `RELAY_CODEX_PATH` |
| Claude Code | `claude.exe` | `RELAY_CLAUDE_PATH` |
| [Antigravity](https://antigravity.google/docs/cli/getting-started/) | `agy.exe` | `RELAY_AGY_PATH` |

Maxwell checks known local installation folders and the Windows executable search path. It also checks `dist\tools\agy.exe`. Install these clients from trusted provider sources. Overrides must point to a native executable. Set them before starting Maxwell. Enter secrets in the app or the provider's own sign-in flow. Keep private configurations, exported chats, project assets and account screenshots outside the repository.

## File previews

Text, image, archive and media previews and file attachments need no Python. Maxwell checks the drive type with Windows PowerShell before reading the file and verifies the resolved path. PDF text, Word, Excel, PowerPoint and CSV previews are built in. PDF page pictures and older Office formats need Python 3.12 and the document helpers. You can set `GAMBIT_READER_PYTHON` to the absolute path of a local x64 Python 3.12 executable before launching Maxwell. Without an override, Maxwell looks for the following Codex runtime.

~~~powershell
$readerPython = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe'
Test-Path -LiteralPath $readerPython -PathType Leaf
~~~

To use a standalone Python 3.12 install, set `$env:GAMBIT_READER_PYTHON = (py -3.12 -c "import sys; print(sys.executable)")` in the PowerShell window that will launch Maxwell. Use the Windows Python launcher with x64 Python 3.12 and pip to prepare the isolated helper directory. For a portable build, replace `.\dist\tools` with `.\tools` and obtain `src\legacy_office.py` from the matching source release. Use a fresh destination. Preserve the packages' license files.

~~~powershell
$docs = '.\dist\tools\gambit-docs'
py -3.12 -m pip install --target $docs --only-binary=:all: --no-compile pypdf==7.3.1 pypdfium2==5.15.2 Pillow==13.0.0 xlrd==2.0.2 olefile==0.47
if ($LASTEXITCODE -ne 0) { throw 'Document tools installation failed.' }
Copy-Item -LiteralPath .\src\legacy_office.py -Destination $docs
~~~

Refresh that copy after editing `src\legacy_office.py`. See [Opening files](FILES.md) for supported formats and limits.

## Media playback conversion and film scoring

The local conversion and `/film` paths require the reviewed Windows x64 FFmpeg 9.0.2 binary from `imageio-ffmpeg` 0.8.2. The app checks a fixed SHA-256 digest in both `src/media-reader.cjs` and `src/film-mix.cjs`. For a fresh checkout, use the following from the repository root.

~~~powershell
$wheel = '.\dist\ffmpeg-wheel'
$media = '.\dist\tools\gambit-media'
py -3.12 -m pip install --target $wheel --only-binary=:all: --no-compile --no-deps imageio-ffmpeg==0.8.2
if ($LASTEXITCODE -ne 0) { throw 'FFmpeg wheel installation failed.' }
$programs = @(Get-ChildItem -LiteralPath "$wheel\imageio_ffmpeg\binaries" -File -Filter 'ffmpeg*.exe')
if ($programs.Count -ne 1) { throw 'Expected one Windows FFmpeg binary.' }
$digest = (Get-FileHash -LiteralPath $programs[0].FullName -Algorithm SHA256).Hash
if ($digest -ne '3256173f3f8bffd7df12227c68adf68025edb1832273a9530688a7bb1ed8edec') {
    throw 'The downloaded FFmpeg build does not match the reviewed binary.'
}
New-Item -ItemType Directory -Path $media -Force | Out-Null
Copy-Item -LiteralPath $programs[0].FullName -Destination "$media\ffmpeg.exe"
Get-ChildItem -LiteralPath $wheel -Directory -Filter '*.dist-info' |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $media -Recurse }
~~~

If the wheel or exact binary is unavailable, leave conversion and scoring disabled until the expected build is available. Keep the accompanying licenses. Review third-party redistribution terms before sharing a packaged build.

## Tests

Run from the repository root. The Node suite uses synthetic requests, temporary workspaces and local loopback listeners. Some media and native test cases skip when their optional helpers are absent. `npm.cmd test` runs the same command.

~~~powershell
node --test --test-concurrency=1 test/*.test.cjs
~~~

Before a release, `npm.cmd run verify` runs every check in order: the release files agree on the version, `npm run check`, the unit tests with a coverage report, the Python reader tests (skipped without `dist\test-python`; `-- --strict` makes a skip fail), a fresh build and all packaged UI smoke tests. Logs go to `dist\verify-logs`. A passing run on a clean tree is recorded there, and `tools\prepare-installer.cjs` refuses to prepare an installer without one for the same commit and version. `-- --only unit,smokes` reruns single steps but does not count for a release.

For packaged UI checks, use a temporary test profile through each harness. The main walkthrough requires local Codex and Antigravity installations for discovery. The media test uses simulated Gemini pages with the pinned FFmpeg binary. The terminal test expects Node under `%ProgramFiles%\nodejs`.

~~~powershell
$electron = '.\node_modules\.bin\electron.cmd'
& $electron .\test\smoke.cjs --archive
& $electron .\test\parallel-chat-smoke.cjs --archive
& $electron .\test\parallel-tools-smoke.cjs --archive
& $electron .\test\project-import-smoke.cjs --archive
& $electron .\test\browser-smoke.cjs --archive
& $electron .\test\swarm-smoke.cjs --archive
& $electron .\test\web-generate-smoke.cjs --archive
& $electron .\test\native-smoke.cjs
~~~

`test/extensions-smoke.cjs --archive` uses the installed providers' real extension inventories with a local MCP test server. Its model turn is simulated. The optional `--live-catalog` flag also requests the online Codex directory. Test screenshots and temporary build output belong in `dist`.

### File preview tests

After staging the reader and media helpers, create a test-only Python environment and synthetic fixtures. Use a fresh `dist\fixtures` directory.

~~~powershell
py -3.12 -m venv .\dist\test-python
$python = '.\dist\test-python\Scripts\python.exe'
& $python -m pip install python-docx python-pptx openpyxl reportlab Pillow
& $python -B .\test\document_reader_test.py
& $python -B .\test\file-fixtures.py .\dist\fixtures
$env:GAMBIT_FIXTURES = (Resolve-Path -LiteralPath .\dist\fixtures).Path
& .\dist\tools\gambit-media\ffmpeg.exe -nostdin -n -f lavfi -i 'color=c=blue:s=320x180:r=24:d=2' -c:v libvpx-vp9 .\dist\fixtures\clip.webm
& .\node_modules\.bin\electron.cmd .\test\file-smoke.cjs --archive
~~~

### Optional live checks

For a no-terminal check, choose **Plugins & MCP → Test in chat** in the Windows app. See [the chat verification procedure](EXTENSIONS.md#work-directly-in-chat).

Developers can test an isolated profile with a real, temporary stdio MCP server. Run `.\node_modules\.bin\electron.cmd test/chat-tools-live.cjs --offline --skill-source=project` for simulated model responses and all seven chat routes. Replace `--offline` with `--live --providers=codex,claude,antigravity` for the signed-in coding assistants. Use `--archive` to test the packaged application. The harness automatically approves only its own one-time verification tool with empty arguments. It does not read Maxwell's saved API connections.

Run only the checks for accounts you intend to contact. `test/installed.cjs --read-usage` runs under Electron and queries signed-in providers for limits and models. `node .\test\live-probe.cjs --send-test` sends three synthetic CLI requests. `node .\test\live-selectors.cjs --send-test codex claude antigravity` sends a request per named provider. Real model requests can consume quota. Keep account data and private project content out of the test prompts.

## Voice input

Click the microphone next to the message box or press **Ctrl + Shift + Space**, then speak and pause. Maxwell uses Windows' built-in offline speech recognition (System.Speech), so it needs no download or account and no audio leaves your PC.

- **No recognizer for your language:** add a speech language in Windows **Settings → Time & language → Speech** (or **Language & region**), then try again. Maxwell uses the recognizer for your Windows language, or the first one installed.
- **No microphone, or it is blocked:** check Windows **Settings → Privacy & security → Microphone** and turn on **Let desktop apps access your microphone**.
- **Accuracy:** this recognizer is the older Windows desktop engine. Speak clearly in short phrases. For better accuracy, use Windows voice typing (**Win + H**) in the message box, which can use Microsoft's online speech service if you allow it in Windows settings.
- Say "comma", "question mark", "exclamation point", "full stop", "new line" or "new paragraph" for punctuation.

### Moonshine (offline, English)

For better accuracy without an online service, choose **Settings → Voice input → Moonshine**. It recognizes English only, entirely on this PC.

- **First use downloads the model once:** about 44 MB from a fixed version on Hugging Face (Moonshine v2 tiny English, MIT). The chip shows the progress. Maxwell checks every file's size and SHA-256 and deletes any file that does not match. It is kept in your profile's `voice-models` folder; **Remove it** in Settings deletes it.
- **How it works:** a hidden Maxwell page opens the microphone with audio permission only, and a separate background process turns each phrase into text with the bundled sherpa-onnx engine and Silero voice detection. Audio is never saved or sent anywhere; the process ends when you stop.
- **Text appears after each pause,** not word by word. Phrases are cut at 20 seconds.
- Stopping turns the microphone off at once and still writes the phrase you were saying.
- Windows dictation stays the default and is still needed for other languages.
