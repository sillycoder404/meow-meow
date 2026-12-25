import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import http from "http";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import webPush from "web-push";
import { randomUUID } from "crypto";
import { mkdir, writeFile } from "fs/promises";
import path from "path";

import authRoutes from "./routes/authRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import conversationRoutes from "./routes/conversationRoutes.js";
import messageRoutes from "./routes/messageRoutes.js";
import planRoutes from "./routes/planRoutes.js";
import reportRoutes from "./routes/reportRoutes.js";
import friendRoutes from "./routes/friendRoutes.js";
import authMiddleware from "./middleware/authMiddleware.js";
import Conversation from "./models/Conversation.js";
import Message from "./models/Message.js";
import Plan from "./models/Plan.js";
import PushSubscription from "./models/PushSubscription.js";
import User from "./models/User.js";
import { isDirectConversationBlocked } from "./utils/blocking.js";

dotenv.config();

const requiredEnvironmentVariables = ["MONGO_URI", "JWT_SECRET"];
const missingEnvironmentVariables = requiredEnvironmentVariables.filter(
  (key) => !process.env[key]?.trim()
);

if (missingEnvironmentVariables.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missingEnvironmentVariables.join(", ")}`
  );
}

const app = express();
const httpServer = http.createServer(app);

const allowedOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  process.env.CLIENT_URL,
].filter(Boolean);

const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
  },
});
app.set("io", io);

const onlineUsers = new Map();
const vapidConfigured = Boolean(
  process.env.VAPID_PUBLIC_KEY &&
  process.env.VAPID_PRIVATE_KEY
);

if (vapidConfigured) {
  webPush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:admin@sapphirechat.local",
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

async function sendPushToUser(userId, payload) {
  if (!vapidConfigured) return true;
  const subscriptions = await PushSubscription.find({ user: userId });
  const results = await Promise.all(
    subscriptions.map(async (subscription) => {
      try {
        await webPush.sendNotification(
          {
            endpoint: subscription.endpoint,
            keys: subscription.keys,
          },
          JSON.stringify(payload)
        );
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await PushSubscription.deleteOne({ _id: subscription._id });
          return true;
        }
        console.error("Push notification delivery failed:", error.message);
        return false;
      }
      return true;
    })
  );
  return results.every(Boolean);
}
app.set("sendPushToUser", sendPushToUser);

let reminderCheckRunning = false;
async function sendDuePlanReminders() {
  if (!vapidConfigured || reminderCheckRunning) return;
  reminderCheckRunning = true;
  try {
    const now = new Date();
    const duePlans = await Plan.find({
      status: "confirmed",
      reminderAt: { $lte: now },
      scheduledAt: { $gt: now },
      reminderSentAt: null,
      $or: [
        { reminderClaimedAt: null },
        { reminderClaimedAt: { $lt: new Date(now.getTime() - 5 * 60 * 1000) } },
      ],
    })
      .sort({ reminderAt: 1 })
      .limit(50);

    for (const plan of duePlans) {
      const claimedPlan = await Plan.findOneAndUpdate(
        {
          _id: plan._id,
          status: "confirmed",
          reminderSentAt: null,
          scheduledAt: { $gt: new Date() },
          $or: [
            { reminderClaimedAt: null },
            {
              reminderClaimedAt: {
                $lt: new Date(Date.now() - 5 * 60 * 1000),
              },
            },
          ],
        },
        { $set: { reminderClaimedAt: new Date() } },
        { returnDocument: "after" }
      );
      if (!claimedPlan) continue;

      const conversation = await Conversation.findById(plan.conversation);
      if (!conversation) continue;
      const deliveries = await Promise.all(
        conversation.members.map((memberId) =>
          sendPushToUser(memberId, {
            title: `Reminder: ${plan.title}`,
            body: "Your plan starts in about 15 minutes.",
            url: "/",
            tag: `plan-${plan._id}`,
          })
        )
      );
      if (deliveries.every(Boolean)) {
        await Plan.updateOne(
          { _id: plan._id, reminderClaimedAt: claimedPlan.reminderClaimedAt },
          { $set: { reminderSentAt: new Date() }, $unset: { reminderClaimedAt: 1 } }
        );
      }
    }
  } catch (error) {
    console.error("Plan reminder job failed:", error.message);
  } finally {
    reminderCheckRunning = false;
  }
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter(req, file, callback) {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.mimetype)) {
      callback(new Error("Only JPEG, PNG, WebP, or GIF images are allowed"));
      return;
    }
    callback(null, true);
  },
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth.token;
    if (!token) {
      return next(new Error("Authentication required"));
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(decoded.id).select(
      "-password -blockedUsers -spamConversations +authVersion"
    );

    if (!user) {
      return next(new Error("User not found"));
    }
    if ((decoded.authVersion ?? 0) !== (user.authVersion ?? 0)) {
      return next(new Error("Password changed. Please log in again."));
    }

    socket.user = user;
    next();
  } catch (error) {
    next(new Error("Invalid token"));
  }
});

io.on("connection", (socket) => {
  const userId = socket.user._id.toString();
  socket.join(userId);
  const userSockets = onlineUsers.get(userId) || new Set();
  userSockets.add(socket.id);
  onlineUsers.set(userId, userSockets);
  io.emit("online_users", [...onlineUsers.keys()]);

  socket.on("leave_room", (conversationId) => {
    socket.leave(conversationId);
  });

  socket.on("join_room", async (conversationId, callback) => {
    try {
      const conversation = await Conversation.findOne({
        _id: conversationId,
        members: socket.user._id,
      });

      if (!conversation) {
        callback?.({ error: "You cannot join this conversation" });
        return;
      }
      if (await isDirectConversationBlocked(socket.user._id, conversation)) {
        callback?.({ error: "This conversation is unavailable" });
        return;
      }

      socket.join(conversationId);
      callback?.({ success: true });
    } catch (error) {
      callback?.({ error: "Could not join conversation" });
    }
  });

  socket.on("send_message", async (data, callback) => {
    try {
      const { conversationId, text, imageUrl } = data;

      if (!conversationId || (!text?.trim() && !imageUrl)) {
        callback?.({ error: "Conversation and message content are required" });
        return;
      }

      const conversation = await Conversation.findOne({
        _id: conversationId,
        members: socket.user._id,
      });

      if (!conversation) {
        callback?.({ error: "You cannot message in this conversation" });
        return;
      }
      if (await isDirectConversationBlocked(socket.user._id, conversation)) {
        callback?.({ error: "This conversation is unavailable" });
        return;
      }

      socket.join(conversationId);
      const message = await Message.create({
        sender: socket.user._id,
        conversation: conversationId,
        text: text?.trim() || "",
        imageUrl: imageUrl || "",
        kind: imageUrl ? "image" : "text",
      });
      conversation.updatedAt = new Date();
      conversation.members.forEach((memberId) => {
        if (memberId.toString() === userId) return;
        const key = memberId.toString();
        conversation.unreadCounts.set(
          key,
          (conversation.unreadCounts.get(key) || 0) + 1
        );
      });
      await conversation.save();

      const populatedMessage = await message.populate(
        "sender",
        "name nickname avatarUrl email"
      );
      io.to(conversationId).emit("receive_message", populatedMessage);
      io
        .to(conversation.members.map((memberId) => memberId.toString()))
        .emit("conversation_updated");
      callback?.({ success: true, message: populatedMessage });
    } catch (error) {
      console.log("Socket send message error:", error.message);
      callback?.({ error: "Could not send message" });
    }
  });

  socket.on("typing", async (conversationId) => {
    try {
      const conversation = await Conversation.findOne({
        _id: conversationId,
        members: socket.user._id,
      });
      if (
        !conversation ||
        (await isDirectConversationBlocked(socket.user._id, conversation))
      ) return;

      socket.to(conversationId).emit("typing", {
        conversationId,
        userId,
        name: socket.user.name,
      });
    } catch (error) {
      console.log("Typing event error:", error.message);
    }
  });

  socket.on("stop_typing", async (conversationId) => {
    try {
      const conversation = await Conversation.findOne({
        _id: conversationId,
        members: socket.user._id,
      });
      if (
        !conversation ||
        (await isDirectConversationBlocked(socket.user._id, conversation))
      ) return;

      socket.to(conversationId).emit("stop_typing", {
        conversationId,
        userId,
        name: socket.user.name,
      });
    } catch (error) {
      console.log("Stop typing event error:", error.message);
    }
  });

  socket.on("mark_read", async (conversationId) => {
    try {
      const conversation = await Conversation.findOne({
        _id: conversationId,
        members: socket.user._id,
      });
      if (conversation) {
        if (await isDirectConversationBlocked(socket.user._id, conversation)) return;
        conversation.unreadCounts.set(userId, 0);
        await conversation.save();
        io
          .to(conversation.members.map((memberId) => memberId.toString()))
          .emit("conversation_updated");
      }
    } catch (error) {
      console.log("Mark read error:", error.message);
    }
  });

  socket.on("disconnect", () => {
    const sockets = onlineUsers.get(userId);
    if (!sockets) return;
    sockets.delete(socket.id);
    if (sockets.size === 0) {
      onlineUsers.delete(userId);
    }
    io.emit("online_users", [...onlineUsers.keys()]);
  });
});

const sharedFileExtensions = {
  "application/pdf": ".pdf",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "audio/webm": ".webm",
  "audio/ogg": ".ogg",
  "audio/mp4": ".m4a",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/aac": ".aac",
  "audio/x-m4a": ".m4a",
};
const sharedFileUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter(req, file, callback) {
    const mimeType = file.mimetype.split(";")[0].toLowerCase();
    if (!Object.hasOwn(sharedFileExtensions, mimeType)) {
      callback(new Error("Choose a supported document or audio file"));
      return;
    }
    callback(null, true);
  },
});

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error("Not allowed by CORS"));
      }
    },
  })
);
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/friends", friendRoutes);
app.use("/api/conversations", conversationRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/plans", planRoutes);
app.use("/api/reports", reportRoutes);
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

app.post(
  "/api/upload/image",
  authMiddleware,
  (req, res, next) => {
    upload.single("image")(req, res, (error) => {
      if (error) {
        const status = error instanceof multer.MulterError ? 413 : 400;
        res.status(status).json({ message: error.message });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "An image file is required" });
      }

      const cloudinaryConfigured = Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
      );

      if (!cloudinaryConfigured && process.env.NODE_ENV === "production") {
        return res.status(503).json({
          message: "Configure Cloudinary before uploading images in production",
        });
      }

      if (cloudinaryConfigured) {
        const uploadResult = await new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "sapphire-chat", resource_type: "image" },
            (error, result) => {
              if (error) reject(error);
              else resolve(result);
            }
          );
          stream.end(req.file.buffer);
        });

        res.json({ imageUrl: uploadResult.secure_url });
      } else {
        const extensionByType = {
          "image/jpeg": ".jpg",
          "image/png": ".png",
          "image/webp": ".webp",
          "image/gif": ".gif",
        };
        const fileName = `${randomUUID()}${extensionByType[req.file.mimetype]}`;
        const uploadDirectory = path.join(process.cwd(), "uploads");
        await mkdir(uploadDirectory, { recursive: true });
        await writeFile(path.join(uploadDirectory, fileName), req.file.buffer);
        res.json({
          imageUrl: `${req.protocol}://${req.get("host")}/uploads/${fileName}`,
        });
      }
    } catch (error) {
      console.log("Image upload error:", error.message);
      res.status(500).json({ message: "Could not upload image" });
    }
  }
);

