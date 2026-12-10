CREATE TABLE IF NOT EXISTS users (
  user_id       INT AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(100) NOT NULL,
  email         VARCHAR(150) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,  -- not in the ERD; kept for app login
  role          ENUM('student','faculty','staff') NOT NULL,
  is_active     TINYINT(1) NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS rooms (
  room_id     INT AUTO_INCREMENT PRIMARY KEY,
  room_number VARCHAR(20) NOT NULL UNIQUE,
  seats       INT NOT NULL,
  computers   INT NOT NULL,
  capacity    INT NOT NULL,
  status      ENUM('active','maintenance') NOT NULL DEFAULT 'active',
  CHECK (seats >= 0),
  CHECK (computers >= 0),
  CHECK (capacity > 0)
);

-- Weekly class schedule. day_of_week: 1 = Monday ... 7 = Sunday
CREATE TABLE IF NOT EXISTS class_schedules (
  schedule_id   INT AUTO_INCREMENT PRIMARY KEY,
  room_id       INT NOT NULL,
  section       VARCHAR(50) NOT NULL,
  student_count INT NOT NULL,
  day_of_week   TINYINT NOT NULL,
  start_time    TIME NOT NULL,
  end_time      TIME NOT NULL,
  semester      VARCHAR(20) NOT NULL,
  school_year   VARCHAR(9) NOT NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(room_id) ON DELETE CASCADE,
  CHECK (student_count > 0),
  CHECK (day_of_week BETWEEN 1 AND 7),
  CHECK (end_time > start_time),
  INDEX idx_sched (room_id, school_year, semester, day_of_week)
);

CREATE TABLE IF NOT EXISTS reservations (
  reserve_id    INT AUTO_INCREMENT PRIMARY KEY,
  user_id       INT NOT NULL,
  room_id       INT NOT NULL,
  request_date  DATE NOT NULL,
  start_time    TIME NOT NULL,
  end_time      TIME NOT NULL,
  student_count INT NOT NULL,
  purpose       VARCHAR(120) NOT NULL DEFAULT '',
  decline_reason VARCHAR(500) NULL,
  status        ENUM('pending','approved','declined') NOT NULL DEFAULT 'pending',
  reviewed_by   INT NULL,
  reviewed_at   DATETIME NULL,
  FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
  FOREIGN KEY (reviewed_by) REFERENCES users(user_id) ON DELETE SET NULL,
  FOREIGN KEY (room_id) REFERENCES rooms(room_id) ON DELETE CASCADE,
  CHECK (student_count > 0),
  CHECK (end_time > start_time),
  INDEX idx_res (room_id, request_date, status)
);