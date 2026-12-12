import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import { parseImage } from "../parsers/imageParser";
import { filterOcrLines } from "../utils/ocrText";
import tesseract = require("tesseract.js");

const FIXTURE_DIR = path.resolve(__dirname, "../../test-fixtures");

function createMockWorker(text: string) {
  let terminateCount = 0;
  const worker = {
    recognize: async () => ({ data: { text }, jobId: "test" }),
    terminate: async () => {
      terminateCount++;
      return { data: {}, jobId: "test" };
    },
  } as unknown as Awaited<ReturnType<typeof tesseract.createWorker>>;

  return { worker, getTerminateCount: () => terminateCount };
}

test("filterOcrLines applies the long-word thresholds at each boundary", () => {
  const cases: Array<[string, boolean]> = [
    ["", false],
    ["... !!!", false],
    ["a", true],
    ["1234", true],
    ["one two", false],
    ["long a", true],
    ["long a b c d", true],
    ["long a b c d e", false],
    ["long word a b c d", true],
    ["long word a b c d e f g", true],
    ["long word a b c d e f g h", false],
    ["long word text a b c d e f g", true],
  ];

  for (const [line, retained] of cases) {
    assert.equal(filterOcrLines(line), retained ? line : "", line);
  }
});

test("filterOcrLines counts punctuation-separated and Unicode words", () => {
  assert.equal(
    filterOcrLines("(abc)!\r\nuno-do\r\ncaf\u00e9! 12\r\n\u043a\u043e\u0448\u043a\u0430 \u0438\r\n1234 a\r\nlong, ok"),
    "(abc)! caf\u00e9! 12 \u043a\u043e\u0448\u043a\u0430 \u0438 long, ok",
  );
});

test("parseImage passes configured languages to Tesseract", async (t) => {
  const { worker } = createMockWorker("recognized text");
  const createWorker = t.mock.method(
    tesseract,
    "createWorker",
    async () => worker,
  );

  const imagePath = path.join(FIXTURE_DIR, "sample.jpg");
  assert.equal(await parseImage(imagePath, ["eng", "deu"]), "recognized text");

  assert.deepEqual(createWorker.mock.calls[0].arguments, [["eng", "deu"]]);
});

test("parseImage returns empty text for an image without text", async (t) => {
  const errorLog = t.mock.method(console, "error");
  const { worker, getTerminateCount } = createMockWorker("");
  t.mock.method(tesseract, "createWorker", async () => worker);

  const result = await parseImage(path.join(FIXTURE_DIR, "no-text.jpg"));

  assert.equal(errorLog.mock.callCount(), 0, "OCR must complete without errors");
  assert.equal(result, "");
  assert.equal(getTerminateCount(), 1);
});

test("parseImage filters OCR lines according to the long-word thresholds", async (t) => {
  const { worker } = createMockWorker(
    "one two ...\r\n(abc)!\r\nlong, ok\r\nhi there\r\nuno-do\r\ncaf\u00e9!\r\n1234",
  );
  t.mock.method(tesseract, "createWorker", async () => worker);

  assert.equal(await parseImage("unused.jpg"), "(abc)! long, ok hi there caf\u00e9! 1234");
});

test("parseImage passes the image path to Tesseract", async (t) => {
  let recognizedImage: unknown;
  const { worker } = createMockWorker("recognized image text");
  t.mock.method(worker, "recognize", async (image: unknown) => {
    recognizedImage = image;
    return { data: { text: "recognized image text" }, jobId: "test" };
  });
  t.mock.method(tesseract, "createWorker", async () => worker);

  const imagePath = path.join(FIXTURE_DIR, "sample.jpg");
  assert.equal(await parseImage(imagePath), "recognized image text");
  assert.equal(recognizedImage, imagePath);
});

test("parseImage extracts text from images using OCR", async (t) => {
  const imagePath = path.join(FIXTURE_DIR, "sample.jpg");
  const result = await parseImage(imagePath);
  const expected = `Times New Roman - 14pt, no background
Comic Sans MS - 12pt, no background
Courier New - 10pt, no background
Times New Roman - 14pt, light background
Comic Sans MS - 12pt, light background
Courier New - 10pt, light background
Times New Roman - 14pt, heavy background
Comic Sans MS - 12pt, heavy background
Courier New - 10pt, heavy background
Times New Roman - 14pt, white on black
Comic Sans MS - 12pt, white on black
Courier New - 10pt, white on black`;

  const expectedLines = expected.split("\n");
  const paddedResult = ` ${result} `;
  const missingLines = expectedLines.filter((line) => !paddedResult.includes(` ${line} `));
  const recognizedCount = expectedLines.length - missingLines.length;

  if (missingLines.length > 0) {
    t.diagnostic(`Missed OCR lines:\n${missingLines.join("\n")}`);
  }

  assert.ok(
    recognizedCount >= 10,
    `Expected at least 10 of ${expectedLines.length} lines, recognized ${recognizedCount}. Missing:\n${missingLines.join("\n")}`,
  );
});
