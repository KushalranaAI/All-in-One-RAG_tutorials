"use client";
import { useProgress, setDone } from "@/lib/progress";
import { toast } from "@/lib/toast";
import Icon from "../ui/Icon";

/** Toggle a lesson / project as complete, with a pointer to what is next. */
export default function MarkComplete({
  id,
  noun = "lesson",
  next,
  size = "md",
}: {
  id: string;
  noun?: string;
  next?: { href: string; title: string } | null;
  size?: "md" | "lg";
}) {
  const p = useProgress();
  const done = !!p.done[id];
  return (
    <button
      type="button"
      className={`btn ${done ? "done" : "primary"} ${size === "lg" ? "lg" : ""}`}
      aria-pressed={done}
      onClick={() => {
        setDone(id, !done);
        if (!done) {
          toast(`${noun[0].toUpperCase() + noun.slice(1)} complete.`, {
            action: next ? { label: `Next: ${next.title}`, href: next.href } : undefined,
          });
        }
      }}
    >
      <Icon name={done ? "circle-check" : "check"} size={16} />
      {done ? "Completed" : `Mark ${noun} complete`}
    </button>
  );
}
