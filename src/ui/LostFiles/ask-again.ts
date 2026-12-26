/** Seconds until a lost file is asked for again; after the last, every 30. */
const WAITS = [1, 2, 5, 10, 20, 30]
/** A page that is still waiting for its scripts after so many seconds says so. */
const LATE = 20
/** So many seconds after the page's own words have ended, a part that never came is missed: the framework has shown what it can by then. */
const ENDED = 3

export interface AskAgain {
  /** The class of the notice. */
  look: string
  words: string
  /** The button that loads the page again. */
  action: string
}

/**
 * The script of LostFiles, as it stands in the page.
 *
 * It waits, as every script does, for the stylesheets before it, and what was lost until then has said so to nobody: the
 * browser's list of what it has loaded tells (`came`), at once in most browsers, and in the others when the page has loaded.
 * A browser that keeps the list to itself, as Firefox can against fingerprinting, gives an empty one (`untold`): there only
 * what says so itself is lost.
 *
 * A script that the framework itself asked for (the next page, the sign-in drawer) has an `onerror`: the framework asks once
 * more, and then says that it failed, which the pages answer for. Those of the page itself it waits for in silence and for
 * good, so these are taken out of its hands, and their failure is not passed on.
 *
 * The page itself can be broken off on the way too. Its parts arrive one after another, and until one is there the framework
 * marks its place with a comment, "$?" (`unfinished`): one that is left when the page has ended is not coming any more. Broken
 * off early, the page keeps the grey bars of those parts and nothing on it answers; only loading it again helps.
 */
export const askAgain = ({ look, words, action }: AskAgain): string => `(() => {
  const waits = ${JSON.stringify(WAITS)}, lost = new Map();
  let bar, late = false, next = 0;
  const isScript = (part) => part.tagName === "SCRIPT";
  const fileOf = (part) => part.getAttribute(isScript(part) ? "src" : "href") || "";
  const isOurs = (part) => part.matches("script[src], link[rel=stylesheet]") && fileOf(part).startsWith("/_next/static/") && !part.noModule;
  const loads = (part) => performance.getEntriesByName(part.src || part.href);
  const came = (part) => loads(part).some((load) => load.responseStatus ? load.responseStatus < 400 : load.decodedBodySize > 0);
  const tell = () => {
    if (!late && !(lost.size && !navigator.onLine) && ![...lost.values()].some(({ times }) => times > 1)) {
      if (bar) bar.remove();
      bar = null;
    } else if (!bar) {
      const words = document.createElement("p"), button = document.createElement("button");
      bar = document.createElement("div");
      bar.className = ${JSON.stringify(look)};
      bar.setAttribute("role", "alert");
      bar.setAttribute("data-nosnippet", "");
      words.textContent = ${JSON.stringify(words)};
      button.type = "button";
      button.textContent = ${JSON.stringify(action)};
      button.onclick = () => location.reload();
      bar.append(words, button);
      document.body.append(bar);
    }
  };
  const ask = (file) => {
    const entry = lost.get(file);
    if (!entry || !entry.timer) return;
    clearTimeout(entry.timer);
    entry.timer = 0;
    const { part } = entry, next = document.createElement(part.tagName);
    for (const { name, value } of part.attributes) next.setAttribute(name, value);
    next.addEventListener("load", () => { lost.delete(file); tell(); });
    if (part.isConnected) part.replaceWith(next);
    else document.head.append(next);
  };
  const lose = (part) => {
    const file = fileOf(part), times = (lost.has(file) ? lost.get(file).times : 0) + 1;
    lost.set(file, { part, times, timer: setTimeout(ask, (waits[times - 1] || 30) * 1000, file) });
    tell();
  };
  const unfinished = () => {
    const places = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT);
    while (places.nextNode()) if (places.currentNode.data === "$?") return true;
    return false;
  };
  const untold = () => document.readyState === "complete" && !performance.getEntriesByType("resource").length;
  const missing = () => untold() ? [] : [...document.querySelectorAll("script, link")].filter((part) => isOurs(part) && !part.onerror && !lost.has(fileOf(part)) && !came(part));
  addEventListener("error", (event) => {
    const part = event.target;
    if (!(part instanceof Element) || !isOurs(part) || (isScript(part) && part.onerror)) return;
    if (isScript(part)) event.stopPropagation();
    lose(part);
  }, true);
  for (const part of missing()) if (loads(part).length) lose(part);
  addEventListener("load", () => missing().forEach(lose));
  addEventListener("online", () => [...lost.keys()].forEach(ask));
  const look = () => {
    late = lost.size > 0 || missing().length > 0 || unfinished();
    tell();
    clearTimeout(next);
    if (late) next = setTimeout(look, 2000);
  };
  setTimeout(look, ${LATE * 1000});
  addEventListener("DOMContentLoaded", () => setTimeout(() => { if (unfinished()) look(); }, ${ENDED * 1000}));
})();`.replace(/\n\s*/g, ' ')
