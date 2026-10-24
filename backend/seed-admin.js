require('dotenv').config();

const bcrypt = require('bcryptjs');
const { createPool } = require('./db');

async function seedAdmin() {
  const username = process.env.ADMIN_USERNAME || 'pacifiquesepa';
  const password = process.env.ADMIN_PASSWORD;
  const fullName = process.env.ADMIN_NAME || 'System Administrator';
  const email = process.env.ADMIN_EMAIL || 'sep8717@gmail.com';
  const phone = process.env.ADMIN_PHONE || '0793360920';
  const schoolName = process.env.DEFAULT_SCHOOL_NAME || 'Forever King Academy';
  const schoolCode = process.env.DEFAULT_SCHOOL_CODE || 'FKA';
  if (!password) throw new Error('Set ADMIN_PASSWORD in the local .env file before seeding the super admin account.');
  const passwordHash = await bcrypt.hash(password, 12);
  const pool = createPool();
  const connection = await pool.getConnection();

  try {
    const [schoolRows] = await connection.query('SELECT id FROM schools WHERE school_code = ? LIMIT 1', [schoolCode]);
    let schoolId = schoolRows[0]?.id;
    if (!schoolId) {
      const [schoolResult] = await connection.query(
        'INSERT INTO schools (school_name, school_code, status) VALUES (?, ?, ?)',
        [schoolName, schoolCode, 'active']
      );
      schoolId = schoolResult.insertId;
    }

    await connection.query(
      `INSERT INTO users (full_name, username, email, phone, password_hash, role, school_id, is_active)
       VALUES (?, ?, ?, ?, ?, 'super_admin', ?, TRUE)
       ON CONFLICT (username) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         email = EXCLUDED.email,
         phone = EXCLUDED.phone,
         password_hash = EXCLUDED.password_hash,
         role = 'super_admin',
         school_id = EXCLUDED.school_id,
         is_active = TRUE`,
      [fullName, username, email, phone, passwordHash, schoolId],
    );
    console.log(`Default super admin is ready: ${username}`);
  } finally {
    connection.release();
    await pool.end();
  }
}

seedAdmin().catch((error) => {
  console.error(`Unable to seed admin: ${error.message}`);
  process.exitCode = 1;
});
