import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import { parseImage } from "../parsers/imageParser";
import tesseract = require("tesseract.js");

const FIXTURE_DIR = path.resolve(__dirname, "../../test-fixtures");

test("parseImage passes configured languages to Tesseract", async (t) => {
  const createWorker = tesseract.createWorker;
  const worker = t.mock.method(
    tesseract,
    "createWorker",
    (_languages: Parameters<typeof createWorker>[0]) => createWorker("eng"),
  );

  await parseImage(path.join(FIXTURE_DIR, "sample.jpg"), ["eng", "deu"]);

  assert.deepEqual(worker.mock.calls[0].arguments, [["eng", "deu"]]);
});

test("parseImage returns empty text for an image without text", async (t) => {
  const errorLog = t.mock.method(console, "error");
  const result = await parseImage(path.join(FIXTURE_DIR, "no-text.jpg"));

  assert.equal(errorLog.mock.callCount(), 0, "OCR must complete without errors");
  assert.equal(result, "");
});

test("parseImage drops lines containing only short words", async (t) => {
  const createWorker = tesseract.createWorker;
  t.mock.method(tesseract, "createWorker", async () => {
    const worker = await createWorker("eng");
    const result = await worker.recognize(path.join(FIXTURE_DIR, "sample.jpg"));
    t.mock.method(worker, "recognize", async () => ({
      ...result,
      data: {
        ...result.data,
        text: "one two ...\r\n(abc)!\r\nlong, ok\r\nhi there\r\nuno-do\r\ncaf\u00e9!\r\n1234",
      },
    }));
    return worker;
  });

  assert.equal(await parseImage("unused.jpg"), "long, ok hi there caf\u00e9! 1234");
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
