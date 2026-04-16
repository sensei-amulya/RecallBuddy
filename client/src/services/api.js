/**
 * API Service
 * Handles all communication with the backend server.
 */

const API_BASE = '/api';

/**
 * Identify a face by sending its embedding to the backend.
 * @param {number[]} embedding - 128-dimensional face descriptor
 * @param {string} currentInteraction - Optional current speech context
 * @returns {Promise<object>} Identification result with context reminder
 */
export async function identifyFace(embedding, currentInteraction = '') {
  const response = await fetch(`${API_BASE}/identify-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ embedding, currentInteraction }),
  });
  return response.json();
}

/**
 * Register a new face with the system.
 * @param {string} name - Person's name
 * @param {number[]} embedding - 128-dimensional face descriptor
 * @param {string} relationship - Relationship label
 * @returns {Promise<object>} Registration result
 */
export async function registerFace(name, embedding, relationship = 'Unknown') {
  const response = await fetch(`${API_BASE}/register-face`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, embedding, relationship }),
  });
  return response.json();
}

/**
 * Store a conversation log for a person.
 * @param {string} personId - MongoDB ID of the person
 * @param {string} text - Conversation text
 * @returns {Promise<object>}
 */
export async function storeConversation(personId, text) {
  const response = await fetch(`${API_BASE}/store-conversation`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ personId, text }),
  });
  return response.json();
}

/**
 * Get full context for a person.
 * @param {string} personId - MongoDB ID
 * @returns {Promise<object>}
 */
export async function getContext(personId) {
  const response = await fetch(`${API_BASE}/get-context/${personId}`);
  return response.json();
}

/**
 * Get all registered people.
 * @returns {Promise<Array>}
 */
export async function getPeople() {
  const response = await fetch(`${API_BASE}/people`);
  return response.json();
}

/**
 * Update a person's details.
 * @param {string} personId - MongoDB ID
 * @param {{ name?: string, relationship?: string }} updates
 * @returns {Promise<object>}
 */
export async function updatePerson(personId, updates) {
  const response = await fetch(`${API_BASE}/people/${personId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  return response.json();
}

/**
 * Delete a person.
 * @param {string} personId - MongoDB ID
 * @returns {Promise<object>}
 */
export async function deletePerson(personId) {
  const response = await fetch(`${API_BASE}/people/${personId}`, {
    method: 'DELETE',
  });
  return response.json();
}
