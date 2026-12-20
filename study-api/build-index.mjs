import { writeFile } from "node:fs/promises";
import { connect } from "./cloudflare.mjs";
import { examples } from "./references.mjs";
import { dimensions, embeddings, inputText, loadIndex } from "./classifier.js";

const ai = connect();
const bytes = Buffer.alloc(examples.length * (dimensions + 1));
const batch = 24;
let next = 0;
async function build() {
  while (next < examples.length) {
    const start = next;
    next += batch;
    const input = examples.slice(start, start + batch).map(inputText);
    const vectors = await embeddings(ai, input);
    for (const [index, vector] of vectors.entries()) {
      const offset = (start + index) * (dimensions + 1);
      bytes[offset] = +examples[start + index].educational;
      const peak = Math.max(...vector.map(Math.abs));
      vector.forEach((value, i) => bytes.writeInt8(Math.round(value * 127 / peak), offset + 1 + i));
    }
  }
}
await Promise.all(Array.from({ length: 3 }, build));
console.log("Embedded", loadIndex(bytes).length, "reference examples.");
await writeFile("study-api/references.bin", bytes);
