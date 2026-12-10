import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as path from "path";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import { isSupportedFile, scanDirectory } from "../ingestion/fileScanner";
import { parseDocument } from "../parsers/documentParser";
import { type LMStudioClient } from "@lmstudio/sdk";
import imageParser = require("../parsers/imageParser");
import pdfParser = require("../parsers/pdfParser");
import { resolveOcrLanguages, resolveOcrMaxPages } from "../config";

const FIXTURE_DIR = path.resolve(__dirname, "../../test-fixtures");

test("resolveOcrLanguages parses language lists and defaults to English", () => {
  assert.deepEqual(resolveOcrLanguages(), ["eng"]);
  assert.deepEqual(resolveOcrLanguages("  "), ["eng"]);
  assert.deepEqual(resolveOcrLanguages("eng, deu\nchi_sim;eng"), ["eng", "deu", "chi_sim"]);
  assert.throws(() => resolveOcrLanguages("../eng"), /OCR languages must be/);
  assert.throws(() => resolveOcrLanguages(",;"), /OCR languages must be/);
});

test("resolveOcrMaxPages defaults to 50 and rejects invalid limits", () => {
  assert.equal(resolveOcrMaxPages(), 50);
  assert.equal(resolveOcrMaxPages(100), 100);
  for (const invalid of [0, -1, 1.5, NaN, Infinity]) {
    assert.throws(() => resolveOcrMaxPages(invalid), /positive integer/);
  }
});

test("parseDocument forwards configured OCR languages to image and PDF parsers", async (t) => {
  const languages = ["eng", "deu"];
  const client = {} as LMStudioClient;
  const image = t.mock.method(imageParser, "parseImage", async () => "image text");
  const pdf = t.mock.method(pdfParser, "parsePDF", async () => ({
    success: true,
    text: "pdf text",
    stage: "ocr",
  }));

  assert.equal((await parseDocument("sample.jpg", true, client, undefined, languages)).success, true);
  assert.equal((await parseDocument("sample.pdf", true, client, undefined, languages, 100)).success, true);
  assert.deepEqual(image.mock.calls[0].arguments, ["sample.jpg", languages]);
  assert.deepEqual(pdf.mock.calls[0].arguments, ["sample.pdf", client, true, languages, 100]);
});

test("parseDocument extracts clean text from HTML files", async () => {
  const htmlPath = path.join(FIXTURE_DIR, "sample.html");
  const result = await parseDocument(htmlPath);

  assert.equal(result.success, true, `Expected success but got ${result.success ? "success" : result.reason}`);
  if (!result.success) {
    return;
  }

  assert.ok(result.document.text.includes("Hello There"));
  assert.ok(!result.document.text.includes("console.log"));
  assert.equal(result.document.metadata.OCR, false);
});

test("parseDocument flattens Markdown formatting", async () => {
  const mdPath = path.join(FIXTURE_DIR, "sample.md");
  const result = await parseDocument(mdPath);

  assert.equal(result.success, true, `Expected success but got ${result.success ? "success" : result.reason}`);
  if (!result.success) {
    return;
  }

  const text = result.document.text;
  assert.ok(text.includes("Sample Markdown Title"));
  assert.ok(!text.includes("const block"));
  assert.ok(!text.includes("https://example.com"), "Markdown links should drop raw URLs");
});

test("parseDocument preserves paragraph spacing for plain text", async () => {
  const txtPath = path.join(FIXTURE_DIR, "sample.txt");
  const result = await parseDocument(txtPath);

  assert.equal(result.success, true, `Expected success but got ${result.success ? "success" : result.reason}`);
  if (!result.success) {
    return;
  }

  const text = result.document.text;
  assert.ok(text.includes("\n\n"), "Plain text should preserve blank lines between paragraphs");
  assert.ok(text.startsWith("This is a plain text document."));
});

test("parseDocument reads user additional plain-text extensions", async () => {
  const javaPath = path.join(FIXTURE_DIR, "sample.java");
  const additional = new Set([".java"]);
  const result = await parseDocument(javaPath, false, undefined, additional);

  assert.equal(result.success, true, `Expected success but got ${result.success ? "success" : result.reason}`);
  if (!result.success) {
    return;
  }

  assert.ok(result.document.text.includes("Hello from Java fixture"));
  assert.ok(result.document.text.includes("public class SampleJava"));
});

test("email parsing keeps only selected headers and decoded body", async () => {
  const emailPath = path.join(FIXTURE_DIR, "sample.eml");

  assert.equal(isSupportedFile(emailPath), true);
  const scannedFiles = await scanDirectory([FIXTURE_DIR]);
  assert.ok(scannedFiles.some((file) => file.path === emailPath));
  const result = await parseDocument(emailPath, false, undefined, new Set([".eml"]));
  assert.equal(result.success, true);
  if (!result.success) return;
  assert.equal(result.document.text, [
    'From: "José" <jose@example.com>',
    'To: "Alice" <alice@example.com>, "Bob" <bob@example.com>',
    "Subject: Café",
    "Date: Tue, 1 Dec 2026 10:00:00 +0100",
    "Message-ID: <message@example.com>",
    "",
    "Hello café!",
  ].join("\n"));
});


