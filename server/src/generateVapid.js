import { readFile, writeFile } from "fs/promises";
import webPush from "web-push";

const envPath = new URL("../.env", import.meta.url);
let envContents = "";
try {
  envContents = await readFile(envPath, "utf8");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const { publicKey, privateKey } = webPush.generateVAPIDKeys();
const values = {
  VAPID_PUBLIC_KEY: publicKey,
  VAPID_PRIVATE_KEY: privateKey,
  VAPID_SUBJECT: "mailto:admin@example.com",
};

for (const [key, value] of Object.entries(values)) {
  const line = `${key}=${value}`;
  const matcher = new RegExp(`^${key}=.*$`, "m");
  envContents = matcher.test(envContents)
    ? envContents.replace(matcher, line)
    : `${envContents}${envContents.endsWith("\n") || !envContents ? "" : "\n"}${line}\n`;
}

await writeFile(envPath, envContents);
console.log("VAPID keys saved to server/.env. Keep VAPID_PRIVATE_KEY secret.");
