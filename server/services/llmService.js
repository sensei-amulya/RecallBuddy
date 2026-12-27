const OpenAI = require('openai');
require('dotenv').config();
const crypto = require('crypto');
const metricsService = require('./metricsService');

const responseCache = new Map();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_SIZE = 500;
const LLM_FAILURE_COOLDOWN_MS = 5 * 60 * 1000; // 5-minute per-provider circuit breaker on 401/403/404

function setCache(key, content) {
  if (responseCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) responseCache.delete(oldestKey);
  }
  responseCache.set(key, { content, timestamp: Date.now() });
}

function limitWords(text, maxWords = 50) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return `${words.slice(0, maxWords).join(' ').replace(/[.,;:!?]+$/, '')}.`;
}

function buildFallbackReminder(personName, conversations = [], existingSummary = '', relationship = '') {
  const relPart = relationship && relationship !== 'Unknown' ? ` (${relationship})` : '';
  const recent = conversations
    .slice(-3)
    .map((c) => String(c.text || '').replace(/^\[Video Call\]:\s*/i, '').trim())
    .filter(Boolean);

  if (recent.length > 0) {
    const lastTalk = recent[recent.length - 1];
    const prevTalk = recent.length > 1 ? recent[recent.length - 2] : '';
    const combined = prevTalk
      ? `${personName}${relPart} is here. Recently you talked about: ${lastTalk}. Earlier: ${prevTalk}.`
      : `${personName}${relPart} is here. Last time you talked about: ${lastTalk}.`;
    return limitWords(combined, 50);
  }

  if (existingSummary) {
    return limitWords(existingSummary, 50);
  }

  return limitWords(`${personName}${relPart} is someone you know.`, 50);
}

function generateCacheKey(personName, conversations = []) {
  const conversationHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(conversations.slice(-10)))
    .digest('hex')
    .substring(0, 12);

  return `reminder:${personName}:${conversationHash}`;
}

function isCacheValid(timestamp) {
  return Date.now() - timestamp < CACHE_TTL;
}

function clearExpiredCache() {
  for (const [key, value] of responseCache.entries()) {
    if (!isCacheValid(value.timestamp)) {
      responseCache.delete(key);
    }
  }
}

function isUsableKey(key) {
  return Boolean(
    key &&
      typeof key === 'string' &&
      key.trim().length > 8 &&
      !key.includes('your-') &&
      key !== 'sk-your-openai-api-key-here'
  );
}

function buildDefaultProviders() {
  const order = (process.env.LLM_PROVIDER_ORDER || 'groq,groq-backup,openai,gemini')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const registry = {
    groq: () => {
      const apiKey = process.env.GROQ_API_KEY;
      if (!isUsableKey(apiKey)) return null;
      return {
        name: 'groq',
        model: process.env.GROQ_MODEL || 'qwen/qwen3.8-27b',
        client: new OpenAI({
          apiKey,
          baseURL: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
        }),
        cooldownUntil: 0,
      };
    },
    'groq-backup': () => {
      const apiKey = process.env.GROQ_API_KEY;
      if (!isUsableKey(apiKey)) return null;
      const primaryModel = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';
      const backupModel = process.env.GROQ_BACKUP_MODEL || 'openai/gpt-oss-20b';
      if (backupModel === primaryModel) return null;
      return {
        name: 'groq-backup',
        model: backupModel,
        client: new OpenAI({
          apiKey,
          baseURL: process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
        }),
        cooldownUntil: 0,
      };
    },
    openai: () => {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!isUsableKey(apiKey)) return null;
      return {
        name: 'openai',
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        client: new OpenAI({
          apiKey,
          ...(process.env.OPENAI_BASE_URL ? { baseURL: process.env.OPENAI_BASE_URL } : {}),
        }),
        cooldownUntil: 0,
      };
    },
    gemini: () => {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!isUsableKey(apiKey)) return null;
      return {
        name: 'gemini',
        model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
        client: new OpenAI({
          apiKey,
          baseURL:
            process.env.GEMINI_BASE_URL ||
            'https://generativelanguage.googleapis.com/v1beta/openai/',
        }),
        cooldownUntil: 0,
      };
    },
  };

  const providers = [];
  for (const name of order) {
    const factory = registry[name];
    if (factory) {
      const p = factory();
      if (p) providers.push(p);
    }
  }
  return providers;
}

const defaultProviders = buildDefaultProviders();

async function runWithProviderFallback(providers, messages) {
  const now = Date.now();
  for (const provider of providers) {
    if (provider.cooldownUntil && now < provider.cooldownUntil) {
      continue;
    }

    try {
      const response = await provider.client.chat.completions.create({
        model: provider.model,
        messages,
        max_tokens: 260,
        temperature: 0.4,
      });

      const raw = response?.choices?.[0]?.message?.content
        ?.replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim();
      if (raw) {
        return { content: limitWords(raw, 50), provider: provider.name };
      }
    } catch (error) {
      console.error(`LLM Error (${provider.name}):`, error.message);
      if (error.status === 401 || error.status === 403 || error.status === 404) {
        provider.cooldownUntil = Date.now() + LLM_FAILURE_COOLDOWN_MS;
      }
    }
  }

  return null;
}

