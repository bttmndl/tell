export const APPS = [
  { id: "gmail", label: "Gmail", aliases: ["gmail", "g mail", "google mail"] },
  { id: "youtube", label: "YouTube", aliases: ["youtube", "you tube"] },
  { id: "maps", label: "Maps", aliases: ["google maps", "maps"] },
  { id: "whatsapp", label: "WhatsApp", aliases: ["whatsapp", "whats app"] },
  { id: "instagram", label: "Instagram", aliases: ["instagram", "insta"] },
  { id: "x", label: "X", aliases: ["twitter", "x"] },
  { id: "spotify", label: "Spotify", aliases: ["spotify"] },
  { id: "calendar", label: "Calendar", aliases: ["google calendar", "calendar"] },
  { id: "photos", label: "Photos", aliases: ["google photos", "photos"] },
  { id: "messages", label: "Messages", aliases: ["messages", "texts", "text messages"] },
  { id: "phone", label: "Phone", aliases: ["phone", "dialer", "phone app"] },
  { id: "netflix", label: "Netflix", aliases: ["netflix"] },
  { id: "amazon", label: "Amazon", aliases: ["amazon"] },
  { id: "reddit", label: "Reddit", aliases: ["reddit"] },
  { id: "slack", label: "Slack", aliases: ["slack"] },
  { id: "drive", label: "Drive", aliases: ["google drive", "drive"] },
  { id: "docs", label: "Docs", aliases: ["google docs", "docs"] },
  { id: "sheets", label: "Sheets", aliases: ["google sheets", "sheets"] },
  { id: "weather", label: "Weather", aliases: ["weather"] },
  { id: "clock", label: "Clock", aliases: ["clock"] },
  { id: "camera", label: "Camera", aliases: ["camera"] },
  { id: "chrome", label: "Chrome", aliases: ["chrome", "browser"] },
  { id: "tiktok", label: "TikTok", aliases: ["tiktok", "tik tok"] },
  { id: "telegram", label: "Telegram", aliases: ["telegram"] },
  { id: "linkedin", label: "LinkedIn", aliases: ["linkedin", "linked in"] },
  { id: "notes", label: "Notes", aliases: ["notes", "notepad"] },
  { id: "settings", label: "Settings", aliases: ["settings"] },
  { id: "calculator", label: "Calculator", aliases: ["calculator"] },
] as const;

export type AppId = (typeof APPS)[number]["id"];

export type Contact = {
  id: string;
  name: string;
  email: string;
  phone: string;
};

export type Draft = {
  kind: "email";
  to: string;
  subject: string;
  body: string;
} | null;

export type Intent =
  | { kind: "open"; app: AppId }
  | { kind: "email"; to: string; subject: string; body: string; send: boolean }
  | { kind: "sms"; to: string; body: string }
  | { kind: "whatsapp"; to: string; body: string }
  | { kind: "call"; to: string }
  | { kind: "search"; query: string }
  | { kind: "navigate"; query: string }
  | { kind: "play"; query: string; service: "youtube" | "spotify" }
  | { kind: "timer"; seconds: number; label: string }
  | { kind: "note"; text: string }
  | { kind: "flashlight"; on: boolean }
  | { kind: "camera"; facing: "user" | "environment" }
  | { kind: "clock" }
  | { kind: "website"; host: string }
  | { kind: "send" }
  | { kind: "unsupported"; detail: string }
  | { kind: "none" };

export const SAMPLE_CONTACTS: Contact[] = [
  {
    id: "sample-sam",
    name: "Sam Rivera",
    email: "sam@example.com",
    phone: "+14155550148",
  },
  {
    id: "sample-mom",
    name: "Mom",
    email: "mom@example.com",
    phone: "+14155550199",
  },
  {
    id: "sample-alex",
    name: "Alex Chen",
    email: "alex@example.com",
    phone: "+12125550172",
  },
];

const NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
};

