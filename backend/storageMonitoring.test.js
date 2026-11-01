const test = require('node:test');
const assert = require('node:assert/strict');
const {
  BYTES_PER_GB,
  calculateStorageCharge,
  classifyFile,
  extractUploadFilename,
  summarizeStorage,
} = require('./storageMonitoring');

test('storage charge bills whole GB only after the configured limit is exceeded', () => {
  assert.deepEqual(calculateStorageCharge(BYTES_PER_GB, BYTES_PER_GB, 2500), {
    overageGb: 0,
    amountDue: 0,
  });
  assert.deepEqual(calculateStorageCharge(BYTES_PER_GB + 1, BYTES_PER_GB, 2500), {
    overageGb: 1,
    amountDue: 2500,
  });
  assert.deepEqual(calculateStorageCharge(BYTES_PER_GB * 2, BYTES_PER_GB, 2500), {
    overageGb: 1,
    amountDue: 2500,
  });
  assert.deepEqual(calculateStorageCharge(BYTES_PER_GB * 2 + 1, BYTES_PER_GB, 2500), {
    overageGb: 2,
    amountDue: 5000,
  });
});

test('storage file references accept local upload URLs and reject other or unsafe paths', () => {
  assert.equal(extractUploadFilename('https://api.example.test/uploads/schools/logo%20one.png?cache=1'), 'logo one.png');
  assert.equal(extractUploadFilename('/uploads/file.pdf'), 'file.pdf');
  assert.equal(extractUploadFilename('/private-chat-uploads/secret.pdf'), null);
  assert.equal(extractUploadFilename('/uploads/../secret.pdf'), null);
  assert.equal(extractUploadFilename('/uploads/%E0%A4%A'), null);
});

test('storage file categories recognize common file formats and signatures', () => {
  assert.equal(classifyFile('recording.mp4'), 'video');
  assert.equal(classifyFile('report.pdf'), 'pdf');
  assert.equal(classifyFile('letter.docx'), 'documents');
  assert.equal(classifyFile('portrait.jpg'), 'images');
  assert.equal(classifyFile('unknown.bin', Buffer.from('%PDF-1.7')), 'pdf');
});

test('storage summaries include only selected categories and report available optimization signals', () => {
  const result = summarizeStorage({
    database: { bytes: 800, rows: 8 },
    files: [
      { filename: 'one.pdf', bytes: 200, category: 'pdf', modifiedAt: '2026-01-01', hash: 'same' },
      { filename: 'two.pdf', bytes: 200, category: 'pdf', modifiedAt: '2026-01-02', hash: 'same' },
      { filename: 'photo.jpg', bytes: 400, category: 'images', modifiedAt: '2026-01-03', hash: 'image' },
    ],
    includedCategories: ['data', 'pdf'],
  });
  assert.equal(result.usedBytes, 1200);
  assert.equal(result.fileCount, 2);
  assert.equal(result.breakdown.images.bytes, 400);
  assert.equal(result.optimization.duplicateFileCount, 2);
  assert.equal(result.optimization.duplicateBytes, 200);
  assert.deepEqual(result.optimization.duplicateFiles, [
    { filename: 'one.pdf', bytes: 200, category: 'pdf', modifiedAt: '2026-01-01', duplicateOf: null, isRedundantDuplicate: false },
    { filename: 'two.pdf', bytes: 200, category: 'pdf', modifiedAt: '2026-01-02', duplicateOf: 'one.pdf', isRedundantDuplicate: true },
  ]);
  assert.equal(result.optimization.unusedFilesAvailable, false);
});
