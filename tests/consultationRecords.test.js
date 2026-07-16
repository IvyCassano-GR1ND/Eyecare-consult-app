const test = require('node:test');
const assert = require('node:assert/strict');
const { appendRecord, toggleArchive } = require('../lib/consultationRecords');

test('appendRecord adds a record entry', () => {
  const consultation = { id: 'c1', records: [] };
  const updated = appendRecord(consultation, '已记录');
  assert.equal(updated.records.length, 1);
  assert.match(updated.records[0].text, /已记录/);
});

test('toggleArchive flips archived state', () => {
  const consultation = { id: 'c1', archived: false };
  const updated = toggleArchive(consultation);
  assert.equal(updated.archived, true);
});
