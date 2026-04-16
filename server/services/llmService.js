const OpenAI = require('openai');
require('dotenv').config();

/**
 * LLM Service
 * Uses Groq (free, ultra-fast) to generate contextual memory prompts
 * that help dementia patients remember people.
 * Groq is OpenAI-compatible — uses the same SDK with a different baseURL.
 *
 * Get a FREE API key at: https://console.groq.com/keys
 */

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

    return response.choices[0].message.content.trim();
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

    return response.choices[0].message.content.trim();
  } catch (error) {
    console.error('Summary generation error:', error.message);
    return `${personName} — ${relationship}`;
  }
}

module.exports = { generateContextReminder, generateSummary };