app.post(
  "/api/upload/file",
  authMiddleware,
  (req, res, next) => {
    sharedFileUpload.single("file")(req, res, (error) => {
      if (error) {
        const status = error instanceof multer.MulterError ? 413 : 400;
        res.status(status).json({ message: error.message });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ message: "Choose a file to share" });
      }

      const mimeType = req.file.mimetype.split(";")[0].toLowerCase();
      const cloudinaryConfigured = Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
      );
      if (!cloudinaryConfigured && process.env.NODE_ENV === "production") {
        return res.status(503).json({
          message: "Configure Cloudinary before sharing files in production",
        });
      }

      let fileUrl;
      if (cloudinaryConfigured) {
        const uploadResult = await new Promise((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            { folder: "sapphire-chat/files", resource_type: "auto" },
            (error, result) => {
              if (error) reject(error);
              else resolve(result);
            }
          );
          stream.end(req.file.buffer);
        });
        fileUrl = uploadResult.secure_url;
      } else {
        const fileName = `${randomUUID()}${sharedFileExtensions[mimeType]}`;
        const uploadDirectory = path.join(process.cwd(), "uploads");
        await mkdir(uploadDirectory, { recursive: true });
        await writeFile(path.join(uploadDirectory, fileName), req.file.buffer);
        fileUrl = `${req.protocol}://${req.get("host")}/uploads/${fileName}`;
      }

      const attachmentName = req.file.originalname
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .slice(0, 160);
      res.json({
        fileUrl,
        attachmentName: attachmentName || `shared-file${sharedFileExtensions[mimeType]}`,
        attachmentMimeType: mimeType,
      });
    } catch (error) {
      console.log("File upload error:", error.message);
      res.status(500).json({ message: "Could not upload this file" });
    }
  }
);

app.get("/api/auth/me", authMiddleware, (req, res) => {
  const user = req.user.toJSON();
  delete user.authVersion;
  res.json({ user });
});

app.get("/health", (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({ status: "unavailable" });
  }
  res.json({ status: "ok" });
});

app.get("/", (req, res) => {
  res.json({ message: "Chat app server is running" });
});

const PORT = process.env.PORT || 5000;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("Connected to MongoDB");
    if (vapidConfigured) {
      sendDuePlanReminders();
      setInterval(sendDuePlanReminders, 30_000);
    }
    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("MongoDB connection error:", error.message);
    process.exit(1);
  });
