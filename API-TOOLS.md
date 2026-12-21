# Nyquest Maxwell shared chat tools

Open **Tool library**, filter by **Shared chat**, choose a tool and select **Use for next message**. Nyquest Maxwell selects the matching API connection. Check the model, the tool chip and **Preview handoff** before sending. Remove the chip to return to ordinary chat. A favorite is a shortcut and never grants ongoing permission.

These tools use the selected API key. [OpenAI](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform) and [Anthropic](https://support.claude.com/en/articles/9876003-why-is-claude-api-usage-billed-separately-from-my-paid-claude-plan) bill API usage separately from chat subscriptions. Eligible plans may include API credits. Each send can incur model charges and additional service fees. Nyquest Maxwell counts sends and reported tokens. A single send can make several hosted tool calls, so the daily send budget cannot cap your bill.

| Connection and tool | What happens on this send | What to expect |
| --- | --- | --- |
| OpenAI · Web search | [Responses web search](https://developers.openai.com/api/docs/guides/tools-web-search) with up to three built-in calls | The request requires a tool call. Look for HTTPS source links in the finished reply. |
| OpenAI · Image generation | [The Responses image tool](https://developers.openai.com/api/docs/guides/tools-image-generation), forced for this send | The handoff is the description. The picture is saved in your Downloads folder as `Gambit-image-….png` and shown on the reply with **Preview image** and **Show file**. |
| OpenAI · Code Interpreter | [Python in an OpenAI container](https://developers.openai.com/api/docs/guides/tools-code-interpreter) with 1 GB of memory and up to three calls | Ask for calculations, tables or an explanation in text. Each request uses automatic container allocation. |
| Claude API · Web search | [Basic web search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) with at most three searches | Claude decides whether to search. Ask explicitly for a search and citations. The organization may need to enable it. |
| Claude API · Code execution | [Python or Bash in Anthropic’s container](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool) | Claude decides whether to execute code. The web search option is separate and uses the basic tool without code filtering. |
| Claude API · Web fetch | [Web fetch](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool) (`web_fetch_20250910`), up to five pages of 50,000 tokens each (0.59) | Put the link in your message: Claude reads only URLs from the conversation, and Nyquest Maxwell also stops it from following links found in MCP or project tool results. The pages it read are listed under the reply. |
| Grok · Web search | [xAI web search](https://docs.x.ai/docs/guides/tools/search-tools) through xAI's Responses API, Grok 4 models only | Grok decides whether to search. Look for HTTPS source links; a notice says when no search was confirmed. |
| Grok · X Search | [X Search](https://docs.grok.com/developers/tools/x-search) through xAI's Responses API, Grok 4 models only (0.59) | Grok searches posts, users and threads on X and links the posts it cites. A notice says when no X search was confirmed. |
| Grok · Code execution | [Code execution](https://docs.grok.com/docs/guides/tools/code-execution-tool) (`code_interpreter`) through xAI's Responses API, Grok 4 models only (0.59) | Grok decides whether to run Python in xAI's sandbox. Text answers only. |
| Grok · Grok Imagine picture | [Grok Imagine](https://docs.x.ai/docs/guides/image-generations) (`grok-imagine-image-2.0`) | Only the current message goes to Grok Imagine, not the chat. The picture is saved like OpenAI's. A picture link from Grok is downloaded only from x.ai or grok.com. |
| Gemini API · Google Search | [Grounding with Google Search](https://aistudio.google.com/docs/google-search) through Gemini's Interactions API, Gemini 3 and later (0.58) | Gemini decides whether to search. Sources go after the sentence they support, and the searches it ran are listed as plain Google links. Google's own search-suggestion HTML is never shown. The reply arrives in one piece. |
| Gemini API · URL context | [URL context](https://aistudio.google.com/docs/url-context) through the Interactions API (0.59) | Put the links in your message: Gemini reads up to 20 public pages or PDFs and cites them. Paywalled, private, YouTube and Google Workspace links are not read. |
| Gemini API · Code execution | [Python in a Google sandbox](https://aistudio.google.com/docs/code-execution) through the Interactions API (0.58) | Gemini decides whether to run code. The code and its raw output stay out of the chat; the first chart it draws is saved like OpenAI's pictures. |
| Nyquest · Live web data | [Nyquest web grounding](https://nyquest.ai/how-it-works) through its [chat API](https://docs.nyquest.ai/developer-api/openai-compatibility) | Nyquest can search or fetch a public URL before routing. The current message is the search input. Retrieved URLs are labeled separately from citations. |

## What leaves this computer

The provider receives the handoff text, including pinned notes, prior turns and attached text snapshots shown in the preview. Search queries may reach external search services. OpenAI and Claude may draw on any part of that context. Keep confidential material out of searches. Treat retrieved web content as untrusted.

Hosted computations run on the provider's infrastructure. Nyquest Maxwell never runs returned code on Windows or mounts a local folder in a provider container. Paste or attach text for analysis and ask for the result in the answer. This version does not upload binary files, fetch generated artifacts or reuse container IDs. A provider may still retain data under its own policies. OpenAI and Gemini Interactions requests set `store: false`, which by itself does not guarantee zero retention.

## Costs and access

Published rates checked December 12, 2026. Account terms and rates can change.

- [OpenAI pricing](https://developers.openai.com/api/docs/pricing) lists $10 per 1,000 searches plus search content tokens at model rates. A 1 GB container lists at $0.03 per 20-minute session, with per-minute billing and a five-minute minimum for eligible sessions.
- [Anthropic search pricing](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool#usage-and-pricing) lists $10 per 1,000 successful searches plus tokens. [Standalone code execution](https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool#usage-and-pricing) has a five-minute minimum, 1,550 included hours per organization per month and a $0.05 hourly container rate beyond that allowance.
- [Gemini API pricing](https://ai.google.dev/pricing) bills Google Search grounding per search query beyond any free allowance, plus tokens; code execution bills only tokens. Nyquest Maxwell has no built-in Gemini prices: add them under **Usage → Spending → Custom prices**.
- [Nyquest](https://nyquest.ai/products) uses its own routing, key and wallet rules. Retrieved content can increase the number of billed input tokens. Check the provider dashboard for actual charges.

Use the provider default if your selected model does not accept a tool. Nyquest Maxwell restricts OpenAI tools to known GPT-6 Astra, Sol, Terra and Luna variants and selected GPT-5.4 through 5.6 models. See [OpenAI model capabilities](https://developers.openai.com/api/docs/models). Claude tools cover selected Claude 4.5 and later families. Gemini tools need Gemini 3 or later, or Gemini Helium, and are not offered for image, speech, live or embedding models. Availability still depends on the account. Unknown model IDs remain available for regular text chat. A generic loopback chat server has no guaranteed hosted tool interface.

## Sources, errors and compatibility

The text streams first, except Gemini's tools and thought summaries, which arrive in one piece. Final answers include provider-supplied HTTPS citations where available. OpenAI annotations identify positions in answer text. [Claude citation events](https://platform.claude.com/docs/en/build-with-claude/citations) identify text blocks. Source labels show the hostname. Verify the destination before opening a link. A notice flags missing confirmation, unusable citations or a reported tool error. An interrupted or paused response does not trigger an automatic retry. Check usage before resending.

Nyquest's public guides describe web grounding and personal API key chat. The exact per-request switch was verified against Nyquest's local October 28 native router source, in `src/router/mod.rs`, `src/web/mod.rs` and `src/web/grounding.rs`. Nyquest Maxwell sends `x-nyquest-web: on` for this option and `off` for ordinary chat to avoid automatic searches of the handoff. It separates the current question into the final user message, checks the grounding status headers and reads `x-nyquest-web-urls` when provided. Hosted versions may differ.

## Reasoning summaries and PDF documents

Two switches in **Settings** (0.55) apply to every API send, not one tool:

- **Show a summary of the reasoning** asks OpenAI reasoning models for `reasoning.summary: auto`, Claude models with adaptive thinking (Claude 4.6 and later) for `thinking: {type: adaptive, display: summarized}`, reads Grok's `reasoning_content` when a model sends it, and (0.58) asks Gemini models with thinking levels for `thinking_summaries: auto` through the Interactions API, so with this switch on those Gemini replies arrive in one piece instead of streaming. The summary sits collapsed above the reply and never goes to another assistant. OpenAI may ask you to verify your organization before it returns summaries.
- **Send attached PDFs as documents** sends up to 5 attached PDFs (32 MB in total) to OpenAI as `input_file` and to Claude as `document` blocks, so the model sees pages, tables and pictures. Their extracted text stays out of that handoff. Other assistants still get the text.

A Nyquest reply with `x-nyquest-settlement: pending` gets a note to check Usage before sending it again.

The automated API tests use simulated HTTP responses, including split streaming events, malformed metadata and tool failures. No paid requests were sent to verify access or current hosted behavior.
