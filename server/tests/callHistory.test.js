const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { CallHistoryStore } = require('../services/callHistoryStore');

describe('CallHistoryStore', () => {
  let tmpDir;
  let callsPath;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recallbuddy-calls-'));
    callsPath = path.join(tmpDir, 'calls.json');
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists call records across reloads and deletes cleanly', () => {
    const store1 = new CallHistoryStore(callsPath);
    const created = store1.create({
      roomId: 'family-room',
      callerName: 'Patient',
      participants: ['Sarah'],
      durationSec: 125,
      identifiedNames: ['Sarah'],
      transcriptSummary: 'Talked about weekend plans.',
    });
    assert.ok(created.id);

    const store2 = new CallHistoryStore(callsPath);
    const list = store2.list();
    assert.equal(list.length, 1);
    assert.equal(list[0].roomId, 'family-room');
    assert.equal(list[0].durationSec, 125);

    const deleted = store2.deleteById(created.id);
    assert.equal(deleted.id, created.id);

    const store3 = new CallHistoryStore(callsPath);
    assert.equal(store3.list().length, 0);
  });
});
