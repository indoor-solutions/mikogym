import { json } from "@/modules/shared/http-json";

export function GET(): Response {
  return json({ ok: true });
}
