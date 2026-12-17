import { createServerFn } from "@tanstack/react-start";
import { APPS, sanitizeIntent, type Intent } from "./commands";

export type InterpretResult =
  | { ok: true; intent: Intent }
  | { ok: false; error: string };

export const interpretWithGrok = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("empty");
    const text = (input as { text?: unknown }).text;
    if (typeof text !== "string") throw new Error("empty");
    const trimmed = text.trim().slice(0, 400);
    if (trimmed.length < 2) throw new Error("empty");
    return { text: trimmed };
  })
  .handler(async ({ data }): Promise<InterpretResult> => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) return { ok: false, error: "unavailable" };

    const apps = APPS.map((app) => app.id).join(", ");
    const prompt = [
      "Convert one spoken phone command into JSON. Reply with JSON only, no markdown.",
      'Use exactly one object with an "action" field.',
      "Actions:",
      '{"action":"open","app":"<id>"}',
      '{"action":"email","to":"","subject":"","body":"","send":false}',
      '{"action":"sms","to":"","body":""}',
      '{"action":"whatsapp","to":"","body":""}',
      '{"action":"call","to":""}',
      '{"action":"search","query":""}',
      '{"action":"navigate","query":""}',
      '{"action":"play","query":"","service":"youtube"}',
      '{"action":"timer","seconds":60,"label":"1 minute"}',
      '{"action":"note","text":""}',
      '{"action":"flashlight","on":true}',
      '{"action":"camera","facing":"environment"}',
      '{"action":"clock"}',
      '{"action":"weather","place":""}',
      '{"action":"calculate","expression":"18% of 64"}',
      '{"action":"calendar"}',
      '{"action":"website","host":"example.com"}',
      '{"action":"none"}',
      `App ids: ${apps}.`,
      "Use the user's words. Do not invent email addresses or phone numbers. If it is unclear, action is none.",
      `Command: ${data.text}`,
    ].join("\n");

    try {
      const response = await fetch("https://api.x.ai/v1/chat/completions", {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "grok-4.5",
          temperature: 0,
          max_tokens: 220,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      if (!response.ok) return { ok: false, error: "unavailable" };
      const body = (await response.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = body.choices?.[0]?.message?.content ?? "";
      const match = content.match(/\{[\s\S]*\}/);
      if (!match) return { ok: false, error: "unavailable" };
      const parsed: unknown = JSON.parse(match[0]);
      const intent = sanitizeIntent(parsed);
      if (intent.kind === "none") return { ok: false, error: "none" };
      return { ok: true, intent };
    } catch {
      return { ok: false, error: "unavailable" };
    }
  });
