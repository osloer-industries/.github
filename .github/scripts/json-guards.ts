export type JsonObject = Record<string, unknown>;

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordField(obj: JsonObject, key: string): JsonObject {
  const value = obj[key];
  return isRecord(value) ? value : {};
}

export function recordArray(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: JsonObject[] = [];
  for (const entry of value) {
    if (isRecord(entry)) {
      out.push(entry);
    }
  }
  return out;
}

export function parseJsonRecord(text: string): JsonObject {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) {
    throw new TypeError("JSON root must be an object");
  }
  return parsed;
}

export function jsonString(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}