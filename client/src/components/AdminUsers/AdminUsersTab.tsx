import { useState } from "react";
import {
  ActionIcon, Badge, Button, Group, NativeSelect, Pagination, Skeleton,
  Stack, Table, Text, TextInput, Title, Tooltip,
} from "@mantine/core";
import { useDebouncedCallback } from "@mantine/hooks";
import { IconSearch, IconTrash, IconUserEdit } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useAdminUsers } from "@/hooks/useAdminUsers";
import { useUser } from "@/hooks/useUser";
import type { UserAction, UserListParams } from "@/types/User/adminUser";
import UserActionModal from "./UserActionModal";
import classes from "./AdminUsersTab.module.css";

const dateFormat = new Intl.DateTimeFormat("hr-HR", {
  day: "2-digit", month: "2-digit", year: "numeric",
});

export default function AdminUsersTab() {
  const { t } = useTranslation();
  const { user: currentUser } = useUser();
  const [action, setAction] = useState<UserAction | null>(null);
  const [params, setParams] = useState<UserListParams>({ page: 1, search: "" });
  const [input, setInput] = useState("");
  const search = useDebouncedCallback((value: string) => {
    setParams((prev) => ({ ...prev, search: value.trim(), page: 1 }));
  }, 300);
  const { data, isLoading, isError, refetch } = useAdminUsers(params);
  const headings = [
    "admin.users.account", "admin.users.email", "admin.users.role",
    "common.level", "admin.users.registered", "common.actions",
  ];

  return (
    <Stack gap="md">
      <Group justify="space-between">
        {data ? (
          <Title order={4}>{t("admin.users.total", { count: data.total })}</Title>
        ) : <Title order={4}>{t("admin.tabs.users")}</Title>}
        {data && (params.role || params.search) && (
          <Text size="sm" c="dimmed">{t("admin.users.matched", { count: data.matched })}</Text>
        )}
      </Group>
      <Group align="end" gap="sm">
        <TextInput
          flex="1 1 270px"
          leftSection={<IconSearch size={16} />}
          placeholder={t("admin.users.search")}
          aria-label={t("admin.users.search")}
          maxLength={254}
          value={input}
          onChange={({ currentTarget }) => {
            setInput(currentTarget.value);
            search(currentTarget.value);
          }}
        />
        <NativeSelect
          w={{ base: "100%", sm: 180 }}
          aria-label={t("admin.users.role")}
          value={params.role ?? ""}
          data={[
            { value: "", label: t("admin.users.allRoles") },
            { value: "admin", label: t("admin.users.roles.admin") },
            { value: "user", label: t("admin.users.roles.user") },
          ]}
          onChange={({ currentTarget }) => {
            const role = currentTarget.value;
            setParams((prev) => ({
              ...prev, page: 1, role: role === "admin" || role === "user" ? role : undefined,
            }));
          }}
        />
      </Group>
      {isLoading ? (
        <Stack aria-label={t("common.loading")} gap="xs">
          {Array.from({ length: 6 }, (_, index) => <Skeleton key={index} height={44} />)}
        </Stack>
      ) : isError ? (
        <Group justify="center">
          <Text c="red" role="alert">{t("admin.users.loadError")}</Text>
          <Button variant="light" onClick={() => void refetch()}>{t("admin.users.retry")}</Button>
        </Group>
      ) : !data?.users.length ? (
        <Text ta="center" c="dimmed" py="xl">{t("admin.users.empty")}</Text>
      ) : (
        <>
          <Table className={classes.table} verticalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                {headings.map((heading) => <Table.Th key={heading}>{t(heading)}</Table.Th>)}
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.users.map((user) => (
                <Table.Tr key={user._id}>
                  <Table.Td fw={600}>{user.username}</Table.Td>
                  <Table.Td>{user.email || "—"}</Table.Td>
                  <Table.Td>
                    <Badge color={user.role === "admin" ? "violet" : "blue"} variant="light">
                      {t(`admin.users.roles.${user.role}`)}
                    </Badge>
                  </Table.Td>
                  <Table.Td data-label={t("common.level")}>{user.level}</Table.Td>
                  <Table.Td data-label={t("admin.users.registered")}>
                    {user.createdAt ? dateFormat.format(new Date(user.createdAt)) : "—"}
                  </Table.Td>
                  <Table.Td>
                    {user._id === currentUser?._id ? (
                      <Text size="sm" c="dimmed">{t("admin.users.self")}</Text>
                    ) : (
                      <Group gap="xs" wrap="nowrap">
                        <Tooltip label={t("admin.users.change")}>
                          <ActionIcon
                            variant="light" size="lg" aria-label={t("admin.users.change")}
                            onClick={() => setAction({ type: "role", user })}
                          >
                            <IconUserEdit size={18} />
                          </ActionIcon>
                        </Tooltip>
                        <Tooltip label={t("admin.users.delete")}>
                          <ActionIcon
                            color="red" variant="light" size="lg" aria-label={t("admin.users.delete")}
                            onClick={() => setAction({ type: "delete", user })}
                          >
                            <IconTrash size={18} />
                          </ActionIcon>
                        </Tooltip>
                      </Group>
                    )}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {data.pages > 1 && (
            <Pagination
              mx="auto" size="sm" siblings={0} total={data.pages} value={data.page}
              onChange={(page) => setParams((prev) => ({ ...prev, page }))}
            />
          )}
        </>
      )}
      {action && <UserActionModal action={action} onClose={() => setAction(null)} />}
    </Stack>
  );
}