const HOMES: Record<AppId, { href: string; mode: "tab" | "system" } | null> = {
  gmail: { href: "https://mail.google.com/mail/u/0/#inbox", mode: "tab" },
  youtube: { href: "https://www.youtube.com", mode: "tab" },
  maps: { href: "https://maps.google.com", mode: "tab" },
  whatsapp: { href: "https://web.whatsapp.com", mode: "tab" },
  instagram: { href: "https://www.instagram.com", mode: "tab" },
  x: { href: "https://x.com", mode: "tab" },
  spotify: { href: "https://open.spotify.com", mode: "tab" },
  calendar: { href: "https://calendar.google.com", mode: "tab" },
  photos: { href: "https://photos.google.com", mode: "tab" },
  messages: { href: "sms:", mode: "system" },
  phone: null,
  netflix: { href: "https://www.netflix.com", mode: "tab" },
  amazon: { href: "https://www.amazon.com", mode: "tab" },
  reddit: { href: "https://www.reddit.com", mode: "tab" },
  slack: { href: "https://slack.com/signin", mode: "tab" },
  drive: { href: "https://drive.google.com", mode: "tab" },
  docs: { href: "https://docs.google.com", mode: "tab" },
  sheets: { href: "https://docs.google.com/spreadsheets", mode: "tab" },
  weather: { href: "https://www.google.com/search?q=weather", mode: "tab" },
  clock: null,
  camera: null,
  chrome: { href: "https://www.google.com", mode: "tab" },
  tiktok: { href: "https://www.tiktok.com", mode: "tab" },
  telegram: { href: "https://web.telegram.org", mode: "tab" },
  linkedin: { href: "https://www.linkedin.com", mode: "tab" },
  notes: null,
  settings: null,
  calculator: null,
};

export function appById(id: string): (typeof APPS)[number] | undefined {
  return APPS.find((app) => app.id === id);
}

