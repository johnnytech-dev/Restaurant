-- Contact email for the footer, contact page and legal pages. Safe to run more than once: only fills it while empty,
-- so a later edit in Admin > Settings is never overwritten.
UPDATE restaurant_settings SET contact_email = 'onyangojohnsteven@gmail.com'
 WHERE id = 1 AND (contact_email IS NULL OR btrim(contact_email) = '');
