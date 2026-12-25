import express from "express";
import { rateLimit } from "express-rate-limit";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomInt, randomUUID } from "crypto";

import User from "../models/User.js";
import EmailOtp from "../models/EmailOtp.js";
import authMiddleware from "../middleware/authMiddleware.js";
import { emailSmtpConfiguration, sendEmailOtp } from "../utils/email.js";
import {
  callTwilioVerify,
  e164Pattern,
  twilioConfiguration,
} from "../utils/twilioVerify.js";

const router = express.Router();
const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Please try again in 15 minutes." },
});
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
const emailStartLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many verification requests. Please try again later." },
});
const emailCheckLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many code attempts. Please try again later." },
});
const usernamePattern = /^[a-z0-9_]{3,24}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(user) {
  return {
    _id: user._id,
    name: user.name,
    username: user.username || "",
    nickname: user.nickname || "",
    bio: user.bio || "",
    avatarUrl: user.avatarUrl || "",
    email: user.emailIsPhone ? "" : user.email,
    phoneNumber: user.phoneNumber || "",
    phoneVerifiedAt: user.phoneVerifiedAt || null,
    phoneDiscoverable: Boolean(user.phoneDiscoverable),
  };
}

async function validateEmailCode(email, purpose, code, res) {
  const challenge = await EmailOtp.findOne({ email, purpose });
  if (!challenge || challenge.expiresAt <= new Date()) {
    res.status(400).json({ message: "That verification code is incorrect or expired" });
    return null;
  }
  if (challenge.attempts >= 5) {
    res.status(429).json({ message: "Too many code attempts. Request a new code." });
    return null;
  }
  if (!(await bcrypt.compare(code, challenge.codeHash))) {
    challenge.attempts += 1;
    await challenge.save();
    const attemptsExceeded = challenge.attempts >= 5;
    res.status(attemptsExceeded ? 429 : 400).json({
      message: attemptsExceeded
        ? "Too many code attempts. Request a new code."
        : "That verification code is incorrect or expired",
    });
    return null;
  }
  return challenge;
}

router.patch("/password", authMiddleware, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return res.status(400).json({ message: "Enter your current and new password" });
    }
    if (newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72) {
      return res.status(400).json({
        message: "New password must be at least 8 characters and no more than 72 bytes",
      });
    }

    const user = await User.findById(req.user._id).select("+authVersion");
    if (!user || !(await bcrypt.compare(currentPassword, user.password))) {
      return res.status(400).json({ message: "Current password is incorrect" });
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      return res.status(400).json({ message: "Choose a different new password" });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    user.authVersion = (user.authVersion || 0) + 1;
    await user.save();

    const token = jwt.sign(
      { id: user._id, authVersion: user.authVersion },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );
    req.app.get("io").in(user._id.toString()).disconnectSockets(true);
    res.json({ token, user: publicUser(user) });
  } catch (error) {
    console.log("Change password error:", error.message);
    res.status(500).json({ message: "Could not change password" });
  }
});

