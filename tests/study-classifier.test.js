import test from "node:test";
import assert from "node:assert/strict";
import { studyText } from "../src/core/study-text.js";
import { classify, dimensions, embeddingModel, decisionModel, loadIndex, vote } from "../study-api/classifier.js";

const text = studyText({ title: "Truss analysis", description: "Calculate member forces" });
const vector = (x, y) => [x, y, ...Array(dimensions - 2).fill(0)];
const rows = loadIndex(Uint8Array.from([1, 0].flatMap(label =>
  Array(10).fill([label, ...vector(label, 1 - label)]).flat())));

function fake(vectors, answers) {
  const calls = [];
  return {
    calls,
    async run(model, body) {
      calls.push({ model, body });
      if (model === embeddingModel) return { data: vectors.map(embedding => ({ embedding })) };
      assert.equal(model, decisionModel);
      return { answers: { lesson: { noul: answers?.lesson }, entertainment: { noul: answers?.entertainment } } };
    },
  };
}

test("only a cleaned title and optional description leave the extension", () => {
  assert.deepEqual(studyText({ title: "  Maths  @me ", channelId: "secret", chapters: 3, videoId: "id" }),
    { title: "Maths", description: "" });
  assert.equal(studyText({ title: "गणित", description: "hi https://example.org abc@test.edu @name ok" }).description, "hi ok");
  assert.equal(studyText({ title: "   " }), null);
  assert.equal(studyText({ title: "Lecture", description: "a".repeat(2000) }).description.length, 800);
});

test("strong title-only votes use one API and no creator, description or ID", async () => {
  for (const [x, result] of [[1, "allow"], [0, "block"]]) {
    const ai = fake([vector(x, 1 - x)]);
    assert.equal(await classify(ai, studyText({ title: "Linear algebra lecture" }), rows), result);
    assert.equal(ai.calls.length, 1);
    assert.equal(ai.calls[0].body.input.length, 1);
  }
});

test("weak, conflicting and mixed matches require review", async () => {
  assert.equal(vote(vector(0, 0), rows), "review");
  assert.equal(vote(vector(1, 0), [...rows.slice(0, 5), ...rows.slice(0, 5).map(row => ({ ...row, educational: false }))]), "review");
  for (const vectors of [[vector(1, 0), vector(0, 1)], [vector(1, 1), vector(1, 1)], [null]]) {
    const ai = fake(vectors, { lesson: 0.04, entertainment: 0.91 });
    assert.equal(await classify(ai, text, rows), "block");
    assert.deepEqual(ai.calls.map(c => c.model), [embeddingModel, decisionModel]);
    assert.deepEqual(ai.calls[1].body.state, text);
  }
});

test("disclaimers go directly to Clef and only strong unopposed lesson scores pass", async () => {
  for (const [lesson, entertainment, outcome] of [[0.91, 0.17, "allow"], [0.87, 0, "uncertain"], [1, 1, "uncertain"]]) {
    const ai = fake([], { lesson, entertainment });
    assert.equal(await classify(ai, { ...text, title: "Gameplay for educational purposes" }, rows), outcome);
    assert.deepEqual(ai.calls.map(c => c.model), [decisionModel]);
  }
  await assert.rejects(classify(fake([], { lesson: "1" }), text, rows), /Invalid decision/);
});
