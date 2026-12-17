export type PhoneApp = "home" | "calculator" | "settings" | "mail" | "sheets" | "market" | "camera";

export type Step =
  | { op: "home" }
  | { op: "open"; app: Exclude<PhoneApp, "home"> }
  | { op: "key"; key: string }
  | { op: "toggle"; id: "wifi" | "bluetooth" | "airplane" | "dark"; on: boolean }
  | { op: "field"; field: "to" | "subject" | "body"; text: string }
  | { op: "send" }
  | { op: "cell"; cell: string; value: string }
  | { op: "add"; item: string }
  | { op: "scroll" };

const APPS: Record<string, Exclude<PhoneApp, "home">> = {
  calculator: "calculator",
  calc: "calculator",
  settings: "settings",
  setting: "settings",
  mail: "mail",
  gmail: "mail",
  email: "mail",
  sheets: "sheets",
  excel: "sheets",
  spreadsheet: "sheets",
  market: "market",
  groceries: "market",
  grocery: "market",
  camera: "camera",
};

function tidy(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^a-z0-9.+%*/=÷×+\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^(?:hey |ok |okay |please |let's |lets |can you |could you )+/, "")
    .trim();
}

function clauses(text: string): string[] {
  return text
    .split(/\s*(?:\.|,|;| then | now | and then )\s*|\s+and\s+(?=open|do|turn|write|set|add|order|scroll|put|type|send)/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function mathKeys(clause: string): string[] {
  const source = clause
    .replace(/\b(?:do|calculate|compute|what(?:'s| is)|equals)\b/g, " ")
    .replace(/\bdivided by\b/g, " ÷ ")
    .replace(/\bmultiplied by\b/g, " × ")
    .replace(/\btimes\b/g, " × ")
    .replace(/\bplus\b/g, " + ")
    .replace(/\bminus\b/g, " − ")
    .replace(/[x×]/g, " × ")
    .replace(/\//g, " ÷ ")
    .replace(/-/g, " − ");
  const tokens = source.match(/\d+\.?\d*|\.\d+|÷|×|\+|−|=/g);
  if (!tokens || !tokens.some((token) => /\d/.test(token))) return [];
  const keys: string[] = [];
  for (const token of tokens) {
    if (/\d/.test(token)) {
      for (const char of token) keys.push(char);
    } else if (token !== "=") {
      keys.push(token);
    }
  }
  if (!/[÷×+−]/.test(keys.join(""))) return [];
  keys.push("=");
  return keys;
}

function appName(word: string): Exclude<PhoneApp, "home"> | null {
  return APPS[word] ?? null;
}

export function plan(raw: string): Step[] {
  const text = tidy(raw);
  if (!text) return [];
  const steps: Step[] = [];
  for (let clause of clauses(text)) {
    if (/^(?:go )?home$|close (?:the )?app|go back/.test(clause)) {
      steps.push({ op: "home" });
      continue;
    }
    if (/\bscroll\b/.test(clause)) {
      steps.push({ op: "scroll" });
    }
    const opened = clause.match(
      /^(?:open|launch|start|go to)\s+(?:the\s+)?(calculator|calc|settings|setting|mail|gmail|email|sheets|excel|spreadsheet|market|groceries|grocery|camera)\b/,
    );
    if (opened) {
      const app = appName(opened[1]);
      if (app) steps.push({ op: "open", app });
      clause = clause.slice(opened[0].length).trim();
    }
    const toggle = clause.match(/\bturn\s+(on|off)\s+(wi-?fi|bluetooth|airplane(?: mode)?|dark(?: mode)?)\b/);
    if (toggle) {
      const id = toggle[2].startsWith("wi")
        ? "wifi"
        : toggle[2].startsWith("blue")
          ? "bluetooth"
          : toggle[2].startsWith("air")
            ? "airplane"
            : "dark";
      if (!steps.some((step) => step.op === "open" && step.app === "settings") && !opened) {
        steps.push({ op: "open", app: "settings" });
      }
      steps.push({ op: "toggle", id, on: toggle[1] === "on" });
      continue;
    }
    const cell = clause.match(/\b(?:set|put|type)\s+([a-d][1-4])\s+(?:to|=)\s+([a-z0-9.+-]+)/);
    if (cell) {
      if (!steps.some((step) => step.op === "open" && step.app === "sheets")) {
        steps.push({ op: "open", app: "sheets" });
      }
      steps.push({ op: "cell", cell: cell[1].toUpperCase(), value: cell[2] });
      continue;
    }
    const order = clause.match(/\b(?:order|add|get)\s+([a-z][a-z ]{1,24}?)(?:\s+(?:on|from|to)(?:\s+the)?\s+(?:market|cart))?$/);
    if (order && !/\b(calculator|settings|mail)\b/.test(clause)) {
      if (!steps.some((step) => step.op === "open" && step.app === "market")) {
        steps.push({ op: "open", app: "market" });
      }
      steps.push({ op: "add", item: order[1].trim() });
      continue;
    }
    const mail = clause.match(
      /\b(?:write|compose|type|email)\s+(?:an?\s+)?(?:e-?mail\s+)?to\s+([a-z][a-z ]{0,32}?)(?:\s+about\s+([a-z0-9 ]+?))?(?:\s+saying\s+(.+))?$/,
    );
    if (mail) {
      if (!steps.some((step) => step.op === "open" && step.app === "mail")) {
        steps.push({ op: "open", app: "mail" });
      }
      steps.push({ op: "field", field: "to", text: mail[1].trim() });
      if (mail[2]) steps.push({ op: "field", field: "subject", text: mail[2].trim() });
      if (mail[3]) steps.push({ op: "field", field: "body", text: mail[3].trim() });
      if (/\bsend\b/.test(text)) steps.push({ op: "send" });
      continue;
    }
    if (/^send(?: it)?$/.test(clause)) {
      steps.push({ op: "send" });
      continue;
    }
    const keys = mathKeys(clause);
    if (keys.length) {
      if (!steps.some((step) => step.op === "open" && step.app === "calculator")) {
        steps.push({ op: "open", app: "calculator" });
      }
      for (const key of keys) steps.push({ op: "key", key });
    }
  }
  return steps;
}
