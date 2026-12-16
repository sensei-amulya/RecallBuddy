const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const { PersonStore } = require('../services/personStore');

function makeEmbedding(seed = 1) {
  return Array.from({ length: 128 }, (_, i) => Math.cos(seed * (i + 1)));
}

describe('PersonStore file-backed fallback', () => {
  let tmpDir;
  let storePath;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'recallbuddy-store-'));
    storePath = path.join(tmpDir, 'people.json');
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('persists created people across store instances and supports delete', async () => {
    const store1 = new PersonStore(storePath);
    const created = await store1.create({
      name: 'Martha',
      embeddings: makeEmbedding(3),
      relationship: 'Neighbor',
    });
    assert.ok(created.tempId);

    const store2 = new PersonStore(storePath);
    const list = await store2.listSummaries();
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'Martha');
    assert.equal(list[0].embeddings, undefined);

    const deleted = await store2.deleteById(created.tempId);
    assert.equal(deleted.name, 'Martha');

    const store3 = new PersonStore(storePath);
    const listAfter = await store3.listSummaries();
    assert.equal(listAfter.length, 0);
  });
});