export function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(
      /\b([a-z0-9._%+-]+)\s+at\s+([a-z0-9-]+(?:\s+dot\s+[a-z0-9-]+)*)\s+dot\s+([a-z]{2,})\b/g,
      (_m, user: string, host: string, tld: string) =>
        `${user}@${host.replace(/\s+dot\s+/g, ".")}.${tld}`,
    )
    .replace(/[^a-z0-9@.+'\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(
      /^(?:hey |ok |okay |please |let's |lets |can you |could you |would you |i want to |i wanna |quickly )+/,
      "",
    )
    .replace(/\bplease$/, "")
    .trim();
}

function sentence(value: string): string {
  if (!value) return "";
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function tidy(value: string | undefined): string {
  if (!value) return "";
  return value.replace(/\s+(?:please|now|quickly)$/g, "").trim();
}

function cleanName(value: string | undefined): string {
  return tidy(value)
    .replace(/^(?:a |an |the |my )/, "")
    .replace(/^(?:and|then)\s+/, "")
    .trim();
}

function parseBits(input: string): { to?: string; subject?: string; body?: string } {
  const bodyMatch = input.match(
    /\b(?:saying|that says|with the message|and tell them|tell them|say)\s+(.+)$/,
  );
  const body = bodyMatch ? tidy(bodyMatch[1]) : undefined;
  let rest = bodyMatch ? input.slice(0, bodyMatch.index).trim() : input;
  const subjectMatch = rest.match(/\b(?:about|regarding|subject)\s+(.+)$/);
  const subject = subjectMatch ? tidy(subjectMatch[1]) : undefined;
  if (subjectMatch && subjectMatch.index !== undefined) {
    rest = rest.slice(0, subjectMatch.index).trim();
  }
  const toMatch = rest.match(/\bto\s+(.+)$/);
  const to = toMatch ? cleanName(toMatch[1]) : undefined;
  return {
    to: to || undefined,
    subject: subject || undefined,
    body: body || undefined,
  };
}

function wantsSend(text: string): boolean {
  return (
    /\bsend\s+(?:an?\s+)?(?:e-?mail|mail|message)\b/.test(text) ||
    /(?:^|\band\s+)send(?:\s+it|\s+this|\s+the\s+(?:e-?mail|mail|message))?\s*$/.test(text)
  );
}

function withoutSendTail(text: string): string {
  return text
    .replace(/\s*(?:and\s+)?send(?:\s+it|\s+this|\s+the\s+(?:e-?mail|mail|message))?\s*$/i, "")
    .trim();
}

function matchApp(phrase: string): AppId | null {
  const p = phrase.trim();
  let best: { id: AppId; len: number } | null = null;
  for (const app of APPS) {
    for (const alias of app.aliases) {
      const hit =
        p === alias || p.startsWith(`${alias} `) || p.startsWith(`${alias} and`);
      if (hit && (!best || alias.length > best.len)) {
        best = { id: app.id, len: alias.length };
      }
    }
  }
  return best?.id ?? null;
}

function parseTimer(text: string): Intent | null {
  if (!/\b(timer|alarm|countdown)\b/.test(text)) return null;
  const match = text.match(
    /\b(\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?)\b/,
  );
  if (!match) return null;
  const amount = NUMBERS[match[1]] ?? Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2];
  let seconds = amount;
  if (unit.startsWith("min")) seconds = amount * 60;
  if (unit.startsWith("hour") || unit.startsWith("hr")) seconds = amount * 3600;
  seconds = Math.min(seconds, 24 * 60 * 60);
  return { kind: "timer", seconds, label: `${amount} ${unit}` };
}

function parseEmail(text: string): Intent | null {
  if (/^send(?:\s+it|\s+this|\s+the\s+(?:e-?mail|mail|message))?$/.test(text)) return null;
  const composeOnly =
    /^(?:compose|compose (?:an |the )?e-?mail|write (?:an |the )?(?:e-?mail|mail)|type (?:an |the )?(?:e-?mail|mail)|draft (?:an |the )?e-?mail|new e-?mail|new message)$/.test(
      text,
    );
  const hasMail = /\b(e-?mail|gmail|inbox|mail)\b/.test(text);
  const hasCompose = /\b(compose|write|draft|type)\b/.test(text);
  const sending = wantsSend(text);
  const addressed = /\b(to|about|regarding|saying)\b/.test(text);
  if (!composeOnly && !(hasMail && (hasCompose || addressed || sending)) && !sending) {
    return null;
  }
  if (!composeOnly && !hasCompose && !addressed && !sending) return null;
  const bits = parseBits(withoutSendTail(text));
  return {
    kind: "email",
    to: bits.to ?? "",
    subject: sentence(bits.subject ?? ""),
    body: sentence(bits.body ?? ""),
    send: sending,
  };
}

function parseSms(text: string, kind: "sms" | "whatsapp"): Intent | null {
  const match =
    kind === "whatsapp"
      ? text.match(/^(?:whatsapp|whats app)(?:\s+message)?\s+(?:to\s+)?(.+)$/)
      : text.match(/^(?:text|sms|imessage|i message|message)\s+(.+)$/);
  if (!match) return null;
  const bits = parseBits(`to ${match[1]}`);
  const to = bits.to ?? cleanName(match[1]);
  if (!to) return null;
  const intent = { to, body: bits.body ?? "" };
  return kind === "whatsapp" ? { kind: "whatsapp", ...intent } : { kind: "sms", ...intent };
}

function followUp(text: string, draft: Draft): Intent | null {
  if (!draft) return null;
  if (/^(?:compose|new message|new e-?mail|write (?:an |the )?e-?mail)$/.test(text)) {
    return { kind: "email", to: "", subject: "", body: "", send: false };
  }
  const bits = parseBits(text);
  if (!bits.to && !bits.subject && !bits.body) {
    if (
      /^(?:open|call|text|play|search|set|navigate|turn|send|compose|write|e-?mail|mail|remind|note|launch|start)\b/.test(
        text,
      )
    ) {
      return null;
    }
    if (text.split(/\s+/).length < 2) return null;
    const body = draft.body ? `${draft.body} ${text}` : sentence(text);
    return { kind: "email", to: draft.to, subject: draft.subject, body, send: false };
  }
  return {
    kind: "email",
    to: bits.to || draft.to,
    subject: bits.subject ? sentence(bits.subject) : draft.subject,
    body: bits.body ? sentence(bits.body) : draft.body,
    send: wantsSend(text),
  };
}

export function interpret(raw: string, draft: Draft = null): Intent {
  const text = normalize(raw);
  if (!text) return { kind: "none" };

  if (
    /\b(volume|brightness|screenshot|lock the phone|wifi|wi-fi|bluetooth|do not disturb|silent mode)\b/.test(
      text,
    )
  ) {
    return {
      kind: "unsupported",
      detail:
        "That control stays in the phone’s system settings. I can open apps, mail, texts, calls, maps, and timers.",
    };
  }

  if (/\b(flashlight|torch)\b/.test(text)) {
    return { kind: "flashlight", on: !/\b(off|disable|stop|out)\b/.test(text) };
  }

  if (/^(?:open|launch|start)\s+(?:the\s+)?camera$/.test(text)) {
    return { kind: "camera", facing: "environment" };
  }
  if (/^(?:take|snap)\s+(?:a\s+)?selfie$/.test(text)) {
    return { kind: "camera", facing: "user" };
  }
  if (/^(?:take|snap)\s+(?:a\s+)?(?:photo|picture)$/.test(text)) {
    return { kind: "camera", facing: "environment" };
  }

  if (/^(?:what(?:'s| is) the time|what time is it|open (?:the )?clock)$/.test(text)) {
    return { kind: "clock" };
  }

  const timer = parseTimer(text);
  if (timer) return timer;

  if (/^send(?:\s+it|\s+this|\s+the\s+(?:e-?mail|mail|message))?$/.test(text)) {
    return { kind: "send" };
  }

  const call = text.match(/^(?:call|dial|ring|phone)\s+(.+)$/);
  if (call) return { kind: "call", to: cleanName(call[1]) };

  const whatsapp = parseSms(text, "whatsapp");
  if (whatsapp) return whatsapp;
  const sms = parseSms(text, "sms");
  if (sms) return sms;

  const written = text.match(/^(?:write|send|type)\s+(?:a\s+)?(?:text|message)\s+(?:to\s+)?(.+)$/);
  if (written && !/\b(e-?mail|gmail|mail)\b/.test(text)) {
    const bits = parseBits(`to ${written[1]}`);
    return { kind: "sms", to: bits.to ?? cleanName(written[1]), body: bits.body ?? "" };
  }

  const email = parseEmail(text);
  if (email) return email;

  const navigate = text.match(/^(?:navigate|directions|take me|drive)\s+(.+)$/);
  if (navigate) {
    return { kind: "navigate", query: tidy(navigate[1].replace(/^to\s+/, "")) };
  }

  const play = text.match(/^(?:play|put on)\s+(.+)$/);
  if (play) {
    const service = /\bon spotify$/.test(play[1])
      ? "spotify"
      : "youtube";
    const query = tidy(play[1].replace(/\s+on\s+(?:youtube|spotify)$/, ""));
    if (query) return { kind: "play", query, service };
  }

  const search = text.match(/^(?:search|google|look up|lookup)(?:\s+for)?\s+(.+)$/);
  if (search && !matchApp(search[1])) {
    return { kind: "search", query: tidy(search[1]) };
  }

  const note = text.match(/^(?:make a note|note|remember|remind me(?: to)?)\s+(.+)$/);
  if (note) return { kind: "note", text: tidy(note[1]) };

  const open = text.match(/^(?:open|launch|start|go to|pull up)\s+(.+)$/);
  if (open) {
    const host = open[1].match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})\b/);
    const app = matchApp(open[1]);
    if (app === "settings") {
      return {
        kind: "unsupported",
        detail:
          "Settings stay in the phone system. Say an app, a person, or a timer instead.",
      };
    }
    if (app === "calculator") {
      return {
        kind: "unsupported",
        detail: "I can’t open the system calculator from the browser. I can still do the rest.",
      };
    }
    if (app === "camera") return { kind: "camera", facing: "environment" };
    if (app === "clock") return { kind: "clock" };
    if (app === "notes") return { kind: "note", text: "" };
    if (app === "weather") return { kind: "search", query: "weather" };
    if (app) return { kind: "open", app };
    if (host && !host[1].endsWith(".txt")) {
      return { kind: "website", host: host[1] };
    }
  }

  if (/\bweather\b/.test(text)) return { kind: "search", query: "weather" };

  return followUp(text, draft) ?? { kind: "none" };
}

