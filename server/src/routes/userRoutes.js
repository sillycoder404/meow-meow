import express from "express";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import Plan from "../models/Plan.js";
import FriendRequest from "../models/FriendRequest.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { getBlockedUserIds } from "../utils/blocking.js";
import {
  callTwilioVerify,
  e164Pattern,
  twilioConfiguration,
} from "../utils/twilioVerify.js";

const router = express.Router();
const phoneStartLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many verification attempts. Please try again later." },
});
const phoneCheckLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many code attempts. Please try again later." },
});
const usernamePattern = /^[a-z0-9_]{3,24}$/;
const publicProfileFields = "name username nickname bio avatarUrl";

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

router.patch("/me", authMiddleware, async (req, res) => {
  try {
    const updates = {};
    for (const field of ["name", "nickname", "bio", "avatarUrl"]) {
      if (typeof req.body[field] === "string") {
        updates[field] = req.body[field].trim();
      }
    }
    if (typeof req.body.username === "string") {
      updates.username = req.body.username.trim().toLowerCase();
    }
    if (typeof req.body.phoneDiscoverable === "boolean") {
      if (req.body.phoneDiscoverable && !req.user.phoneVerifiedAt) {
        return res.status(400).json({ message: "Verify a phone number before enabling phone lookup" });
      }
      updates.phoneDiscoverable = req.body.phoneDiscoverable;
    }

    if (updates.name !== undefined && !updates.name) {
      return res.status(400).json({ message: "Name cannot be empty" });
    }
    if (updates.username !== undefined && !usernamePattern.test(updates.username)) {
      return res.status(400).json({
        message: "Username must be 3-24 characters using letters, numbers, or underscores",
      });
    }
    if (updates.avatarUrl) {
      let avatarUrl;
      try {
        avatarUrl = new URL(updates.avatarUrl);
      } catch {
        return res.status(400).json({ message: "Enter a valid avatar URL" });
      }
      const localHttp =
        avatarUrl.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(avatarUrl.hostname);
      if (avatarUrl.protocol !== "https:" && !localHttp) {
        return res.status(400).json({ message: "Avatar URL must use HTTPS" });
      }
    }

    const user = await User.findByIdAndUpdate(req.user._id, updates, {
      returnDocument: "after",
      runValidators: true,
    }).select("-password -blockedUsers -spamConversations");

    const io = req.app.get("io");
    const sockets = await io.in(user._id.toString()).fetchSockets();
    sockets.forEach((socket) => {
      socket.user = user;
    });
    io.emit("profile_updated", {
      userId: user._id.toString(),
      user: {
        _id: user._id,
        name: user.name,
        username: user.username,
        nickname: user.nickname,
        bio: user.bio,
        avatarUrl: user.avatarUrl,
      },
    });

    res.json({ user });
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError) {
      return res.status(400).json({ message: error.message });
    }
    if (error.code === 11000) {
      return res.status(409).json({ message: "That username is already taken" });
    }
    console.log("Update profile error:", error.message);
    res.status(500).json({ message: "Could not update profile" });
  }
});

router.post("/me/phone/verification", authMiddleware, phoneStartLimit, async (req, res) => {
  try {
    const config = twilioConfiguration();
    if (!config) {
      return res.status(503).json({
        message: "Phone verification is not configured. Add the Twilio Verify settings on the server.",
      });
    }
    const phoneNumber =
      typeof req.body.phoneNumber === "string" ? req.body.phoneNumber.trim() : "";
    if (!e164Pattern.test(phoneNumber)) {
      return res.status(400).json({ message: "Enter a phone number in international format, such as +14155550123" });
    }
    if (
      await User.exists({
        phoneNumber,
        _id: { $ne: req.user._id },
      })
    ) {
      return res.status(409).json({ message: "That verified number is already linked to an account" });
    }

    const result = await callTwilioVerify(
      "Verifications",
      { To: phoneNumber, Channel: "sms" },
      config
    );
    if (!result.ok || result.result.status !== "pending") {
      console.error("Twilio could not start phone verification");
      return res.status(502).json({ message: "Could not send a verification code. Check the number and Twilio configuration." });
    }
    res.json({ message: "Verification code sent." });
  } catch (error) {
    console.error("Start phone verification error:", error.message);
    res.status(502).json({ message: "Could not send a verification code" });
  }
});

router.post("/me/phone/verify", authMiddleware, phoneCheckLimit, async (req, res) => {
  try {
    const config = twilioConfiguration();
    if (!config) {
      return res.status(503).json({
        message: "Phone verification is not configured. Add the Twilio Verify settings on the server.",
      });
    }
    const phoneNumber =
      typeof req.body.phoneNumber === "string" ? req.body.phoneNumber.trim() : "";
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    if (!e164Pattern.test(phoneNumber) || !/^\d{4,10}$/.test(code)) {
      return res.status(400).json({ message: "Enter a valid phone number and verification code" });
    }

    const result = await callTwilioVerify(
      "VerificationCheck",
      { To: phoneNumber, Code: code },
      config
    );
    if (!result.ok || result.result.status !== "approved") {
      return res.status(400).json({ message: "That verification code is incorrect or expired" });
    }
    if (
      await User.exists({
        phoneNumber,
        _id: { $ne: req.user._id },
      })
    ) {
      return res.status(409).json({ message: "That verified number is already linked to an account" });
    }

    const verifiedAt = new Date();
    await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: { phoneNumber, phoneVerifiedAt: verifiedAt, phoneDiscoverable: false },
      },
      { runValidators: true }
    );
    req.app.get("io").to(req.user._id.toString()).emit("phone_settings_updated", {
      phoneNumber,
      phoneVerifiedAt: verifiedAt,
      phoneDiscoverable: false,
    });
    res.json({
      message: "Phone number verified. You can now choose whether people may find you by phone.",
      phoneNumber,
      phoneVerifiedAt: verifiedAt,
      phoneDiscoverable: false,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "That verified number is already linked to an account" });
    }
    console.error("Verify phone number error:", error.message);
    res.status(502).json({ message: "Could not verify this phone number" });
  }
});

