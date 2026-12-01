import assert from "node:assert/strict";
import { test } from "node:test";
import {
  classifyLink,
  constrainSize,
  destinationKey,
  limitZoom,
  normalizedCenter,
  readHistory,
  scrollForCenter,
  updateHistory,
  zoomScroll,
} from "../src/modules/preview/model.ts";

test("zoom keeps the same image point beneath the cursor", () => {
  for (const [before, after] of [
    [1, 2],
    [2, 0.4],
    [0.5, 4],
  ]) {
    const left = 130;
    const cursor = 42;
    const next = zoomScroll(left, cursor, before, after);
    assert.ok(
      Math.abs((left + cursor) / before - (next + cursor) / after) < 1e-9,
    );
  }
  assert.equal(limitZoom(0.01), 0.1);
  assert.equal(limitZoom(9), 4);
});

test("a narrow split pane takes precedence over minimum popup size", () => {
  assert.equal(constrainSize(800, 152, 240), 152);
  assert.equal(constrainSize(70, 400, 180), 180);
  assert.equal(constrainSize(350, 400, 180), 350);
  assert.equal(constrainSize(500, 400, 180), 400);
});

test("the saved image center is invariant to viewport and render scale", () => {
  const center = normalizedCenter(250, 500, 1000);
  assert.equal(center, 0.5);
  assert.equal(scrollForCenter(center, 800, 2000), 600);
  assert.equal(normalizedCenter(0, 800, 200), 0.5);
});

test("English and Chinese labels classify conservatively", () => {
  for (const label of ["Figure 1", "Fig. 2(a)", "Figures 2–4", "图 １"]) {
    assert.equal(classifyLink(label), "figure", label);
  }
  for (const label of ["Table 1", "Tab. 2", "表 1"]) {
    assert.equal(classifyLink(label), "table", label);
  }
  for (const label of ["Equation 1", "Eq. (2)", "公式（３）"]) {
    assert.equal(classifyLink(label), "equation", label);
  }
  for (const label of [
    "According to Figure 1",
    "Section 2",
    "[3]",
    "Figure",
    "",
  ]) {
    assert.equal(classifyLink(label), "unknown", label);
  }
});

test("destination keys separate PDFs, pages and coordinates", () => {
  const point = { pageIndex: 17, rects: [[20, 30, 20, 30]] };
  const key = destinationKey("attachment-1", point);
  assert.equal(
    key,
    destinationKey("attachment-1", {
      pageIndex: 17,
      rects: [[20, 30, 20, 30]],
    }),
  );
  assert.notEqual(key, destinationKey("attachment-2", point));
  assert.notEqual(
    key,
    destinationKey("attachment-1", { ...point, pageIndex: 18 }),
  );
  assert.notEqual(
    key,
    destinationKey("attachment-1", { ...point, rects: [[20, 31, 20, 31]] }),
  );
  assert.equal(destinationKey("", point), undefined);
  assert.equal(
    destinationKey("attachment-1", { ...point, rects: [[0, NaN, 0, 0]] }),
    undefined,
  );
});

const state = { centerX: 0.4, centerY: 0.8, zoom: 2, width: 750, height: 400 };

test("history round-trips, deletes one key and tolerates invalid data", () => {
  const history = updateHistory("", "figure", state);
  assert.deepEqual(readHistory(history).get("figure"), state);
  assert.equal(readHistory(updateHistory(history, "figure")).size, 0);
  for (const invalid of [
    "{",
    "null",
    '{"version":42,"entries":[]}',
    '{"version":1,"entries":[["bad",{"zoom":20}],["absent"]]}',
  ]) {
    assert.equal(readHistory(invalid).size, 0);
  }
});

test("history evicts the oldest update and retains recently changed entries", () => {
  let history = "";
  for (const key of ["1", "2", "1", "3"])
    history = updateHistory(history, key, state, 2);
  assert.deepEqual([...readHistory(history).keys()], ["1", "3"]);
  for (let i = 0; i < 301; i++)
    history = updateHistory(history, String(i), state);
  const entries = readHistory(history);
  assert.equal(entries.size, 300);
  assert.equal(entries.has("0"), false);
  assert.equal(entries.has("300"), true);
});
