const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const BYTES_PER_GB = 1024 ** 3;
const STORAGE_TABLES = new Set([
  'school_storage_policies',
  'school_storage_snapshots',
  'school_storage_alerts',
  'school_storage_invoices',
  'school_storage_quarantine',
]);

function calculateStorageCharge(usedBytes, limitBytes, pricePerGb) {
  const overageGb = Number(usedBytes) > Number(limitBytes)
    ? Math.ceil((Number(usedBytes) - Number(limitBytes)) / BYTES_PER_GB) : 0;
  return { overageGb, amountDue: Math.round(overageGb * Number(pricePerGb) * 100) / 100 };
}

function quoteIdentifier(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function classifyFile(filePath, header = Buffer.alloc(0)) {
  const extension = path.extname(filePath).toLowerCase();
  if (['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'].includes(extension)
    || header.toString('ascii', 4, 8) === 'ftyp'
    || header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP') {
    return 'video';
  }
  if (extension === '.pdf' || header.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (['.doc', '.docx', '.odt', '.txt', '.rtf', '.xls', '.xlsx', '.ppt', '.pptx'].includes(extension)) return 'documents';
  if (['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.heic'].includes(extension)
    || header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
    || header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'images';
  }
  return 'other';
}

function extractUploadFilename(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let pathname = value.trim();
  try {
    if (/^https?:\/\//i.test(pathname)) pathname = new URL(pathname).pathname;
  } catch {
    return null;
  }
  const marker = pathname.toLowerCase().lastIndexOf('/uploads/');
  if (marker < 0 && !pathname.toLowerCase().startsWith('uploads/')) return null;
  let relativePath;
  try { relativePath = decodeURIComponent(pathname.slice(marker >= 0 ? marker + 9 : 8).split(/[?#]/, 1)[0]); } catch { return null; }
  const pathParts = relativePath.split(/[\\/]/);
  if (!relativePath || path.isAbsolute(relativePath)
    || pathParts.some((part) => !part || part === '.' || part === '..' || part.includes(':'))) return null;
  const filename = path.basename(relativePath);
  return filename && path.basename(filename) === filename ? filename : null;
}

async function getSchoolTableMetadata(pool) {
  const [rows] = await pool.query(`SELECT table_name AS "tableName"
    FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name = 'school_id'
    ORDER BY table_name`);
  return rows.map((row) => row.tableName).filter((tableName) => !STORAGE_TABLES.has(tableName));
}

async function getDatabaseUsage(pool, schoolId, tables) {
  if (!tables.length) return { bytes: 0, rows: 0 };
  const fragments = tables.map((tableName) => {
    const table = quoteIdentifier(tableName);
    return `SELECT COALESCE(SUM(pg_column_size(t)), 0)::BIGINT AS bytes, COUNT(*)::BIGINT AS rows
      FROM public.${table} t WHERE t.school_id = ?`;
  });
  const sql = `SELECT COALESCE(SUM(bytes), 0)::BIGINT AS bytes, COALESCE(SUM(rows), 0)::BIGINT AS rows
    FROM (${fragments.join(' UNION ALL ')}) table_usage`;
  const [result] = await pool.query(sql, tables.map(() => schoolId));
  return { bytes: Number(result[0]?.bytes || 0), rows: Number(result[0]?.rows || 0) };
}

async function getSchoolFileReferences(pool, schoolId, tables) {
  const fragments = tables.map((tableName) => {
    const table = quoteIdentifier(tableName);
    return `SELECT kv.value AS value FROM public.${table} t
      CROSS JOIN LATERAL jsonb_each_text(to_jsonb(t)) kv
      WHERE t.school_id = ?
        AND kv.key ~* '(file|image|photo|video|attachment|document|storage).*(url|path|key)?|^(url|path|key)$'
        AND kv.value ~* '(/uploads/|^uploads/)'`;
  });
  if (!fragments.length) return [];
  const [rows] = await pool.query(`SELECT DISTINCT value FROM (${fragments.join(' UNION ALL ')}) refs`, tables.map(() => schoolId));
  return rows.map((row) => extractUploadFilename(row.value)).filter(Boolean);
}

async function getAllSchoolUsage(pool, tables) {
  const usageFragments = tables.map((tableName) => {
    const table = quoteIdentifier(tableName);
    return `SELECT t.school_id, COALESCE(SUM(pg_column_size(t)), 0)::BIGINT AS bytes,
      COUNT(*)::BIGINT AS rows FROM public.${table} t
      WHERE t.school_id IS NOT NULL GROUP BY t.school_id`;
  });
  const fileFragments = tables.map((tableName) => {
    const table = quoteIdentifier(tableName);
    return `SELECT t.school_id, kv.value FROM public.${table} t
      CROSS JOIN LATERAL jsonb_each_text(to_jsonb(t)) kv
      WHERE t.school_id IS NOT NULL
        AND kv.key ~* '(file|image|photo|video|attachment|document|storage).*(url|path|key)?|^(url|path|key)$'
        AND kv.value ~* '(/uploads/|^uploads/)'`;
  });
  const [usageResult, fileResult] = await Promise.all([
    usageFragments.length
      ? pool.query(`SELECT school_id AS "schoolId", SUM(bytes)::BIGINT AS bytes, SUM(rows)::BIGINT AS rows
          FROM (${usageFragments.join(' UNION ALL ')}) school_usage GROUP BY school_id`, [])
      : Promise.resolve([[], {}]),
    fileFragments.length
      ? pool.query(`SELECT DISTINCT school_id AS "schoolId", value FROM (${fileFragments.join(' UNION ALL ')}) refs`, [])
      : Promise.resolve([[], {}]),
  ]);
  const usageBySchool = new Map(usageResult[0].map((row) => [Number(row.schoolId), {
    bytes: Number(row.bytes || 0),
    rows: Number(row.rows || 0),
  }]));
  const filesBySchool = new Map();
  for (const row of fileResult[0]) {
    const schoolId = Number(row.schoolId);
    const filename = extractUploadFilename(row.value);
    if (!filename) continue;
    const names = filesBySchool.get(schoolId) || new Set();
    names.add(filename);
    filesBySchool.set(schoolId, names);
  }
  return { usageBySchool, filesBySchool };
}

async function inspectReferencedFiles(filenames, uploadDirectory, includeHash = false) {
  const files = [];
  for (const filename of filenames) {
    const filePath = path.resolve(uploadDirectory, filename);
    if (path.dirname(filePath) !== path.resolve(uploadDirectory)) continue;
    try {
      const [stat, handle] = await Promise.all([
        fs.promises.stat(filePath),
        fs.promises.open(filePath, 'r'),
      ]);
      const header = Buffer.alloc(16);
      try { await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
      const file = {
        filename,
        bytes: stat.size,
        category: classifyFile(filePath, header),
        modifiedAt: stat.mtime.toISOString(),
      };
      if (includeHash) {
        const hash = crypto.createHash('sha256');
        await new Promise((resolve, reject) => {
          const stream = fs.createReadStream(filePath);
          stream.on('data', (chunk) => hash.update(chunk));
          stream.on('error', reject);
          stream.on('end', resolve);
        });
        file.hash = hash.digest('hex');
      }
      files.push(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return files;
}

async function inspectSchoolFiles(pool, schoolId, tables, uploadDirectory, includeHash = false) {
  const filenames = await getSchoolFileReferences(pool, schoolId, tables);
  return inspectReferencedFiles([...new Set(filenames)], uploadDirectory, includeHash);
}

function summarizeStorage({ database, files, includedCategories }) {
  const included = new Set(includedCategories);
  const byCategory = {
    data: { bytes: database.bytes, count: database.rows },
    pdf: { bytes: 0, count: 0 },
    documents: { bytes: 0, count: 0 },
    images: { bytes: 0, count: 0 },
    video: { bytes: 0, count: 0 },
    other: { bytes: 0, count: 0 },
  };
  for (const file of files) {
    byCategory[file.category].bytes += file.bytes;
    byCategory[file.category].count += 1;
  }
  const usedBytes = Object.entries(byCategory)
    .filter(([category]) => included.has(category))
    .reduce((total, [, item]) => total + item.bytes, 0);
  const selectedFiles = files.filter((file) => included.has(file.category));
  const hashes = new Map();
  for (const file of selectedFiles) if (file.hash) hashes.set(file.hash, (hashes.get(file.hash) || 0) + 1);
  const firstFileByHash = new Map();
  const duplicateFiles = selectedFiles.flatMap((file) => {
    if (!file.hash || hashes.get(file.hash) < 2) return [];
    const duplicateOf = firstFileByHash.get(file.hash);
    if (!duplicateOf) firstFileByHash.set(file.hash, file.filename);
    return [{
      filename: file.filename,
      bytes: file.bytes,
      category: file.category,
      modifiedAt: file.modifiedAt,
      duplicateOf: duplicateOf || null,
      isRedundantDuplicate: Boolean(duplicateOf),
    }];
  });
  return {
    usedBytes,
    fileCount: selectedFiles.length,
    breakdown: byCategory,
    optimization: {
      largestFiles: [...selectedFiles].sort((a, b) => b.bytes - a.bytes).slice(0, 10)
        .map(({ filename, bytes, category, modifiedAt }) => ({ filename, bytes, category, modifiedAt })),
      duplicateFileCount: selectedFiles.filter((file) => file.hash && hashes.get(file.hash) > 1).length,
      duplicateBytes: selectedFiles.filter((file, index) => file.hash && hashes.get(file.hash) > 1
        && selectedFiles.findIndex((candidate) => candidate.hash === file.hash) !== index)
        .reduce((total, file) => total + file.bytes, 0),
      duplicateFiles,
      unusedFileCount: 0,
      unusedFilesAvailable: false,
    },
  };
}

async function calculateSchoolStorage(pool, schoolId, uploadDirectory, includedCategories, includeHash = false) {
  const tables = await getSchoolTableMetadata(pool);
  const [database, files] = await Promise.all([
    getDatabaseUsage(pool, schoolId, tables),
    inspectSchoolFiles(pool, schoolId, tables, uploadDirectory, includeHash),
  ]);
  return summarizeStorage({ database, files, includedCategories });
}

module.exports = {
  BYTES_PER_GB,
  calculateStorageCharge,
  calculateSchoolStorage,
  classifyFile,
  extractUploadFilename,
  getDatabaseUsage,
  getAllSchoolUsage,
  getSchoolFileReferences,
  getSchoolTableMetadata,
  inspectSchoolFiles,
  inspectReferencedFiles,
  summarizeStorage,
};
