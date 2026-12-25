import express from "express";
import mongoose from "mongoose";
import { rateLimit } from "express-rate-limit";
import Report from "../models/Report.js";
import User from "../models/User.js";
import authMiddleware from "../middleware/authMiddleware.js";

const router = express.Router();
const reportRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many reports. Please try again later." },
});
const reportReasons = [
  "harassment",
  "spam",
  "impersonation",
  "inappropriate",
  "other",
];

router.get("/mine", authMiddleware, async (req, res) => {
  try {
    const reports = await Report.find({ reporter: req.user._id })
      .populate("reportedUser", "name nickname")
      .sort({ createdAt: -1 })
      .limit(50);
    res.json(reports);
  } catch (error) {
    console.log("Load reports error:", error.message);
    res.status(500).json({ message: "Could not load your reports" });
  }
});

router.post("/", authMiddleware, reportRateLimit, async (req, res) => {
  try {
    const { type, reason, details, reportedUserId } = req.body;
    if (!["account", "app"].includes(type) || !reportReasons.includes(reason)) {
      return res.status(400).json({ message: "Choose a report type and reason" });
    }
    if (typeof details !== "string" || details.trim().length > 1000) {
      return res.status(400).json({ message: "Report details must be under 1,000 characters" });
    }
    if (type === "app" && !details.trim()) {
      return res.status(400).json({ message: "Add details about the issue" });
    }
    if (type === "account" && !mongoose.isValidObjectId(reportedUserId)) {
      return res.status(400).json({ message: "Choose an account to report" });
    }
    if (
      type === "account" &&
      reportedUserId.toString() === req.user._id.toString()
    ) {
      return res.status(400).json({ message: "You cannot report your own account" });
    }
    if (type === "account" && !(await User.exists({ _id: reportedUserId }))) {
      return res.status(404).json({ message: "Account not found" });
    }

    const report = await Report.create({
      reporter: req.user._id,
      reportedUser: type === "account" ? reportedUserId : null,
      type,
      reason,
      details: details.trim(),
    });
    res.status(201).json({
      report: {
        _id: report._id,
        type: report.type,
        reason: report.reason,
        status: report.status,
        createdAt: report.createdAt,
      },
    });
  } catch (error) {
    console.log("Create report error:", error.message);
    res.status(500).json({ message: "Could not submit your report" });
  }
});

export default router;
