# Google media in Nyquest Maxwell

## Generate in Gemini · Experimental

1. Open **Create → Image, Video or Music → Google account**. You can also type `/image a blue knight`, `/video sunrise over a lake` or `/music a gentle piano waltz` in chat. Nyquest Maxwell recognizes some direct English requests such as “Draw me a kingfisher.”
2. Review the prompt, up to 8,000 characters. Standard requests send the prompt alone. Both `/animate` and `/film` also send one image. Other chat history, pinned notes and the project brief stay in Nyquest Maxwell. For a standard chat request, **Send as chat** sends the original message through your selected assistant’s usual review process.
3. Choose **Generate in Gemini**. Nyquest Maxwell opens a fresh Gemini page using its own Google session. Sign in there if prompted. Nyquest Maxwell looks for a blank prompt box, submits once and tries to download one result. You can watch the page throughout.
4. The result appears in chat with a preview and **Show file**. With a [shared project](PROJECTS-AND-SWARMS.md), files go to `Assets\Images`, `Assets\Videos` or `Assets\Music`. Otherwise they go to `Downloads\Gambit`. Keep the originals in place for previews. Chat deletion leaves them on disk.

**Check the signed-in account first.** For Google AI Ultra, open **Check membership** and verify the account linked to [Google One](https://one.google.com/). Nyquest Maxwell cannot verify your plan, available tools or remaining credits. Website generation may consume plan quota. It uses no Gemini API key and does not count toward the API meter.

**Review is on by default.** To skip it for future recognized prompts, check **Run future media requests from chat without review** before choosing **Generate in Gemini**. You can also toggle **Settings → Run media requests in Gemini without review**. This preference persists across chats. Attached files trigger review. A selected chat tool takes precedence. For reliable routing, use a slash command or **Create**.

### Score a film with one prompt

Use a shared project chat that already contains a Gemini web image. Type a single message like this one.

```text
/film The blue knight makes two jumps across the board. Keep a crisp wooden tap on each landing and no background music. | Pizzicato cello, harp and celesta, light and playful.
```

The first part describes the shot. The optional part after `|` sets the music style. Leave it off for a default instrumental score. Choose **Generate film** in review or send once with automatic requests enabled.

1. Nyquest Maxwell sends the motion prompt and the latest verified image to Gemini Video. It saves the original in `Assets\Videos`.
2. Nyquest Maxwell looks for strong sounds in the clip and falls back to changes in motion. It adds the duration and measured cue times to the music brief and sends that text to Gemini Music. The full track goes into `Assets\Music`.
3. On this PC, Nyquest Maxwell selects a passage with musical accents near the cues. It can adjust tempo by up to 3% while preserving pitch. It retains the original picture and scene audio, mixes the music with fades and saves an MP4 under `Deliverables`.

Each file has a player and **Show file** in the original conversation. The final card shows how many cues matched musical accents. Cue detection is approximate and depends on the clip. Both website requests use Google plan quota. The mix runs locally. If a later step stops, completed files stay in chat. Check them before sending a new film request.

### Animate a picture and request music separately

1. In the same chat and project as a Gemini web image, type `/animate The blue knight hops across the board, then settles with a soft tap. Hold on the final square.` The composer shows that Send will upload the last image. Review mode also shows its thumbnail and filename.
2. Nyquest Maxwell checks the latest Gemini web image against the saved project and file checksum. A missing, moved or changed image stops the request. It never searches the project for a replacement. The limit is 20 MiB for a JPEG, PNG or WebP. Use `/video` for text alone.
3. For a separate score, describe the timing in a new message, for example `/music Compose a ten-second pizzicato waltz with a soft mallet accent at second four and a sustained final chord.` Gemini receives the music prompt alone. Its track can run longer than the clip. Both results have their own playback controls in chat.

### If generation pauses

- If Gemini shows **Creating content from images and files**, review the notice yourself. Nyquest Maxwell waits up to two minutes and checks the attachment again. It cannot agree to the notice for you.
- If the original result is already in Gemini history, choose **Retrieve existing result** from the account panel with the original prompt in the box. Select the original Gemini chat. Nyquest Maxwell looks for a single matching prompt and result. Retrieval never submits a new request. For a longer thread, click **Download** on the specific result you want.
- Choose **Take over** to stop automatic clicks. Check whether Gemini already received the prompt. If the result is ready, click its **Download** button in the task page.
- If the embedded page cannot sign in or finish, use **Open in browser** from the help panel. This opens a fresh starting page in your regular browser. Save the result there, then choose **Import file** in the active Nyquest Maxwell task. Nyquest Maxwell copies the chosen file and labels it as imported.
- **Stop** ends the local task. It cannot recall a request already submitted. After a stop, error or the 12-minute timeout, check Gemini history before trying again.

Automatic downloads and imports accept one matching file up to 64 MiB. Supported formats are PNG, JPEG and WebP for images, MP4 and WebM for video, and MP3, WAV, OGG and M4A for music. Nyquest Maxwell checks the file type before saving.

### Live verification on December 13, 2026

#### One prompt in Nyquest Maxwell 0.9.1

**The Sapphire Nyquest Maxwell** used the existing Blue Knight image and one `/film` message with review off. An earlier attempt in 0.9.0 stopped before submission when Nyquest Maxwell could not verify the attachment. The update waits for a stable Gemini video composer before attaching the image. The following run completed after one Send without further input.

- Google AI Ultra returned a 10-second video of two jumps at 1280 × 720 and 24 fps. Nyquest Maxwell measured three sound cues at 2.14, 5.22 and 6.22 seconds and included them in the music request.
- Nyquest Maxwell saved the complete 100.2-second stereo MP3 and matched musical accents to all three cues in the local edit. The synced MP4 retained all 240 original picture frames and the scene sounds.
- All three files decoded fully. The original and final video streams had identical SHA-256 checksums. Each new file appeared once with its own player in the project chat after restart. All eight previous media files kept their checksums. Review was restored after the test.

#### Separate video and music prompts

**Fresh Blue Knight test with Google AI Ultra.** Two separate prompts each completed from Send to a saved file and an inline player without manual browser actions. The first music startup required a fix before the prompt could be sent.

- **Video** · In 0.8.6, `/animate` used the existing knight photograph and returned a new 10-second 1280 × 720 MP4 at 24 fps. The knight landed twice, around 2.6 and 6.5 seconds.
- **Music** · The tester used the landing times to write a separate `/music` prompt. The first attempt paused on a blank Gemini page before submission. In 0.8.7, Nyquest Maxwell waited for Music to activate, submitted the saved prompt, selected the audio-only download and returned a new 61.68-second stereo MP3 at 192 kbps.
- **Checks** · Both files decoded fully. Each had a distinct checksum and appeared once in the original project chat after restart. The previous files were unchanged. Neither request needed retrieval, an imported file or a manual download. The combined ten-second preview in Deliverables was mixed locally as a separate step.

#### Earlier runs

- **Automatic image generation passed in 0.8.2.** With review off and Google AI Ultra signed in, a single Send in an empty project chat started a fresh image request. Nyquest Maxwell downloaded a new 2496 × 1664 JPEG about 49 seconds later and showed it inline without further input. The chat filename matched the project file. Its SHA-256 checksum differed from the earlier image, which remained unchanged.
- **A Google account prompt can interrupt a run.** On the first attempt Google asked about connecting other apps before submission. The tester stopped that attempt and started the successful run in a fresh view without choosing either account option.
- **Image recovery also passed.** An earlier image generated in 0.8.0 needed recovery in 0.8.2. Its project file and chat preview matched after restart.
- **Image-to-video needed recovery.** Gemini's first upload notice stopped the initial attempt before submission. With the notice cleared, Nyquest Maxwell 0.8.3 attached the original JPEG, submitted the request once and Gemini generated the two jumps. The video player hid Download until hover. After an update to 0.8.4, the tester opened the original Gemini result in **Retrieve existing result**. Nyquest Maxwell then revealed the controls, downloaded the 1280 × 720 MP4 and saved it to the project and chat. The video decoded at 24 fps with two audible landings. No second render was requested.
- **Music needed recovery.** A separate music prompt included the measured landing times. Gemini returned a 61.75-second track. Its menu offered a video with cover art and an audio-only MP3. The first build paused on that choice. After the tester selected the original conversation in **Retrieve existing result**, Nyquest Maxwell 0.8.6 automatically selected the audio-only track, saved a 192 kbps stereo MP3 in the project and showed it in the same chat as the source image and video. Only one generation was submitted.
- **After restart**, both live results appeared with the original prompts, matching filenames and playback controls. A separate offline replay in the installed 0.8.6 package used simulated Gemini pages and the saved MP4 and MP3. Both automatic downloads matched the original bytes and the players loaded.

## Open a website manually

Under **Open manually**, choose **Open Gemini**, **Open Flow** or **Open Flow Music**. Opening a site leaves your prompt in Nyquest Maxwell’s side panel. Copy and paste it into the page, add references, review the cost and submit it yourself. Use this route for edits or work that depends on earlier material.

For tasks such as extracting layers or remixing a track, use **Tool library → Google media**. Each card gives the steps to follow on the site. **Open in Nyquest Maxwell** loads the site in its own panel. **Open in browser** opens the same starting page in your usual browser. Access and credits depend on the site and your account.

## Generate with the Gemini API

The optional **Gemini API** route uses a separate key and can incur [API charges](https://ai.google.dev/gemini-api/docs/pricing). Check the billing for your API project even if you have an Ultra plan. Switching between **Google account** and **Gemini API** keeps your edited prompt. Both need internet access.

1. In **Create → Google API settings**, save a Gemini API key or use the `GEMINI_API_KEY` environment variable. The saved key is encrypted with your Windows profile.
2. Pick **Image**, **Video** or **Music** and select **Gemini API**. Choose a model and review the prompt. For video choose 3 to 15 seconds and portrait or landscape. **Copy prompt** puts just the prompt on the clipboard.
3. Check the daily request meter, then press **Generate**. Only the displayed prompt and selected settings are sent. The daily budget defaults to 10 attempts. It is a warning threshold, independent of Google's billing and website limits. A failed or stopped request can still incur charges.
4. Preview the file in Nyquest Maxwell or use **Show in folder**. The prompt, model and filename join the active conversation for future handoffs. The binary stays in `Downloads\Gambit`. Like other downloads, these are ordinary files. Keep them there for later previews. Deleting a conversation leaves its downloads intact.

Nyquest Maxwell requests a single inline file, up to 64 MiB. Choose from five [Nano Banana image models](https://ai.google.dev/gemini-api/docs/image-generation), two [Lyria music models](https://ai.google.dev/gemini-api/docs/music-generation) and [Gemini Omni 1.2 Flash](https://ai.google.dev/gemini-api/docs/omni). Google has [retired the Veo 3.1 preview from the Gemini API](https://ai.google.dev/gemini-api/docs/video). Use Flow or the [Cloud studio](https://docs.cloud.google.com/gemini/platform/models/video/generate-videos-from-an-image) for available Veo options.

## Choose the right workspace

| What you want to do | Where to start |
| --- | --- |
| Make or retouch a still | [Gemini Images](https://gemini.google.com/images) uses Nano Banana. Upload a photo, mark the part to change and say what must stay the same. See [Google’s image guide](https://support.google.com/gemini/answer/14286560?hl=en). For crop, rotation and color controls on an existing library photo use the [Google Photos desktop editor](https://support.google.com/photos/answer/6128850?co=GENIE.Platform%3DDesktop&hl=en). |
| Create transparent assets | In [Flow](https://flow.google.com/), select an object and choose **Extract**. On eligible plans, **Tools → Templates** also includes Image Extract for individual layers and SVG Editor for vector designs. [Google’s Flow image guide](https://support.google.com/flow/answer/16729550?hl=en) explains the options. The old [ImageFX](https://labs.google/fx/tools/image-fx) and [Whisk](https://labs.google/fx/tools/whisk) pages now lead to Flow. |
| Animate a photo or make a GIF | [Gemini video](https://gemini.google.com/videos) uses Omni. Choose **Create video**, add references and describe motion, framing and sound. [Availability varies by account and country](https://support.google.com/gemini/answer/16126339?hl=en). |
| Make a sequence of shots | [Flow’s model menu](https://support.google.com/flow/answer/16352836?hl=en) offers Veo 3.1 Lite and Omni Flash where enabled. Use [Frames or Ingredients](https://support.google.com/flow/answer/16353334?hl=en) for continuity, then [Scenebuilder](https://support.google.com/flow/answer/16935718?hl=en) to arrange and trim clips. The [Google Vids card](https://support.google.com/docs/answer/16143507?hl=en) opens a new Workspace video. |
| Compose music | [Gemini Music](https://gemini.google.com/music) turns prompts or photos into [Lyria tracks](https://gemini.google/overview/music-generation/). In [Flow Music](https://www.flowmusic.app/) start a session, add audio or artwork, then use [Compose and Remix](https://support.google.com/flow/answer/17084348?hl=en) to revise. Separate tools create [music videos](https://support.google.com/flow/answer/17084421?hl=en) and [interactive instruments](https://support.google.com/flow/answer/17083802?hl=en). |
| Narrate a script or summarize sources | Assign voices in [AI Studio speech](https://aistudio.google.com/generate-speech). The [speech guide](https://aistudio.google.com/docs/speech-generation) covers delivery controls. For a source-based summary, open [Gemini Notebook](https://notebook.google.com/) and choose Studio → [Audio Overview](https://support.google.com/gemininotebook/answer/16212820?hl=en) or [Video Overview](https://support.google.com/gemininotebook/answer/16454555?hl=en). |
| Explore visual designs | Try [Stitch](https://stitch.google.com/) for app screens, [Project Genie](https://labs.google/projectgenie) for interactive environments, [Playground](https://labs.google/playground) for games or [Flow Tools](https://support.google.com/flow/answer/17104535?hl=en) to build a reusable workflow. The [Google Labs directory](https://labs.google/) lists current experiments. |
| Prepare product media | Use Pomelli [Photoshoot](https://support.google.com/labs/answer/17090481?hl=en) and [Promo Video](https://support.google.com/labs/answer/19039819?hl=en), or [Product Studio](https://support.google.com/merchants/answer/15400787) from a Merchant Center catalog. |
| Score a YouTube video | Eligible channels can generate instrumentals with [Dream Track](https://support.google.com/youtube/answer/11609357?hl=en) or browse the [Audio Library](https://support.google.com/youtube/answer/3376882). The [MusicFX DJ link](https://labs.google/fx/tools/music-fx-dj) now leads to Flow Music. |

## Carry a creative decision to another assistant

**Generate in Gemini** and API generation add the prompt and filename to chat automatically. For manual website work, follow these steps.

1. Open a tool in **Browser** or **Create**. Use **Project → Prompt → Copy prompt** for just the brief.
2. To include notes, project context and recent conversation, review **Project → Handoff** and select **Copy handoff**. Paste into the Google page, attach your chosen references and review what you are sharing before submitting.
3. Save the result. Use **Add reply** to record the selected take, filename and next step. For example, “Keep take 3, saved as harbor-dawn.mp4. The camera moves left. Score the first eight seconds with soft piano and no vocals.”
4. Switch assistants in the same Nyquest Maxwell thread. The saved note can travel in the handoff. Video, audio and image bytes stay separate. A filename alone does not give an assistant access to the file.

## Save a manual website export

In a regular Google browser tab, wait until the render is ready. Click **Allow one download**, choose **Download** on the Google page within 60 seconds, then confirm the filename and folder in the Windows **Save As** dialog. Repeat for each file. Closing the panel, loading a new page or switching sites cancels the permission. Canceling the dialog leaves the file unsaved.

For these manual exports Nyquest Maxwell checks the download origin, declared media type and file extension. It does not inspect file contents. Common formats include PNG, JPEG, WebP, GIF, MP4, WebM, MP3 and WAV. Use your usual browser for SVG, ZIP, plug-ins, multiple files, unsupported hosts or files reported as generic binary data. No file opens automatically.

## Sign-in, access and credits

Google media pages share a dedicated Nyquest Maxwell sign-in session. The trash button clears that session across those pages. Antigravity and your usual browser keep separate sign-ins. Use **Open in browser** if Google requires a pop-up, microphone, a different login method or a destination outside the panel’s allowed sites. It opens the tool’s starting page, so you may need to select the project again.

Check [Flow credits](https://support.google.com/flow/answer/16526234?hl=en) under your profile and check the cost shown for the selected model. Review [Flow Music plans](https://support.google.com/flow/answer/17083870?hl=en) separately under your username → **Account settings**. [Flow Music access](https://support.google.com/flow/answer/17083868?hl=en) requires a verified adult account and a supported region. Website activity does not count toward Nyquest Maxwell’s shared-chat send alerts.
