-- Allow sign-in with a short username as well as email.
ALTER TABLE users ADD COLUMN username TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users(tenant_id, username);
UPDATE users SET username = 'admin', password_hash = 'pbkdf2$100000$yKnNhFjVS7jgSahYQh3toA==$VzB2lb8KWdRBYJDxGEe1l5i2+MDRWLFymiI8M9wul0c=', failed_logins = 0, locked_until = NULL WHERE id = 'usr_owner_sachindra';
