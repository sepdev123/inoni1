UPDATE users SET role = 'school_admin' WHERE role = 'admin';
ALTER TABLE users ADD CONSTRAINT users_role_no_legacy_admin CHECK (role <> 'admin');
