import express from "express";
import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import User from "../models/User.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { getBlockedUserIds, isBlockedBetween, isDirectConversationBlocked } from "../utils/blocking.js";
import { areFriends, getAcceptedFriendIds } from "../utils/friends.js";

const router = express.Router();

router.get("/", authMiddleware, async (req, res) => {
  try {
    const folder = req.query.folder === "spam" ? "spam" : "inbox";
    if (req.query.folder && !["spam", "inbox"].includes(req.query.folder)) {
      return res.status(400).json({ message: "Invalid conversation folder" });
    }
    const [conversations, currentUser, blockedUserIds] = await Promise.all([
      Conversation.find({
        members: req.user._id,
      })
        .populate("members", "name username nickname bio avatarUrl")
        .sort({ updatedAt: -1 }),
      User.findById(req.user._id).select("spamConversations"),
      getBlockedUserIds(req.user._id),
    ]);
    const spamIds = new Set(
      (currentUser?.spamConversations || []).map((id) => id.toString())
    );
    const visibleConversations = conversations.filter((conversation) => {
      const isSpam = spamIds.has(conversation._id.toString());
      const hasBlockedMember =
        !conversation.isGroup &&
        conversation.members.some(
          (member) =>
            member._id.toString() !== req.user._id.toString() &&
            blockedUserIds.has(member._id.toString())
        );
      return isSpam === (folder === "spam") && !hasBlockedMember;
    });

    res.json(visibleConversations);
  } catch (error) {
    console.log("Conversation list error:", error.message);
    res.status(500).json({ message: "Could not load conversations" });
  }
});

router.patch("/:conversationId/spam", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }
    if (typeof req.body.spam !== "boolean") {
      return res.status(400).json({ message: "Choose whether to move this chat to spam" });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      members: req.user._id,
    });
    if (!conversation) {
      return res.status(404).json({ message: "Conversation not found" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    await User.updateOne(
      { _id: req.user._id },
      req.body.spam
        ? { $addToSet: { spamConversations: conversation._id } }
        : { $pull: { spamConversations: conversation._id } }
    );
    req.app
      .get("io")
      .to(conversation.members.map((memberId) => memberId.toString()))
      .emit("conversation_updated");
    res.json({ success: true });
  } catch (error) {
    console.log("Update spam folder error:", error.message);
    res.status(500).json({ message: "Could not update the spam folder" });
  }
});

router.patch("/:conversationId/nickname", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }

    const { userId, nickname } = req.body;
    if (
      typeof userId !== "string" ||
      typeof nickname !== "string" ||
      nickname.trim().length > 40
    ) {
      return res.status(400).json({ message: "Enter a nickname of up to 40 characters" });
    }

    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      members: req.user._id,
      isGroup: false,
    });
    if (!conversation) {
      return res.status(404).json({ message: "Direct conversation not found" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    const otherMemberId = conversation.members.find(
      (memberId) => memberId.toString() !== req.user._id.toString()
    );
    if (!otherMemberId || otherMemberId.toString() !== userId) {
      return res.status(400).json({ message: "Choose the other person in this chat" });
    }

    if (nickname.trim()) {
      conversation.sharedNicknames.set(userId, nickname.trim());
    } else {
      conversation.sharedNicknames.delete(userId);
    }
    await conversation.save();

    const memberIds = conversation.members.map((memberId) => memberId.toString());
    await conversation.populate("members", "name username nickname bio avatarUrl");
    req.app.get("io").to(memberIds).emit("conversation_updated", conversation);
    res.json(conversation);
  } catch (error) {
    console.log("Update shared nickname error:", error.message);
    res.status(500).json({ message: "Could not update the shared nickname" });
  }
});