router.delete("/me/phone", authMiddleware, async (req, res) => {
  try {
    await User.findByIdAndUpdate(req.user._id, {
      $unset: { phoneNumber: 1, phoneVerifiedAt: 1 },
      $set: { phoneDiscoverable: false },
    });
    req.app.get("io").to(req.user._id.toString()).emit("phone_settings_updated", {
      phoneNumber: "",
      phoneVerifiedAt: null,
      phoneDiscoverable: false,
    });
    res.json({ success: true });
  } catch (error) {
    console.log("Remove phone number error:", error.message);
    res.status(500).json({ message: "Could not remove your phone number" });
  }
});

router.get("/blocked", authMiddleware, async (req, res) => {
  try {
    const user = await User.findById(req.user._id)
      .select("blockedUsers")
      .populate("blockedUsers", "name username nickname bio avatarUrl");
    res.json(user?.blockedUsers || []);
  } catch (error) {
    console.log("Load blocked users error:", error.message);
    res.status(500).json({ message: "Could not load blocked accounts" });
  }
});

router.post("/:userId/block", authMiddleware, async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: "Invalid account ID" });
    }
    if (userId === req.user._id.toString()) {
      return res.status(400).json({ message: "You cannot block your own account" });
    }
    if (!(await User.exists({ _id: userId }))) {
      return res.status(404).json({ message: "Account not found" });
    }

    await User.updateOne(
      { _id: req.user._id },
      { $addToSet: { blockedUsers: userId } }
    );
    await FriendRequest.updateMany(
      {
        $or: [
          { sender: req.user._id, recipient: userId },
          { sender: userId, recipient: req.user._id },
        ],
        status: { $in: ["pending", "accepted"] },
      },
      { $set: { status: "declined" } }
    );
    const directConversations = await Conversation.find({
      members: { $all: [req.user._id, userId], $size: 2 },
      isGroup: false,
    }).select("_id");
    const io = req.app.get("io");
    const conversationIds = directConversations.map((conversation) => conversation._id);
    await Plan.updateMany(
      {
        conversation: { $in: conversationIds },
        status: { $in: ["proposed", "confirmed"] },
      },
      { $set: { status: "cancelled" } }
    );
    directConversations.forEach((conversation) => {
      const conversationId = conversation._id.toString();
      io.in(conversationId).socketsLeave(conversationId);
      io.to([req.user._id.toString(), userId]).emit("plans_updated", {
        conversationId,
      });
    });
    io.to([req.user._id.toString(), userId]).emit("conversation_updated");
    io.to([req.user._id.toString(), userId]).emit("friend_requests_updated");
    res.json({ success: true });
  } catch (error) {
    console.log("Block user error:", error.message);
    res.status(500).json({ message: "Could not block this account" });
  }
});

router.delete("/:userId/block", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) {
      return res.status(400).json({ message: "Invalid account ID" });
    }
    await User.updateOne(
      { _id: req.user._id },
      { $pull: { blockedUsers: req.params.userId } }
    );
    req.app
      .get("io")
      .to([req.user._id.toString(), req.params.userId])
      .emit("conversation_updated");
    req.app
      .get("io")
      .to([req.user._id.toString(), req.params.userId])
      .emit("friend_requests_updated");
    res.json({ success: true });
  } catch (error) {
    console.log("Unblock user error:", error.message);
    res.status(500).json({ message: "Could not unblock this account" });
  }
});

router.get("/", authMiddleware, async (req, res) => {
  try {
    const search =
      typeof req.query.search === "string" ? req.query.search.trim().slice(0, 80) : "";
    if (!search) return res.json([]);
    const hiddenUserIds = await getBlockedUserIds(req.user._id);
    const filter = {
      _id: { $ne: req.user._id, $nin: [...hiddenUserIds] },
    };
    const profileSearch = search.replace(/^@/, "");
    const searchPattern = new RegExp(escapeRegex(profileSearch), "i");
    const searchFields = [
      { name: searchPattern },
      { username: searchPattern },
      { nickname: searchPattern },
      { bio: searchPattern },
    ];
    const normalizedPhone = search.replace(/[^\d+]/g, "");

    if (e164Pattern.test(normalizedPhone)) {
      searchFields.push({
        phoneNumber: normalizedPhone,
        phoneVerifiedAt: { $ne: null },
        phoneDiscoverable: true,
      });
    }
    filter.$or = searchFields;

    const users = await User.find(filter)
      .select(publicProfileFields)
      .limit(25);
    res.json(users);
  } catch (error) {
    console.log("User search error:", error.message);
    res.status(500).json({ message: "Could not search users" });
  }
});

export default router;