export function resolveContact(raw: string, contacts: Contact[]): Contact | undefined {
  const query = raw.trim().toLowerCase().replace(/[.,]$/, "");
  if (!query) return undefined;
  const exact = contacts.find((contact) => contact.name.toLowerCase() === query);
  if (exact) return exact;
  const email = query.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/);
  if (email) {
    return contacts.find((contact) => contact.email.toLowerCase() === email[0]);
  }
  if (query.length < 2) return undefined;
  const hits = contacts.filter((contact) => {
    const name = contact.name.toLowerCase();
    const first = name.split(" ")[0];
    return name.startsWith(query) || first === query;
  });
  return hits.length === 1 ? hits[0] : undefined;
}

export function formatPhone(phone: string): string {
  const match = phone.replace(/[^\d+]/g, "").match(/^\+1(\d{3})(\d{3})(\d{4})$/);
  if (!match) return phone;
  return `+1 ${match[1]} ${match[2]} ${match[3]}`;
}

export function emailAddress(to: string, contacts: Contact[]): string {
  const direct = to.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i);
  if (direct) return direct[0];
  return resolveContact(to, contacts)?.email ?? "";
}

export function phoneNumber(to: string, contacts: Contact[]): string {
  const digits = to.replace(/[^\d+]/g, "");
  if (digits.replace(/\D/g, "").length >= 7) return digits.startsWith("+") ? digits : `+${digits}`;
  return resolveContact(to, contacts)?.phone ?? "";
}

