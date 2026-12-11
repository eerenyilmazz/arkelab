import * as Notifications from "expo-notifications";
import { announceReplies, configureReplies } from "./modules/arkelab-replies";

// Agent replies as local notifications (the free Apple team has no push). The native module does the checking,
// also in the background; the app only hands it the pairing and, while open, each fresh status.
export const CONNECTION_KEY = "arkelab-mobile-connection-v1";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

// Asks once for permission and gives the pairing to the background checks; null forgets it.
export async function startReplyNotifications(connection) {
  await configureReplies(connection);
  if (!connection) return false;
  const { granted } = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
  return granted;
}

// chats: status.read's list; open: the project on screen, whose replies are not announced.
export const announce = (chats, open = null) => announceReplies(chats, open);
