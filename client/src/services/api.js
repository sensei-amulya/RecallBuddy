/**
 * API Service
 * Handles all communication with the backend server, including JWT auth.
 */

const API_BASE = '/api';
const TOKEN_KEY = 'recallbuddy_token';
const USER_KEY = 'recallbuddy_user';

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user) {
  try {
    if (user) {
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(USER_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function clearAuth() {
  setAuthToken('');
  setStoredUser(null);
}

async function request(url, options = {}) {
  const { timeoutMs = 10000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  const token = getAuthToken();
  const headers = {
    ...(fetchOptions.headers || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  try {
    const response = await fetch(url, {
      ...fetchOptions,
      headers,
      signal: fetchOptions.signal || controller.signal,
    });
    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : { error: await response.text() };

    if (!response.ok) {
      throw new Error(data?.error || `Request failed (${response.status})`);
    }
    return data;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error('Request timed out. Please check server connection.');
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

export async function login(username, password) {
  const data = await request(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (data?.token) setAuthToken(data.token);
  if (data?.user) setStoredUser(data.user);
  return data;
}

export async function registerAccount({ username, password, displayName, role, patientId }) {
  const data = await request(`${API_BASE}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, displayName, role, patientId }),
  });
  if (data?.token) setAuthToken(data.token);
  if (data?.user) setStoredUser(data.user);
  return data;
}

export async function getMe() {
  return request(`${API_BASE}/auth/me`);
}

export async function getHealth() {
  return request('/health');
}

export async function identifyFace(embedding, currentInteraction = '') {
  return request(`${API_BASE}/identify-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embedding, currentInteraction }),
  });
}

/**
 * Register a new face with single or multi-angle embeddings.
 */
export async function registerFace(name, embeddingOrEmbeddings, relationship = 'Unknown') {
  const isMulti = Array.isArray(embeddingOrEmbeddings) && Array.isArray(embeddingOrEmbeddings[0]);
  const body = isMulti
    ? { name, embeddings: embeddingOrEmbeddings, relationship }
    : { name, embedding: embeddingOrEmbeddings, relationship };

  return request(`${API_BASE}/register-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function addPersonAngle(personId, embedding) {
  return request(`${API_BASE}/people/${personId}/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embedding }),
  });
}

export async function storeConversation(personId, text) {
  return request(`${API_BASE}/store-conversation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personId, text }),
  });
}

export async function transcribeAudioChunk({ audioBase64, mimeType, speaker, personId, transcriptHint }) {
  return request(`${API_BASE}/stt/transcribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType, speaker, personId, transcriptHint }),
    timeoutMs: 15000,
  });
}

export async function getContext(personId) {
  return request(`${API_BASE}/get-context/${personId}`);
}

export async function getPeople() {
  return request(`${API_BASE}/people`);
}

export async function updatePerson(personId, updates) {
  return request(`${API_BASE}/people/${personId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
}

export async function deletePerson(personId) {
  return request(`${API_BASE}/people/${personId}`, {
    method: 'DELETE',
  });
}

export async function getIceServers() {
  return request(`${API_BASE}/ice-servers`);
}

export async function getCallHistory(limit = 30) {
  return request(`${API_BASE}/calls?limit=${limit}`);
}

export async function saveCallRecord(payload) {
  return request(`${API_BASE}/calls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deleteCallRecord(callId) {
  return request(`${API_BASE}/calls/${callId}`, {
    method: 'DELETE',
  });
}

export async function getStats() {
  return request(`${API_BASE}/stats`);
}

export async function getMetrics() {
  return request(`${API_BASE}/metrics`);
}