export type Launch = { href: string; mode: "tab" | "system"; label: string };

function tab(href: string, label: string): Launch {
  return { href, mode: "tab", label };
}

function system(href: string, label: string): Launch {
  return { href, mode: "system", label };
}

function safeHost(host: string): string | null {
  const cleaned = host.trim().toLowerCase().replace(/\.$/, "");
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(cleaned)) return null;
  if (cleaned.includes("..") || cleaned.startsWith("-")) return null;
  return cleaned;
}

export function launchFor(intent: Intent, contacts: Contact[]): Launch | null {
  switch (intent.kind) {
    case "open": {
      const home = HOMES[intent.app];
      if (!home) return null;
      return { ...home, label: `Open ${appById(intent.app)?.label ?? "app"}` };
    }
    case "website": {
      const host = safeHost(intent.host);
      if (!host) return null;
      return tab(`https://${host}`, `Open ${host}`);
    }
    case "search": {
      const query = intent.query.trim();
      if (!query) return null;
      return tab(
        `https://www.google.com/search?q=${encodeURIComponent(query)}`,
        "Search",
      );
    }
    case "navigate": {
      const query = intent.query.trim();
      if (!query) return null;
      return tab(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`,
        "Open Maps",
      );
    }
    case "play": {
      const query = intent.query.trim();
      if (!query) return null;
      if (intent.service === "spotify") {
        return tab(
          `https://open.spotify.com/search/${encodeURIComponent(query)}`,
          "Open Spotify",
        );
      }
      return tab(
        `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
        "Open YouTube",
      );
    }
    case "email": {
      const to = emailAddress(intent.to, contacts);
      const url = new URL("https://mail.google.com/mail/");
      url.searchParams.set("view", "cm");
      url.searchParams.set("fs", "1");
      if (to) url.searchParams.set("to", to);
      if (intent.subject) url.searchParams.set("su", intent.subject);
      if (intent.body) url.searchParams.set("body", intent.body);
      return tab(url.toString(), intent.send ? "Send with Gmail" : "Open draft in Gmail");
    }
    case "sms": {
      const phone = phoneNumber(intent.to, contacts);
      if (!phone) return null;
      const href = intent.body
        ? `sms:${phone}?body=${encodeURIComponent(intent.body)}`
        : `sms:${phone}`;
      return system(href, "Open Messages");
    }
    case "whatsapp": {
      const phone = phoneNumber(intent.to, contacts).replace(/\D/g, "");
      if (!phone) return null;
      const href = intent.body
        ? `https://wa.me/${phone}?text=${encodeURIComponent(intent.body)}`
        : `https://wa.me/${phone}`;
      return tab(href, "Open WhatsApp");
    }
    case "call": {
      const phone = phoneNumber(intent.to, contacts);
      if (!phone) return null;
      return system(`tel:${phone}`, "Call");
    }
    default:
      return null;
  }
}

