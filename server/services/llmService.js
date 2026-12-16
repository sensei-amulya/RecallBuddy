const OpenAI = require('openai');
require('dotenv').config();
const crypto = require('crypto');

// In-memory bounded cache for LLM responses to reduce API billing and latency
const responseCache = new Map();
const CACHE_TTL = 30 * 60 * 1000; // 30 minutes cache TTL
const MAX_CACHE_SIZE = 500;

function setCache(key, content) {
  if (responseCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey !== undefined) responseCache.delete(oldestKey);
  }
  responseCache.set(key, { content, timestamp: Date.now() });
}

/**
 * Generate a cache key from person name and conversation hash
 */
function generateCacheKey(personName, conversations = []) {
  const conversationHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(conversations.slice(-10))) // Last 10 conversations
    .digest('hex')
    .substring(0, 12);

  return `reminder:${personName}:${conversationHash}`;
}

/**
 * Check if cache entry is still valid
 */
function isCacheValid(timestamp) {
  return Date.now() - timestamp < CACHE_TTL;
}

/**
 * Clear expired cache entries
 */
function clearExpiredCache() {
  for (const [key, value] of responseCache.entries()) {
    if (!isCacheValid(value.timestamp)) {
      responseCache.delete(key);
    }
  }
}

const apiKey = process.env.GROQ_API_KEY;
const isPlaceholderKey = !apiKey || apiKey.includes('your-') || apiKey === 'sk-your-openai-api-key-here';

const LLM_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

const openai = !isPlaceholderKey
  ? new OpenAI({
      apiKey,
      baseURL: 'https://api.groq.com/openai/v1',
    })
  : null;

/**
 * Check whether the LLM client is configured with a real API key.
 */
function isLlmConfigured() {
  return Boolean(openai);
}

/**
 * Invalidate cached entries for a person (e.g. after new conversation or update).
 */
function invalidateCache(personName) {
  if (!personName) return;
  for (const key of responseCache.keys()) {
    if (key.startsWith(`reminder:${personName}:`) || key === `summary:${personName}`) {
      responseCache.delete(key);
    }
  }
}

/**
 * Generate a contextual memory reminder for a recognized person.
 * @param {string} personName - Name of the recognized person
 * @param {Array} conversations - Past conversation logs
 * @param {string} existingSummary - Current summary if any
 * @param {string} currentInteraction - Current speech/context (optional)
 * @returns {Promise<string>} A short, warm contextual reminder
 */
async function generateContextReminder(personName, conversations = [], existingSummary = '', currentInteraction = '') {
  // Check cache first
  const cacheKey = generateCacheKey(personName, conversations);
  if (responseCache.has(cacheKey)) {
    const cached = responseCache.get(cacheKey);
    if (isCacheValid(cached.timestamp)) {
      console.log(`✅ Cache HIT for ${personName}`);
      return cached.content;
    } else {
      responseCache.delete(cacheKey); // Remove expired entry
    }
  }

  // Build a concise conversation history (last 10 entries max)
  const recentConversations = conversations
    .slice(-10)
    .map((c, i) => `${i + 1}. [${new Date(c.timestamp).toLocaleDateString()}] ${c.text}`)
    .join('\n');

  const prompt = `You are an AI assistant helping a dementia patient remember people they know.
A person named "${personName}" has been detected in front of the patient.

${existingSummary ? `Existing relationship summary: ${existingSummary}` : 'No prior summary available.'}

${recentConversations ? `Recent conversation history with this person:\n${recentConversations}` : 'No conversation history yet.'}

${currentInteraction ? `Current interaction context: ${currentInteraction}` : ''}

Generate a SHORT, warm, and reassuring contextual reminder (2-3 sentences max) to help the patient remember this person.
Focus on key facts: who they are, how they know them, and any recent interactions.
Use simple, friendly language. Be specific but concise.
Do NOT start with "This is" — make it more natural.`;

  if (!openai) {
    return existingSummary || `${personName} — someone you know.`;
  }

  try {
    const response = await openai.chat.completions.create({
      model: LLM_MODEL,
      messages: [
        {
          role: 'system',
          content: 'You are a gentle, caring AI assistant that helps dementia patients remember their loved ones. Keep responses brief, warm, and factual.',
        },
        { role: 'user', content: prompt },
      ],
      max_tokens: 150,
      temperature: 0.7,
    });

    const content = response.choices[0].message.content.trim();

    // Store in bounded cache
    setCache(cacheKey, content);
    console.log(`💾 Cache MISS for ${personName} - stored in cache`);

    return content;
  } catch (error) {
    console.error('LLM Error:', error.message);
    // Fallback: return basic info if LLM fails
    return existingSummary || `${personName} — someone you know.`;
  }
}

/**
 * Generate/update a relationship summary for long-term storage.
 * @param {string} personName - Name of the person
 * @param {Array} conversations - Full conversation history
 * @param {string} relationship - Relationship label
 * @returns {Promise<string>} Updated summary
 */
async function generateSummary(personName, conversations = [], relationship = 'Unknown') {
  // Check cache first (separate key for summaries)
  const summaryKey = `summary:${personName}`;
  if (responseCache.has(summaryKey)) {
    const cached = responseCache.get(summaryKey);
    if (isCacheValid(cached.timestamp)) {
      console.log(`✅ Summary Cache HIT for ${personName}`);
      return cached.content;
    } else {
      responseCache.delete(summaryKey);
    }
  }

  const conversationText = conversations
    .slice(-20)
    .map((c) => `[${new Date(c.timestamp).toLocaleDateString()}] ${c.text}`)
    .join('\n');

  if (!openai) {
    return `${personName} — ${relationship}`;
  }

  try {
    const response = await openai.chat.completions.create({
      model: LLM_MODEL,
      messages: [
        {
          role: 'system',
          content: 'Summarize the relationship between a dementia patient and a known person. Be concise (2-3 sentences).',
        },
        {
          role: 'user',
          content: `Person: ${personName}\nRelationship: ${relationship}\n\nConversation history:\n${conversationText || 'None yet.'}\n\nWrite a brief relationship summary.`,
        },
      ],
      max_tokens: 100,
      temperature: 0.5,
    });

    const content = response.choices[0].message.content.trim();

    // Store in bounded cache
    setCache(summaryKey, content);
    console.log(`💾 Summary Cache MISS for ${personName} - stored in cache`);

    return content;
  } catch (error) {
    console.error('Summary generation error:', error.message);
    return `${personName} — ${relationship}`;
  }
}

module.exports = {
  generateContextReminder,
  generateSummary,
  clearExpiredCache,
  invalidateCache,
  isLlmConfigured,
};

// Run cache cleanup every 6 hours (unref so it doesn't keep test/process alive)
const cleanupTimer = setInterval(clearExpiredCache, 6 * 60 * 60 * 1000);
if (cleanupTimer.unref) cleanupTimer.unref();
