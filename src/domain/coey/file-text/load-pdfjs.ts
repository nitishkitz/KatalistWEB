import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

/** Loads pdf.js on demand with the bundled worker. Shared by the PDF viewer and the Coey text reader. */
export async function loadPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}
