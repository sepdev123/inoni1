SELECT setval(
  pg_get_serial_sequence('subjects', 'id'),
  COALESCE((SELECT MAX(id) FROM subjects), 0) + 1,
  false
);