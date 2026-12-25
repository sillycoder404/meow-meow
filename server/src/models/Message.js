import mongoose from "mongoose";

const locationSchema = new mongoose.Schema(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
  },
  { _id: false }
);

const pollOptionSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 80 },
  votes: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
});

const pollSchema = new mongoose.Schema(
  {
    question: { type: String, required: true, trim: true, maxlength: 160 },
    options: {
      type: [pollOptionSchema],
      validate: [
        (options) => options.length >= 2 && options.length <= 6,
        "Polls need between 2 and 6 options",
      ],
    },
  },
  { _id: false }
);

const messageSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
    },
    text: {
      type: String,
      trim: true,
      default: "",
    },
    imageUrl: {
      type: String,
      default: "",
    },
    kind: {
      type: String,
      enum: ["text", "image", "document", "audio", "location", "poll"],
      default: "text",
    },
    attachmentUrl: {
      type: String,
      default: "",
      maxlength: 2048,
    },
    attachmentName: {
      type: String,
      default: "",
      maxlength: 160,
    },
    attachmentMimeType: {
      type: String,
      default: "",
      maxlength: 120,
    },
    location: {
      type: locationSchema,
      default: undefined,
    },
    poll: {
      type: pollSchema,
      default: undefined,
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
    pinnedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    pinnedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true, minimize: false }
);

messageSchema.index({ conversation: 1, isPinned: 1, pinnedAt: -1 });

const Message = mongoose.model("Message", messageSchema);

export default Message;
