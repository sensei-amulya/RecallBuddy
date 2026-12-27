const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recallbuddy-multi-'));
process.env.FALLBACK_STORE_PATH = path.join(tmpDir, 'people.json');
process.env.CALL_HISTORY_PATH = path.join(tmpDir, 'calls.json');
process.env.AUTH_REQUIRED = 'false';

const { httpServer } = require('../index');

function makeEmbedding(seed = 1, length = 128) {
  return Array.from({ length }, (_, i) => Math.sin(seed * (i + 1)));
}

describe('Multi-Angle Face Embeddings, Dual-Speaker STT & Metrics', () => {
  let baseUrl;
  let personId;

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
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('registers multiple angle embeddings and matches secondary angles', async () => {
    const angleFront = makeEmbedding(3);
    const angleSide = makeEmbedding(17);

    const regRes = await fetch(`${baseUrl}/api/register-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Grandpa Joe',
        relationship: 'Family',
        embeddings: [angleFront, angleSide],
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    assert.equal(regData.person.angleCount, 2);
    personId = regData.person.id;

    // Identify using the secondary angle
    const idRes = await fetch(`${baseUrl}/api/identify-face`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: angleSide }),
    });
    assert.equal(idRes.status, 200);
    const idData = await idRes.json();
    assert.equal(idData.identified, true);
    assert.equal(idData.person.name, 'Grandpa Joe');

    // Add a third angle via POST /api/people/:id/embeddings
    const angleThird = makeEmbedding(29);
    const addAngleRes = await fetch(`${baseUrl}/api/people/${personId}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: angleThird }),
    });
    assert.equal(addAngleRes.status, 200);
    const addAngleData = await addAngleRes.json();
    assert.equal(addAngleData.added, true);
    assert.equal(addAngleData.angleCount, 3);

    // Duplicate angle is skipped
    const dupRes = await fetch(`${baseUrl}/api/people/${personId}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ embedding: angleThird }),
    });
    const dupData = await dupRes.json();
    assert.equal(dupData.added, false);
  });

  it('POST /api/stt/transcribe validates input and attributes speaker in fallback mode', async () => {
    const badRes = await fetch(`${baseUrl}/api/stt/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(badRes.status, 400);

    const sttRes = await fetch(`${baseUrl}/api/stt/transcribe`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speaker: 'Caller (Sarah)',
        transcriptHint: 'I will bring groceries tomorrow morning.',
        personId,
      }),
    });
    assert.equal(sttRes.status, 200);
    const sttData = await sttRes.json();
    assert.equal(sttData.speaker, 'Caller (Sarah)');
    assert.equal(sttData.text, 'I will bring groceries tomorrow morning.');

    const ctxRes = await fetch(`${baseUrl}/api/get-context/${personId}`);
    const ctxData = await ctxRes.json();
    assert.ok(
      ctxData.person.conversations.some((c) =>
        c.text.includes('[Caller (Sarah)]: I will bring groceries tomorrow morning.')
      )
    );
  });

  it('GET /api/metrics returns JSON and Prometheus text formats', async () => {
    const jsonRes = await fetch(`${baseUrl}/api/metrics`);
    assert.equal(jsonRes.status, 200);
    const metrics = await jsonRes.json();
    assert.ok(metrics.http.requestsTotal >= 1);
    assert.ok(typeof metrics.ai.faceIdentifyHits === 'number');
    assert.ok(typeof metrics.ai.sttCallsTotal === 'number');

    const promRes = await fetch(`${baseUrl}/api/metrics?format=prometheus`);
    assert.equal(promRes.status, 200);
    const promText = await promRes.text();
    assert.match(promText, /recallbuddy_http_requests_total/);
    assert.match(promText, /recallbuddy_face_identify_hits_total/);
  });
});
