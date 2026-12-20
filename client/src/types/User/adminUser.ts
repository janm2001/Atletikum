export type AccountRole = "admin" | "user";

export interface AdminUser {
  _id: string;
  username: string;
  email?: string;
  role: AccountRole;
  level: number;
  createdAt?: string;
}

export interface UserListParams {
  page: number;
  search: string;
  role?: AccountRole;
}

export interface UserList {
  users: AdminUser[];
  total: number;
  matched: number;
  page: number;
  pages: number;
}

export type UserAction = { type: "role" | "delete"; user: AdminUser };
