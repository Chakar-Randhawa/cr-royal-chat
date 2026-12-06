"use client";

import { useState } from "react";
import { Tags, Plus, X, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LabelPill } from "@/components/chat/label-pill";
import { useLabels } from "@/hooks/use-labels";

export function ManageLabelsButton({ selfUserId }: { selfUserId: string }) {
  const { labels, isLoading, createLabel, deleteLabel } = useLabels(selfUserId);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    const { error: createError } = await createLabel(name);
    setIsSubmitting(false);
    if (createError) {
      setError(createError);
      return;
    }
    setName("");
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Tags className="h-4 w-4" />
          Labels
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 p-3">
        <p className="mb-2 text-xs font-medium text-muted-foreground">Your labels</p>

        {isLoading ? (
          <div className="flex justify-center py-3">
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          </div>
        ) : labels.length === 0 ? (
          <p className="pb-2 text-xs text-muted-foreground">No labels yet — create one below.</p>
        ) : (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {labels.map((label) => (
              <div key={label.id} className="group relative">
                <LabelPill name={label.name} colorHex={label.colorHex} size="sm" />
                <button
                  type="button"
                  onClick={() => void deleteLabel(label.id)}
                  className="absolute -right-1 -top-1 hidden h-3.5 w-3.5 items-center justify-center rounded-full bg-destructive text-white group-hover:flex"
                  aria-label={`Delete ${label.name}`}
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleCreate} className="flex gap-2">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="New label name"
            className="h-8 text-xs"
          />
          <Button type="submit" size="sm" className="h-8 px-2" disabled={isSubmitting}>
            <Plus className="h-3.5 w-3.5" />
          </Button>
        </form>
        {error && <p className="mt-1.5 text-xs text-destructive">{error}</p>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
