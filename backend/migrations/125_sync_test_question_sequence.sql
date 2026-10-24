SELECT setval(
  pg_get_serial_sequence('test_questions', 'id'),
  COALESCE((SELECT MAX(id) FROM test_questions), 0) + 1,
  false
);
