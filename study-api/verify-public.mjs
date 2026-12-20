// Optional developer smoke test. Only public video names are forwarded for this test.
import { studyEndpoint } from "../src/study-endpoint.js";

const groups = {
  lesson: ["nykOeWgQcHM", "WPSeyjX1-4s", "EKvHQc3QEow", "xuAiQOzIkWY", "9souyxVuFYY",
    "WUvTyaaNkzM", "aircAruvnKk", "rfscVS0vtbw", "8mAITcNt710"],
  entertainment: ["0e3GPea1Tyg", "dQw4w9WgXcQ", "9bZkp7q19f0", "kJQP7kiw5Fk", "XqZsoesa55w", "JGwWNGJdvx8"],
};
for (const [expected, ids] of Object.entries(groups)) {
  for (const id of ids) {
    try {
      const url = new URL("https://www.youtube.com/oembed");
      url.searchParams.set("url", "https://www.youtube.com/watch?v=" + id);
      url.searchParams.set("format", "json");
      const page = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!page.ok) throw Error("oEmbed HTTP " + page.status);
      const { title } = await page.json();
      const response = await fetch(studyEndpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, description: "" }), signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw Error("Worker HTTP " + response.status);
      const { decision } = await response.json();
      console.log(expected, decision, title);
    } catch (error) {
      console.error(id, error.message);
      process.exitCode = 1;
    }
  }
}