router.post("/", authMiddleware, async (req, res) => {
  try {
    const { userId } = req.body;

    if (!userId) {
      return res.status(400).json({ message: "A user is required" });
    }

    if (userId === req.user._id.toString()) {
      return res.status(400).json({ message: "You cannot chat with yourself" });
    }

    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    const otherUserExists = await User.exists({ _id: userId });
    if (!otherUserExists) {
      return res.status(404).json({ message: "User not found" });
    }
    if (await isBlockedBetween(req.user._id, userId)) {
      return res.status(403).json({ message: "This account is unavailable for chat" });
    }

    let conversation = await Conversation.findOne({
      members: { $all: [req.user._id, userId], $size: 2 },
      isGroup: false,
    }).populate("members", "name username nickname bio avatarUrl");

    if (!conversation) {
      if (!(await areFriends(req.user._id, userId))) {
        return res.status(403).json({ message: "Send and accept a friend request before starting a new chat" });
      }
      conversation = await Conversation.create({
        members: [req.user._id, userId],
      });
      conversation = await conversation.populate("members", "name username nickname bio avatarUrl");
    }

    req.app.get("io").to([req.user._id.toString(), userId]).emit("conversation_updated");
    res.status(200).json(conversation);
  } catch (error) {
    console.log("Create conversation error:", error.message);
    res.status(500).json({ message: "Could not create conversation" });
  }
});

router.post("/group", authMiddleware, async (req, res) => {
  try {
    const { name, memberIds } = req.body;
    if (!Array.isArray(memberIds)) {
      return res.status(400).json({ message: "Group members must be a list" });
    }

    const uniqueMembers = [
      ...new Set([req.user._id.toString(), ...memberIds]),
    ];

    if (!name?.trim() || uniqueMembers.length < 3) {
      return res.status(400).json({
        message: "A group name and at least two other members are required",
      });
    }

    if (uniqueMembers.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: "A group member ID is invalid" });
    }

    const existingMembers = await User.countDocuments({
      _id: { $in: uniqueMembers },
    });
    if (existingMembers !== uniqueMembers.length) {
      return res.status(404).json({ message: "A group member was not found" });
    }
    const acceptedFriendIds = await getAcceptedFriendIds(req.user._id);
    if (uniqueMembers.slice(1).some((id) => !acceptedFriendIds.has(id))) {
      return res.status(403).json({ message: "You can only add accepted friends to a group" });
    }

    const conversation = await Conversation.create({
      name: name.trim(),
      isGroup: true,
      admin: req.user._id,
      members: uniqueMembers,
    });

    const populated = await conversation.populate("members", "name username nickname bio avatarUrl");
    req.app
      .get("io")
      .to(uniqueMembers)
      .emit("conversation_updated");
    res.status(201).json(populated);
  } catch (error) {
    console.log("Create group error:", error.message);
    res.status(500).json({ message: "Could not create group" });
  }
});

router.patch("/:conversationId/members", authMiddleware, async (req, res) => {
  try {
    const { memberIds } = req.body;
    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({ message: "Choose at least one member" });
    }

    const conversation = await Conversation.findById(req.params.conversationId);
    if (!conversation || !conversation.isGroup) {
      return res.status(404).json({ message: "Group not found" });
    }
    if (conversation.admin?.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: "Only the group admin can add members" });
    }

    const uniqueIds = [...new Set(memberIds)];
    if (uniqueIds.some((id) => !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: "A group member ID is invalid" });
    }
    const validCount = await User.countDocuments({ _id: { $in: uniqueIds } });
    if (validCount !== uniqueIds.length) {
      return res.status(404).json({ message: "A group member was not found" });
    }

    const currentIds = new Set(conversation.members.map((id) => id.toString()));
    const newIds = uniqueIds.filter((id) => !currentIds.has(id));
    const acceptedFriendIds = await getAcceptedFriendIds(req.user._id);
    if (newIds.some((id) => !acceptedFriendIds.has(id))) {
      return res.status(403).json({ message: "You can only add accepted friends to a group" });
    }
    newIds.forEach((id) => conversation.members.push(id));
    await conversation.save();
    await conversation.populate("members", "name username nickname bio avatarUrl");
    req.app
      .get("io")
      .to(conversation.members.map((member) => member._id.toString()))
      .emit("conversation_updated");
    res.json(conversation);
  } catch (error) {
    console.log("Add group members error:", error.message);
    res.status(500).json({ message: "Could not add group members" });
  }
});

router.patch("/:conversationId/read", authMiddleware, async (req, res) => {
  try {
    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      members: req.user._id,
    });

    if (!conversation) {
      return res.status(403).json({ message: "Conversation not found" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    conversation.unreadCounts.set(req.user._id.toString(), 0);
    await conversation.save();
    res.json({ success: true });
  } catch (error) {
    console.log("Read conversation error:", error.message);
    res.status(500).json({ message: "Could not clear unread count" });
  }
});

export default router;
