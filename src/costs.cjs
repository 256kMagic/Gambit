'use strict';
// Cost estimates from token counts that Nyquest Maxwell already records. Nothing here
// contacts a provider. Prices are USD per million tokens at the standard tier
// and can be overridden in Settings, because providers change them.
//
// Sources, checked December 16 2026:
// https://platform.claude.com/docs/en/about-claude/pricing
// https://developers.openai.com/api/docs/pricing
const { providers, labels } = require('./core.cjs');

const DAY = 86_400_000;
const CHECKED = '2026-12-16';
// [input, cached input, output]. Cache writes are priced at 1.25x input.
const PRICES = {
  'claude-fable-5-2': [8, 0.2, 40], 'claude-mythos-5-2': [8, 0.2, 40],
  'claude-fable-5-1': [10, 0.25, 50], 'claude-mythos-5-1': [10, 0.25, 50],
  'claude-fable-5': [10, 1, 50], 'claude-mythos-5': [10, 1, 50],
  'claude-opus-5-5': [4, 0.2, 20], 'claude-opus-5': [5, 0.5, 25],
  'claude-opus-4-8': [5, 0.5, 25], 'claude-opus-4-7': [5, 0.5, 25], 'claude-opus-4-6': [5, 0.5, 25], 'claude-opus-4-5': [5, 0.5, 25],
  'claude-sonnet-5-5': [2, 0.1, 10], 'claude-sonnet-5': [2, 0.2, 10], 'claude-sonnet-4-6': [3, 0.3, 15],
  'claude-haiku-5-5': [0.1, 0.01, 0.5], 'claude-haiku-4-5': [1, 0.1, 5],
  // Claude Code aliases resolve to the newest model of each family.
  fable: [8, 0.2, 40], opus: [4, 0.2, 20], sonnet: [2, 0.1, 10], haiku: [0.1, 0.01, 0.5],
  'gpt-6.3-astra': [8, 0.4, 40], 'gpt-6.2-astra': [8, 0.4, 40], 'gpt-6-astra': [10, 1, 50],
  'gpt-6.2-sol': [2, 0.1, 10], 'gpt-6.1-sol': [2, 0.1, 10], 'gpt-6-sol': [2, 0.2, 10],
  'gpt-6.1-terra': [1, 0.05, 5], 'gpt-6-luna': [0.1, 0.01, 0.5],
  'gpt-5.6-sol': [5, 0.5, 30], 'gpt-5.6-terra': [2, 0.2, 12], 'gpt-5.6-luna': [0.2, 0.02, 1.2],
  'gpt-5.5': [5, 0.5, 30], 'gpt-5.5-pro': [30, 30, 180], 'gpt-5.4': [2.5, 0.25, 15], 'gpt-5.4-pro': [30, 30, 180],
  'gpt-5.4-mini': [0.75, 0.075, 4.5], 'gpt-5.4-nano': [0.2, 0.02, 1.25],
  'gpt-5.2': [1.75, 0.175, 14], 'gpt-5.2-pro': [21, 21, 168], 'gpt-5.1': [1.25, 0.125, 10], 'gpt-5.3-codex': [1.75, 0.175, 14]
};
// Direct API connections are billed per token. CLI sign-ins usually draw on a
// subscription, so their figure is what the same tokens would cost on the API.
const BILLED = new Set(['openai', 'anthropic', 'nyquest', 'xai', 'googleai']);
const FREE = new Set(['local']);

