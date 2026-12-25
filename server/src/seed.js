import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import mongoose from "mongoose";
import Conversation from "./models/Conversation.js";
import Message from "./models/Message.js";
import User from "./models/User.js";

dotenv.config();

if (process.env.NODE_ENV === "production") {
  throw new Error("Sample data cannot be seeded in production");
}

const samplePassword = process.env.SAMPLE_USER_PASSWORD || "LocalChat!2026";
const samplePeople = [
  { name: "Aarav Sharma", username: "aarav_sharma", email: "aarav.sharma@sample.local" },
  { name: "Priya Iyer", username: "priya_iyer", email: "priya.iyer@sample.local" },
  { name: "Rohan Mehta", username: "rohan_mehta", email: "rohan.mehta@sample.local" },
  { name: "Kavya Rao", username: "kavya_rao", email: "kavya.rao@sample.local" },
];

try {
  await mongoose.connect(process.env.MONGO_URI);
  const password = await bcrypt.hash(samplePassword, 10);
  const users = [];

  for (const person of samplePeople) {
    const user = await User.findOneAndUpdate(
      { email: person.email },
      { $setOnInsert: { ...person, password } },
      { returnDocument: "after", upsert: true }
    );
    if (!user.username) {
      user.username = person.username;
      await user.save();
    }
    users.push(user);
  }

  const groupName = "Chai & Code";
  let group = await Conversation.findOne({
    name: groupName,
    isGroup: true,
  });

  if (!group) {
    group = await Conversation.create({
      name: groupName,
      isGroup: true,
      admin: users[0]._id,
      members: users.slice(0, 3).map((user) => user._id),
    });

    const welcomeMessages = [
      [users[0]._id, "Hey everyone! Welcome to Chai & Code."],
      [users[1]._id, "Thanks! Shall we plan the chat app features here?"],
      [users[2]._id, "I can help with the design. What should we work on first?"],
    ];

    await Message.insertMany(
      welcomeMessages.map(([sender, text]) => ({
        sender,
        conversation: group._id,
        text,
      }))
    );
  }

  console.log(`Seeded ${samplePeople.length} fictional local users and "${groupName}".`);
  console.log(`Local-only sample password: ${samplePassword}`);
} finally {
  await mongoose.disconnect();
}
