import { createWorker } from "tesseract.js";
import { filterOcrLines } from "../utils/ocrText";

/**
 * Parse image files using OCR (Tesseract)
 */
export async function parseImage(filePath: string, ocrLanguages: string[] = ["eng"]): Promise<string> {
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  try {
    worker = await createWorker(ocrLanguages);
    
    const { data: { text } } = await worker.recognize(filePath);
    
    return filterOcrLines(text);
  } catch (error) {
    console.error(`Error parsing image file ${filePath}:`, error);
    return "";
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch (error) {
        console.error(`Error terminating OCR worker for image file ${filePath}:`, error);
      }
    }
  }
}

