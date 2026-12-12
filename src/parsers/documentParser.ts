import * as path from "path";
import { parseHTML } from "./htmlParser";
import { parsePDF, type PdfFailureReason } from "./pdfParser";
import { parseEPUB } from "./epubParser";
import { parseImage } from "./imageParser";
import { parseText } from "./textParser";
import { parseEmail } from "./emailParser";
import { type LMStudioClient } from "@lmstudio/sdk";
import {
  IMAGE_EXTENSION_SET,
  isHtmlExtension,
  isMarkdownExtension,
  isPlainTextExtension,
  isTextualExtension,
} from "../utils/supportedExtensions";
import { isAdditionalPlainTextExtension } from "../utils/additionalExtensions";

export interface ParsedDocument {
  text: string;
  metadata: {
    filePath: string;
    fileName: string;
    extension: string;
    parsedAt: Date;
    OCR: boolean;
  };
}

export type ParseFailureReason =
  | "unsupported-extension"
  | "pdf.missing-client"
  | PdfFailureReason
  | "epub.empty"
  | "html.empty"
  | "html.error"
  | "text.empty"
  | "text.error"
  | "email.empty"
  | "email.error"
  | "image.ocr-disabled"
  | "image.empty"
  | "image.error"
  | "parser.unexpected-error";

export type DocumentParseResult =
  | { success: true; document: ParsedDocument }
  | { success: false; reason: ParseFailureReason; details?: string };

/**
 * Parse a document file based on its extension
 */
export async function parseDocument(
  filePath: string,
  enableOCR: boolean = false,
  client?: LMStudioClient,
  additionalPlainTextExtensions: ReadonlySet<string> = new Set<string>(),
  ocrLanguages?: string[],
  ocrMaxPages?: number,
): Promise<DocumentParseResult> {
  const ext = path.extname(filePath).toLowerCase();
  const fileName = path.basename(filePath);

  const buildSuccess = (text: string, OCR = false): DocumentParseResult => ({
    success: true,
    document: {
      text,
      metadata: {
        filePath,
        fileName,
        extension: ext,
        parsedAt: new Date(),
        OCR,
      },
    },
  });

  try {
    if (ext === ".eml") {
      try {
        const text = cleanAndValidate(await parseEmail(filePath), "email.empty", fileName);
        return text.success ? buildSuccess(text.value) : text;
      } catch (error) {
        console.error(`[Parser][Email] Error parsing ${filePath}:`, error);
        return {
          success: false,
          reason: "email.error",
          details: error instanceof Error ? error.message : String(error),
        };
      }
    }

    if (isHtmlExtension(ext)) {
      try {
        const text = cleanAndValidate(
          await parseHTML(filePath),
          "html.empty",
          `${fileName} html`,
        );
        return text.success ? buildSuccess(text.value) : text;
      } catch (error) {
        console.error(`[Parser][HTML] Error parsing ${filePath}:`, error);
        return {
          success: false,
          reason: "html.error",
          details: error instanceof Error ? error.message : String(error),
        };
      }
    }

    if (ext === ".pdf") {
      if (!client) {
        console.warn(`[Parser] No LM Studio client available for PDF parsing: ${fileName}`);
        return { success: false, reason: "pdf.missing-client" };
      }
      const pdfResult = await parsePDF(filePath, client, enableOCR, ocrLanguages, ocrMaxPages);
      if (pdfResult.success) {
        return buildSuccess(pdfResult.text, pdfResult.stage === "ocr");
      }
      return pdfResult;
    }

    if (ext === ".epub") {
      const text = await parseEPUB(filePath);
      const cleaned = cleanAndValidate(text, "epub.empty", fileName);
      return cleaned.success ? buildSuccess(cleaned.value) : cleaned;
    }

    if (isTextualExtension(ext)) {
      try {
        const text = await parseText(filePath, {
          stripMarkdown: isMarkdownExtension(ext),
          preserveLineBreaks: isPlainTextExtension(ext),
        });
        const cleaned = cleanAndValidate(text, "text.empty", fileName);
        return cleaned.success ? buildSuccess(cleaned.value) : cleaned;
      } catch (error) {
        console.error(`[Parser][Text] Error parsing ${filePath}:`, error);
        return {
          success: false,
          reason: "text.error",
          details: error instanceof Error ? error.message : String(error),
        };
      }
    }

    if (IMAGE_EXTENSION_SET.has(ext)) {
      if (!enableOCR) {
        console.log(`Skipping image file ${filePath} (OCR disabled)`);
        return { success: false, reason: "image.ocr-disabled" };
      }
      try {
        const text = await parseImage(filePath, ocrLanguages);
        const cleaned = cleanAndValidate(text, "image.empty", fileName);
        return cleaned.success ? buildSuccess(cleaned.value, true) : cleaned;
      } catch (error) {
        console.error(`[Parser][Image] Error parsing ${filePath}:`, error);
        return {
          success: false,
          reason: "image.error",
          details: error instanceof Error ? error.message : String(error),
        };
      }
    }

    if (ext === ".rar") {
      console.log(`RAR files not yet supported: ${filePath}`);
      return { success: false, reason: "unsupported-extension", details: ".rar" };
    }

    if (isAdditionalPlainTextExtension(ext, additionalPlainTextExtensions)) {
      try {
        const text = await parseText(filePath, {
          stripMarkdown: false,
          preserveLineBreaks: true,
        });
        const cleaned = cleanAndValidate(text, "text.empty", fileName);
        return cleaned.success ? buildSuccess(cleaned.value) : cleaned;
      } catch (error) {
        console.error(`[Parser][AdditionalPlainText] Error parsing ${filePath}:`, error);
        return {
          success: false,
          reason: "text.error",
          details: error instanceof Error ? error.message : String(error),
        };
      }
    }

    console.log(`Unsupported file type: ${filePath}`);
    return { success: false, reason: "unsupported-extension", details: ext };
  } catch (error) {
    console.error(`Error parsing document ${filePath}:`, error);
    return {
      success: false,
      reason: "parser.unexpected-error",
      details: error instanceof Error ? error.message : String(error),
    };
  }
}

type CleanResult =
  | { success: true; value: string }
  | { success: false; reason: ParseFailureReason; details?: string };

const MIN_TEXT_LENGTH = 50;

function cleanAndValidate(
  text: string,
  emptyReason: ParseFailureReason,
  detailsContext?: string,
): CleanResult {
  const cleaned = text?.trim() ?? "";
  if (cleaned.length < MIN_TEXT_LENGTH) {
    return {
      success: false,
      reason: emptyReason,
      details: detailsContext ? `${detailsContext} is shorter than minimum length` : undefined,
    };
  }
  return { success: true, value: cleaned };
}