router.post("/email/verification", emailStartLimit, async (req, res) => {
  try {
    const email =
      typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const purpose = req.body.purpose;
    if (!emailPattern.test(email)) {
      return res.status(400).json({ message: "Enter a valid email address" });
    }
    if (!["signup", "recover_username", "reset_password"].includes(purpose)) {
      return res.status(400).json({ message: "Choose a valid email verification purpose" });
    }
    const config = emailSmtpConfiguration();
    if (!config) {
      return res.status(503).json({
        message: "Email verification is unavailable until SMTP is configured on the server.",
      });
    }

    const existingAccount = await User.exists({
      email,
      emailIsPhone: { $ne: true },
    });
    if (purpose === "signup" && existingAccount) {
      return res.status(409).json({ message: "Email is already registered" });
    }

    if (purpose === "signup" || existingAccount) {
      const code = String(randomInt(100000, 1000000));
      const codeHash = await bcrypt.hash(code, 10);
      const challenge = await EmailOtp.findOneAndUpdate(
        { email, purpose },
        {
          $set: {
            codeHash,
            expiresAt: new Date(Date.now() + 10 * 60 * 1000),
            attempts: 0,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      try {
        await sendEmailOtp(email, code, purpose, config);
      } catch (error) {
        await EmailOtp.deleteOne({ _id: challenge._id });
        throw error;
      }
    }

    res.json({
      message:
        purpose === "signup"
          ? "Verification code sent. Check your email."
          : "If an account exists for this email, a verification code has been sent.",
    });
  } catch (error) {
    console.error("Email verification delivery error:", error.message);
    res.status(502).json({ message: "Could not send an email verification code" });
  }
});

router.post("/register", authRateLimit, async (req, res) => {
  try {
    const { name, username, password } = req.body;
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    if (
      typeof name !== "string" ||
      typeof username !== "string" ||
      typeof req.body.email !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({ message: "Enter a valid name, username, email, and password" });
    }
    const normalizedEmail = req.body.email.trim().toLowerCase();
    const normalizedUsername = username.trim().toLowerCase();

    if (!name.trim() || !normalizedUsername || !normalizedEmail || !password) {
      return res.status(400).json({ message: "Please fill in all fields" });
    }
    if (name.trim().length > 60 || !emailPattern.test(normalizedEmail)) {
      return res.status(400).json({ message: "Enter a valid name and email" });
    }
    if (!/^[a-z0-9_]{3,24}$/.test(normalizedUsername)) {
      return res.status(400).json({
        message: "Username must be 3–24 characters using letters, numbers, or underscores",
      });
    }
    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        message: "Password must be at least 8 characters and no more than 72 bytes",
      });
    }
    if (!/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Enter the 6-digit email verification code" });
    }

    const existingUser = await User.findOne({
      email: normalizedEmail,
      emailIsPhone: { $ne: true },
    });
    if (existingUser) {
      return res.status(400).json({ message: "Email is already registered" });
    }
    if (await User.exists({ username: normalizedUsername })) {
      return res.status(409).json({ message: "That username is already taken" });
    }

    const challenge = await validateEmailCode(
      normalizedEmail,
      "signup",
      code,
      res
    );
    if (!challenge) return;

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await User.create({
      name: name.trim(),
      username: normalizedUsername,
      email: normalizedEmail,
      emailIsPhone: false,
      emailVerifiedAt: new Date(),
      password: hashedPassword,
    });
    await EmailOtp.deleteOne({ _id: challenge._id });

    const token = jwt.sign(
      { id: user._id, authVersion: user.authVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.status(201).json({
      token,
      user: publicUser(user),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "That username or email is already in use" });
    }
    console.log("Register error:", error.message);
    res.status(500).json({ message: "Could not register user" });
  }
});

router.post("/recover/username", emailCheckLimit, async (req, res) => {
  try {
    const email =
      typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    if (!emailPattern.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Enter a valid email and 6-digit code" });
    }
    const challenge = await validateEmailCode(email, "recover_username", code, res);
    if (!challenge) return;
    const user = await User.findOne({
      email,
      emailIsPhone: { $ne: true },
    }).select("username");
    await EmailOtp.deleteOne({ _id: challenge._id });
    if (!user) {
      return res.status(400).json({ message: "Could not find an account for that email" });
    }
    res.json({ username: user.username });
  } catch (error) {
    console.error("Username recovery error:", error.message);
    res.status(500).json({ message: "Could not recover username" });
  }
});

router.post("/recover/password", emailCheckLimit, async (req, res) => {
  try {
    const email =
      typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    const newPassword = req.body.newPassword;
    if (!emailPattern.test(email) || !/^\d{6}$/.test(code)) {
      return res.status(400).json({ message: "Enter a valid email and 6-digit code" });
    }
    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8 ||
      Buffer.byteLength(newPassword, "utf8") > 72
    ) {
      return res.status(400).json({
        message: "Password must be at least 8 characters and no more than 72 bytes",
      });
    }

    const challenge = await validateEmailCode(email, "reset_password", code, res);
    if (!challenge) return;
    const user = await User.findOne({
      email,
      emailIsPhone: { $ne: true },
    }).select("+authVersion");
    if (!user) {
      await EmailOtp.deleteOne({ _id: challenge._id });
      return res.status(400).json({ message: "Could not find an account for that email" });
    }
    user.password = await bcrypt.hash(newPassword, 10);
    user.authVersion = (user.authVersion || 0) + 1;
    await user.save();
    await EmailOtp.deleteOne({ _id: challenge._id });
    req.app.get("io").in(user._id.toString()).disconnectSockets(true);
    res.json({ message: "Password reset. You can now log in with your new password." });
  } catch (error) {
    console.error("Password recovery error:", error.message);
    res.status(500).json({ message: "Could not reset password" });
  }
});

