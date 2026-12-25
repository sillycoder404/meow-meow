import mongoose from "mongoose";

const planSchema = new mongoose.Schema(
  {
    conversation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Conversation",
      required: true,
      index: true,
    },
    proposedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    details: {
      type: String,
      trim: true,
      default: "",
      maxlength: 500,
    },
    scheduledAt: {
      type: Date,
      required: true,
      index: true,
    },
    reminderAt: {
      type: Date,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["proposed", "confirmed", "declined", "cancelled"],
      default: "proposed",
      index: true,
    },
    acceptedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    declinedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    reminderSentAt: {
      type: Date,
      default: null,
    },
    reminderClaimedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

planSchema.index({
  status: 1,
  reminderAt: 1,
  reminderSentAt: 1,
  reminderClaimedAt: 1,
});

const Plan = mongoose.model("Plan", planSchema);

export default Plan;
