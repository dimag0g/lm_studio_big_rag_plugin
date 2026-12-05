import * as fs from "fs";
import { Transform } from "stream";
import { pipeline } from "stream/promises";
import { Joiner, Splitter, type SplitterChunk } from "@zone-eu/mailsplit";
import { MailParser, type AttachmentStream, type Headers, type HeaderValue, type MessageText } from "mailparser";
import { extractHTMLText } from "./htmlParser";

function addressText(value: HeaderValue | undefined): string {
  if (Array.isArray(value)) {
    return value.map(addressText).filter(Boolean).join(", ");
  }
  if (value && typeof value === "object" && "text" in value && typeof value.text === "string") {
    return value.text;
  }
  return "";
}

function stringHeader(value: HeaderValue | undefined): string {
  if (Array.isArray(value)) {
    return value.map(stringHeader).filter(Boolean).join(", ");
  }
  return typeof value === "string" ? value : "";
}

export async function parseEmail(filePath: string): Promise<string> {
  const parser = new MailParser({
    skipTextToHtml: true,
    skipImageLinks: true,
    keepDeliveryStatus: true,
    ignoreEmbedded: true,
  });
  const markAttachments = new Transform({
    objectMode: true,
    transform(chunk: SplitterChunk, _encoding, callback) {
      // MailParser otherwise treats named inline text parts as message body.
      if (chunk.type === "node" && !chunk.root && (chunk.filename || (chunk.multipart && chunk.disposition === "attachment"))) {
        if (!chunk.headers) {
          callback(new Error("Email attachment has no parsed headers"));
          return;
        }
        chunk.headers.update("Content-Disposition", "attachment");
        if (chunk.multipart) {
          chunk.headers.update("Content-Type", "application/octet-stream");
        }
      }
      callback(null, chunk);
    },
  });
  let headers: Headers = new Map();
  let date = "";
  let body = "";

  parser.on("headers", (parsedHeaders: Headers) => {
    headers = parsedHeaders;
  });
  parser.on("headerLines", (lines) => {
    const dateLine = lines.find((line) => line.key === "date");
    date = dateLine ? dateLine.line.replace(/^[^:]*:\s*/, "").replace(/\r?\n[ \t]+/g, " ").trim() : "";
  });
  parser.on("data", (part: AttachmentStream | MessageText) => {
    if (part.type === "text") {
      if (part.textConversionError) {
        parser.destroy(part.textConversionError);
        return;
      }
      body = part.text ?? (part.html ? extractHTMLText(part.html, true) : "");
      return;
    }
    const release = part.release;
    if (!release) {
      parser.destroy(new Error("Email attachment cannot be released"));
      return;
    }
    part.content.once("error", (error: Error) => parser.destroy(error));
    part.content.once("end", release);
    part.content.resume();
  });

  await pipeline(
    fs.createReadStream(filePath),
    new Splitter({ ignoreEmbedded: true }),
    markAttachments,
    new Joiner(),
    parser,
  );
  const fields: [string, string][] = [
    ["From", addressText(headers.get("from"))],
    ["To", addressText(headers.get("to"))],
    ["Subject", stringHeader(headers.get("subject"))],
    ["Date", date],
    ["Message-ID", stringHeader(headers.get("message-id"))],
  ];
  const selectedHeaders = fields.filter(([, value]) => value).map(([name, value]) => `${name}: ${value}`);
  return [selectedHeaders.join("\n"), body.trim()].filter(Boolean).join("\n\n");
}
