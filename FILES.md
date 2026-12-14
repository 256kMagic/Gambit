# Opening files in Gambit

Select **Open files**, press **Ctrl + O**, drop files into the main window or use the paperclip. Choose up to 12 local files. Click a file on the left to switch previews. Closing the viewer stops playback and releases file access. **Import chat** is still for conversation exports.

## What you can do

| Input | Available in the viewer |
| --- | --- |
| Word, Excel, PowerPoint | DOCX, XLSX and PPTX text, sheet cells and slide text, including supported templates and macro variants. Older DOC, XLS and PPT support is best effort. Macros and spreadsheet formulas never run. |
| PDF | View and zoom individual rendered pages, including scans. Select Extracted text for the text layer. There is no OCR. |
| Other documents | RTF, EPUB, ODT, ODS and ODP text. Large documents may show only part of their contents. |
| Text, source and data | UTF-8 and BOM-marked UTF-16. Read logs, Markdown, CSV, HTML, SVG, JSON and scripts as inert text. Use the page controls for large files. |
| Audiobooks and audio | M4B, MP3, M4A, WAV, FLAC, Ogg and other compatible codecs. Skip 15 seconds, change speed or jump to a chapter when the M4B has a Nero chapter index. |
| Video | MP4, WebM and other compatible formats. **Convert for playback** makes a temporary local copy for supported codecs that cannot play directly. |
| Images | Common raster images including PNG, JPEG, WebP and GIF. Click the preview to zoom. Some extra formats use a single rasterized frame. |
| PCAP and PCAPNG | A passive summary of complete records in the first MiB. No packet payloads, endpoint list, replay or live capture. |
| ZIP, TAR and TAR.GZ | Bounded directory listings. Archive members stay inside the archive. Some encrypted, split, extended or very large archives need another reader. |

**Attach excerpt** opens a text review. Select a passage first, or edit the proposed excerpt. Only the filename and reviewed text join the chat. The next send may share that text with the selected assistant. The combined limit is 40,000 characters across 12 snapshots. Use **Preview handoff** to review all outgoing context. Playback and visual previews do not send the binary to a model. Project-enabled assistants may independently have access to files inside their selected project.

## When a reader is missing

1. Check the proposed format label and choose **Review research request**. If you choose **Not now**, no research starts.
2. **Launch research** opens an independent read-only Codex chat with web search. The displayed request contains only a format hint and generic requirements. It uses your Codex allowance. The software supplies no original file, filename, path, project or previous chat.
3. For a completed report, choose **Build reader in a copy** under Shared context before adding further messages. The confirmed build lets Codex edit and test a fresh copy of the packaged source in the Windows profile’s Reader builds folder. Read the resulting changes and test report before installing. No generated reader is activated automatically.

Credential files, linked paths and remote drives are blocked. A file extension cannot guarantee support. Encrypted files, unsupported encodings, damaged documents or missing codecs may require another tool. The text worker limits input to 32 MiB, extracted text to 120,000 characters, and supported page or spreadsheet counts. Page images have separate limits. Local media conversion uses a pinned FFmpeg build, one job at a time, for up to an hour. It stops at the available disk budget, 1 GiB of audio output or 4 GiB of video output, whichever applies first.

## Google account

Select **Antigravity** in chat and open **Model** to see what the signed-in Google account offers. **Create** shows its status, links to [Google One](https://one.google.com/), and shows whether a separate Gemini media API key is available. Google media websites have their own session. Choose the Ultra account there. Google describes [Ultra benefits](https://support.google.com/googleone/answer/16286513?hl=en) and [Gemini API billing](https://ai.google.dev/gemini-api/docs/billing) separately.

## Reader setup on Windows

Follow [Windows setup](SETUP.md#file-previews) to stage the document helpers and FFmpeg. Text, image, archive and media previews need no Python. For PDF and Office previews, set `GAMBIT_READER_PYTHON` to a local Python 3.12 executable or use the default Codex Python runtime. Keep `dist\tools` beside the packaged Gambit folder. After changes to `src\legacy_office.py`, copy the updated file to `dist\tools\gambit-docs` and rerun the document tests.

[File preview tests](SETUP.md#file-preview-tests) use synthetic documents and a local two-second WebM clip. The optional `GAMBIT_AUDIO_TEST` fixture requires an M4B longer than 37,000 seconds with exactly 28 chapters and chapter 25 starting after 20,000 seconds. Playback tests run muted.
