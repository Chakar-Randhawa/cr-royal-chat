import { cn } from "@/lib/utils";

export function LabelPill({
  name,
  colorHex,
  active = true,
  onClick,
  size = "md",
}: {
  name: string;
  colorHex: string;
  active?: boolean;
  onClick?: () => void;
  size?: "sm" | "md";
}) {
  const Comp = onClick ? "button" : "span";

  return (
    <Comp
      type={onClick ? "button" : undefined}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border font-medium transition-opacity",
        size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs",
        active ? "opacity-100" : "opacity-40 hover:opacity-70",
        onClick && "cursor-pointer"
      )}
      style={{
        borderColor: `${colorHex}55`,
        backgroundColor: active ? `${colorHex}22` : "transparent",
        color: colorHex,
      }}
    >
      <span
        className="h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: colorHex }}
      />
      {name}
    </Comp>
  );
}
