import { z } from "zod";

export const deleteUserSchema = (username: string) =>
  z.object({ username: z.literal(username) });
