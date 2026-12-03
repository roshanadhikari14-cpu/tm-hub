const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../lib/papers');

const files = [
  { kind: 'qp', name: 'paper.pdf', size: 5 * 1024 * 1024 },
  { kind: 'ans', name: 'IMG 1.JPG', size: 300 },
];

test('files are checked and split into parts', () => {
  const f = P.cleanFiles(files);
  assert.deepStrictEqual(f.map((x) => [x.kind, x.ext, x.parts]), [['qp', 'pdf', 2], ['ans', 'jpg', 1]]);
});
test('both the question paper and the answer sheet are needed', () => {
  assert.throws(() => P.cleanFiles([files[0]]), /answer sheet/);
  assert.throws(() => P.cleanFiles([files[1]]), /question paper/);
});
test('other file types and huge uploads are refused', () => {
  assert.throws(() => P.cleanFiles([files[0], { kind: 'ans', name: 'a.heic', size: 10 }]), /PDF, JPG or PNG/);
  assert.throws(() => P.cleanFiles([files[0], { kind: 'ans', name: 'a.jpg', size: 25 * 1024 * 1024 }]), /too big/);
  assert.throws(() => P.cleanFiles([files[0], { kind: 'ans', name: 'a.jpg', size: 0 }]), /empty/);
});
test('content must match the file type', () => {
  assert.equal(P.looksLike('pdf', Buffer.from('%PDF-1.7 x')), true);
  assert.equal(P.looksLike('jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0])), true);
  assert.equal(P.looksLike('png', Buffer.from([0x89, 0x50, 0x4e, 0x47])), true);
  assert.equal(P.looksLike('pdf', Buffer.from('<html>')), false);
});
test('the PC takes waiting jobs, oldest first, and ones it dropped hours ago', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  const jobs = [
    { id: 'c', status: 'waiting', at: '2026-12-03T09:00:00Z' },
    { id: 'a', status: 'ready', at: '2026-12-01T09:00:00Z' },
    { id: 'b', status: 'working', at: '2026-12-02T09:00:00Z', takenAt: '2026-12-03T07:00:00Z' },
    { id: 'd', status: 'working', at: '2026-12-02T09:00:00Z', takenAt: '2026-12-03T09:50:00Z' },
    { id: 'e', status: 'uploading', at: '2026-12-02T09:00:00Z' },
  ];
  assert.deepStrictEqual(P.queue(jobs, now).map((j) => j.id), ['b', 'c']);
});
test('parts are saved, joined and removed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'papers-'));
  P.writePart(dir, 'p1', 'u0', 0, Buffer.from('ab'));
  P.writePart(dir, 'p1', 'u0', 1, Buffer.from('cd'));
  assert.equal(P.readJoined(dir, 'p1', 'u0', 2).toString(), 'abcd');
  assert.equal(P.readJoined(dir, 'p1', 'u0', 3), null);
  assert.deepStrictEqual(P.partNames('p1', 'u0', 2), ['papers/p1/u0-0', 'papers/p1/u0-1']);
  fs.rmSync(dir, { recursive: true, force: true });
});
