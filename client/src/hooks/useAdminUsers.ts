import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { changeRole, deleteUser, listUsers } from "@/api/adminUsers";
import { keys } from "@/lib/query-keys";
import { invalidateQueryKeys } from "@/lib/query-invalidation";
import type { UserListParams } from "@/types/User/adminUser";

export const useAdminUsers = (params: UserListParams) =>
  useQuery({
    queryKey: keys.adminUsers.list(params),
    queryFn: () => listUsers(params),
    retry: false,
  });

export const useAdminUserActions = () => {
  const client = useQueryClient();
  const refresh = () => invalidateQueryKeys(client, [
    { queryKey: keys.adminUsers.all },
    { queryKey: keys.leaderboard.all },
    { queryKey: keys.challenges.leaderboards() },
  ]);

  return {
    changeRole: useMutation({ mutationFn: changeRole, onSuccess: refresh }),
    deleteUser: useMutation({ mutationFn: deleteUser, onSuccess: refresh }),
  };
};
