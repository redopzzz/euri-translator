// Runs the feelings tests away from the page: browsers slow down the timers of pages in the background.

import { Recording, Service } from "../live.js";
import { details, measure, summary } from "./measure.js";

const EVERY_MS = 4500; // the free limit is 15 requests a minute for each model
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function wav(pcm) {
  const recording = new Recording();
  recording.add(pcm, 0);
  return recording.clip(0, 0);
}

const jobs = {
  /** Asks for the feeling of each clip. With `both`, also asks the check of the app, to compare wording and delay. */
  async labels(service, clips) {
    for (const { pcm, both, way = true, ...clip } of clips) {
      const request = { from: clip.lang, target: clip.lang === "ja" ? "en" : "ja", audio: wav(pcm), heard: clip.said, live: "", context: "" };
      const ask = async (more) => {
        const started = Date.now();
        const answer = await service.check({ ...request, ...more }).catch((error) => ({ failed: error.message }));
        return { ...answer, ...(answer.unheard && { failed: "no answer about the feeling" }), ms: Date.now() - started };
      };
      const answer = await ask({ feelings: way });
      await sleep((way === "alone" ? 2 : 1) * EVERY_MS - answer.ms);
      const without = both ? await ask() : undefined;
      if (both) await sleep(EVERY_MS - without.ms);
      postMessage({ result: { ...clip, answer, without } });
    }
  },
  /** Plays the work sentences like a talk. The check of the app and the one with feelings get the same recording. */
  async facts(service, clips) {
    const results = [];
    const trial = { check: (request) => service.check({ ...request, feelings: true }) };
    for (const clip of clips) {
      try {
        results.push({ ...(await measure(service, trial, clip)), group: "Work words" });
      } catch (error) {
        postMessage({ failed: `${clip.name}: ${error.message}` });
      }
      postMessage({ result: {} });
    }
    if (results.length) postMessage({ report: [summary(results), ...results.map(details)].join("\n\n") });
  },
};

onmessage = async ({ data: { job, url, code, clips } }) => {
  await jobs[job](new Service(url, code), clips);
  postMessage({ finished: true });
};
