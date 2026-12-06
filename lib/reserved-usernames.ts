export const RESERVED_USERNAMES = new Set([
  "admin",
  "administrator",
  "root",
  "support",
  "help",
  "api",
  "official",
  "moderator",
  "mod",
  "security",
  "system",
  "null",
  "undefined",
  "everyone",
  "here",
  "channel",
  "cr_royal_chat",
  "royalchat",
  "crroyalchat",
  "staff",
  "owner",
  "billing",
  "notifications",
  "bot",
  "webmaster",
]);

export function isReservedUsername(username: string): boolean {
  return RESERVED_USERNAMES.has(username.toLowerCase());
}
