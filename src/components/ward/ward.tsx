// Ward's logo: a pixel-art ward, a stone guardian whose eye holds the Claude
// Code asterisk. It shows the app's state: the eye glows while sessions work,
// burns brighter and lights the stone while a session waits on you, and dims to
// an ember when all is quiet. At 32 px it is the art scaled down smoothly; at
// 48 px it is the art in six colours with an ordered dither. design/build-logo.py
// makes every file from design/ward.png, at twice its display size.
import { cn } from "@/lib/utils";
import watch32 from "./img/ward-32-watch.png";
import alert32 from "./img/ward-32-alert.png";
import sleep32 from "./img/ward-32-sleep.png";
import watch48 from "./img/ward-48-watch.png";
import alert48 from "./img/ward-48-alert.png";
import sleep48 from "./img/ward-48-sleep.png";
import watchIcon from "./img/ward-favicon-watch.png";
import alertIcon from "./img/ward-favicon-alert.png";
import sleepIcon from "./img/ward-favicon-sleep.png";

export type WardMood = "watch" | "alert" | "sleep";

const ART: Record<32 | 48, Record<WardMood, string>> = {
  32: { watch: watch32, alert: alert32, sleep: sleep32 },
  48: { watch: watch48, alert: alert48, sleep: sleep48 },
};
const FAVICON: Record<WardMood, string> = { watch: watchIcon, alert: alertIcon, sleep: sleepIcon };

/** The logo, 32 or 48 px tall (three quarters as wide). The header's text already says what waits, so the picture stays silent. */
export function Ward({ size = 32, mood = "watch", className }: { size?: 32 | 48; mood?: WardMood; className?: string }) {
  return (
    <img
      src={ART[size][mood]}
      alt=""
      aria-hidden
      width={(size * 3) / 4}
      height={size}
      draggable={false}
      className={cn("shrink-0 select-none", className)}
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
