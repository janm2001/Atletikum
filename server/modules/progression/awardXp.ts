import type { ClientSession, Types } from "mongoose";

type Award = {
  user: { brainXp: number; bodyXp: number; totalXp: number; level: number };
  userId: string;
  brainXp: number;
  bodyXp: number;
  source: "quiz" | "workout" | "achievement" | "weekly_challenge";
  sourceEntityId: string | Types.ObjectId;
  description: string;
  session: ClientSession;
};

const { getLevelFromTotalXp } = require("../../utils/leveling");
const { recordXpEvent } = require("./xpLedgerService");

// The caller saves the user in the same transaction as these ledger entries.
const awardXp = async ({ user, userId, brainXp, bodyXp, source, sourceEntityId, description, session }: Award): Promise<void> => {
  if (!source || !sourceEntityId) throw new Error("XP awards require a reward identity");
  if (![brainXp, bodyXp].every((amount) => Number.isFinite(amount) && amount >= 0)) {
    throw new Error("Invalid XP amount");
  }
  for (const [category, amount] of Object.entries({ brain: brainXp, body: bodyXp })) {
    if (amount > 0) {
      await recordXpEvent({ userId, source, amount, category, sourceEntityId, description, session });
    }
  }
  user.brainXp += brainXp;
  user.bodyXp += bodyXp;
  user.totalXp = user.brainXp + user.bodyXp;
  user.level = getLevelFromTotalXp(user.totalXp);
};

module.exports = { awardXp };
