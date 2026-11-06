-- Student Assignment Tracker — initial schema
-- Domain: courses -> assignments -> submissions, with server-enforced enrolment,
-- publication state, deadlines and grading integrity.

CREATE TABLE IF NOT EXISTS schema_migrations (
  filename   text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  display_name  text NOT NULL,
  role          text NOT NULL CHECK (role IN ('admin','teacher','student')),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_unique ON users (lower(email));

-- Only the SHA-256 hash of a session token is ever stored; the raw token lives
-- in the client's httpOnly cookie and never touches the database.
CREATE TABLE sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expiry_idx ON sessions (expires_at);

-- A course is owned by exactly one teacher. `code` is the human-facing identifier.
CREATE TABLE courses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL,
  name        text NOT NULL,
  term        text NOT NULL DEFAULT '',
  teacher_id  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(code) BETWEEN 2 AND 20),
  CHECK (char_length(name) BETWEEN 2 AND 120)
);
CREATE UNIQUE INDEX courses_code_unique ON courses (lower(code));
CREATE INDEX courses_teacher_idx ON courses (teacher_id);

-- A student may be enrolled in a course at most once.
CREATE TABLE enrollments (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id  uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, student_id)
);
CREATE INDEX enrollments_student_idx ON enrollments (student_id);

-- Assignments move draft -> published -> archived. Students only ever see
-- published rows; draft rows are invisible to them (404, not 403).
CREATE TABLE assignments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title       text NOT NULL,
  description text NOT NULL DEFAULT '',
  due_at      timestamptz NOT NULL,
  max_points  numeric(7,2) NOT NULL,
  allow_late  boolean NOT NULL DEFAULT false,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_by  uuid NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(title) BETWEEN 2 AND 160),
  CHECK (max_points > 0 AND max_points <= 1000)
);
CREATE INDEX assignments_course_idx ON assignments (course_id, due_at);
CREATE INDEX assignments_status_idx ON assignments (status, due_at);

-- One submission per (assignment, student) — enforced by the unique index below,
-- which is what makes concurrent duplicate submits impossible rather than merely
-- unlikely. Late work is flagged at submit time from the server clock.
CREATE TABLE submissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content       text NOT NULL DEFAULT '',
  url           text NOT NULL DEFAULT '',
  is_late       boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'submitted'
                CHECK (status IN ('submitted','graded','returned')),
  score         numeric(7,2),
  feedback      text NOT NULL DEFAULT '',
  graded_by     uuid REFERENCES users(id),
  graded_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (char_length(content) <= 8000),
  CHECK (char_length(url) <= 500),
  CHECK (score IS NULL OR score >= 0)
);
-- At most one submission per student per assignment.
CREATE UNIQUE INDEX submissions_one_per_student
  ON submissions (assignment_id, student_id);
CREATE INDEX submissions_student_idx ON submissions (student_id, created_at DESC);
CREATE INDEX submissions_assignment_idx ON submissions (assignment_id, status);
-- Fast "needs grading" queue for a teacher.
CREATE INDEX submissions_ungraded_idx ON submissions (status) WHERE status = 'submitted';
