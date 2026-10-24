SELECT setval(
  pg_get_serial_sequence('tests', 'id'),
  COALESCE((SELECT MAX(id) FROM tests), 0) + 1,
  false
);
