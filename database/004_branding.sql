CREATE TABLE IF NOT EXISTS mc_branding (
 id TINYINT PRIMARY KEY, app_name VARCHAR(80) NOT NULL,
 logo_id CHAR(32), logo_mime VARCHAR(64), logo_extension VARCHAR(8)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
