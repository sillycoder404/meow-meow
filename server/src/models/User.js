import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 60,
    },
    username: {
      type: String,
      lowercase: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
      match: /^[a-z0-9_]{3,24}$/,
      unique: true,
      sparse: true,
    },
    nickname: {
      type: String,
      trim: true,
      default: "",
      maxlength: 40,
    },
    bio: {
      type: String,
      trim: true,
      default: "",
      maxlength: 160,
    },
    avatarUrl: {
      type: String,
      default: "",
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailIsPhone: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    phoneNumber: {
      type: String,
      unique: true,
      sparse: true,
    },
    phoneVerifiedAt: {
      type: Date,
      default: null,
    },
    phoneDiscoverable: {
      type: Boolean,
      default: false,
    },
    password: {
      type: String,
      required: true,
    },
    authVersion: {
      type: Number,
      default: 0,
      min: 0,
      select: false,
    },
    blockedUsers: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    spamConversations: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Conversation",
      },
    ],
  },
  { timestamps: true }
);

userSchema.set("toJSON", {
  transform(_document, result) {
    if (result.emailIsPhone) result.email = "";
    delete result.emailIsPhone;
    return result;
  },
});

const User = mongoose.model("User", userSchema);

export default User;
