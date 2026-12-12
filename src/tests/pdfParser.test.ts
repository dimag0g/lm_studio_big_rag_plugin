import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import { type LMStudioClient } from "@lmstudio/sdk";
import { parsePDF } from "../parsers/pdfParser";
import tesseract = require("tesseract.js");

const FIXTURE_DIR = path.resolve(__dirname, "../../test-fixtures");

function createMockWorker(text: string) {
  let recognizedImage: unknown;
  let terminateCount = 0;
  const worker = {
    recognize: async (image: unknown) => {
      recognizedImage = image;
      return { data: { text }, jobId: "test" };
    },
    terminate: async () => {
      terminateCount++;
      return { data: {}, jobId: "test" };
    },
  } as unknown as Awaited<ReturnType<typeof tesseract.createWorker>>;

  return {
    worker,
    getRecognizedImage: () => recognizedImage,
    getTerminateCount: () => terminateCount,
  };
}

test("parsePDF extracts text from text.pdf without starting OCR", async (t) => {
  const createWorker = t.mock.method(tesseract, "createWorker", async () => {
    throw new Error("OCR should not run for a text PDF");
  });

  const result = await parsePDF(
    path.join(FIXTURE_DIR, "text.pdf"),
    {} as LMStudioClient,
    true,
  );

  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.stage, "pdf-parse");
  assert.ok(result.text.includes("Times New Roman - 14pt, no background"));
  assert.equal(createWorker.mock.callCount(), 0);
});

test("parsePDF extracts scanned text from scan.pdf using OCR", async (t) => {
  const languages = ["eng", "deu"];
  const { worker, getRecognizedImage, getTerminateCount } = createMockWorker(
    "Recognized text from the scanned PDF document with valid OCR output.",
  );
  const createWorker = t.mock.method(tesseract, "createWorker", async () => worker);

  const result = await parsePDF(
    path.join(FIXTURE_DIR, "scan.pdf"),
    {} as LMStudioClient,
    true,
    languages,
    1,
  );

  assert.deepEqual(createWorker.mock.calls[0].arguments, [languages]);
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.stage, "ocr");
  assert.ok(result.text.includes("Recognized text from the scanned PDF document with valid OCR output."));
  assert.ok(Buffer.isBuffer(getRecognizedImage()), "OCR should receive the extracted PDF image");
  assert.equal(getTerminateCount(), 1);
});

test("parsePdf extracts text from images using OCR", async (t) => {
  const result = await parsePDF(
    path.join(FIXTURE_DIR, "scan.pdf"),
    {} as LMStudioClient,
    true,
  );
  assert.equal(result.success, true, result.success ? undefined : result.reason);
  if (!result.success) return;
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
  const paddedResult = ` ${result.text} `;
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
