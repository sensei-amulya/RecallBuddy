const OpenAI = require('openai');
require('dotenv').config();
const crypto = require('crypto');

/**
 * Generate a cache key from person name and conversation hash
 */
function generateCacheKey(personName, conversations = []) {
  const conversationHash = crypto
    .createHash('md5')
    .update(JSON.stringify(conversations.slice(-10))) // Last 10 conversations
    .digest('hex')
    .substring(0, 8); // First 8 chars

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

const openai = new OpenAI({
  apiKey: process.env.GROQ_API_KEY,
  baseURL: 'https://api.groq.com/openai/v1',
});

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

  try {
    const response = await openai.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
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

    // Store in cache
    responseCache.set(cacheKey, {
      content,
      timestamp: Date.now(),
    });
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

  try {
    const response = await openai.chat.completions.create({
      model: 'llama-3.3-70b-versatile',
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

    // Store in cache
    responseCache.set(summaryKey, {
      content,
      timestamp: Date.now(),
    });
    console.log(`💾 Summary Cache MISS for ${personName} - stored in cache`);

    return content;
  } catch (error) {
    console.error('Summary generation error:', error.message);
    return `${personName} — ${relationship}`;
  }
}

module.exports = { generateContextReminder, generateSummary, clearExpiredCache };

// Run cache cleanup every 6 hours
setInterval(clearExpiredCache, 6 * 60 * 60 * 1000);
