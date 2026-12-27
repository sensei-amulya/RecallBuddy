const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  limitWords,
  buildFallbackReminder,
  generateContextReminder,
  runWithProviderFallback,
  getLlmStatus,
} = require('../services/llmService');

function countWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean).length;
}

describe('LLM Evaluation — 50-word Context Summary & Groundedness', () => {
  it('limitWords enforces <= 50 words cleanly', () => {
    const longText = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
    const result = limitWords(longText, 50);
    assert.ok(countWords(result) <= 50);
    assert.ok(result.endsWith('.'));
  });

  it('buildFallbackReminder includes recent talk context and stays <= 50 words', () => {
    const conversations = [
      { text: '[Video Call]: We talked about planting roses in the backyard garden this Sunday.', timestamp: new Date() },
      { text: '[Video Call]: She promised to bring homemade apple pie and photos from Sarah’s graduation.', timestamp: new Date() },
    ];

    const reminder = buildFallbackReminder('Priya', conversations, '', 'Daughter');
    const words = countWords(reminder);

    assert.ok(words > 5 && words <= 50, `Expected 6-50 words, got ${words}`);
    assert.ok(reminder.includes('Priya'), 'Must ground person name');
    assert.ok(reminder.includes('Daughter'), 'Must ground relationship');
    assert.ok(reminder.toLowerCase().includes('apple pie'), 'Must include recent talk context');
  });

  it('buildFallbackReminder caps very long conversation chunks at 50 words', () => {
    const longChunk = Array.from({ length: 90 }, (_, i) => `topic${i}`).join(' ');
    const reminder = buildFallbackReminder('Dr. Mehta', [{ text: longChunk, timestamp: new Date() }], '', 'Doctor');
    assert.ok(countWords(reminder) <= 50);
  });

  it('generateContextReminder returns a grounded <= 50 word summary', async () => {
    const conversations = [
      { text: 'Discussed morning walk schedule and blood pressure checkup.', timestamp: new Date() },
    ];
    const reminder = await generateContextReminder('Rohan', conversations, '', '', 'Son');
    assert.ok(countWords(reminder) <= 50);
    assert.ok(reminder.includes('Rohan'));
  });

  it('runWithProviderFallback trips circuit breaker on 404 and falls back to next provider', async () => {
    const failingProvider = {
      name: 'groq',
      model: 'bad-model',
      cooldownUntil: 0,
      client: {
        chat: {
          completions: {
            create: async () => {
              const err = new Error('404 model not found');
              err.status = 404;
              throw err;
            },
          },
        },
      },
    };
    const backupProvider = {
      name: 'openai',
      model: 'gpt-4o-mini',
      cooldownUntil: 0,
      client: {
        chat: {
          completions: {
            create: async () => ({
              choices: [
                {
                  message: {
                    content: Array.from({ length: 65 }, (_, i) => `word${i}`).join(' '),
                  },
                },
              ],
            }),
          },
        },
      },
    };

    const providers = [failingProvider, backupProvider];
    const result = await runWithProviderFallback(providers, [{ role: 'user', content: 'hi' }]);
    assert.equal(result.provider, 'openai');
    assert.ok(countWords(result.content) <= 50);
    assert.ok(failingProvider.cooldownUntil > Date.now());

    const status = getLlmStatus(providers);
    assert.equal(status.providers[0].healthy, false);
    assert.equal(status.providers[1].healthy, true);
  });
});
