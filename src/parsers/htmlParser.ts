import * as cheerio from "cheerio";
import * as fs from "fs";

/**
 * Parse HTML/HTM files and extract text content
 */
export async function parseHTML(filePath: string): Promise<string> {
  try {
    const content = await fs.promises.readFile(filePath, "utf-8");
    return extractHTMLText(content);
  } catch (error) {
    console.error(`Error parsing HTML file ${filePath}:`, error);
    return "";
  }
}

export function extractHTMLText(content: string, preserveLineBreaks = false): string {
  const $ = cheerio.load(content);
  $("script, style, noscript").remove();
  if (preserveLineBreaks) {
    $("br").replaceWith("\n");
    $("p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote, pre").append("\n");
  }
  const text = $("body").text() || $.text();
  if (preserveLineBreaks) {
    return text.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ")
      .replace(/[ \t]*\n[ \t]*/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return text.replace(/\s+/g, " ").replace(/\n+/g, "\n").trim();
}

