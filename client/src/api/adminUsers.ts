import { apiClient } from "@/utils/apiService";
import type { AccountRole, UserList, UserListParams } from "@/types/User/adminUser";

export async function listUsers(params: UserListParams): Promise<UserList> {
  const { data } = await apiClient.get<{ data: UserList }>("/admin/users", { params });
  return data.data;
}

export async function changeRole({ id, role }: { id: string; role: AccountRole }) {
  await apiClient.patch(`/admin/users/${id}/role`, { role });
}

export async function deleteUser({ id, username }: { id: string; username: string }) {
  await apiClient.delete(`/admin/users/${id}`, { data: { username } });
}
