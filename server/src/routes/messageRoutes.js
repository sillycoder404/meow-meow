import express from "express";
import mongoose from "mongoose";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { isDirectConversationBlocked } from "../utils/blocking.js";

const router = express.Router();
const sharedDocumentTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
  "text/csv",
]);
const sharedAudioTypes = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/aac",
  "audio/x-m4a",
]);

function isShareableUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname))
    );
  } catch {
    return false;
  }
}

async function getConversation(req, conversationId) {
  const conversation = await Conversation.findOne({
    _id: conversationId,
    members: req.user._id,
  });
  if (
    conversation &&
    (await isDirectConversationBlocked(req.user._id, conversation))
  ) {
    return null;
  }
  return conversation;
}

async function populateMessage(message) {
  return message.populate([
    { path: "sender", select: "name nickname avatarUrl" },
    { path: "pinnedBy", select: "name nickname" },
  ]);
}

function emitMessageUpdated(req, conversationId, message) {
  req.app.get("io").to(conversationId.toString()).emit("message_updated", message);
}

router.post("/", authMiddleware, async (req, res) => {
  try {
    const { conversationId, kind, text, imageUrl, attachmentUrl, attachmentName, attachmentMimeType, location, poll } =
      req.body;
    if (!mongoose.isValidObjectId(conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }

    const conversation = await getConversation(req, conversationId);
    if (!conversation) {
      return res.status(403).json({ message: "You cannot message in this conversation" });
    }

    const messageKind = kind || "text";
    if (!["text", "image", "document", "audio", "location", "poll"].includes(messageKind)) {
      return res.status(400).json({ message: "Unsupported message type" });
    }
    if (text !== undefined && (typeof text !== "string" || text.length > 4000)) {
      return res.status(400).json({ message: "Messages can contain up to 4,000 characters" });
    }

    const messageData = {
      sender: req.user._id,
      conversation: conversation._id,
      kind: messageKind,
      text: typeof text === "string" ? text.trim() : "",
    };

    if (messageKind === "text" && !messageData.text) {
      return res.status(400).json({ message: "Write a message before sending" });
    }
    if (messageKind === "image") {
      if (!isShareableUrl(imageUrl)) {
        return res.status(400).json({ message: "Choose a valid photo to share" });
      }
      messageData.imageUrl = imageUrl;
    } else if (messageKind === "document" || messageKind === "audio") {
      const mimeType =
        typeof attachmentMimeType === "string"
          ? attachmentMimeType.split(";")[0].toLowerCase()
          : "";
      const allowedTypes = messageKind === "audio" ? sharedAudioTypes : sharedDocumentTypes;
      if (
        !isShareableUrl(attachmentUrl) ||
        typeof attachmentName !== "string" ||
        !attachmentName.trim() ||
        attachmentName.length > 160 ||
        !allowedTypes.has(mimeType)
      ) {
        return res.status(400).json({ message: "Choose a supported file to share" });
      }
      messageData.attachmentUrl = attachmentUrl;
      messageData.attachmentName = attachmentName.trim();
      messageData.attachmentMimeType = mimeType;
    } else if (messageKind === "location") {
      const latitude = location?.latitude;
      const longitude = location?.longitude;
      if (
        typeof latitude !== "number" ||
        typeof longitude !== "number" ||
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        return res.status(400).json({ message: "Choose a valid location to share" });
      }
      messageData.location = { latitude, longitude };
    } else if (messageKind === "poll") {
      if (
        typeof poll?.question !== "string" ||
        poll.question.trim().length === 0 ||
        poll.question.length > 160 ||
        !Array.isArray(poll.options) ||
        poll.options.length < 2 ||
        poll.options.length > 6 ||
        poll.options.some(
          (option) =>
            typeof option !== "string" ||
            option.trim().length === 0 ||
            option.length > 80
        )
      ) {
        return res.status(400).json({
          message: "Polls need a question and between 2 and 6 short options",
        });
      }
      messageData.poll = {
        question: poll.question.trim(),
        options: poll.options.map((option) => ({ text: option.trim() })),
      };
    }

    const message = await Message.create(messageData);
    conversation.updatedAt = new Date();
    conversation.members.forEach((memberId) => {
      if (memberId.toString() === req.user._id.toString()) return;
      const key = memberId.toString();
      conversation.unreadCounts.set(
        key,
        (conversation.unreadCounts.get(key) || 0) + 1
      );
    });
    await conversation.save();

    const populatedMessage = await populateMessage(message);
    const io = req.app.get("io");
    io.to(conversation._id.toString()).emit("receive_message", populatedMessage);
    io
      .to(conversation.members.map((memberId) => memberId.toString()))
      .emit("conversation_updated");
    res.status(201).json(populatedMessage);
  } catch (error) {
    console.log("Send rich message error:", error.message);
    res.status(500).json({ message: "Could not send this message" });
  }
});

router.get("/:conversationId/pinned", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }
    const conversation = await getConversation(req, req.params.conversationId);
    if (!conversation) {
      return res.status(403).json({ message: "You cannot view this conversation" });
    }

    const messages = await Message.find({
      conversation: conversation._id,
      isPinned: true,
    })
      .populate("sender", "name nickname avatarUrl")
      .sort({ pinnedAt: -1 })
      .limit(20);
    res.json(messages);
  } catch (error) {
    console.log("Load pinned messages error:", error.message);
    res.status(500).json({ message: "Could not load pinned messages" });
  }
});

