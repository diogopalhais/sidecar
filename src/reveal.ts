// Shows a session's card from anywhere in the window: the waiting creatures in the header, the Services list.

/** Asks the page to show a session's card: its project opens, then the card scrolls into view. */
export const REVEAL = "ward:reveal";

export function reveal(key: string) {
  dispatchEvent(new CustomEvent(REVEAL, { detail: key }));
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const card = document.getElementById(`s-${key}`);
      if (!card) return;
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      card.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      card.classList.remove("flash");
      void card.offsetWidth; // restart the animation
      card.classList.add("flash");
      (card.querySelector<HTMLElement>("ol button") ?? card.querySelector<HTMLElement>("button"))?.focus({ preventScroll: true });
    }),
  );
}

/** Asks a project to open its Repo tab, where the helper that puts it on GitHub is. */
export const REPO_TAB = "ward:repo-tab";

export function showRepoTab(projectKey: string) {
  dispatchEvent(new CustomEvent(REPO_TAB, { detail: projectKey }));
}
