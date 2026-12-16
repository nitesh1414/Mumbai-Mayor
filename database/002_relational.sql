CREATE TABLE IF NOT EXISTS mc_meta (id TINYINT PRIMARY KEY, initialized BOOLEAN NOT NULL DEFAULT FALSE) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_wards (name VARCHAR(100) PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_departments (name VARCHAR(160) PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_categories (name VARCHAR(100) PRIMARY KEY) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_users (
 id VARCHAR(64) PRIMARY KEY, name VARCHAR(160) NOT NULL, phone VARCHAR(20) NOT NULL UNIQUE,
 role VARCHAR(32) NOT NULL, ward VARCHAR(100), address TEXT, email VARCHAR(254), department VARCHAR(160),
 FOREIGN KEY (ward) REFERENCES mc_wards(name), FOREIGN KEY (department) REFERENCES mc_departments(name)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_complaints (
 id VARCHAR(64) PRIMARY KEY, sort_order INT NOT NULL, title VARCHAR(150) NOT NULL,
 category VARCHAR(100) NOT NULL, description TEXT NOT NULL, citizen_id VARCHAR(64) NOT NULL,
 ward VARCHAR(100) NOT NULL, location VARCHAR(200) NOT NULL, department VARCHAR(160),
 status VARCHAR(40) NOT NULL, submitted_at VARCHAR(40) NOT NULL, remarks TEXT, internal_remarks TEXT,
 latitude DOUBLE, longitude DOUBLE,
 FOREIGN KEY (category) REFERENCES mc_categories(name), FOREIGN KEY (citizen_id) REFERENCES mc_users(id),
 FOREIGN KEY (ward) REFERENCES mc_wards(name), FOREIGN KEY (department) REFERENCES mc_departments(name),
 INDEX mc_complaint_citizen (citizen_id), INDEX mc_complaint_department (department), INDEX mc_complaint_ward_status (ward,status)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_complaint_activity (
 complaint_id VARCHAR(64) NOT NULL, `position` INT NOT NULL, status VARCHAR(40) NOT NULL,
 occurred_at VARCHAR(40) NOT NULL, remark TEXT, internal_remark TEXT, actor VARCHAR(160), actor_id VARCHAR(64), department VARCHAR(160),
 PRIMARY KEY (complaint_id,`position`), FOREIGN KEY (complaint_id) REFERENCES mc_complaints(id) ON DELETE CASCADE, FOREIGN KEY (actor_id) REFERENCES mc_users(id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_complaint_media (
 id CHAR(32) PRIMARY KEY, complaint_id VARCHAR(64) NOT NULL, kind VARCHAR(16) NOT NULL,
 mime VARCHAR(64) NOT NULL, extension VARCHAR(8) NOT NULL, sort_order INT NOT NULL,
 FOREIGN KEY (complaint_id) REFERENCES mc_complaints(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_devices (
 token_hash CHAR(64) PRIMARY KEY, user_id VARCHAR(64) NOT NULL, token TEXT NOT NULL, provider VARCHAR(16) NOT NULL,
 FOREIGN KEY (user_id) REFERENCES mc_users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_events (
 id VARCHAR(64) PRIMARY KEY, sort_order INT NOT NULL, title VARCHAR(150) NOT NULL, description TEXT,
 event_date VARCHAR(20), event_time VARCHAR(10), venue VARCHAR(200), is_public BOOLEAN NOT NULL, published BOOLEAN NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_announcements (
 id VARCHAR(64) PRIMARY KEY, sort_order INT NOT NULL, title VARCHAR(150) NOT NULL, description TEXT,
 published_date VARCHAR(40), published BOOLEAN NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_links (
 id VARCHAR(64) PRIMARY KEY, sort_order INT NOT NULL, title VARCHAR(150) NOT NULL, description TEXT,
 url VARCHAR(500) NOT NULL, category VARCHAR(100), enabled BOOLEAN NOT NULL
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS mc_profile (id TINYINT PRIMARY KEY, name VARCHAR(1000) NOT NULL, welcome TEXT, vision TEXT) ENGINE=InnoDB;