router.patch("/:messageId/pin", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }
    if (typeof req.body.pinned !== "boolean") {
      return res.status(400).json({ message: "Choose whether to pin this message" });
    }

    const message = await Message.findById(req.params.messageId);
    if (!message) return res.status(404).json({ message: "Message not found" });
    const conversation = await getConversation(req, message.conversation);
    if (!conversation) {
      return res.status(403).json({ message: "You cannot pin messages in this chat" });
    }
    message.isPinned = req.body.pinned;
    message.pinnedBy = req.body.pinned ? req.user._id : null;
    message.pinnedAt = req.body.pinned ? new Date() : null;
    await message.save();
    const populatedMessage = await populateMessage(message);
    emitMessageUpdated(req, conversation._id, populatedMessage);
    res.json(populatedMessage);
  } catch (error) {
    console.log("Pin message error:", error.message);
    res.status(500).json({ message: "Could not update the pinned message" });
  }
});

router.post("/:messageId/vote", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.messageId)) {
      return res.status(400).json({ message: "Invalid message ID" });
    }
    if (!mongoose.isValidObjectId(req.body.optionId)) {
      return res.status(400).json({ message: "Choose a valid poll option" });
    }

    const message = await Message.findById(req.params.messageId);
    if (!message || message.kind !== "poll") {
      return res.status(404).json({ message: "Poll not found" });
    }
    const conversation = await getConversation(req, message.conversation);
    if (!conversation) {
      return res.status(403).json({ message: "You cannot vote in this chat" });
    }
    const selectedOption = message.poll.options.id(req.body.optionId);
    if (!selectedOption) {
      return res.status(400).json({ message: "Choose an option in this poll" });
    }

    message.poll.options.forEach((option) => {
      option.votes.pull(req.user._id);
    });
    selectedOption.votes.addToSet(req.user._id);
    await message.save();
    const populatedMessage = await populateMessage(message);
    emitMessageUpdated(req, conversation._id, populatedMessage);
    res.json(populatedMessage);
  } catch (error) {
    console.log("Poll vote error:", error.message);
    res.status(500).json({ message: "Could not save your vote" });
  }
});

router.get("/:conversationId", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }
    const conversation = await getConversation(req, req.params.conversationId);
    if (!conversation) {
      return res.status(403).json({ message: "You cannot read this conversation" });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 50);
    const skip = (page - 1) * limit;
    const messages = await Message.find({ conversation: conversation._id })
      .populate("sender", "name nickname avatarUrl")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit + 1);

    const hasMore = messages.length > limit;
    if (hasMore) messages.pop();
    res.json({
      messages: messages.reverse(),
      page,
      hasMore,
    });
  } catch (error) {
    console.log("Message history error:", error.message);
    res.status(500).json({ message: "Could not load messages" });
  }
});

export default router;
