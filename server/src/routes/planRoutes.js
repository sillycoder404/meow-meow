import express from "express";
import mongoose from "mongoose";
import authMiddleware from "../middleware/authMiddleware.js";
import Conversation from "../models/Conversation.js";
import Plan from "../models/Plan.js";
import PushSubscription from "../models/PushSubscription.js";
import { getBlockedUserIds, isDirectConversationBlocked } from "../utils/blocking.js";

const router = express.Router();
const reminderOffsetMs = 15 * 60 * 1000;

function emitPlanUpdate(req, conversationId, members) {
  req.app.get("io").to(members.map((member) => member.toString())).emit(
    "plans_updated",
    { conversationId: conversationId.toString() }
  );
}

router.get("/reminders", authMiddleware, async (req, res) => {
  try {
    const [conversations, blockedUserIds] = await Promise.all([
      Conversation.find({ members: req.user._id }),
      getBlockedUserIds(req.user._id),
    ]);
    const availableConversations = conversations
      .filter((conversation) => {
        if (conversation.isGroup) return true;
        const otherMemberId = conversation.members.find(
          (memberId) => memberId.toString() !== req.user._id.toString()
        );
        return !otherMemberId || !blockedUserIds.has(otherMemberId.toString());
      })
      .map((conversation) => conversation._id);
    const plans = await Plan.find({
      conversation: { $in: availableConversations },
      status: "confirmed",
      scheduledAt: { $gt: new Date() },
    })
      .populate("conversation", "name isGroup members")
      .populate("proposedBy", "name nickname avatarUrl")
      .sort({ scheduledAt: 1 })
      .limit(100);

    res.json(plans);
  } catch (error) {
    console.log("Load reminders error:", error.message);
    res.status(500).json({ message: "Could not load upcoming reminders" });
  }
});

router.get("/conversation/:conversationId", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      members: req.user._id,
    });
    if (!conversation) {
      return res.status(403).json({ message: "You cannot view plans in this chat" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    const plans = await Plan.find({ conversation: conversation._id })
      .populate("proposedBy", "name nickname avatarUrl")
      .populate("acceptedBy", "name nickname")
      .populate("declinedBy", "name nickname")
      .sort({ scheduledAt: 1 })
      .limit(100);
    res.json(plans);
  } catch (error) {
    console.log("Load plans error:", error.message);
    res.status(500).json({ message: "Could not load plans" });
  }
});

router.post("/conversation/:conversationId", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.conversationId)) {
      return res.status(400).json({ message: "Invalid conversation ID" });
    }
    const conversation = await Conversation.findOne({
      _id: req.params.conversationId,
      members: req.user._id,
    });
    if (!conversation) {
      return res.status(403).json({ message: "You cannot propose a plan here" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    const title = req.body.title?.trim();
    const details = req.body.details?.trim() || "";
    const scheduledAt = new Date(req.body.scheduledAt);
    if (
      !title ||
      title.length > 100 ||
      details.length > 500 ||
      Number.isNaN(scheduledAt.getTime()) ||
      scheduledAt.getTime() < Date.now() + 5 * 60 * 1000 ||
      scheduledAt.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000
    ) {
      return res.status(400).json({
        message: "Enter a title and choose a time at least 5 minutes from now and within a year",
      });
    }

    const plan = await Plan.create({
      conversation: conversation._id,
      proposedBy: req.user._id,
      title,
      details,
      scheduledAt,
      reminderAt: new Date(scheduledAt.getTime() - reminderOffsetMs),
      acceptedBy: [req.user._id],
    });

    emitPlanUpdate(req, conversation._id, conversation.members);
    await Promise.all(
      conversation.members
        .filter((memberId) => memberId.toString() !== req.user._id.toString())
        .map((memberId) =>
          req.app.get("sendPushToUser")(memberId, {
            title: `New plan: ${title}`,
            body: `${req.user.nickname || req.user.name} suggested ${scheduledAt.toLocaleString()}.`,
            url: "/",
            tag: `plan-request-${plan._id}`,
          })
        )
    );
    res.status(201).json(
      await plan.populate([
        { path: "proposedBy", select: "name nickname avatarUrl" },
        { path: "acceptedBy", select: "name nickname" },
        { path: "declinedBy", select: "name nickname" },
      ])
    );
  } catch (error) {
    console.log("Create plan error:", error.message);
    res.status(500).json({ message: "Could not propose a plan" });
  }
});

