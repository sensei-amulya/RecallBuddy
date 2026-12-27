const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpStoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recallbuddy-api-'));
process.env.FALLBACK_STORE_PATH = path.join(tmpStoreDir, 'people.json');
process.env.CALL_HISTORY_PATH = path.join(tmpStoreDir, 'calls.json');

const { cosineSimilarity, findBestMatch } = require('../utils/similarity');
const { httpServer } = require('../index');

function makeEmbedding(seed = 1, length = 128) {
  return Array.from({ length }, (_, i) => Math.sin(seed * (i + 1)));
}

describe('similarity utils', () => {
  it('computes 1.0 for identical vectors and 0 for orthogonal vectors', () => {
    assert.ok(Math.abs(cosineSimilarity([1, 0, 0], [1, 0, 0]) - 1) < 1e-9);
    assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
    assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  });

  it('throws when vector lengths differ', () => {
    assert.throws(() => cosineSimilarity([1, 2], [1, 2, 3]), /same length/i);
  });

  it('finds best match above threshold and skips malformed embeddings', () => {
    const target = makeEmbedding(2);
    const people = [
      { name: 'Broken', embeddings: [1, 2, 3] },
      { name: 'Other', embeddings: target.map((v) => -v) },
      { name: 'Alice', embeddings: target },
    ];
    const { match, similarity } = findBestMatch(target, people, 0.6);
    assert.equal(match?.name, 'Alice');
    assert.ok(similarity > 0.99);
  });
});

describe('RecallBuddy API (in-memory mode)', () => {
  let baseUrl;
  let createdPersonId;

  before(async () => {
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const { port } = httpServer.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => httpServer.close(resolve));
    fs.rmSync(tmpStoreDir, { recursive: true, force: true });
  });

  it('GET /health returns ok status and X-Request-Id header', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('x-request-id'));
    const data = await res.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.database, 'in-memory');
  });

  it('returns 404 JSON and rate-limit headers for unknown /api routes', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    assert.ok(res.headers.get('x-ratelimit-limit'));
    const data = await res.json();
    assert.equal(data.code, 'NOT_FOUND');
  });

  it('POST /api/register-face validates input and registers a person', async () => {
    const badRes = await fetch(`${baseUrl}/api/register-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', embedding: [1, 2, 3] }),
    });
    assert.equal(badRes.status, 400);

    const embedding = makeEmbedding(5);
    const res = await fetch(`${baseUrl}/api/register-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Alice',
        relationship: 'Family',
        embedding,
        photoUrl: 'javascript:alert(1)',
      }),
    });
    assert.equal(res.status, 201);
    const data = await res.json();
    assert.equal(data.person.name, 'Alice');
    assert.equal(data.person.relationship, 'Family');
    assert.ok(data.person.id);
    createdPersonId = data.person.id;

    const ctxRes = await fetch(`${baseUrl}/api/get-context/${createdPersonId}`);
    const ctxData = await ctxRes.json();
    assert.equal(ctxData.person.photoUrl, '');
  });

  it('GET /api/people omits embeddings and includes normalized id', async () => {
    const res = await fetch(`${baseUrl}/api/people`);
    assert.equal(res.status, 200);
    const people = await res.json();
    assert.equal(people.length, 1);
    assert.equal(people[0].id, createdPersonId);
    assert.equal(people[0].embeddings, undefined);
  });

  it('POST /api/identify-face identifies matching face and rejects bad embedding', async () => {
    const badRes = await fetch(`${baseUrl}/api/identify-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: 'not-an-array' }),
    });
    assert.equal(badRes.status, 400);

    const res = await fetch(`${baseUrl}/api/identify-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: makeEmbedding(5) }),
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.identified, true);
    assert.equal(data.person.name, 'Alice');

    const unknownRes = await fetch(`${baseUrl}/api/identify-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: makeEmbedding(5).map((v) => -v) }),
    });
    assert.equal(unknownRes.status, 200);
    const unknownData = await unknownRes.json();
    assert.equal(unknownData.identified, false);
  });

  it('POST /api/store-conversation and GET /api/get-context/:id work together', async () => {
    const convRes = await fetch(`${baseUrl}/api/store-conversation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personId: createdPersonId, text: 'We talked about gardening today.' }),
    });
    assert.equal(convRes.status, 200);
    const convData = await convRes.json();
    assert.equal(convData.conversationCount, 1);

    const ctxRes = await fetch(`${baseUrl}/api/get-context/${createdPersonId}`);
    assert.equal(ctxRes.status, 200);
    const ctxData = await ctxRes.json();
    assert.equal(ctxData.person.conversations.length, 1);
    assert.equal(ctxData.person.conversations[0].text, 'We talked about gardening today.');
  });

  it('PUT /api/people/:id and DELETE /api/people/:id update and remove person', async () => {
    const putRes = await fetch(`${baseUrl}/api/people/${createdPersonId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice Smith', relationship: 'Caregiver' }),
    });
    assert.equal(putRes.status, 200);
    const putData = await putRes.json();
    assert.equal(putData.person.name, 'Alice Smith');
    assert.equal(putData.person.relationship, 'Caregiver');

    const delRes = await fetch(`${baseUrl}/api/people/${createdPersonId}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    const delAgain = await fetch(`${baseUrl}/api/people/${createdPersonId}`, {
      method: 'DELETE',
    });
    assert.equal(delAgain.status, 404);
  });

  it('GET /api/ice-servers and /api/calls CRUD work cleanly', async () => {
    const iceRes = await fetch(`${baseUrl}/api/ice-servers`);
    assert.equal(iceRes.status, 200);
    const iceData = await iceRes.json();
    assert.ok(Array.isArray(iceData.iceServers) && iceData.iceServers.length >= 2);

    const createCall = await fetch(`${baseUrl}/api/calls`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'room-42',
        callerName: 'Alice',
        participants: ['Dr. Bob'],
        durationSec: 60,
        identifiedNames: ['Dr. Bob'],
      }),
    });
    assert.equal(createCall.status, 201);
    const created = await createCall.json();

    const listCalls = await fetch(`${baseUrl}/api/calls`);
    assert.equal(listCalls.status, 200);
    const list = await listCalls.json();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, created.id);

    const delCall = await fetch(`${baseUrl}/api/calls/${created.id}`, { method: 'DELETE' });
    assert.equal(delCall.status, 200);

    const statsRes = await fetch(`${baseUrl}/api/stats`);
    assert.equal(statsRes.status, 200);
    const stats = await statsRes.json();
    assert.equal(typeof stats.totalPeople, 'number');
    assert.equal(typeof stats.totalConversations, 'number');
    assert.equal(typeof stats.totalCalls, 'number');
    assert.ok(Array.isArray(stats.recentPeople));
  });
});
