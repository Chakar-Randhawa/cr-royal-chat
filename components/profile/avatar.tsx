interface ProfileAvatarProps {
  username: string;
  color: string;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<NonNullable<ProfileAvatarProps["size"]>, string> = {
  sm: "h-8 w-8 text-xs",
  md: "h-12 w-12 text-base",
  lg: "h-20 w-20 text-2xl",
};

function getInitials(username: string): string {
  const clean = username.replace(/^pending_/, "");
  return clean.slice(0, 2).toUpperCase();
}

export function ProfileAvatar({ username, color, size = "md" }: ProfileAvatarProps) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-lg ${SIZE_CLASSES[size]}`}
      style={{ backgroundColor: color }}
      aria-label={`${username}'s avatar`}
    >
      {getInitials(username)}
    </div>
  );
}
