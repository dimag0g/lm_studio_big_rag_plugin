import { createWorker } from "tesseract.js";
import { filterOcrLines } from "../utils/ocrText";

/**
 * Parse image files using OCR (Tesseract)
 */
export async function parseImage(filePath: string, ocrLanguages: string[] = ["eng"]): Promise<string> {
  try {
    const worker = await createWorker(ocrLanguages);
    
    const { data: { text } } = await worker.recognize(filePath);
    
    await worker.terminate();
    
    return filterOcrLines(text);
  } catch (error) {
    console.error(`Error parsing image file ${filePath}:`, error);
    return "";
  }
}

