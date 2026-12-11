import { requireOptionalNativeModule } from "expo-modules-core";

// Agent replies as local notifications, checked natively so they also arrive while the app is in the background.
const native = requireOptionalNativeModule("ArkelabReplies");

// The paired desktop (endpoint, profileId, device, token), kept in the keychain for background checks; null forgets it.
export const configureReplies = (connection) => native?.configure(connection ? JSON.stringify(connection) : "");
// Announces new replies found in status.read's chats; open: the project on screen, which is not announced.
export const announceReplies = (chats, open) => native?.announce(JSON.stringify(chats || []), open || "") ?? Promise.resolve(0);

export const pickPhoto = () => {
  if (!native?.pickPhoto) throw Error("Choosing an image needs the latest iOS version of ArkeLab.");
  return native.pickPhoto();
};