function normal(model) {
  // "openai/gpt-6.2-sol", "claude-opus-5-5-20261101" and "Claude Opus 5.5" all
  // resolve to the same entry.
  return String(model || '').trim().toLowerCase().replace(/^[a-z0-9-]+\//, '').replace(/\s+/g, '-')
    .replace(/^(claude-[a-z]+)-(\d+)\.(\d+)/, '$1-$2-$3').replace(/\[.*\]$/, '');
}
function priceFor(model, overrides = {}) {
  const name = normal(model);
  if (!name) return null;
  const table = { ...PRICES, ...overrides };
  if (Object.hasOwn(table, name)) return { key: name, rates: table[name] };
  // Only a dated snapshot or "latest" inherits a price. An unknown variant
  // such as a new "-mini" stays unpriced instead of borrowing a sibling's rate.
  const dated = /^(.+?)[-@](?:\d{4}-?\d{2}-?\d{2}|latest)$/.exec(name);
  return dated && Object.hasOwn(table, dated[1]) ? { key: dated[1], rates: table[dated[1]] } : null;
}
// Dollars for one usage record, or null when the model has no price.
function estimate(usage, model, overrides) {
  if (!usage || !Number.isSafeInteger(usage.input) || !Number.isSafeInteger(usage.output)) return null;
  const found = priceFor(model, overrides);
  if (!found) return null;
  const [input, cachedRate, output] = found.rates;
  const cached = Math.min(usage.cached || 0, usage.input);
  const written = Math.min(usage.written || 0, usage.input - cached);
  const fresh = usage.input - cached - written;
  return (fresh * input + cached * cachedRate + written * input * 1.25 + usage.output * output) / 1e6;
}
function checkOverrides(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid price table.');
  const entries = Object.entries(value);
  if (entries.length > 60) throw Error('Enter up to 60 custom prices.');
  const result = {};
  for (const [key, rates] of entries) {
    const name = normal(key);
    if (!/^[a-z0-9][a-z0-9_.:@+-]{0,119}$/.test(name)) throw Error('Check the model name ' + JSON.stringify(String(key).slice(0, 40)) + '.');
    if (!Array.isArray(rates) || rates.length !== 3 || !rates.every(n => Number.isFinite(n) && n >= 0 && n <= 10000)) {
      throw Error('Prices for ' + name + ' must be three numbers from 0 to 10,000.');
    }
    result[name] = rates.map(n => Math.round(n * 10000) / 10000);
  }
  return result;
}
function checkLimits(value = {}) {
  const amount = n => {
    if (n === undefined || n === null || n === '' || n === 0) return 0;
    if (!Number.isFinite(n) || n < 0 || n > 100000) throw Error('Enter a dollar limit from 0 to 100,000.');
    return Math.round(n * 100) / 100;
  };
  return { daily: amount(value.daily), monthly: amount(value.monthly), block: value.block === true };
}
function settings(prefs = {}) {
  return { limits: checkLimits(prefs.spend || {}), prices: prefs.prices && typeof prefs.prices === 'object' ? prefs.prices : {} };
}
function money(n) {
  if (!Number.isFinite(n)) return '—';
  if (n > 0 && n < 0.01) return '<$0.01';
  return '$' + n.toFixed(2);
}
// One pass over the last 31 days of send attempts plus the current chats.
// Failed attempts that reported usage count, because providers bill them.
function summary(db, now = Date.now()) {
  const { limits, prices } = settings(db.prefs);
  const today = new Date(now).setHours(0, 0, 0, 0);
  const month = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), 1).getTime();
  const blank = () => ({ today: 0, month: 0, tokens: 0, unpriced: 0, models: {} });
  const byProvider = Object.fromEntries(providers.map(id => [id, blank()]));
  let billedToday = 0, billedMonth = 0, valueToday = 0, valueMonth = 0;
  for (const e of db.usage || []) {
    if (!byProvider[e.id] || !e.usage || !(e.at >= month && e.at <= now)) continue;
    const row = byProvider[e.id];
    const model = e.model || db.configs?.[e.id]?.model || '';
    const cost = FREE.has(e.id) ? 0 : estimate(e.usage, model, prices);
    row.tokens += e.usage.input + e.usage.output;
    if (cost === null) { row.unpriced++; continue; }
    row.month += cost;
    if (e.at >= today) row.today += cost;
    const key = priceFor(model, prices)?.key || model || 'unknown';
    row.models[key] = (row.models[key] || 0) + cost;
    if (BILLED.has(e.id)) { billedMonth += cost; if (e.at >= today) billedToday += cost; }
    else { valueMonth += cost; if (e.at >= today) valueToday += cost; }
  }
  const threshold = db.prefs?.threshold || 80;
  const share = (spent, limit) => limit ? 100 * spent / limit : 0;
  const daily = share(billedToday, limits.daily), monthly = share(billedMonth, limits.monthly);
  return {
    checked: CHECKED, limits, custom: Object.keys(prices).length,
    billed: { today: billedToday, month: billedMonth }, value: { today: valueToday, month: valueMonth },
    daily, monthly, warning: Math.max(daily, monthly) >= threshold, over: (limits.daily && billedToday >= limits.daily) || (limits.monthly && billedMonth >= limits.monthly) || false,
    providers: Object.fromEntries(Object.entries(byProvider).map(([id, r]) => [id, { ...r, billed: BILLED.has(id), free: FREE.has(id),
      models: Object.entries(r.models).sort((a, b) => b[1] - a[1]).slice(0, 4) }]))
  };
}
// Cost of one chat's saved replies, for the chat header and project totals.
function chatCost(chat, prefs = {}) {
  const { prices } = settings(prefs);
  let total = 0, priced = 0, unpriced = 0;
  for (const t of chat?.turns || []) {
    if (!t.usage || FREE.has(t.id)) continue;
    const cost = estimate(t.usage, t.model, prices);
    if (cost === null) unpriced++;
    else { total += cost; priced++; }
  }
  return { total, priced, unpriced };
}
function projects(db) {
  const totals = new Map();
  for (const chat of db.threads || []) {
    if (!chat.folder) continue;
    const { total, priced } = chatCost(chat, db.prefs);
    if (!priced) continue;
    const key = chat.folder.toLowerCase();
    const entry = totals.get(key) || { folder: chat.folder, total: 0, chats: 0 };
    entry.total += total;
    entry.chats++;
    totals.set(key, entry);
  }
  return [...totals.values()].sort((a, b) => b.total - a.total).slice(0, 8);
}
// Sending to a billed API connection is refused when a limit is reached and
// the user asked Nyquest Maxwell to stop there.
function guard(db, id, now = Date.now()) {
  if (!BILLED.has(id)) return;
  const s = summary(db, now);
  if (!s.limits.block || !s.over) return;
  const which = s.limits.daily && s.billed.today >= s.limits.daily ? 'daily limit of ' + money(s.limits.daily)
    : 'monthly limit of ' + money(s.limits.monthly);
  throw Object.assign(Error('Estimated API spending has reached your ' + which + '. Raise the limit in Usage → Spending, or use a CLI assistant.'), { code: 'SPEND_LIMIT' });
}

module.exports = { PRICES, CHECKED, BILLED, DAY, normal, priceFor, estimate, checkOverrides, checkLimits, settings, summary, chatCost, projects, guard, money, labels };
