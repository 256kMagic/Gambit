'use strict';
// https://platform.claude.com/docs/en/about-claude/model-deprecations
// https://code.claude.com/docs/en/model-config#adjust-effort-level
// Claude Code and the direct API can have different defaults. Keep exact IDs
// distinct from aliases, which follow the user's provider and configuration.
const FOUR_SIX = ['low', 'medium', 'high', 'max'];
const CLAUDE_VERSIONS = [
  ['claude-sonnet-5-5', 'Sonnet 5.5', 'medium'],
  ['claude-opus-5-5', 'Opus 5.5', 'medium'],
  ['claude-haiku-5-5', 'Haiku 5.5', 'medium'],
  ['claude-fable-5-2', 'Fable 5.2', 'medium'],
  ['claude-sonnet-5', 'Sonnet 5', 'high'],
  ['claude-sonnet-4-6', 'Sonnet 4.6', 'high', FOUR_SIX],
  ['claude-opus-5', 'Opus 5', 'high'],
  ['claude-opus-4-8', 'Opus 4.8', 'high'],
  ['claude-opus-4-7', 'Opus 4.7', 'xhigh'],
  ['claude-opus-4-6', 'Opus 4.6', 'high', FOUR_SIX],
  ['claude-haiku-4-5-20251001', 'Haiku 4.5', '', []],
  ['claude-fable-5-1', 'Fable 5.1', 'high'],
  ['claude-fable-5', 'Fable 5', 'high']
];
module.exports=CLAUDE_VERSIONS;