router.post("/phone/verification", phoneStartLimit, async (req, res) => {
  try {
    const phoneNumber =
      typeof req.body.phoneNumber === "string" ? req.body.phoneNumber.trim() : "";
    if (!e164Pattern.test(phoneNumber)) {
      return res.status(400).json({
        message: "Enter a phone number with its international country code, such as +14155550123",
      });
    }
    const config = twilioConfiguration();
    if (!config) {
      return res.status(503).json({
        message: "Phone sign-up is unavailable until Twilio Verify is configured on the server.",
      });
    }
    if (await User.exists({ phoneNumber })) {
      return res.json({
        message: "If this number can be registered, a code will be sent. If you already have an account, log in instead.",
      });
    }
    const result = await callTwilioVerify(
      "Verifications",
      { To: phoneNumber, Channel: "sms" },
      config
    );
    if (!result.ok || result.result.status !== "pending") {
      console.error("Twilio could not start phone sign-up verification");
      return res.status(502).json({ message: "Could not send a verification code. Check the number and Twilio configuration." });
    }
    res.json({
      message: "If this number can be registered, a code will be sent. Check your SMS, or log in if you already have an account.",
    });
  } catch (error) {
    console.error("Start phone sign-up verification error:", error.message);
    res.status(502).json({ message: "Could not send a verification code" });
  }
});

router.post("/register/phone", authRateLimit, phoneCheckLimit, async (req, res) => {
  try {
    const name = typeof req.body.name === "string" ? req.body.name.trim() : "";
    const username =
      typeof req.body.username === "string"
        ? req.body.username.trim().toLowerCase()
        : "";
    const phoneNumber =
      typeof req.body.phoneNumber === "string" ? req.body.phoneNumber.trim() : "";
    const code = typeof req.body.code === "string" ? req.body.code.trim() : "";
    const password = req.body.password;

    if (!name || name.length > 60) {
      return res.status(400).json({ message: "Enter a name of up to 60 characters" });
    }
    if (!usernamePattern.test(username)) {
      return res.status(400).json({
        message: "Username must be 3-24 characters using letters, numbers, or underscores",
      });
    }
    if (!e164Pattern.test(phoneNumber) || !/^\d{4,10}$/.test(code)) {
      return res.status(400).json({ message: "Enter a valid international phone number and verification code" });
    }
    if (
      typeof password !== "string" ||
      password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72
    ) {
      return res.status(400).json({
        message: "Password must be at least 8 characters and no more than 72 bytes",
      });
    }

    if (await User.exists({ username })) {
      return res.status(409).json({ message: "That username is already taken" });
    }

    const config = twilioConfiguration();
    if (!config) {
      return res.status(503).json({
        message: "Phone sign-up is unavailable until Twilio Verify is configured on the server.",
      });
    }
    const result = await callTwilioVerify(
      "VerificationCheck",
      { To: phoneNumber, Code: code },
      config
    );
    if (!result.ok || result.result.status !== "approved") {
      return res.status(400).json({ message: "That verification code is incorrect or expired" });
    }
    if (await User.exists({ phoneNumber })) {
      return res.status(409).json({ message: "That phone number is already registered. Please log in instead." });
    }

    const user = await User.create({
      name,
      username,
      email: `phone-${randomUUID()}@users.meow.invalid`,
      emailIsPhone: true,
      phoneNumber,
      phoneVerifiedAt: new Date(),
      phoneDiscoverable: req.body.phoneDiscoverable === true,
      password: await bcrypt.hash(password, 10),
    });
    const token = jwt.sign(
      { id: user._id, authVersion: user.authVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );
    res.status(201).json({ token, user: publicUser(user) });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: "That username or phone number is already in use" });
    }
    console.log("Phone registration error:", error.message);
    res.status(500).json({ message: "Could not create phone account" });
  }
});

router.post("/login", authRateLimit, async (req, res) => {
  try {
    const { password } = req.body;
    if (typeof req.body.email !== "string" || typeof password !== "string") {
      return res.status(400).json({ message: "Enter a valid email or phone number and password" });
    }
    const identifier = req.body.email.trim().toLowerCase();

    if (!identifier || !password) {
      return res.status(400).json({ message: "Please fill in all fields" });
    }

    const user = e164Pattern.test(identifier)
      ? await User.findOne({
          phoneNumber: identifier,
          phoneVerifiedAt: { $ne: null },
        }).select("+authVersion")
      : await User.findOne({
          email: identifier,
          emailIsPhone: { $ne: true },
        }).select("+authVersion");
    if (!user) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    const passwordMatches = await bcrypt.compare(password, user.password);
    if (!passwordMatches) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    const token = jwt.sign(
      { id: user._id, authVersion: user.authVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      token,
      user: publicUser(user),
    });
  } catch (error) {
    console.log("Login error:", error.message);
    res.status(500).json({ message: "Could not log in" });
  }
});

export default router;
