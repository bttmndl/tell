import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Calculator,
  Camera,
  Mail,
  Settings,
  ShoppingBag,
  Table,
} from "lucide-react";
import { plan, type PhoneApp, type Step } from "@/lib/drive";

type SpeechResult = { isFinal: boolean; 0?: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type SpeechEngine = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};

type Calc = { display: string; acc: number; op: string | null; overwrite: boolean };
type Toggles = { wifi: boolean; bluetooth: boolean; airplane: boolean; dark: boolean };
type Letter = { to: string; subject: string; body: string; sent: boolean };

const KEYS = ["C", "⌫", "%", "÷", "7", "8", "9", "×", "4", "5", "6", "−", "1", "2", "3", "+", "0", ".", "="];
const GOODS = [
  { id: "milk", name: "Milk", price: "₹62" },
  { id: "bread", name: "Bread", price: "₹45" },
  { id: "eggs", name: "Eggs", price: "₹88" },
  { id: "rice", name: "Rice", price: "₹120" },
  { id: "tomatoes", name: "Tomatoes", price: "₹36" },
  { id: "coffee", name: "Coffee", price: "₹210" },
];

const freshCalc = (): Calc => ({ display: "0", acc: 0, op: null, overwrite: true });

function formatResult(value: number): string {
  if (!Number.isFinite(value)) return "Error";
  const rounded = Math.round(value * 1e8) / 1e8;
  return String(rounded);
}

function compute(acc: number, op: string, value: number): number {
  if (op === "+") return acc + value;
  if (op === "−") return acc - value;
  if (op === "×") return acc * value;
  if (op === "÷") return value === 0 ? Number.NaN : acc / value;
  return value;
}

function applyKey(state: Calc, key: string): Calc {
  if (key === "C") return freshCalc();
  if (key === "⌫") {
    const next = state.display.slice(0, -1);
    return { ...state, display: next || "0", overwrite: false };
  }
  if (key === "%") {
    return { ...state, display: formatResult(Number(state.display) / 100), overwrite: true };
  }
  if (/^[0-9.]$/.test(key)) {
    if (state.overwrite) return { ...state, display: key === "." ? "0." : key, overwrite: false };
    if (key === "." && state.display.includes(".")) return state;
    if (state.display === "0" && key !== ".") return { ...state, display: key };
    return { ...state, display: `${state.display}${key}` };
  }
  if ("+−×÷".includes(key)) {
    const value = Number(state.display);
    const acc = state.op && !state.overwrite ? compute(state.acc, state.op, value) : value;
    return { display: formatResult(acc), acc, op: key, overwrite: true };
  }
  if (key === "=" && state.op) {
    const result = compute(state.acc, state.op, Number(state.display));
    return { display: formatResult(result), acc: result, op: null, overwrite: true };
  }
  return state;
}

