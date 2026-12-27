const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recallbuddy-auth-'));
process.env.FALLBACK_STORE_PATH = path.join(tmpDir, 'people.json');
process.env.CALL_HISTORY_PATH = path.join(tmpDir, 'calls.json');
process.env.USERS_STORE_PATH = path.join(tmpDir, 'users.json');
process.env.JWT_SECRET = 'test-super-secret-jwt-key-12345';

const { signToken, verifyToken, hashPassword, verifyPassword } = require('../utils/auth');
const { httpServer } = require('../index');

function makeEmbedding(seed = 1, length = 128) {
  return Array.from({ length }, (_, i) => Math.sin(seed * (i + 1)));
}

describe('Auth, RBAC, Tenant Scoping & Socket.IO Handshake', () => {
  let baseUrl;
  let caregiverToken;
  let patientToken;
  let otherCaregiverToken;
  let createdPersonId;

  before(async () => {
    process.env.AUTH_REQUIRED = 'true';
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const { port } = httpServer.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.AUTH_REQUIRED = 'false';
    await new Promise((resolve) => httpServer.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('signs/verifies JWT and hashes/verifies passwords', () => {
    const token = signToken({ sub: 'u1', role: 'Caregiver', patientId: 'p1' }, 60);
    const decoded = verifyToken(token);
    assert.equal(decoded.sub, 'u1');
    assert.equal(decoded.role, 'Caregiver');

    const hash = hashPassword('secret123');
    assert.equal(verifyPassword('secret123', hash), true);
    assert.equal(verifyPassword('wrongpass', hash), false);
  });

  it('rejects unauthenticated requests when AUTH_REQUIRED=true', async () => {
    const res = await fetch(`${baseUrl}/api/people`);
    assert.equal(res.status, 401);
  });

  it('registers Caregiver and Patient accounts and logs in', async () => {
    const regCaregiver = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'caregiver1',
        password: 'password123',
        displayName: 'Alex Caregiver',
        role: 'Caregiver',
        patientId: 'circle-alpha',
      }),
    });
    assert.equal(regCaregiver.status, 201);
    const cgData = await regCaregiver.json();
    assert.ok(cgData.token);
    assert.equal(cgData.user.role, 'Caregiver');
    caregiverToken = cgData.token;

    const regPatient = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'patient1',
        password: 'password123',
        displayName: 'Martha Patient',
        role: 'Patient',
        patientId: 'circle-alpha',
      }),
    });
    assert.equal(regPatient.status, 201);
    const ptData = await regPatient.json();
    patientToken = ptData.token;

    const regOther = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'caregiver2',
        password: 'password123',
        displayName: 'Other Caregiver',
        role: 'Caregiver',
        patientId: 'circle-beta',
      }),
    });
    assert.equal(regOther.status, 201);
    otherCaregiverToken = (await regOther.json()).token;

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'caregiver1', password: 'password123' }),
    });
    assert.equal(loginRes.status, 200);

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${caregiverToken}` },
    });
    assert.equal(meRes.status, 200);
    const meData = await meRes.json();
    assert.equal(meData.user.username, 'caregiver1');
  });

  it('enforces RBAC (Patient cannot delete/edit/view metrics) and patientId scoping', async () => {
    const createRes = await fetch(`${baseUrl}/api/register-face`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${caregiverToken}`,
      },
      body: JSON.stringify({
        name: 'Dr. Elena',
        relationship: 'Doctor',
        embedding: makeEmbedding(11),
      }),
    });
    assert.equal(createRes.status, 201);
    createdPersonId = (await createRes.json()).person.id;

    // Patient in same circle can read people
    const ptList = await fetch(`${baseUrl}/api/people`, {
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    assert.equal(ptList.status, 200);
    assert.equal((await ptList.json()).length, 1);

    // Caregiver in different circle cannot see circle-alpha's people
    const otherList = await fetch(`${baseUrl}/api/people`, {
      headers: { Authorization: `Bearer ${otherCaregiverToken}` },
    });
    assert.equal(otherList.status, 200);
    assert.equal((await otherList.json()).length, 0);

    // Patient gets 403 on Caregiver-only routes
    const ptDel = await fetch(`${baseUrl}/api/people/${createdPersonId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    assert.equal(ptDel.status, 403);

    const ptMetrics = await fetch(`${baseUrl}/api/metrics`, {
      headers: { Authorization: `Bearer ${patientToken}` },
    });
    assert.equal(ptMetrics.status, 403);

    // Caregiver can view metrics
    const cgMetrics = await fetch(`${baseUrl}/api/metrics`, {
      headers: { Authorization: `Bearer ${caregiverToken}` },
    });
    assert.equal(cgMetrics.status, 200);
  });

  it('enforces Socket.IO handshake auth when AUTH_REQUIRED=true', async () => {
    // 1. Engine.IO open
    const open1 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
    const open1Text = await open1.text();
    const sid1 = JSON.parse(open1Text.slice(1)).sid;

    // 2. Socket.IO namespace CONNECT without token -> rejected by io.use
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid1}`, {
      method: 'POST',
      body: '40',
    });
    const poll1 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid1}`);
    const poll1Text = await poll1.text();
    assert.match(poll1Text, /Authentication required/i);

    // 3. Socket.IO namespace CONNECT with valid JWT -> accepted
    const open2 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
    const open2Text = await open2.text();
    const sid2 = JSON.parse(open2Text.slice(1)).sid;

    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid2}`, {
      method: 'POST',
      body: `40${JSON.stringify({ token: caregiverToken })}`,
    });
    const poll2 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid2}`);
    const poll2Text = await poll2.text();
    assert.match(poll2Text, /^40\{"sid":/);

    // 4. Room isolation across care circles: circle-beta joining same roomId sees empty all-users
    const open3 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
    const open3Text = await open3.text();
    const sid3 = JSON.parse(open3Text.slice(1)).sid;

    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid3}`, {
      method: 'POST',
      body: `40${JSON.stringify({ token: otherCaregiverToken })}`,
    });
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid3}`);

    // Socket 2 (circle-alpha) joins 'shared-room'
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid2}`, {
      method: 'POST',
      body: `42${JSON.stringify(['join-room', { roomId: 'shared-room', username: 'Alpha' }])}`,
    });
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid2}`);

    // Socket 3 (circle-beta) joins 'shared-room' -> must receive all-users: []
    await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid3}`, {
      method: 'POST',
      body: `42${JSON.stringify(['join-room', { roomId: 'shared-room', username: 'Beta' }])}`,
    });
    const poll3 = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${sid3}`);
    const poll3Text = await poll3.text();
    assert.match(poll3Text, /\["all-users",\[\]\]/);
  });

  it('rejects duplicate username with 409 and invalid JWT with 401', async () => {
    const dupRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'caregiver1',
        password: 'password123',
      }),
    });
    assert.equal(dupRes.status, 409);

    const badJwtRes = await fetch(`${baseUrl}/api/people`, {
      headers: { Authorization: 'Bearer invalid.jwt.token' },
    });
    assert.equal(badJwtRes.status, 401);
  });
});