function isLlmConfigured(providers = defaultProviders) {
  return providers.length > 0;
}

function getLlmStatus(providers = defaultProviders) {
  const now = Date.now();
  return {
    configured: providers.length > 0,
    providers: providers.map((p) => ({
      name: p.name,
      model: p.model,
      healthy: !p.cooldownUntil || now >= p.cooldownUntil,
      cooldownRemainingSec: p.cooldownUntil && p.cooldownUntil > now ? Math.ceil((p.cooldownUntil - now) / 1000) : 0,
    })),
  };
}

function invalidateCache(personName) {
  if (!personName) return;
  for (const key of responseCache.keys()) {
    if (key.startsWith(`reminder:${personName}:`) || key === `summary:${personName}`) {
      responseCache.delete(key);
    }
  }
}

async function generateContextReminder(
  personName,
  conversations = [],
  existingSummary = '',
  currentInteraction = '',
  relationship = '',
  providers = defaultProviders
) {
  const cacheKey = generateCacheKey(personName, conversations);
  if (providers === defaultProviders && responseCache.has(cacheKey)) {
    const cached = responseCache.get(cacheKey);
    if (isCacheValid(cached.timestamp)) {
      return cached.content;
    }
    responseCache.delete(cacheKey);
  }

  if (!providers || providers.length === 0) {
    metricsService.recordLlmCall(true);
    return buildFallbackReminder(personName, conversations, existingSummary, relationship);
  }

  const recentConversations = conversations
    .slice(-10)
    .map((c, i) => `${i + 1}. [${new Date(c.timestamp).toLocaleDateString()}] ${c.text}`)
    .join('\n');

  const prompt = `You are an AI assistant helping a dementia patient remember people they know.
A person named "${personName}"${relationship ? ` (relationship: ${relationship})` : ''} is in front of the patient.

${existingSummary ? `Existing relationship summary: ${existingSummary}` : 'No prior summary available.'}

${recentConversations ? `Recent conversation history:\n${recentConversations}` : 'No conversation history yet.'}

${currentInteraction ? `Current interaction context: ${currentInteraction}` : ''}

Write a warm, clear memory reminder in 35 to 50 words MAX so the patient immediately remembers who this is and what they talked about last time.
Do NOT invent facts not in the history. Use simple, comforting language.`;

  const result = await runWithProviderFallback(providers, [
    {
      role: 'system',
      content:
        'You are a gentle AI assistant helping dementia patients remember loved ones. Stay strictly factual to the provided history and keep output under 50 words.',
    },
    { role: 'user', content: prompt },
  ]);

  if (result?.content) {
    metricsService.recordLlmCall(false);
    if (providers === defaultProviders) {
      setCache(cacheKey, result.content);
    }
    return result.content;
  }

  metricsService.recordLlmCall(true);
  return buildFallbackReminder(personName, conversations, existingSummary, relationship);
}

async function generateSummary(
  personName,
  conversations = [],
  relationship = 'Unknown',
  providers = defaultProviders
) {
  const summaryKey = `summary:${personName}`;
  if (providers === defaultProviders && responseCache.has(summaryKey)) {
    const cached = responseCache.get(summaryKey);
    if (isCacheValid(cached.timestamp)) {
      return cached.content;
    }
    responseCache.delete(summaryKey);
  }

  if (!providers || providers.length === 0) {
    metricsService.recordLlmCall(true);
    return buildFallbackReminder(personName, conversations, '', relationship);
  }

  const conversationText = conversations
    .slice(-20)
    .map((c) => `[${new Date(c.timestamp).toLocaleDateString()}] ${c.text}`)
    .join('\n');

  const result = await runWithProviderFallback(providers, [
    {
      role: 'system',
      content:
        'Summarize the relationship and recent conversations between a dementia patient and a loved one in under 50 words. Stay factual.',
    },
    {
      role: 'user',
      content: `Person: ${personName}\nRelationship: ${relationship}\n\nConversation history:\n${conversationText || 'None yet.'}\n\nWrite a ~50-word summary.`,
    },
  ]);

  if (result?.content) {
    metricsService.recordLlmCall(false);
    if (providers === defaultProviders) {
      setCache(summaryKey, result.content);
    }
    return result.content;
  }

  metricsService.recordLlmCall(true);
  return buildFallbackReminder(personName, conversations, '', relationship);
}

module.exports = {
  generateContextReminder,
  generateSummary,
  clearExpiredCache,
  invalidateCache,
  isLlmConfigured,
  getLlmStatus,
  buildFallbackReminder,
  limitWords,
  runWithProviderFallback,
};

const cleanupTimer = setInterval(clearExpiredCache, 6 * 60 * 60 * 1000);
if (cleanupTimer.unref) cleanupTimer.unref();
