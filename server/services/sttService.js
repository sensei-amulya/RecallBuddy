const metricsService = require('./metricsService');

function isUsableKey(key) {
  return Boolean(
    key &&
      typeof key === 'string' &&
      key.trim().length > 8 &&
      !key.includes('your-') &&
      key !== 'sk-your-openai-api-key-here'
  );
}

function getSttProvider() {
  if (isUsableKey(process.env.GROQ_API_KEY)) {
    return {
      name: 'groq-whisper',
      apiKey: process.env.GROQ_API_KEY,
      url: process.env.GROQ_STT_URL || 'https://api.groq.com/openai/v1/audio/transcriptions',
      model: process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo',
    };
  }
  if (isUsableKey(process.env.OPENAI_API_KEY)) {
    return {
      name: 'openai-whisper',
      apiKey: process.env.OPENAI_API_KEY,
      url: process.env.OPENAI_STT_URL || 'https://api.openai.com/v1/audio/transcriptions',
      model: process.env.OPENAI_STT_MODEL || 'whisper-1',
    };
  }
  return null;
}

function isSttConfigured() {
  return Boolean(getSttProvider());
}

/**
 * Transcribe base64-encoded audio using Groq/OpenAI Whisper, with graceful fallback.
 */
async function transcribeAudio({
  audioBase64,
  mimeType = 'audio/webm',
  speaker = 'Speaker',
  language = 'en',
  transcriptHint = '',
}) {
  const provider = getSttProvider();
  const safeSpeaker = String(speaker || 'Speaker').trim().slice(0, 60) || 'Speaker';

  if (!provider) {
    metricsService.recordSttCall(true);
    return {
      text: String(transcriptHint || '').trim(),
      speaker: safeSpeaker,
      provider: 'fallback',
      fallback: true,
    };
  }

  try {
    const cleanBase64 = String(audioBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0) {
      metricsService.recordSttCall(true);
      return {
        text: String(transcriptHint || '').trim(),
        speaker: safeSpeaker,
        provider: 'fallback',
        fallback: true,
      };
    }

    const ext = mimeType.includes('mp4') ? 'mp4' : mimeType.includes('wav') ? 'wav' : 'webm';
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: mimeType }), `chunk.${ext}`);
    form.append('model', provider.model);
    if (language) form.append('language', String(language).slice(0, 10));
    form.append('response_format', 'json');

    const response = await fetch(provider.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
      },
      body: form,
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`STT ${provider.name} failed (${response.status}): ${errText.slice(0, 200)}`);
    }

    const data = await response.json();
    const text = String(data?.text || '').trim();
    metricsService.recordSttCall(false);
    return {
      text,
      speaker: safeSpeaker,
      provider: provider.name,
      fallback: false,
    };
  } catch (err) {
    console.warn('STT Error:', err.message);
    metricsService.recordSttCall(true);
    return {
      text: String(transcriptHint || '').trim(),
      speaker: safeSpeaker,
      provider: 'fallback',
      fallback: true,
      error: err.message,
    };
  }
}

module.exports = {
  isSttConfigured,
  getSttProvider,
  transcribeAudio,
};
