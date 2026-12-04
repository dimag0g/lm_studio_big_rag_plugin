import { test } from "node:test";
import * as assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type LMStudioClient } from "@lmstudio/sdk";
import tesseract = require("tesseract.js");
import { parsePDF } from "../parsers/pdfParser";

function createImagePdf(pageCount: number, withImages: boolean): Buffer {
  const image = Buffer.alloc(100 * 100 * 3, 127);
  const content = withImages
    ? Buffer.concat([
        Buffer.from("q 100 0 0 100 0 0 cm BI /W 100 /H 100 /CS /RGB /BPC 8 ID\n"),
        image,
        Buffer.from("\nEI Q"),
      ])
    : Buffer.from("q Q");
  const kids = Array.from({ length: pageCount }, (_, i) => `${3 + 2 * i} 0 R`).join(" ");
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`),
  ];
  for (let i = 0; i < pageCount; i++) {
    objects.push(Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents ${4 + 2 * i} 0 R >>`));
    objects.push(Buffer.concat([
      Buffer.from(`<< /Length ${content.length} >>\nstream\n`),
      content,
      Buffer.from("\nendstream"),
    ]));
  }

  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets = [0];
  let length = parts[0].length;
  for (const [index, object] of objects.entries()) {
    offsets.push(length);
    const part = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from("\nendobj\n")]);
    parts.push(part);
    length += part.length;
  }
  const xref = offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  parts.push(Buffer.from(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${xref}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`));
  return Buffer.concat(parts);
}

test("PDF OCR respects the page limit and recreates its worker with the configured languages", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "big-rag-pdf-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const pdfPath = path.join(directory, "images.pdf");
  fs.writeFileSync(pdfPath, createImagePdf(3, true));

  const originalCreateWorker = tesseract.createWorker;
  const createWorker = t.mock.method(tesseract, "createWorker", async () => {
    const worker = await originalCreateWorker("eng");
    t.mock.method(worker, "recognize", async () => {
      throw new Error("simulated worker failure");
    });
    return worker;
  });
  const client = {} as LMStudioClient;
  Object.defineProperty(client, "files", {
    value: { prepareFile: async () => { throw new Error("simulated LM Studio failure"); } },
  });

  const languages = ["eng", "deu"];
  const result = await parsePDF(pdfPath, client, true, languages, 2);

  assert.equal(result.success, false);
  assert.equal(createWorker.mock.callCount(), 3);
  assert.deepEqual(createWorker.mock.calls.map((call) => call.arguments), [[languages], [languages], [languages]]);
});

test("PDF OCR discards short-word-only lines before combining recognized text", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "big-rag-pdf-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const pdfPath = path.join(directory, "images.pdf");
  fs.writeFileSync(pdfPath, createImagePdf(1, true));

  let ocrText = "one two ...\n".repeat(12);
  const createWorker = tesseract.createWorker;
  t.mock.method(tesseract, "createWorker", async () => {
    const worker = await createWorker("eng");
    const result = await worker.recognize(path.resolve(__dirname, "../../test-fixtures/sample.jpg"));
    t.mock.method(worker, "recognize", async () => ({
      ...result,
      data: { ...result.data, text: ocrText },
    }));
    return worker;
  });
  const client = {} as LMStudioClient;
  Object.defineProperty(client, "files", {
    value: { prepareFile: async () => { throw new Error("simulated LM Studio failure"); } },
  });
  t.mock.method(console, "error", () => {});

  const empty = await parsePDF(pdfPath, client, true);
  assert.deepEqual(empty, { success: false, reason: "pdf.ocr-empty", details: "OCR produced insufficient text" });

  const retained = "This longer recognized line should remain available for indexing.";
  ocrText += `${retained}\nabc xyz`;
  const result = await parsePDF(pdfPath, client, true);
  assert.deepEqual(result, { success: true, text: retained, stage: "ocr" });
});

test("PDF OCR defaults to 50 pages and can process more when configured", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "big-rag-pdf-test-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const pdfPath = path.join(directory, "pages.pdf");
  fs.writeFileSync(pdfPath, createImagePdf(52, false));
  const client = {} as LMStudioClient;
  Object.defineProperty(client, "files", {
    value: { prepareFile: async () => { throw new Error("simulated LM Studio failure"); } },
  });
  const messages: string[] = [];
  t.mock.method(console, "log", (...args: unknown[]) => messages.push(args.join(" ")));
  t.mock.method(console, "error", () => {});

  await parsePDF(pdfPath, client, true);
  assert.equal(messages.filter((message) => message.includes("contains no extractable images")).length, 50);

  messages.length = 0;
  await parsePDF(pdfPath, client, true, ["eng"], 52);
  assert.equal(messages.filter((message) => message.includes("contains no extractable images")).length, 52);
});
