import FriendRequest from "../models/FriendRequest.js";

export function getPairKey(firstUserId, secondUserId) {
  return [firstUserId.toString(), secondUserId.toString()].sort().join(":");
}

export async function getAcceptedFriendIds(userId) {
  const relationships = await FriendRequest.find({
    status: "accepted",
    $or: [{ sender: userId }, { recipient: userId }],
  }).select("sender recipient");

  return new Set(
    relationships.map((relationship) =>
      relationship.sender.toString() === userId.toString()
        ? relationship.recipient.toString()
        : relationship.sender.toString()
    )
  );
}

export async function areFriends(firstUserId, secondUserId) {
  return Boolean(
    await FriendRequest.exists({
      pairKey: getPairKey(firstUserId, secondUserId),
      status: "accepted",
    })
  );
}
