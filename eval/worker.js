// Runs the test away from the page: browsers slow down the timers of pages that
// are in the background, but not those of workers.

import { Service } from "../live.js";
import { measure } from "./measure.js";

onmessage = async ({ data: { url, code, clips } }) => {
  const service = new Service(url, code);
  // One at a time, like a real conversation: several at once make Google slower.
  for (const clip of clips) {
    try {
      postMessage({ result: { ...(await measure(service, clip)), group: clip.group } });
    } catch (error) {
      postMessage({ failed: `${clip.name}: ${error.message}` });
    }
  }
  postMessage({ finished: true });
};