router.patch("/:planId/respond", authMiddleware, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.planId)) {
      return res.status(400).json({ message: "Invalid plan ID" });
    }
    const currentPlan = await Plan.findById(req.params.planId);
    if (!currentPlan) return res.status(404).json({ message: "Plan not found" });

    const conversation = await Conversation.findOne({
      _id: currentPlan.conversation,
      members: req.user._id,
    });
    if (!conversation) {
      return res.status(403).json({ message: "You cannot respond to this plan" });
    }
    if (await isDirectConversationBlocked(req.user._id, conversation)) {
      return res.status(403).json({ message: "This conversation is unavailable" });
    }

    const userId = req.user._id.toString();
    const proposerId = currentPlan.proposedBy.toString();
    const response = req.body.response;
    if (!["accept", "decline", "cancel"].includes(response)) {
      return res.status(400).json({ message: "Choose an available response" });
    }

    let plan;
    let confirmedNow = false;

    if (response === "cancel") {
      if (userId !== proposerId) {
        return res.status(403).json({ message: "Only the proposer can cancel this plan" });
      }
      plan = await Plan.findOneAndUpdate(
        {
          _id: currentPlan._id,
          status: { $in: ["proposed", "confirmed"] },
        },
        { $set: { status: "cancelled" } },
        { returnDocument: "after" }
      );
      if (!plan) {
        return res.status(409).json({ message: "This plan can no longer be cancelled" });
      }
    } else {
      if (currentPlan.status !== "proposed") {
        return res.status(409).json({ message: "This plan is no longer awaiting replies" });
      }
      plan = await Plan.findOneAndUpdate(
        {
          _id: currentPlan._id,
          status: "proposed",
          acceptedBy: { $ne: req.user._id },
          declinedBy: { $ne: req.user._id },
        },
        {
          $addToSet: {
            [response === "accept" ? "acceptedBy" : "declinedBy"]: req.user._id,
          },
        },
        { returnDocument: "after" }
      );
      if (!plan) {
        const latestPlan = await Plan.findById(currentPlan._id);
        if (latestPlan?.acceptedBy.some((id) => id.toString() === userId)) {
          return res.status(409).json({ message: "You already accepted this plan" });
        }
        if (latestPlan?.declinedBy.some((id) => id.toString() === userId)) {
          return res.status(409).json({ message: "You already declined this plan" });
        }
        return res.status(409).json({ message: "This plan is no longer awaiting replies" });
      }

      if (response === "accept" && plan.acceptedBy.length >= 2) {
        const result = await Plan.updateOne(
          { _id: plan._id, status: "proposed" },
          { $set: { status: "confirmed" } }
        );
        confirmedNow = result.modifiedCount > 0;
      } else if (response === "decline" && conversation.members.length === 2) {
        await Plan.updateOne(
          { _id: plan._id, status: "proposed" },
          { $set: { status: "declined" } }
        );
      }
      plan = await Plan.findById(currentPlan._id);
    }

    emitPlanUpdate(req, conversation._id, conversation.members);
    if (confirmedNow) {
      await Promise.all(
        conversation.members.map((memberId) =>
          req.app.get("sendPushToUser")(memberId, {
            title: `Plan confirmed: ${plan.title}`,
            body: "Open Plans & calendar to see the agreed time.",
            url: "/",
            tag: `plan-confirmed-${plan._id}`,
          })
        )
      );
    } else if (plan.status === "cancelled") {
      await Promise.all(
        conversation.members
          .filter((memberId) => memberId.toString() !== userId)
          .map((memberId) =>
            req.app.get("sendPushToUser")(memberId, {
              title: `Plan cancelled: ${plan.title}`,
              body: "The proposer cancelled this plan.",
              url: "/",
              tag: `plan-cancelled-${plan._id}`,
            })
          )
      );
    }
    await plan.populate([
      { path: "proposedBy", select: "name nickname avatarUrl" },
      { path: "acceptedBy", select: "name nickname" },
      { path: "declinedBy", select: "name nickname" },
    ]);

    res.json(plan);
  } catch (error) {
    console.log("Respond to plan error:", error.message);
    res.status(500).json({ message: "Could not update plan response" });
  }
});

router.get("/push/public-key", authMiddleware, (req, res) => {
  const publicKey = process.env.VAPID_PUBLIC_KEY;
  if (!publicKey || !process.env.VAPID_PRIVATE_KEY) {
    return res.status(503).json({ message: "Push reminders are not configured" });
  }
  res.json({ publicKey });
});

router.post("/push/subscription", authMiddleware, async (req, res) => {
  try {
    const { endpoint, keys } = req.body;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ message: "Invalid push subscription" });
    }

    let subscriptionUrl;
    try {
      subscriptionUrl = new URL(endpoint);
    } catch {
      return res.status(400).json({ message: "Invalid push service endpoint" });
    }
    const trustedPushHost = [
      "fcm.googleapis.com",
      "push.services.mozilla.com",
      "web.push.apple.com",
      "push.apple.com",
      "notify.windows.com",
    ].some(
      (hostname) =>
        subscriptionUrl.hostname === hostname ||
        subscriptionUrl.hostname.endsWith(`.${hostname}`)
    );
    if (subscriptionUrl.protocol !== "https:" || !trustedPushHost) {
      return res.status(400).json({ message: "Unsupported push service endpoint" });
    }

    await PushSubscription.findOneAndUpdate(
      { user: req.user._id, endpoint },
      {
        user: req.user._id,
        endpoint,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
      },
      { upsert: true, runValidators: true }
    );
    res.status(201).json({ success: true });
  } catch (error) {
    console.log("Save push subscription error:", error.message);
    res.status(500).json({ message: "Could not enable push reminders" });
  }
});

router.delete("/push/subscription", authMiddleware, async (req, res) => {
  try {
    await PushSubscription.deleteOne({
      user: req.user._id,
      endpoint: req.body.endpoint,
    });
    res.json({ success: true });
  } catch (error) {
    console.log("Remove push subscription error:", error.message);
    res.status(500).json({ message: "Could not disable push reminders" });
  }
});

export default router;
