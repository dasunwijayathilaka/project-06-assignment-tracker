export type Role = 'student'|'teacher'|'admin';

export interface SafeUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
}