function speechCtor(): (new () => SpeechEngine) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => SpeechEngine;
    webkitSpeechRecognition?: new () => SpeechEngine;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function PhoneDrive() {
  const phoneRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<PhoneApp>("home");
  const calcRef = useRef<Calc>(freshCalc());
  const busy = useRef(false);
  const wantRef = useRef(false);
  const engineRef = useRef<SpeechEngine | null>(null);
  const runRef = useRef<(phrase: string) => void>(() => {});
  const videoRef = useRef<HTMLVideoElement>(null);
  const mediaRef = useRef<MediaStream | null>(null);

  const [app, setApp] = useState<PhoneApp>("home");
  const [calc, setCalc] = useState<Calc>(freshCalc());
  const [toggles, setToggles] = useState<Toggles>({
    wifi: true,
    bluetooth: false,
    airplane: false,
    dark: true,
  });
  const [letter, setLetter] = useState<Letter>({ to: "", subject: "", body: "", sent: false });
  const [cells, setCells] = useState<Record<string, string>>({ A1: "Item", B1: "Qty", A2: "Milk", B2: "2" });
  const [activeCell, setActiveCell] = useState("B2");
  const [cart, setCart] = useState<string[]>([]);
  const [phrase, setPhrase] = useState("");
  const [note, setNote] = useState("");
  const [listening, setListening] = useState(false);
  const [finger, setFinger] = useState<{ x: number; y: number; down: boolean } | null>(null);
  const [clock, setClock] = useState("");

  calcRef.current = calc;
  appRef.current = app;

  useEffect(() => {
    const tick = () =>
      setClock(new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }));
    tick();
    const id = window.setInterval(tick, 10000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const Ctor = speechCtor();
    if (!Ctor) return;
    const engine = new Ctor();
    engineRef.current = engine;
    engine.continuous = true;
    engine.interimResults = true;
    engine.lang = "en-US";
    engine.onresult = (event) => {
      let finalText = "";
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const said = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalText += said;
        else interim += said;
      }
      if (interim.trim()) setPhrase(interim.trim());
      if (finalText.trim()) runRef.current(finalText.trim());
    };
    engine.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        wantRef.current = false;
        setListening(false);
        setNote("Microphone is blocked. Type it instead.");
      }
    };
    engine.onend = () => {
      if (!wantRef.current) {
        setListening(false);
        return;
      }
      try {
        engine.start();
      } catch {
        wantRef.current = false;
        setListening(false);
      }
    };
    return () => {
      wantRef.current = false;
      engine.onend = null;
      try {
        engine.stop();
      } catch {
        /* already stopped */
      }
    };
  }, []);

  useEffect(() => {
    if (app !== "camera") {
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = null;
      return;
    }
    let cancel = false;
    void navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((stream) => {
        if (cancel) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => setNote("Camera needs permission on this phone."));
    return () => {
      cancel = true;
    };
  }, [app]);

  function measure(id: string) {
    const phone = phoneRef.current;
    const el = phone?.querySelector(`[data-tap="${CSS.escape(id)}"]`);
    if (!phone || !el) return null;
    const outer = phone.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return {
      x: box.left - outer.left + box.width / 2,
      y: box.top - outer.top + box.height / 2,
    };
  }

  async function press(id: string) {
    const point = measure(id);
    if (!point) return false;
    setFinger({ ...point, down: false });
    await wait(240);
    setFinger({ ...point, down: true });
    elFlash(id);
    await wait(140);
    setFinger((current) => (current ? { ...current, down: false } : current));
    await wait(90);
    return true;
  }

  function elFlash(id: string) {
    const el = phoneRef.current?.querySelector(`[data-tap="${CSS.escape(id)}"]`);
    el?.animate([{ transform: "scale(1)" }, { transform: "scale(0.94)" }, { transform: "scale(1)" }], {
      duration: 180,
    });
  }

  async function showHome() {
    setApp("home");
    appRef.current = "home";
    await wait(280);
  }

  async function openApp(next: Exclude<PhoneApp, "home">) {
    if (appRef.current === next) return;
    if (appRef.current !== "home") await showHome();
    const hit = await press(`app-${next}`);
    if (!hit) {
      setApp(next);
      appRef.current = next;
    } else {
      setApp(next);
      appRef.current = next;
    }
    await wait(320);
  }

  async function follow(steps: Step[]) {
    if (busy.current || steps.length === 0) {
      if (steps.length === 0) setNote("Say “open calculator and do 25 divided by 31 plus 23”.");
      return;
    }
    busy.current = true;
    try {
      for (const step of steps) {
        if (step.op === "home") {
          setNote("Going home");
          await press("home");
          await showHome();
        } else if (step.op === "open") {
          setNote(`Opening ${step.app}`);
          await openApp(step.app);
        } else if (step.op === "key") {
          setNote("Using the calculator");
          await press(`key-${step.key}`);
          setCalc((current) => applyKey(current, step.key));
          await wait(70);
        } else if (step.op === "toggle") {
          setNote(step.on ? "Turning it on" : "Turning it off");
          await press(`toggle-${step.id}`);
          setToggles((current) => ({ ...current, [step.id]: step.on }));
        } else if (step.op === "field") {
          setNote("Typing");
          await press(`field-${step.field}`);
          let built = "";
          for (const char of step.text) {
            built += char;
            setLetter((current) => ({ ...current, [step.field]: built, sent: false }));
            await wait(28);
          }
        } else if (step.op === "send") {
          setNote("Sending");
          await press("send");
          setLetter((current) => ({ ...current, sent: true }));
        } else if (step.op === "cell") {
          setNote(`Editing ${step.cell}`);
          await press(`cell-${step.cell}`);
          setActiveCell(step.cell);
          let built = "";
          for (const char of step.value) {
            built += char;
            setCells((current) => ({ ...current, [step.cell]: built }));
            await wait(40);
          }
        } else if (step.op === "add") {
          const slug = step.item.toLowerCase().replace(/\s+/g, "-");
          const good = GOODS.find((item) => item.id === slug || item.name.toLowerCase() === step.item);
          setNote(`Adding ${step.item}`);
          const hit = good ? await press(`item-${good.id}`) : false;
          if (hit && good) {
            setCart((current) => (current.includes(good.name) ? current : [...current, good.name]));
          } else setNote(`Market doesn’t stock “${step.item}”.`);
        } else if (step.op === "scroll") {
          setNote("Scrolling");
          screenRef.current?.scrollBy({ top: 180, behavior: "smooth" });
          await wait(400);
        }
      }
      setNote("Done");
    } finally {
      busy.current = false;
      window.setTimeout(() => setFinger(null), 500);
    }
  }

  runRef.current = (spoken) => {
    setPhrase(spoken);
    void follow(plan(spoken));
  };

  function toggleListen() {
    const engine = engineRef.current;
    if (!engine) {
      setNote("Voice isn’t available here. Type it instead.");
      return;
    }
    if (wantRef.current) {
      wantRef.current = false;
      setListening(false);
      try {
        engine.stop();
      } catch {
        /* ignore */
      }
      return;
    }
    wantRef.current = true;
    setListening(true);
    setNote("");
    try {
      engine.start();
    } catch {
      try {
        engine.stop();
        engine.start();
      } catch {
        wantRef.current = false;
        setListening(false);
      }
    }
  }

  const ink = toggles.dark ? "bg-[#1c1a16] text-[#f4efe6]" : "bg-[#f4efe6] text-[#1a1814]";
  const muted = toggles.dark ? "text-[#9c9488]" : "text-[#6f675c]";
  const keyBg = toggles.dark ? "bg-[#12110e]" : "bg-white";

  return (
    <main ref={phoneRef} className="relative mx-auto flex h-dvh w-full max-w-md flex-col bg-bg text-fg">
      <header className="flex h-12 shrink-0 items-center justify-between px-5 text-sm">
        <span className="tabular-nums">{clock}</span>
        <span className="font-serif text-lg italic">Tell</span>
        <button type="button" data-tap="home" aria-label="Home" onClick={() => setApp("home")} className="text-sm text-muted">
          Home
        </button>
      </header>

      <div ref={screenRef} className={`min-h-0 flex-1 overflow-y-auto ${ink}`}>
        {app === "home" ? (
          <div className="grid grid-cols-3 gap-x-4 gap-y-8 px-6 py-10">
            <AppIcon id="calculator" label="Calculator" icon={<Calculator strokeWidth={1.5} />} onOpen={setApp} />
            <AppIcon id="settings" label="Settings" icon={<Settings strokeWidth={1.5} />} onOpen={setApp} />
            <AppIcon id="mail" label="Mail" icon={<Mail strokeWidth={1.5} />} onOpen={setApp} />
            <AppIcon id="sheets" label="Sheets" icon={<Table strokeWidth={1.5} />} onOpen={setApp} />
            <AppIcon id="market" label="Market" icon={<ShoppingBag strokeWidth={1.5} />} onOpen={setApp} />
            <AppIcon id="camera" label="Camera" icon={<Camera strokeWidth={1.5} />} onOpen={setApp} />
          </div>
        ) : null}

        {app === "calculator" ? (
          <div className="flex h-full min-h-[28rem] flex-col justify-end px-4 pb-4">
            <p className="truncate px-2 text-right font-serif text-6xl leading-none tabular-nums">{calc.display}</p>
            <div className="mt-6 grid grid-cols-4 gap-2">
              {KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  data-tap={`key-${key}`}
                  onClick={() => setCalc((current) => applyKey(current, key))}
                  className={`h-14 rounded-2xl text-xl transition-transform duration-150 active:scale-[0.96] ${keyBg} ${key === "=" ? "bg-signal text-white" : ""}`}
                >
                  {key}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {app === "settings" ? (
          <div className="flex flex-col px-5 py-6">
            <p className="font-serif text-4xl">Settings</p>
            <Toggle id="wifi" label="Wi-Fi" on={toggles.wifi} muted={muted} onToggle={() => setToggles((c) => ({ ...c, wifi: !c.wifi }))} />
            <Toggle id="bluetooth" label="Bluetooth" on={toggles.bluetooth} muted={muted} onToggle={() => setToggles((c) => ({ ...c, bluetooth: !c.bluetooth }))} />
            <Toggle id="airplane" label="Airplane mode" on={toggles.airplane} muted={muted} onToggle={() => setToggles((c) => ({ ...c, airplane: !c.airplane }))} />
            <Toggle id="dark" label="Dark mode" on={toggles.dark} muted={muted} onToggle={() => setToggles((c) => ({ ...c, dark: !c.dark }))} />
            <p className={`mt-8 text-sm ${muted}`}>Display, sound, and accounts sit further down.</p>
            <div className="h-40" />
          </div>
        ) : null}

        {app === "mail" ? (
          <div className="flex flex-col gap-4 px-5 py-6">
            <p className="font-serif text-4xl">{letter.sent ? "Sent" : "New message"}</p>
            <Field id="to" label="To" value={letter.to} />
            <Field id="subject" label="Subject" value={letter.subject} />
            <Field id="body" label="Message" value={letter.body} tall />
            <button
              type="button"
              data-tap="send"
              onClick={() => setLetter((current) => ({ ...current, sent: true }))}
              className="h-12 rounded-full bg-signal text-sm font-medium text-white"
            >
              Send
            </button>
          </div>
        ) : null}

        {app === "sheets" ? (
          <div className="px-4 py-6">
            <p className="px-1 font-serif text-4xl">Sheets</p>
            <div className="mt-4 grid grid-cols-4 gap-1 text-sm">
              {["A", "B", "C", "D"].map((col) => (
                <span key={col} className={`text-center text-xs ${muted}`}>
                  {col}
                </span>
              ))}
              {["1", "2", "3", "4"].flatMap((row) =>
                ["A", "B", "C", "D"].map((col) => {
                  const id = `${col}${row}`;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-tap={`cell-${id}`}
                      onClick={() => setActiveCell(id)}
                      className={`h-12 rounded-lg px-1 text-left tabular-nums ${keyBg} ${activeCell === id ? "ring-2 ring-signal" : ""}`}
                    >
                      {cells[id] ?? ""}
                    </button>
                  );
                }),
              )}
            </div>
          </div>
        ) : null}

        {app === "market" ? (
          <div className="px-5 py-6">
            <p className="font-serif text-4xl">Market</p>
            <p className={`mt-1 text-sm ${muted}`}>{cart.length ? `Cart · ${cart.join(", ")}` : "Cart is empty"}</p>
            <ul className="mt-5 flex flex-col gap-2">
              {GOODS.map((good) => (
                <li key={good.id}>
                  <button
                    type="button"
                    data-tap={`item-${good.id}`}
                    onClick={() => setCart((current) => (current.includes(good.name) ? current : [...current, good.name]))}
                    className={`flex h-16 w-full items-center justify-between rounded-2xl px-4 ${keyBg}`}
                  >
                    <span>{good.name}</span>
                    <span className={muted}>{good.price}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {app === "camera" ? (
          <div className="p-4">
            <p className="font-serif text-4xl">Camera</p>
            <video ref={videoRef} autoPlay playsInline muted className="mt-4 aspect-[3/4] w-full rounded-2xl bg-black object-cover" />
          </div>
        ) : null}
      </div>

      <div className="shrink-0 px-5 pt-3 pb-6">
        {phrase ? <p className="truncate text-center font-serif text-2xl">{phrase}</p> : null}
        {note ? <p className="mt-1 text-center text-sm text-muted">{note}</p> : null}
        <form
          className="mt-3"
          onSubmit={(event) => {
            event.preventDefault();
            const input = event.currentTarget.elements.namedItem("command");
            const value = input instanceof HTMLInputElement ? input.value.trim() : "";
            if (!value) return;
            if (input instanceof HTMLInputElement) input.value = "";
            runRef.current(value);
          }}
        >
          <input
            name="command"
            enterKeyHint="go"
            autoComplete="off"
            placeholder="Or type a command"
            className="w-full border-b border-fg/15 bg-transparent py-2 text-center text-base outline-none placeholder:text-muted"
          />
        </form>
        <button
          type="button"
          aria-pressed={listening}
          onClick={toggleListen}
          className={`tell-button mx-auto mt-4 grid h-16 w-full max-w-xs place-items-center rounded-full bg-fg text-bg ${listening ? "tell-live" : ""}`}
        >
          <span className="font-serif text-2xl">{listening ? "Listening" : "Tell me"}</span>
        </button>
      </div>

      {finger ? (
        <div
          className="finger pointer-events-none absolute z-20 size-11 rounded-full border-2 border-signal bg-signal/35"
          style={{
            left: finger.x,
            top: finger.y,
            transform: `translate(-50%, -50%) scale(${finger.down ? 0.82 : 1})`,
          }}
        />
      ) : null}
    </main>
  );
}

function AppIcon({
  id,
  label,
  icon,
  onOpen,
}: {
  id: Exclude<PhoneApp, "home">;
  label: string;
  icon: ReactNode;
  onOpen: (app: PhoneApp) => void;
}) {
  return (
    <button type="button" data-tap={`app-${id}`} onClick={() => onOpen(id)} className="flex flex-col items-center gap-2">
      <span className="grid size-16 place-items-center rounded-3xl bg-fg text-bg">{icon}</span>
      <span className="text-sm">{label}</span>
    </button>
  );
}

function Toggle({
  id,
  label,
  on,
  muted,
  onToggle,
}: {
  id: string;
  label: string;
  on: boolean;
  muted: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-tap={`toggle-${id}`}
      onClick={onToggle}
      className="mt-4 flex h-14 items-center justify-between border-b border-current/10"
    >
      <span>{label}</span>
      <span className={`text-sm ${on ? "text-signal" : muted}`}>{on ? "On" : "Off"}</span>
    </button>
  );
}

function Field({ id, label, value, tall }: { id: string; label: string; value: string; tall?: boolean }) {
  return (
    <div data-tap={`field-${id}`} className={tall ? "min-h-28" : ""}>
      <p className="text-xs tracking-widest uppercase opacity-60">{label}</p>
      <p className="mt-1 text-lg">{value || " "}</p>
    </div>
  );
}
