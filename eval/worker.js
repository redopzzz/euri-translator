// Runs the test away from the page: browsers slow down the timers of pages that
// are in the background, but not those of workers.

import { Service } from "../live.js";
import { measure, measureTalk } from "./measure.js";

onmessage = async ({ data: { url, code, clips, talk, trial } }) => {
  const service = new Service(url, code);
  service.trial = trial;
  if (talk) {
    try {
      postMessage({ talk: await measureTalk(service, clips) });
    } catch (error) {
      postMessage({ failed: error.message });
    }
    return postMessage({ finished: true });
  }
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
