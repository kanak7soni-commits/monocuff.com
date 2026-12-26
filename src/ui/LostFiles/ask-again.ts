/** Seconds until a lost file is asked for again; after the last, every 30. */
const WAITS = [1, 2, 5, 10, 20, 30]
/** A page that is still waiting for its scripts after so many seconds says so. */
const LATE = 20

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
 *
 * A script that the framework itself asked for (the next page, the sign-in drawer) has an `onerror`: the framework asks once
 * more, and then says that it failed, which the pages answer for. Those of the page itself it waits for in silence and for
 * good, so these are taken out of its hands, and their failure is not passed on.
 */
export const askAgain = ({ look, words, action }: AskAgain): string => `(() => {
  const waits = ${JSON.stringify(WAITS)}, lost = new Map();
  let bar, late = false;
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
  const missing = () => [...document.querySelectorAll("script, link")].filter((part) => isOurs(part) && !part.onerror && !lost.has(fileOf(part)) && !came(part));
  addEventListener("error", (event) => {
    const part = event.target;
    if (!(part instanceof Element) || !isOurs(part) || (isScript(part) && part.onerror)) return;
    if (isScript(part)) event.stopPropagation();
    lose(part);
  }, true);
  for (const part of missing()) if (loads(part).length) lose(part);
  addEventListener("load", () => missing().forEach(lose));
  addEventListener("online", () => [...lost.keys()].forEach(ask));
  setTimeout(function look() {
    late = lost.size > 0 || missing().length > 0;
    tell();
    if (late) setTimeout(look, 2000);
  }, ${LATE * 1000});
})();`.replace(/\n\s*/g, ' ')
