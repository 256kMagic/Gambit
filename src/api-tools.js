'use strict';

// Display metadata only. The main process validates the model and constructs
// each provider's tool definition independently of the renderer.
const apiTools = [
  {
    id: 'openai', key: 'webSearch', group: 'Research', title: 'Web search',
    detail: 'Search the public web with OpenAI and read the linked sources.',
    hint: 'Up to 3 hosted calls. Search and token fees apply. Queries may use chat context.',
    source: 'https://developers.openai.com/api/docs/guides/tools-web-search'
  },
  {
    id: 'openai', key: 'codeInterpreter', group: 'Analysis', title: 'Code Interpreter',
    detail: 'Run Python in an OpenAI container for calculations and text-based data analysis.',
    hint: 'Container and token fees apply. Text answers only. No access to this PC.',
    source: 'https://developers.openai.com/api/docs/guides/tools-code-interpreter'
  },
  {
    id: 'openai', key: 'imageGeneration', group: 'Create', title: 'Image generation',
    detail: 'Have OpenAI draw a picture for this message. It is saved in your Downloads folder.',
    hint: 'Image and token fees apply. Uses this message and the chat as the description.',
    source: 'https://developers.openai.com/api/docs/guides/tools-image-generation'
  },
  {
    id: 'anthropic', key: 'webSearch', group: 'Research', title: 'Web search',
    detail: 'Let Claude search the public web and cite its sources when needed.',
    hint: 'Up to 3 searches. Search and token fees apply. Queries may use chat context.',
    source: 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool'
  },
  {
    id: 'anthropic', key: 'codeInterpreter', group: 'Analysis', title: 'Code execution',
    detail: 'Let Claude analyze data with Python or Bash in an Anthropic container.',
    hint: 'Token and possible runtime fees apply. Text answers only. No access to this PC.',
    source: 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/code-execution-tool'
  },
  {
    id: 'anthropic', key: 'webFetch', group: 'Research', title: 'Web fetch',
    detail: 'Let Claude read a web page or PDF whose link is in your message, and list the pages it read.',
    hint: 'Up to 5 pages. Token fees only. Claude reads only links that appear in the conversation.',
    source: 'https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool'
  },
  {
    id: 'xai', key: 'xSearch', group: 'Research', title: 'X Search',
    detail: 'Let Grok search posts and threads on X and cite them. Needs a Grok 4 model.',
    hint: 'Search and token fees apply. Queries may use chat context.',
    source: 'https://docs.grok.com/developers/tools/x-search'
  },
  {
    id: 'xai', key: 'codeInterpreter', group: 'Analysis', title: 'Code execution',
    detail: 'Let Grok write and run Python in an xAI sandbox for calculations and data analysis. Needs a Grok 4 model.',
    hint: 'Tool and token fees apply. Text answers only. No access to this PC.',
    source: 'https://docs.grok.com/docs/guides/tools/code-execution-tool'
  },
  {
    id: 'xai', key: 'webSearch', group: 'Research', title: 'Web search',
    detail: 'Let Grok search the public web and cite its sources when needed. Needs a Grok 4 model.',
    hint: 'Search and token fees apply. Queries may use chat context.',
    source: 'https://docs.x.ai/docs/guides/tools/search-tools'
  },
  {
    id: 'xai', key: 'imageGeneration', group: 'Create', title: 'Grok Imagine picture',
    detail: 'Turn this message into a picture with Grok Imagine. It is saved in your Downloads folder.',
    hint: 'A flat fee per picture. Only this message is sent, not the chat.',
    source: 'https://docs.x.ai/docs/guides/image-generations'
  },
  {
    id: 'googleai', key: 'webSearch', group: 'Research', title: 'Google Search',
    detail: 'Let Gemini search Google and cite its sources, with links to the searches it ran. Needs Gemini 3 or newer.',
    hint: 'Search and token fees apply. The reply arrives in one piece. Queries may use chat context.',
    source: 'https://aistudio.google.com/docs/google-search'
  },
  {
    id: 'googleai', key: 'webFetch', group: 'Research', title: 'URL context',
    detail: 'Let Gemini read the public web pages or PDFs linked in your message, up to 20, and cite them.',
    hint: 'Token fees apply. The reply arrives in one piece. Paywalled, private and video links are not read.',
    source: 'https://aistudio.google.com/docs/url-context'
  },
  {
    id: 'googleai', key: 'codeInterpreter', group: 'Analysis', title: 'Code execution',
    detail: 'Let Gemini write and run Python in a Google sandbox. A chart it draws is saved with the reply.',
    hint: 'Token fees apply. The reply arrives in one piece. No access to this PC.',
    source: 'https://aistudio.google.com/docs/code-execution'
  },
  {
    id: 'nyquest', key: 'webSearch', group: 'Research', title: 'Live web data',
    detail: 'Ask Nyquest to search or fetch a public URL using the current message.',
    hint: 'Your message may go to search services. Retrieved text can increase token costs.',
    source: 'https://nyquest.ai/how-it-works'
  }
];
