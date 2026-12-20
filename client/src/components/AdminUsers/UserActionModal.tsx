import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useAdminUserActions } from "@/hooks/useAdminUsers";
import { deleteUserSchema } from "@/schema/deleteUser.schema";
import type { UserAction } from "@/types/User/adminUser";

interface Props {
  action: UserAction;
  onClose: () => void;
}

export default function UserActionModal({ action, onClose }: Props) {
  const { t } = useTranslation();
  const { changeRole, deleteUser } = useAdminUserActions();
  const { user, type } = action;
  const deleting = type === "delete";
  const role = user.role === "admin" ? "user" : "admin";
  const pending = deleteUser.isPending || changeRole.isPending;
  const { register, handleSubmit, formState: { isValid } } = useForm({
    resolver: zodResolver(deleteUserSchema(user.username)),
    defaultValues: { username: "" },
    mode: "onChange",
  });

  const callbacks = {
    onSuccess: () => {
      notifications.show({ color: "green", message: t(`admin.users.${type}Success`) });
      onClose();
    },
    onError: () => {
      notifications.show({ color: "red", message: t(`admin.users.${type}Error`) });
    },
  };

  return (
    <Modal
      opened
      centered
      onClose={() => { if (!pending) onClose(); }}
      withCloseButton={!pending}
      title={t(deleting ? "admin.users.delete" : "admin.users.change")}
    >
      {deleting ? (
        <form onSubmit={handleSubmit(({ username }) =>
          deleteUser.mutate({ id: user._id, username }, callbacks)
        )}>
          <Stack>
            <Text size="sm" style={{ overflowWrap: "anywhere" }}>
              {t("admin.users.warning", { username: user.username })}
            </Text>
            <TextInput
              {...register("username")}
              label={t("admin.users.confirmation", { username: user.username })}
              autoComplete="off"
              autoCapitalize="off"
              disabled={pending}
              data-autofocus
            />
            <Group justify="flex-end">
              <Button variant="default" disabled={pending} onClick={onClose}>{t("common.cancel")}</Button>
              <Button color="red" type="submit" disabled={!isValid} loading={pending}>
                {t("admin.users.delete")}
              </Button>
            </Group>
          </Stack>
        </form>
      ) : (
        <Stack>
          <Text fw={600} style={{ overflowWrap: "anywhere" }}>{user.username}</Text>
          <Group justify="space-between">
            <Text c="dimmed">{t("admin.users.currentRole")}</Text>
            <Text>{t(`admin.users.roles.${user.role}`)}</Text>
          </Group>
          <Group justify="space-between">
            <Text c="dimmed">{t("admin.users.newRole")}</Text>
            <Text fw={600}>{t(`admin.users.roles.${role}`)}</Text>
          </Group>
          <Group justify="flex-end">
            <Button variant="default" disabled={pending} onClick={onClose}>{t("common.cancel")}</Button>
            <Button loading={pending} onClick={() => changeRole.mutate({ id: user._id, role }, callbacks)}>
              {t(role === "admin" ? "admin.users.promote" : "admin.users.demote")}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
