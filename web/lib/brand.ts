// Who built this, and where to find them. Shown in the sidebar, the page footer and the metadata.
import { FAMILY, roadmapById } from "@/app/design/roadmaps.js";

/** The product is "Kuna Learn"; this app is one path of it, named for its subject (app/design/roadmaps.js). */
export const PRODUCT = FAMILY.name;
export const PATH = roadmapById("rag")?.name ?? "RAG";

export const BRAND = {
  name: "Kushal Rana",
  links: [
    { id: "portfolio", label: "Portfolio", href: "https://kushalranaai.github.io/" },
    { id: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/in/kushal-rana" },
    { id: "youtube", label: "YouTube", href: "https://www.youtube.com/@naaku-o2x" },
    { id: "x", label: "X (Twitter)", href: "https://x.com/KushalranaAI" },
    { id: "medium", label: "Medium", href: "https://kushalrana448.medium.com/" },
  ],
} as const;
