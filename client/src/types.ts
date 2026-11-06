export type Role = 'student' | 'teacher' | 'admin';

export interface User {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  isActive?: boolean;
}

export interface Course {
  id: string;
  code: string;
  name: string;
  term: string;
  teacher_id: string;
  teacher_name: string;
  created_at: string;
  assignment_count: number;
  student_count: number;
}

export type AssignmentStatus = 'draft' | 'published' | 'archived';

export interface Assignment {
  id: string;
  course_id: string;
  title: string;
  description: string;
  due_at: string;
  max_points: string;
  allow_late: boolean;
  status: AssignmentStatus;
  created_by: string;
  created_at: string;
  updated_at: string;
  course_code: string;
  course_name: string;
  teacher_id: string;
  submission_count: number;
  ungraded_count: number;
}

export type SubmissionStatus = 'submitted' | 'graded' | 'returned';

export interface Submission {
  id: string;
  assignment_id: string;
  student_id: string;
  content: string;
  url: string;
  is_late: boolean;
  status: SubmissionStatus;
  score: string | null;
  feedback: string | null;
  graded_by: string | null;
  graded_at: string | null;
  created_at: string;
  updated_at: string;
  assignment_title: string;
  max_points: string;
  due_at: string;
  assignment_status: AssignmentStatus;
  course_id: string;
  student_name: string;
  student_email: string;
  grader_name: string | null;
  course_code: string;
  course_name: string;
}

export interface Enrollment {
  id: string;
  student_id: string;
  created_at: string;
  display_name: string;
  email: string;
}

export interface StudentDashboard {
  role: 'student';
  now: string;
  totals: {
    assignments: number;
    submitted: number;
    graded: number;
    outstanding: number;
    overdue_or_returned: number;
  };
  courses: Array<{
    course_id: string;
    code: string;
    course_name: string;
    assignment_count: number;
    submitted_count: number;
    graded_count: number;
    average_percent: number | null;
  }>;
  upcoming: Array<{
    id: string;
    title: string;
    due_at: string;
    max_points: string;
    course_code: string;
    submission_id: string | null;
    submission_status: SubmissionStatus | null;
  }>;
  recent: Array<{
    id: string;
    status: SubmissionStatus;
    is_late: boolean;
    score: string | null;
    updated_at: string;
    assignment_title: string;
    course_code: string;
  }>;
}

export interface TeacherDashboard {
  role: 'teacher';
  now: string;
  totals: {
    course_count: number;
    student_count: number;
    assignment_count: number;
    ungraded_count: number;
    graded_count: number;
    late_count: number;
  };
  courses: Array<{
    course_id: string;
    code: string;
    course_name: string;
    student_count: number;
    assignment_count: number;
    ungraded_count: number;
    average_percent: number | null;
  }>;
  gradingQueue: Array<{
    id: string;
    is_late: boolean;
    submitted_at: string;
    content: string;
    assignment_id: string;
    assignment_title: string;
    max_points: string;
    student_name: string;
    course_code: string;
  }>;
}

export interface AdminDashboard {
  role: 'admin';
  now: string;
  totals: {
    student_count: number;
    teacher_count: number;
    course_count: number;
    assignment_count: number;
    published_count: number;
    submission_count: number;
    ungraded_count: number;
    graded_count: number;
    late_count: number;
  };
  courses: Array<{
    course_id: string;
    code: string;
    course_name: string;
    teacher_name: string;
    student_count: number;
    assignment_count: number;
    ungraded_count: number;
  }>;
  recent: Array<{
    id: string;
    status: SubmissionStatus;
    is_late: boolean;
    submitted_at: string;
    assignment_title: string;
    student_name: string;
    course_code: string;
  }>;
}

export type Dashboard = StudentDashboard | TeacherDashboard | AdminDashboard;
