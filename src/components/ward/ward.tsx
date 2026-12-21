// Ward's logo: the head of a pixel-art ward, a stone guardian whose eye holds
// the Claude Code asterisk. It shows the app's state: the eye glows while
// sessions work, an orange glow surrounds it while a session waits on you, and
// its lids close when all is quiet. The art is fixed colour pixel art, drawn at
// 24, 32 and 48 px and shown at whole multiples so the pixels stay sharp.
// The full ward (site/images/ward.png) is for larger places, such as the website.
import { cn } from "@/lib/utils";
import watch24 from "./img/ward-crest-24-watch.png";
import alert24 from "./img/ward-crest-24-alert.png";
import sleep24 from "./img/ward-crest-24-sleep.png";
import watch32 from "./img/ward-crest-32-watch.png";
import alert32 from "./img/ward-crest-32-alert.png";
import sleep32 from "./img/ward-crest-32-sleep.png";
import watch48 from "./img/ward-crest-48-watch.png";
import alert48 from "./img/ward-crest-48-alert.png";
import sleep48 from "./img/ward-crest-48-sleep.png";

export type WardMood = "watch" | "alert" | "sleep";

const ART: Record<24 | 48, Record<WardMood, string>> = {
  24: { watch: watch24, alert: alert24, sleep: sleep24 },
  48: { watch: watch48, alert: alert48, sleep: sleep48 },
};
const FAVICON: Record<WardMood, string> = { watch: watch32, alert: alert32, sleep: sleep32 };

/** The logo, 24 or 48 px. The header's text already says what waits, so the picture stays silent. */
export function Ward({ size = 24, mood = "watch", className }: { size?: 24 | 48; mood?: WardMood; className?: string }) {
  return (
    <img
      src={ART[size][mood]}
      alt=""
      aria-hidden
      width={size}
      height={size}
      draggable={false}
      className={cn("shrink-0 select-none [image-rendering:pixelated]", className)}
    />
  );
}

/** Sets the tab's icon to the ward in this mood, so the tab glows while a session waits. */
export function setWardFavicon(mood: WardMood = "watch") {
  let link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.append(link);
  }
  link.type = "image/png";
  if (link.getAttribute("href") !== FAVICON[mood]) link.href = FAVICON[mood];
}
