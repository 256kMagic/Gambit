# Opening files in Maxwell

Select **Open files**, press **Ctrl + O**, drop files into the main window or use the paperclip. Choose up to 12 local files. Click a file on the left to switch previews. Closing the viewer stops playback and releases file access. **Import chat** is still for conversation exports.

## What you can do

| Input | Available in the viewer |
| --- | --- |
| Word, Excel, PowerPoint | Built in, with no Python or Office needed. Excel opens as a grid with column letters, row numbers and a tab for each sheet. Word opens as formatted text with headings, lists, tables and its PNG, JPEG, GIF and WebP pictures in place (up to 30 pictures, 8 MB each), including pictures in tables and text boxes, with header and footer pictures such as a logo at the end; **Attach** under a picture adds it to your next message, and other picture types are named in the text. PowerPoint opens slide by slide. **Plain text** shows the raw text to attach. Formulas show their last saved value, and macros, links and embedded objects never run or load. Macro-enabled and template variants work too. Older DOC, XLS and PPT files need the optional document tools and are best effort. |
| PDF | The text layer, page by page, ready to attach, with no extra tools: Maxwell reads it with a built-in copy of PDF.js in a separate process with a time limit (up to 500 pages and 200,000 characters). **Open in PDF viewer** shows every page in Chromium's PDF viewer, with zoom, search, rotate and print. With the optional document tools, the file viewer also shows rendered pages. Scanned pages have no text layer: use **Read text (OCR)**, below. |
| Other documents | RTF, EPUB, ODT, ODS and ODP text. Large documents may show only part of their contents. |
| Text, source and data | UTF-8 and BOM-marked UTF-16. **Markdown** is shown formatted, including maths and Mermaid diagrams, with **Source** for the raw text. **CSV and TSV** open as a grid. **HTML and SVG** show as text, and **Open page (scripts off)** renders them in the Maxwell viewer without running scripts. Code files such as `.js`, `.py`, `.ps1`, `.cs` and `.json` are highlighted by their extension (partial previews stay plain); logs and other text show as inert text. Use the page controls for large files. |
| Audiobooks and audio | M4B, MP3, M4A, WAV, FLAC, Ogg and other compatible codecs. Skip 15 seconds, change speed or jump to a chapter when the M4B has a Nero chapter index. |
| Video | MP4, WebM and other compatible formats. **Convert for playback** makes a temporary local copy for supported codecs that cannot play directly. |
| Images | Common raster images including PNG, JPEG, WebP and GIF. Click the preview to zoom. Some extra formats use a single rasterized frame. |
| PCAP and PCAPNG | A passive summary of complete records in the first MiB. No packet payloads, endpoint list, replay or live capture. |
| ZIP, TAR and TAR.GZ | Bounded directory listings. Archive members stay inside the archive. Some encrypted, split, extended or very large archives need another reader. |

**Attach excerpt** opens a text review. Select a passage first, or edit the proposed excerpt. Only the filename and reviewed text join the chat. The next send may share that text with the selected assistant. The combined limit is 40,000 characters across 12 snapshots. Use **Preview handoff** to review all outgoing context. Playback and visual previews do not send the binary to a model. Project-enabled assistants may independently have access to files inside their selected project.

## Read text from scans and pictures (OCR)

A scanned PDF, or a JPEG, PNG, WebP, GIF, BMP or AVIF picture, offers **Read text (OCR)**. Maxwell reads the text on this PC with a built-in copy of Tesseract (English, plus one more language you choose), then shows it like any other text, ready for **Attach excerpt…**. Check it first: OCR can misread words, especially in faint, rotated, handwritten or small print.

- Nothing leaves the PC. The reading runs in a hidden window with no network access, no access to Maxwell or your files, and only the text comes back.
- **Settings → OCR also reads** adds one of 17 languages to English: Arabic, Chinese (Simplified or Traditional), Dutch, French, German, Hindi, Italian, Japanese, Korean, Polish, Portuguese, Russian, Spanish, Turkish, Ukrainian or Vietnamese. Its model (1–3 MB) downloads once from jsDelivr's copy of the tesseract.js language data, the first time OCR uses it, and is used only if its size and SHA-256 match the values built into Maxwell. **Remove them** in Settings deletes the downloaded models. Reading still happens offline.
- Up to 40 pages of a PDF, files up to 64 MB, 200,000 characters and 5 minutes per file. Closing the file viewer stops it.
- A typical page takes a second or two. Pages with a text layer already show their text without OCR.

## The Maxwell viewer

The Maxwell viewer is a separate window for PDFs, local web pages and links. From 0.64.0 it is also a small web browser: **Ctrl + K** → *Open web browser* opens an empty one.

