// Notices when the website has a newer version than the page that is open. Phones keep
// pages open for days, and a page can also come from the browser's own older copy.
// It compares the files themselves, so no version number has to be kept up to date.

const CHECK_MS = 30 * 60_000;

/** Calls `onNew` once, when a file this page is made of has changed on the website. */
export async function watchVersion(onNew) {
  const loaded = performance
    .getEntriesByType("resource")
    .map(({ name }) => name)
    .filter((name) => name.startsWith(location.origin) && /\.(js|css)$/.test(name));
  const files = [...new Set([location.href.split(/[?#]/)[0], ...loaded])];
  const read = (cache) =>
    Promise.all(
      files.map(async (file) => {
        const response = await fetch(file, { cache });
        if (!response.ok) throw new Error(`${response.status}`);
        return response.text();
      }),
    );

  let current;
  let timer;
  const check = async () => {
    if (document.hidden || !timer) return;
    try {
      current ??= await read("force-cache"); // the copies this page was opened with
      const newest = await read("no-cache"); // asks the website, and renews the browser's copies
      if (!timer || newest.every((text, i) => text === current[i])) return;
      clearInterval(timer);
      timer = null;
      onNew();
    } catch {
      // Offline or in the middle of an update: try again later.
    }
  };
  timer = setInterval(check, CHECK_MS);
  document.addEventListener("visibilitychange", check);
  await check();
}
