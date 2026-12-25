import User from "../models/User.js";

export async function getBlockedUserIds(userId) {
  const [user, blockers] = await Promise.all([
    User.findById(userId).select("blockedUsers"),
    User.find({ blockedUsers: userId }).select("_id"),
  ]);
  return new Set([
    ...(user?.blockedUsers || []).map((id) => id.toString()),
    ...blockers.map((blocker) => blocker._id.toString()),
  ]);
}

export async function isBlockedBetween(firstUserId, secondUserId) {
  if (firstUserId.toString() === secondUserId.toString()) return false;
  const users = await User.find({
    _id: { $in: [firstUserId, secondUserId] },
  }).select("_id blockedUsers");
  const firstUser = users.find((user) => user._id.toString() === firstUserId.toString());
  const secondUser = users.find((user) => user._id.toString() === secondUserId.toString());

  return Boolean(
    firstUser?.blockedUsers.some((id) => id.toString() === secondUserId.toString()) ||
      secondUser?.blockedUsers.some((id) => id.toString() === firstUserId.toString())
  );
}

export async function isDirectConversationBlocked(userId, conversation) {
  if (conversation.isGroup) return false;
  const otherMemberId = conversation.members.find(
    (member) => member.toString() !== userId.toString()
  );
  return otherMemberId ? isBlockedBetween(userId, otherMemberId) : false;
}
