// Shared renderer global declarations for Nyquest Fusion classic scripts loaded in src/index.html.
// Keeps JSDoc/checkJs aware of cross-script symbols while preserving CSP-safe static loading.

interface RelayBridge {
  call(op: string, data?: unknown): Promise<any>;
  onEvent(handler: (key: string, value: any) => void): void;
  site?(action: string, ...args: unknown[]): Promise<any>;
  terminal?(op: string, data?: unknown): Promise<any>;
  onTerminal?(handler: (event: any) => void): void;
  files?(op: string, data?: unknown): Promise<any>;
  drop?(paths: string[]): Promise<any>;
}

interface Window {
  relay: RelayBridge;
  openTerminal(id: string, draft?: any): Promise<any>;
}

declare const marked: { parse(src: string, options?: Record<string, unknown>): string };
declare const DOMPurify: { sanitize(html: string, config?: Record<string, unknown>): string };
declare const Terminal: any;
declare const FitAddon: any;

declare const $: (selector: string) => any;
declare const dlg: HTMLDialogElement;
declare const box: HTMLTextAreaElement;
declare const call: RelayBridge['call'];
declare const esc: (value: unknown) => string;
declare const btn: (act: string, ico: string, label?: string, cls?: string, info?: string, arg?: string | number) => string;
declare const mini: (op: string, ico: string, title: string, arg?: string | number) => string;
declare const agents: string[];
declare const all: string[];
declare const shortTime: (t: number) => string;
declare const stamp: (t: number) => string;
declare const leaf: (p: string) => string;

declare let state: any;
declare let webId: string;
declare let activeApiTool: any;
declare let themeSample: string;
declare let generating: boolean;
declare let catalogId: string;
declare let catalogGroup: string;
declare let catalogRecords: any[];

declare const gambitThemes: Record<string, [string, ...unknown[]]>;
declare const cliTools: any[];
declare const websiteTools: any[];
declare const extensionUI: { action(op: string, arg?: string): Promise<any>; review(key: string, value: any, force?: boolean): void };
declare const colabUI: any;
declare const spendUI: any;
declare const branchUI: any;
declare const telegramUI: any;
declare const scheduleUI: any;
declare const browserWorkspace: any;

declare function icon(name: string, size?: number): string;
declare function logo(id: string, size?: number): string;
declare function gambitMark(): string;
declare function marks(): string;
declare function fusionArt(): string;
declare function say(message: string): void;
declare function metalabel(id: string): string;
declare function possible(id: string): boolean;
declare function modal(title: string, body: string, foot?: string, wide?: boolean): void;
declare function closeDialog(revert?: boolean): void;
declare function applyTheme(): void;
declare function sampleTheme(theme: string): void;
declare function resize(): void;
declare function saveDraft(): Promise<any>;
declare function change(op: string, data?: Record<string, unknown>, jump?: boolean): Promise<any>;
declare function draw(next: any, jump?: boolean): void;
declare function drawSelectors(): void;
declare function composer(): void;
declare function inspector(): void;
declare function notices(): void;
declare function setup(id?: string): void;
declare function openSite(id: string, route?: string, feature?: string, prompt?: string): Promise<any>;
declare function dispatchChat(op: string, data: Record<string, unknown>): Promise<any>;
declare function invoke(op: string, arg?: string): Promise<any>;
declare function activeChoice(id: string): any;
declare function updateChoices(id: string, choices: any[]): void;
declare function levelName(effort: string): string;
declare function apiChip(): string;
declare function apiInfo(id: string, tool: string): any;
declare function selectedTool(): string;
declare function animationIntent(text: string, chat: any): any;
declare function webMediaIntent(text: string): any;
declare function reviewAnimation(animation: any): any;
declare function reviewWebMedia(kind: string, prompt: string): any;
declare function runGemini(opts: any): Promise<any>;
declare function geminiProgress(value: any): void;
declare function geminiControl(op: string, arg?: string): any;
declare function inlineGemini(asset: any, uuid: string, index: number): string;
declare function submitAnimation(form: any, prompt: string, recover: boolean): any;
declare function cachePrompt(): void;
declare function mediaUsageRow(): string;
declare function studio(): any;
declare function studioGroup(arg: string): any;
declare function studioWeb(arg: string): any;
declare function mediaEditor(arg: string): any;
declare function mediaSettings(arg: string): any;
declare function saveMediaSettings(arg: string): any;
declare function makeMedia(): any;
declare function mediaPreview(index: number): any;
declare function themes(): any;
declare function openLibrary(arg?: string, back?: boolean): any;
declare function listTools(): any;
declare function pinTool(index: number, detail: boolean): any;
declare function toolInfo(index: number): any;
declare function useTool(index: number): any;
declare function externalSite(index: number): any;
declare function openFiles(): any;
declare function proposeReaderBuild(): any;
declare function projects(): any;
declare function projectAction(op: string, arg: string): any;
declare function projectPending(): boolean;
declare function projectTitle(arg: string): any;
declare function saveProject(arg: string): any;
declare function swarmActive(): boolean;
declare function isPlanning(): boolean;
declare function swarmAction(op: string, arg: string): any;
declare function incomingSwarm(value: any): void;
declare function openPicker(kind: string): any;
