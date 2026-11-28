import type { z } from "zod";

/**
 * Read the answer pasted back from ChatGPT or Claude. They usually wrap JSON in ```json fences
 * and sometimes add a sentence before or after, so take the outermost {...} block.
 */
export function parsePasted<S extends z.ZodType>(text: string, schema: S): z.infer<S> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = fenced ?? text;
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) {
    throw new Error("Couldn't find the answer's data. Copy ChatGPT's whole reply (the part in the code box) and paste it again.");
  }
  let json: unknown;
  try {
    json = JSON.parse(
      source
        .slice(start, end + 1)
        .replace(/[“”]/g, '"')
        .replace(/,\s*([}\]])/g, "$1"),
    );
  } catch {
    throw new Error("The pasted answer isn't complete. If ChatGPT stopped halfway, ask it to “continue”, then copy the whole code box again.");
  }
  const result = schema.safeParse(json);
  if (!result.success) {
    const first = result.error.issues[0];
    throw new Error(`The answer is missing “${first?.path.join(".") || "some parts"}”. Ask ChatGPT to answer again in the exact format, then paste it.`);
  }
  return result.data;
}

/** Store a JPEG uploaded as a data URL (the browser converts every upload to JPEG first). */
export function jpegFromDataUrl(dataUrl: string) {
  const m = dataUrl.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error("Upload a JPEG, PNG or WebP image.");
  const bytes = new Uint8Array(Buffer.from(m[1], "base64"));
  if (bytes.length > 4_500_000) throw new Error("The image is too large. Use one under 4 MB.");
  return bytes;
}