export function shouldAutoLaunch(intent: Intent): boolean {
  switch (intent.kind) {
    case "open":
    case "website":
    case "search":
    case "navigate":
    case "play":
    case "sms":
    case "whatsapp":
    case "call":
      return true;
    case "email":
      return intent.send && Boolean(intent.to || intent.subject || intent.body);
    default:
      return false;
  }
}

export function isExactOpen(raw: string): boolean {
  const text = normalize(raw);
  const open = text.match(/^(?:open|launch|start|go to|pull up)\s+(.+)$/);
  if (!open) return false;
  return APPS.some((app) => app.aliases.some((alias) => alias === open[1]));
}

function clip(value: unknown, max = 240): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function sanitizeIntent(input: unknown): Intent {
  if (!input || typeof input !== "object") return { kind: "none" };
  const record = input as Record<string, unknown>;
  const action = clip(record.kind ?? record.action, 40);
  switch (action) {
    case "open": {
      const app = clip(record.app, 40);
      return appById(app) ? { kind: "open", app: app as AppId } : { kind: "none" };
    }
    case "email":
      return {
        kind: "email",
        to: clip(record.to),
        subject: clip(record.subject),
        body: clip(record.body, 1000),
        send: record.send === true,
      };
    case "sms":
      return { kind: "sms", to: clip(record.to), body: clip(record.body, 1000) };
    case "whatsapp":
      return { kind: "whatsapp", to: clip(record.to), body: clip(record.body, 1000) };
    case "call":
      return { kind: "call", to: clip(record.to) };
    case "search":
      return { kind: "search", query: clip(record.query) };
    case "navigate":
      return { kind: "navigate", query: clip(record.query) };
    case "play":
      return {
        kind: "play",
        query: clip(record.query),
        service: record.service === "spotify" ? "spotify" : "youtube",
      };
    case "timer": {
      const seconds = typeof record.seconds === "number" ? Math.round(record.seconds) : 0;
      if (seconds < 1 || seconds > 86400) return { kind: "none" };
      return { kind: "timer", seconds, label: clip(record.label, 40) || `${seconds} seconds` };
    }
    case "note":
      return { kind: "note", text: clip(record.text, 500) };
    case "flashlight":
      return { kind: "flashlight", on: record.on !== false };
    case "camera":
      return { kind: "camera", facing: record.facing === "user" ? "user" : "environment" };
    case "clock":
      return { kind: "clock" };
    case "website": {
      const host = safeHost(clip(record.host, 80));
      return host ? { kind: "website", host } : { kind: "none" };
    }
    case "send":
      return { kind: "send" };
    case "unsupported":
      return {
        kind: "unsupported",
        detail: clip(record.detail, 240) || "I can’t do that from the browser.",
      };
    default:
      return { kind: "none" };
  }
}
