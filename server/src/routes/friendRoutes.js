import express from "express";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import FriendRequest from "../models/FriendRequest.js";
import User from "../models/User.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { getPairKey } from "../utils/friends.js";
import { isBlockedBetween } from "../utils/blocking.js";

const router = express.Router();
const friendProfile = "name username nickname bio avatarUrl";
const sendRequestLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many friend requests. Please try again later." },
});

router.get("/", authMiddleware, async (req, res) => {
  try {
    const relationships = await FriendRequest.find({
      status: "accepted",
      $or: [{ sender: req.user._id }, { recipient: req.user._id }],
    })
      .populate("sender", friendProfile)
      .populate("recipient", friendProfile)
      .sort({ updatedAt: -1 });
    const friends = relationships.map((relationship) =>
      relationship.sender._id.toString() === req.user._id.toString()
        ? relationship.recipient
        : relationship.sender
    );
    res.json(friends);
  } catch (error) {
    console.log("Load friends error:", error.message);
    res.status(500).json({ message: "Could not load friends" });
  }
});

router.get("/requests", authMiddleware, async (req, res) => {
  try {
    const [incoming, outgoing] = await Promise.all([
      FriendRequest.find({ recipient: req.user._id, status: "pending" })
        .populate("sender", friendProfile)
        .sort({ createdAt: -1 }),
      FriendRequest.find({ sender: req.user._id, status: "pending" })
        .populate("recipient", friendProfile)
        .sort({ createdAt: -1 }),
    ]);
    res.json({ incoming, outgoing });
  } catch (error) {
    console.log("Load friend requests error:", error.message);
    res.status(500).json({ message: "Could not load friend requests" });
  }
});

router.post("/requests", authMiddleware, sendRequestLimit, async (req, res) => {
  try {
    const { userId } = req.body;
    if (!mongoose.isValidObjectId(userId)) {
      return res.status(400).json({ message: "Choose a valid account" });
    }
    if (userId.toString() === req.user._id.toString()) {
      return res.status(400).json({ message: "You cannot add yourself" });
    }
    if (!(await User.exists({ _id: userId }))) {
      return res.status(404).json({ message: "Account not found" });
    }
    if (await isBlockedBetween(req.user._id, userId)) {
      return res.status(403).json({ message: "This account is unavailable" });
    }

    const pairKey = getPairKey(req.user._id, userId);
    let request = await FriendRequest.findOne({ pairKey });
    if (request?.status === "accepted") {
      return res.status(409).json({ message: "You are already friends" });
    }
    if (request?.status === "pending") {
      return res.status(409).json({
        message:
          request.recipient.toString() === req.user._id.toString()
            ? "They already sent you a request. Accept it in Requests."
            : "Your friend request is already pending",
      });
    }

    if (request) {
      request.sender = req.user._id;
      request.recipient = userId;
      request.status = "pending";
      await request.save();
    } else {
      request = await FriendRequest.create({
        sender: req.user._id,
        recipient: userId,
        pairKey,
      });
    }

    req.app
      .get("io")
      .to([req.user._id.toString(), userId.toString()])
      .emit("friend_requests_updated");
    res.status(201).json({ request });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "A request already exists for this account" });
    }
    console.log("Send friend request error:", error.message);
    res.status(500).json({ message: "Could not send friend request" });
  }
});

router.patch("/requests/:requestId", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(400).json({ message: "Invalid request ID" });
    }
    const { action } = req.body;
    if (!["accept", "decline"].includes(action)) {
      return res.status(400).json({ message: "Choose accept or decline" });
    }

    const request = await FriendRequest.findOne({
      _id: req.params.requestId,
      recipient: req.user._id,
      status: "pending",
    });
    if (!request) {
      return res.status(404).json({ message: "Incoming request not found" });
    }
    if (
      action === "accept" &&
      (await isBlockedBetween(req.user._id, request.sender))
    ) {
      return res.status(403).json({ message: "This account is unavailable" });
    }

    request.status = action === "accept" ? "accepted" : "declined";
    await request.save();
    req.app
      .get("io")
      .to([request.sender.toString(), req.user._id.toString()])
      .emit("friend_requests_updated");
    await request.populate([
      { path: "sender", select: friendProfile },
      { path: "recipient", select: friendProfile },
    ]);
    res.json({ request });
  } catch (error) {
    console.log("Respond to friend request error:", error.message);
    res.status(500).json({ message: "Could not update friend request" });
  }
});

export default router;
