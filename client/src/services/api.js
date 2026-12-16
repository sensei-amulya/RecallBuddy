/**
 * API Service
 * Handles all communication with the backend server.
 */

const API_BASE = '/api';

async function request(url, options = {}) {
  const { timeoutMs = 10000, ...fetchOptions } = options;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...fetchOptions,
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

/**
 * Check backend health & database mode.
 * @returns {Promise<object>}
 */
export async function getHealth() {
  return request('/health');
}

/**
 * Identify a face by sending its embedding to the backend.
 * @param {number[]} embedding - 128-dimensional face descriptor
 * @param {string} currentInteraction - Optional current speech context
 * @returns {Promise<object>} Identification result with context reminder
 */
export async function identifyFace(embedding, currentInteraction = '') {
  return request(`${API_BASE}/identify-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embedding, currentInteraction }),
  });
}

/**
 * Register a new face with the system.
 * @param {string} name - Person's name
 * @param {number[]} embedding - 128-dimensional face descriptor
 * @param {string} relationship - Relationship label
 * @returns {Promise<object>} Registration result
 */
export async function registerFace(name, embedding, relationship = 'Unknown') {
  return request(`${API_BASE}/register-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, embedding, relationship }),
  });
}

/**
 * Store a conversation log for a person.
 * @param {string} personId - Person ID
 * @param {string} text - Conversation text
 * @returns {Promise<object>}
 */
export async function storeConversation(personId, text) {
  return request(`${API_BASE}/store-conversation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personId, text }),
  });
}

/**
 * Get full context for a person.
 * @param {string} personId - Person ID
 * @returns {Promise<object>}
 */
export async function getContext(personId) {
  return request(`${API_BASE}/get-context/${personId}`);
}

/**
 * Get all registered people.
 * @returns {Promise<Array>}
 */
export async function getPeople() {
  return request(`${API_BASE}/people`);
}

/**
 * Update a person's details.
 * @param {string} personId - Person ID
 * @param {{ name?: string, relationship?: string }} updates
 * @returns {Promise<object>}
 */
export async function updatePerson(personId, updates) {
  return request(`${API_BASE}/people/${personId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
}

/**
 * Delete a person.
 * @param {string} personId - Person ID
 * @returns {Promise<object>}
 */
export async function deletePerson(personId) {
  return request(`${API_BASE}/people/${personId}`, {
    method: 'DELETE',
  });
}

/**
 * Fetch WebRTC ICE (STUN/TURN) server configuration.
 * @returns {Promise<{ iceServers: Array }>}
 */
export async function getIceServers() {
  return request(`${API_BASE}/ice-servers`);
}

/**
 * Fetch recent video call history records.
 * @returns {Promise<Array>}
 */
export async function getCallHistory(limit = 30) {
  return request(`${API_BASE}/calls?limit=${limit}`);
}

/**
 * Save a completed video call record.
 * @param {object} payload
 * @returns {Promise<object>}
 */
export async function saveCallRecord(payload) {
  return request(`${API_BASE}/calls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/**
 * Delete a call history record.
 * @param {string} callId
 * @returns {Promise<object>}
 */
export async function deleteCallRecord(callId) {
  return request(`${API_BASE}/calls/${callId}`, {
    method: 'DELETE',
  });
}
