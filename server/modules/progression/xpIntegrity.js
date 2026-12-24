const { getLevelFromTotalXp } = require("../../utils/leveling");
const { User } = require("../../models/User");
const { XpLedger } = require("../../models/XpLedger");

const XP_ANOMALY_THRESHOLD = 2000;
const DEFAULT_WINDOW_HOURS = 24;

const checkXpConsistency = async (userId, session = null) => {
  const query = User.findById(userId);
  if (session) query.session(session);
  const user = await query.lean();

  if (!user) {
    return {
      isConsistent: false,
      discrepancies: ["Korisnik nije pronađen."],
    };
  }

  const aggregate = XpLedger.aggregate([
    { $match: { user: String(userId) } },
    {
      $group: {
        _id: "$category",
        total: { $sum: "$amount" },
      },
    },
  ]);

  const ledgerAgg = await (session ? aggregate.session(session) : aggregate);
  const ledgerByCategory = {};
  let ledgerTotalXp = 0;
  for (const row of ledgerAgg) {
    ledgerByCategory[row._id] = row.total;
    ledgerTotalXp += row.total;
  }

  const computedTotalXp = user.brainXp + user.bodyXp;
  const discrepancies = [];

  for (const category of ["brain", "body"]) {
    if ((ledgerByCategory[category] ?? 0) !== user[category + "Xp"]) {
      discrepancies.push(category + " XP differs from ledger");
    }
  }
  if (user.level != null && user.level !== getLevelFromTotalXp(user.totalXp)) {
    discrepancies.push("Level differs from total XP");
  }

  if (user.totalXp !== computedTotalXp) {
    discrepancies.push(
      `totalXp (${user.totalXp}) ne odgovara brainXp + bodyXp (${computedTotalXp}).`,
    );
  }

  if (user.totalXp !== ledgerTotalXp) {
    discrepancies.push(
      `totalXp (${user.totalXp}) ne odgovara zbroju ledgera (${ledgerTotalXp}).`,
    );
  }

  return {
    isConsistent: discrepancies.length === 0,
    userTotalXp: user.totalXp,
    computedTotalXp,
    ledgerTotalXp,
    brainXp: user.brainXp,
    bodyXp: user.bodyXp,
    discrepancies,
  };
};

const checkDuplicateAchievements = async (userId) => {
  const user = await User.findById(userId).lean();

  if (!user) {
    return [];
  }

  const seen = new Set();
  const duplicates = [];

  for (const entry of user.achievements ?? []) {
    const id = entry.achievement?.toString();
    if (!id) continue;

    if (seen.has(id)) {
      duplicates.push(id);
    } else {
      seen.add(id);
    }
  }

  return duplicates;
};

const detectXpAnomalies = async (userId, { windowHours = DEFAULT_WINDOW_HOURS } = {}) => {
  const since = new Date(Date.now() - windowHours * 60 * 60 * 1000);

  const result = await XpLedger.aggregate([
    {
      $match: {
        user: String(userId),
        createdAt: { $gte: since },
      },
    },
    {
      $group: {
        _id: null,
        xpInWindow: { $sum: "$amount" },
      },
    },
  ]);

  const xpInWindow = result.length > 0 ? result[0].xpInWindow : 0;

  return {
    isAnomaly: xpInWindow > XP_ANOMALY_THRESHOLD,
    xpInWindow,
    threshold: XP_ANOMALY_THRESHOLD,
  };
};

// Read each balance and its ledger at a single point in time without blocking writes.
const auditXp = async (report) => {
  let checked = 0;
  let inconsistent = 0;
  const session = await User.db.startSession({ snapshot: true });
  try {
    for await (const user of User.find().select("_id").session(session).lean().cursor()) {
      const result = await checkXpConsistency(user._id, session);
      checked++;
      if (!result.isConsistent) {
        inconsistent++;
        report({ userId: user._id, discrepancies: result.discrepancies });
      }
    }
    return { checked, inconsistent };
  } finally {
    await session.endSession();
  }
};

module.exports = {
  auditXp,
  XP_ANOMALY_THRESHOLD,
  DEFAULT_WINDOW_HOURS,
  checkXpConsistency,
  checkDuplicateAchievements,
  detectXpAnomalies,
};