- **Links** in replies ask **Open in Maxwell** or **Open in browser**. Check **Remember my choice** to stop asking, or change it in **Settings → Open links in**.
- The viewer uses its own temporary session. Its cookies and sign-ins are cleared when Maxwell closes and are never shared with your browser or with Maxwell.
- Pages can't reach Maxwell or your files, and camera, microphone, location, notification and similar requests are always refused. Downloads ask where to save.
- Only web links open in it. A local file opens only when you choose it in the file viewer, and local HTML and SVG pages never run scripts.
- Links and the web browser have a bar above the page: Back, Forward, Reload (Stop while loading), the address field, **{}** for developer tools and **↗** to open the page in your browser. The label in the address field says **Secure** (https), **Not secure** (http) or **Local** (this PC).
- Type a web address, a site name such as `example.com` (opened with https) or `localhost:3000` (http), or words to search DuckDuckGo. **Ctrl + L** goes to the address field and **Esc** puts back the current address. Other kinds of address, such as `file:` or `javascript:`, are refused.
- **F12** opens the page's developer tools in their own window. They work on the page only; nothing in them can reach Maxwell or your files.
- The **Page** menu has Back, Forward, Reload, Print and **Open in your browser** (or **Open with its default app** for a file). **View** zooms and opens developer tools.

## Preview local dev servers

When a reply or a check after edits mentions a local address such as `http://localhost:3000`, `127.0.0.1:8000` or `http://[::1]:5173`, **Preview** appears under the reply. Clicking a local link in a reply does the same.

- Each chat has one preview window. It runs the page's scripts, like a browser, in its own temporary session, separate from Maxwell, the Maxwell viewer and your browser. Permission requests are refused.
- The page only moves between local addresses. A link to another site opens in the normal Maxwell viewer.
- **Screenshot** next to the message box, **Attach screenshot** in the preview's menu bar or **Ctrl + Shift + S** attaches the page to the chat's next message, like a pasted picture (up to 6 pictures per message). The window title confirms it.
- After a reply changes files, the preview reloads. Press **F5** or use the reload button next to **Screenshot** at any time.
- The preview has the same bar as the browser, with **Console** and **Screenshot**. Typing a local address moves the preview; another site opens in a separate viewer.
- **Console** (**Ctrl + Shift + J**) opens a panel under the page with what the page logged: errors, warnings, messages, pages that failed to load and a crashed page. The badge counts errors. **Errors & warnings** hides the rest, **Clear** empties the list.
- **Add to chat message** puts the listed entries (the latest 100, up to 12,000 characters) at the end of the chat's message box as a code block, after anything you already typed. Nothing is sent until you send the message, so you can trim it first.
- **Ctrl + K** lists Preview, Reload preview and Attach preview screenshot.

## When a reader is missing

1. Check the proposed format label and choose **Review research request**. If you choose **Not now**, no research starts.
2. **Launch research** opens an independent read-only Codex chat with web search. The displayed request contains only a format hint and generic requirements. It uses your Codex allowance. The software supplies no original file, filename, path, project or previous chat.
3. For a completed report, choose **Build reader in a copy** under Shared context before adding further messages. The confirmed build lets Codex edit and test a fresh copy of the packaged source in the Windows profile’s Reader builds folder. Read the resulting changes and test report before installing. No generated reader is activated automatically.

Credential files, linked paths and remote drives are blocked. A file extension cannot guarantee support. Encrypted files, unsupported encodings, damaged documents or missing codecs may require another tool. The text worker limits input to 32 MiB, extracted text to 120,000 characters, and supported page or spreadsheet counts. Page images have separate limits. Local media conversion uses a pinned FFmpeg build, one job at a time, for up to an hour. It stops at the available disk budget, 1 GiB of audio output or 4 GiB of video output, whichever applies first.

## Google account

Select **Antigravity** in chat and open **Model** to see what the signed-in Google account offers. **Create** shows its status, links to [Google One](https://one.google.com/), and shows whether a separate Gemini media API key is available. Google media websites have their own session. Choose the Ultra account there. Google describes [Ultra benefits](https://support.google.com/googleone/answer/16286513?hl=en) and [Gemini API billing](https://ai.google.dev/gemini-api/docs/billing) separately.

## Reader setup on Windows

Follow [Windows setup](SETUP.md#file-previews) to stage the document helpers and FFmpeg. Text, image, archive and media previews need no Python. PDF text needs no Python. For PDF page pictures and older Office formats, set `GAMBIT_READER_PYTHON` to a local Python 3.12 executable or use the default Codex Python runtime. Keep `dist\tools` beside the packaged Maxwell folder. After changes to `src\legacy_office.py`, copy the updated file to `dist\tools\gambit-docs` and rerun the document tests.

[File preview tests](SETUP.md#file-preview-tests) use synthetic documents and a local two-second WebM clip. The optional `GAMBIT_AUDIO_TEST` fixture requires an M4B longer than 37,000 seconds with exactly 28 chapters and chapter 25 starting after 20,000 seconds. Playback tests run muted.
