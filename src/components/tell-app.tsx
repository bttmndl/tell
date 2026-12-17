import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useServerFn } from "@tanstack/react-start";
import {
  BookUser,
  Check,
  ExternalLink,
  Flashlight,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  SAMPLE_CONTACTS,
  appById,
  emailAddress,
  formatPhone,
  interpret,
  isExactOpen,
  launchFor,
  phoneNumber,
  resolveContact,
  shouldAutoLaunch,
  type Contact,
  type Draft,
  type Intent,
  type Launch,
} from "@/lib/commands";
import { interpretWithGrok } from "@/lib/ask-tell";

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

const CONTACTS_KEY = "tell.contacts";
const NOTES_KEY = "tell.notes";

type Note = { id: string; text: string; at: number };
type TimerState = { endsAt: number; label: string };

function speechCtor(): (new () => SpeechEngine) | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => SpeechEngine;
    webkitSpeechRecognition?: new () => SpeechEngine;
  };
  return host.SpeechRecognition ?? host.webkitSpeechRecognition ?? null;
}

function materialize(phrase: string, draft: Draft): Intent {
  const intent = interpret(phrase, draft);
  if (intent.kind === "send") {
    if (draft) return { ...draft, send: true };
    return {
      kind: "unsupported",
      detail: "Nothing is ready to send. Say who it’s for first.",
    };
  }
  return intent;
}

function openLaunch(launch: Launch): boolean {
  if (launch.mode === "system") {
    window.location.assign(launch.href);
    return true;
  }
  const opened = window.open(launch.href, "_blank");
  if (!opened) return false;
  opened.opener = null;
  return true;
}

function clockText(date: Date): string {
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function formatRemaining(total: number): string {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function TellApp() {
  const ask = useServerFn(interpretWithGrok);
  const [contacts, setContacts] = useState<Contact[]>(SAMPLE_CONTACTS);
  const [notes, setNotes] = useState<Note[]>([]);
  const [ready, setReady] = useState(false);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [supported, setSupported] = useState(true);
  const [micError, setMicError] = useState<string | null>(null);
  const [phrase, setPhrase] = useState("");
  const [intent, setIntent] = useState<Intent | null>(null);
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [openedKey, setOpenedKey] = useState<string | null>(null);
  const [timer, setTimer] = useState<TimerState | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [timerDone, setTimerDone] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [torchOn, setTorchOn] = useState(false);
  const [now, setNow] = useState<Date | null>(null);

  const draftRef = useRef<Draft>(null);
  const contactsRef = useRef(contacts);
  const wantRef = useRef(false);
  const genRef = useRef(0);
  const recentLaunch = useRef<{ key: string; at: number } | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const applyRef = useRef<(phrase: string, phase: "preview" | "commit") => void>(() => {});
  const engineRef = useRef<SpeechEngine | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  contactsRef.current = contacts;

  useEffect(() => {
    setContacts(loadJson(CONTACTS_KEY, SAMPLE_CONTACTS));
    setNotes(loadJson(NOTES_KEY, [] as Note[]));
    setSupported(speechCtor() !== null);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts));
  }, [contacts, ready]);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes));
  }, [notes, ready]);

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
      if (interim.trim()) applyRef.current(interim, "preview");
      if (finalText.trim()) applyRef.current(finalText, "commit");
    };
    engine.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        wantRef.current = false;
        setListening(false);
        setMicError("Microphone is blocked. Type it instead.");
        inputRef.current?.focus();
      } else if (event.error === "audio-capture") {
        wantRef.current = false;
        setListening(false);
        setMicError("No microphone found. Type it instead.");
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
        setListening(false);
        wantRef.current = false;
      }
    };
    return () => {
      wantRef.current = false;
      engine.onend = null;
      engineRef.current = null;
      try {
        engine.stop();
      } catch {
        /* already stopped */
      }
    };
  }, []);

  function ensureAudio() {
    if (typeof window === "undefined") return null;
    if (!audioRef.current) {
      const Ctx = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioRef.current = new Ctx();
    }
    void audioRef.current.resume();
    return audioRef.current;
  }

  function beep() {
    const ctx = audioRef.current;
    if (!ctx) return;
    const start = ctx.currentTime + 0.02;
    for (let index = 0; index < 3; index += 1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      osc.connect(gain);
      gain.connect(ctx.destination);
      const at = start + index * 0.28;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.18, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
      osc.start(at);
      osc.stop(at + 0.2);
    }
  }

  function tryLaunch(next: Intent) {
    const launch = launchFor(next, contactsRef.current);
    if (!launch) {
      setBlocked(false);
      setOpenedKey(null);
      return;
    }
    const recent = recentLaunch.current;
    if (recent && recent.key === launch.href && Date.now() - recent.at < 4000) return;
    const didOpen = openLaunch(launch);
    recentLaunch.current = { key: launch.href, at: Date.now() };
    setOpenedKey(didOpen ? launch.href : null);
    setBlocked(!didOpen);
  }

  function commitIntent(next: Intent, spoken: string) {
    setIntent(next);
    setPhrase(spoken);
    setPending(false);
    if (next.kind === "email") {
      draftRef.current = {
        kind: "email",
        to: next.to,
        subject: next.subject,
        body: next.body,
      };
    } else if (next.kind !== "unsupported") {
      draftRef.current = null;
    }
    if (next.kind === "timer") {
      setTimer({ endsAt: Date.now() + next.seconds * 1000, label: next.label });
      setTimerDone(false);
      setRemaining(next.seconds);
    }
    if (next.kind === "note" && next.text) {
      setNotes((current) =>
        [{ id: `n-${Date.now()}`, text: next.text, at: Date.now() }, ...current].slice(0, 20),
      );
    }
    if (shouldAutoLaunch(next)) tryLaunch(next);
  }

  applyRef.current = (spokenRaw, phase) => {
    const spoken = spokenRaw.trim();
    if (!spoken) return;
    const next = materialize(spoken, draftRef.current);
    setPhrase(spoken);
    setIntent(next);
    if (phase === "preview") return;
    if (next.kind === "none" && spoken.split(/\s+/).length >= 3) {
      const token = genRef.current + 1;
      genRef.current = token;
      setPending(true);
      void ask({ data: { text: spoken } })
        .then((result) => {
          if (genRef.current !== token) return;
          if (!result.ok) {
            setPending(false);
            setIntent({
              kind: "unsupported",
              detail: "Try “open Gmail”, “call Mom”, or “text Alex saying I’m on the way”.",
            });
            return;
          }
          commitIntent(result.intent, spoken);
        })
        .catch(() => {
          if (genRef.current !== token) return;
          setPending(false);
          setIntent({
            kind: "unsupported",
            detail: "I didn’t catch a command. Say the app, the person, or the timer.",
          });
        });
      return;
    }
    genRef.current += 1;
    commitIntent(next, spoken);
  };

  useEffect(() => {
    if (!listening || !isExactOpen(phrase)) return;
    const next = interpret(phrase);
    if (next.kind !== "open") return;
    const timerId = window.setTimeout(() => tryLaunch(next), 280);
    return () => window.clearTimeout(timerId);
  }, [phrase, listening]);

  useEffect(() => {
    if (!timer || timerDone) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((timer.endsAt - Date.now()) / 1000));
      setRemaining(left);
      if (left <= 0) setTimerDone(true);
    }, 200);
    return () => window.clearInterval(id);
  }, [timer, timerDone]);

  useEffect(() => {
    if (!timerDone) return;
    beep();
  }, [timerDone]);

  const cameraFacing = intent?.kind === "camera" ? intent.facing : null;
  useEffect(() => {
    if (!cameraFacing) {
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = null;
      return;
    }
    let cancelled = false;
    setMediaError(null);
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: cameraFacing }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
      })
      .catch(() => {
        if (!cancelled) setMediaError("The camera didn’t open. Allow it, or type another command.");
      });
    return () => {
      cancelled = true;
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = null;
    };
  }, [cameraFacing]);

  const wantsTorch = intent?.kind === "flashlight" ? intent.on : null;
  useEffect(() => {
    if (wantsTorch === null) return;
    let cancelled = false;
    if (!wantsTorch) {
      mediaRef.current?.getTracks().forEach((track) => track.stop());
      mediaRef.current = null;
      setTorchOn(false);
      return;
    }
    setMediaError(null);
    void navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (stream) => {
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        mediaRef.current = stream;
        const track = stream.getVideoTracks()[0];
        await track.applyConstraints({
          advanced: [{ torch: true } as unknown as MediaTrackConstraintSet],
        });
        if (!cancelled) setTorchOn(true);
      })
      .catch(() => {
        if (!cancelled) {
          setTorchOn(false);
          setMediaError("This browser can’t switch the flashlight on.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [wantsTorch]);

  const showClock = intent?.kind === "clock";
  useEffect(() => {
    if (!showClock) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [showClock]);

  function toggleListen() {
    ensureAudio();
    setMicError(null);
    const engine = engineRef.current;
    if (!engine) {
      setSupported(false);
      setMicError("Voice isn’t available in this browser. Type it instead.");
      inputRef.current?.focus();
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
    try {
      engine.start();
    } catch {
      try {
        engine.stop();
        engine.start();
      } catch {
        wantRef.current = false;
        setListening(false);
        setMicError("Couldn’t start listening. Type it instead.");
      }
    }
  }

  return (
    <main className="mx-auto flex h-dvh w-full max-w-md flex-col px-6">
      <header className="flex h-14 shrink-0 items-center justify-between">
        <p className="font-serif text-2xl italic leading-none text-fg">Tell</p>
        <button
          type="button"
          className="grid size-11 place-items-center rounded-full text-fg transition-transform duration-150 ease-out active:scale-[0.96]"
          aria-label="People"
          onClick={() => setPeopleOpen(true)}
        >
          <BookUser strokeWidth={1.75} />
        </button>
      </header>

      <section className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2" aria-live="polite">
        {phrase || intent ? (
          <div className="flex flex-col gap-5">
            {phrase ? (
              <p className="text-pretty font-serif text-4xl leading-tight text-fg">{phrase}</p>
            ) : null}
            {micError ? <p className="text-sm text-muted">{micError}</p> : null}
            {listening && !phrase ? <p className="text-sm text-signal">Listening</p> : null}
            <Stage
              intent={intent}
              contacts={contacts}
              notes={notes}
              pending={pending}
              blocked={blocked}
              openedKey={openedKey}
              remaining={remaining}
              timerDone={timerDone}
              timerLabel={timer?.label ?? ""}
              torchOn={torchOn}
              mediaError={mediaError}
              now={now}
              onVideo={(node) => {
                videoRef.current = node;
                if (node && mediaRef.current) node.srcObject = mediaRef.current;
              }}
              onCancelTimer={() => {
                setTimer(null);
                setTimerDone(false);
                setRemaining(0);
              }}
              onDeleteNote={(id) => setNotes((current) => current.filter((note) => note.id !== id))}
            />
          </div>
        ) : (
          <div className="mt-auto flex flex-col gap-3 pb-8">
            {micError ? <p className="text-sm text-muted">{micError}</p> : null}
            {listening ? <p className="text-sm text-signal">Listening</p> : null}
            <p className="max-w-xs font-serif text-2xl leading-snug text-muted">
              Open Gmail and write to Sam about dinner.
            </p>
          </div>
        )}
      </section>

      <div className="flex shrink-0 flex-col items-center gap-4 pb-16">
        <button
          type="button"
          aria-pressed={listening}
          onClick={toggleListen}
          className={`tell-button grid size-52 place-items-center rounded-full bg-fg text-bg transition-transform duration-150 ease-out active:scale-[0.96] sm:size-60 ${listening ? "tell-live" : ""}`}
        >
          <span className="flex flex-col items-center gap-1 px-6 text-center">
            <span className="font-serif text-4xl leading-none">
              {listening ? "Listening" : "Tell me"}
            </span>
            <span className="font-serif text-xl italic leading-none text-bg/70">
              {listening ? "tap to stop" : "what to do"}
            </span>
          </span>
        </button>
        <form
          className="w-full"
          onSubmit={(event) => {
            event.preventDefault();
            const value = inputRef.current?.value ?? "";
            if (!value.trim()) return;
            ensureAudio();
            applyRef.current(value, "commit");
            if (inputRef.current) inputRef.current.value = "";
          }}
        >
          <label className="sr-only" htmlFor="command">
            Type a command
          </label>
          <input
            id="command"
            ref={inputRef}
            enterKeyHint="go"
            autoComplete="off"
            placeholder={supported ? "Or type a command" : "Type a command"}
            className="w-full border-b border-fg/15 bg-transparent py-3 text-center text-base text-fg outline-none placeholder:text-muted focus-visible:border-fg"
          />
        </form>
      </div>

      <PeopleDialog
        open={peopleOpen}
        contacts={contacts}
        onOpenChange={setPeopleOpen}
        onChange={setContacts}
      />
    </main>
  );
}

function Stage(props: {
  intent: Intent | null;
  contacts: Contact[];
  notes: Note[];
  pending: boolean;
  blocked: boolean;
  openedKey: string | null;
  remaining: number;
  timerDone: boolean;
  timerLabel: string;
  torchOn: boolean;
  mediaError: string | null;
  now: Date | null;
  onVideo: (node: HTMLVideoElement | null) => void;
  onCancelTimer: () => void;
  onDeleteNote: (id: string) => void;
}) {
  const { intent } = props;
  if (props.pending && (!intent || intent.kind === "none")) {
    return (
      <article className="tell-in rounded-3xl bg-surface px-5 py-5">
        <p className="text-sm text-muted">Working that out</p>
      </article>
    );
  }
  if (!intent || intent.kind === "none") return null;

  return (
    <article className="tell-in rounded-3xl bg-surface px-5 py-5">
      <IntentBody {...props} intent={intent} />
    </article>
  );
}

function IntentBody(props: {
  intent: Intent;
  contacts: Contact[];
  notes: Note[];
  blocked: boolean;
  openedKey: string | null;
  remaining: number;
  timerDone: boolean;
  timerLabel: string;
  torchOn: boolean;
  mediaError: string | null;
  now: Date | null;
  onVideo: (node: HTMLVideoElement | null) => void;
  onCancelTimer: () => void;
  onDeleteNote: (id: string) => void;
}) {
  const { intent, contacts } = props;
  const launch = launchFor(intent, contacts);

  if (intent.kind === "unsupported") {
    return <p className="text-pretty text-base text-fg">{intent.detail}</p>;
  }

  if (intent.kind === "clock") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Clock</p>
        <p className="mt-2 font-serif text-6xl leading-none tabular-nums">
          {props.now ? clockText(props.now) : "–"}
        </p>
      </div>
    );
  }

  if (intent.kind === "timer") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">
          {props.timerDone ? "Time" : "Timer"}
        </p>
        <p className="mt-2 font-serif text-6xl leading-none tabular-nums">
          {props.timerDone ? "0:00" : formatRemaining(props.remaining)}
        </p>
        <p className="mt-2 text-sm text-muted">{props.timerLabel}</p>
        {props.timerDone ? null : (
          <button
            type="button"
            onClick={props.onCancelTimer}
            className="mt-4 text-sm text-muted transition-opacity duration-150 hover:opacity-70"
          >
            Cancel
          </button>
        )}
      </div>
    );
  }

  if (intent.kind === "camera") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Camera</p>
        {props.mediaError ? (
          <p className="mt-3 text-sm text-muted">{props.mediaError}</p>
        ) : (
          <video
            ref={props.onVideo}
            autoPlay
            playsInline
            muted
            className="mt-3 aspect-[3/4] w-full rounded-2xl bg-bg object-cover"
          />
        )}
      </div>
    );
  }

  if (intent.kind === "flashlight") {
    return (
      <div className="flex items-center gap-3">
        <Flashlight strokeWidth={1.75} />
        <div>
          <p className="font-serif text-3xl leading-none">
            {props.torchOn ? "Light’s on" : intent.on ? "Turning the light on" : "Light’s off"}
          </p>
          {props.mediaError ? <p className="mt-2 text-sm text-muted">{props.mediaError}</p> : null}
        </div>
      </div>
    );
  }

  if (intent.kind === "note") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Notes</p>
        {intent.text ? (
          <p className="mt-3 font-serif text-2xl leading-snug text-fg">{intent.text}</p>
        ) : null}
        <ul className="mt-4 flex flex-col gap-3">
          {props.notes.length === 0 ? (
            <li className="text-sm text-muted">Say “remind me to buy milk”.</li>
          ) : (
            props.notes.map((note) => (
              <li key={note.id} className="flex items-start justify-between gap-3">
                <span className="text-base text-fg">{note.text}</span>
                <button
                  type="button"
                  aria-label="Delete note"
                  onClick={() => props.onDeleteNote(note.id)}
                  className="grid size-11 shrink-0 place-items-center text-muted"
                >
                  <Trash2 className="size-4" strokeWidth={1.75} />
                </button>
              </li>
            ))
          )}
        </ul>
      </div>
    );
  }

  if (intent.kind === "email") {
    const contact = resolveContact(intent.to, contacts);
    const address = emailAddress(intent.to, contacts);
    const who = contact?.name || intent.to;
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">
          {intent.send ? "Sending" : "Gmail"}
        </p>
        <p className="mt-2 font-serif text-3xl leading-none">New message</p>
        <dl className="mt-4 flex flex-col gap-3">
          <Field label="To" value={who || "Listening for who"} hint={address || undefined} />
          {intent.subject ? <Field label="Subject" value={intent.subject} /> : null}
          {intent.body ? (
            <div>
              <dt className="text-xs text-muted">Message</dt>
              <dd className="mt-1 font-serif text-xl leading-snug text-fg">{intent.body}</dd>
            </div>
          ) : null}
        </dl>
        {launch ? (
          <Handoff launch={launch} blocked={props.blocked} opened={props.openedKey === launch.href} />
        ) : null}
      </div>
    );
  }

  if (intent.kind === "call" || intent.kind === "sms" || intent.kind === "whatsapp") {
    const contact = resolveContact(intent.to, contacts);
    const who = contact?.name || intent.to;
    const phone = phoneNumber(intent.to, contacts);
    const title =
      intent.kind === "call" ? "Calling" : intent.kind === "whatsapp" ? "WhatsApp" : "Message";
    const body = "body" in intent ? intent.body : "";
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">{title}</p>
        <p className="mt-2 font-serif text-4xl leading-none">{who}</p>
        {phone ? <p className="mt-2 text-sm text-muted tabular-nums">{formatPhone(phone)}</p> : (
          <p className="mt-2 text-sm text-muted">Add their number in People.</p>
        )}
        {body ? <p className="mt-3 font-serif text-xl leading-snug">{body}</p> : null}
        {launch ? (
          <Handoff launch={launch} blocked={props.blocked} opened={props.openedKey === launch.href} />
        ) : null}
      </div>
    );
  }

  const title =
    intent.kind === "open"
      ? (appById(intent.app)?.label ?? "App")
      : intent.kind === "play"
        ? intent.service === "spotify"
          ? "Spotify"
          : "YouTube"
        : intent.kind === "navigate"
          ? "Maps"
          : intent.kind === "search"
            ? "Search"
            : intent.kind === "website"
              ? intent.host
              : "Tell";
  const detail =
    intent.kind === "play"
      ? intent.query
      : intent.kind === "navigate" || intent.kind === "search"
        ? intent.query
        : intent.kind === "open"
          ? "Opening now"
          : "";

  return (
    <div>
      <p className="text-xs tracking-widest text-muted uppercase">Now</p>
      <p className="mt-2 font-serif text-4xl leading-none">{title}</p>
      {detail ? <p className="mt-3 text-base text-muted">{detail}</p> : null}
      {launch ? (
        <Handoff launch={launch} blocked={props.blocked} opened={props.openedKey === launch.href} />
      ) : null}
    </div>
  );
}

function Field({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-base text-fg">{value}</dd>
      {hint ? <dd className="text-sm text-muted">{hint}</dd> : null}
    </div>
  );
}

function Handoff({
  launch,
  blocked,
  opened,
}: {
  launch: Launch;
  blocked: boolean;
  opened: boolean;
}) {
  return (
    <div className="mt-5">
      <a
        href={launch.href}
        target={launch.mode === "tab" ? "_blank" : undefined}
        rel="noreferrer"
        className="flex h-12 items-center justify-center gap-2 rounded-full bg-fg px-4 text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.96]"
      >
        {opened ? <Check className="size-4" strokeWidth={2} /> : <ExternalLink className="size-4" strokeWidth={1.75} />}
        {opened ? "Opened" : launch.label}
      </a>
      {blocked && !opened ? (
        <p className="mt-2 text-center text-xs text-muted">Tap to finish opening it on this phone.</p>
      ) : null}
    </div>
  );
}

function PeopleDialog({
  open,
  contacts,
  onOpenChange,
  onChange,
}: {
  open: boolean;
  contacts: Contact[];
  onOpenChange: (open: boolean) => void;
  onChange: (contacts: Contact[]) => void;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");

  function addContact() {
    const trimmed = name.trim();
    if (!trimmed || (!email.trim() && !phone.trim())) return;
    onChange([
      {
        id: `c-${Date.now()}`,
        name: trimmed,
        email: email.trim(),
        phone: phone.trim(),
      },
      ...contacts,
    ]);
    setName("");
    setEmail("");
    setPhone("");
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-bg/80" />
        <Dialog.Content className="fixed inset-x-4 top-16 bottom-4 flex flex-col overflow-y-auto rounded-3xl bg-surface p-5 text-fg">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="font-serif text-3xl leading-none">People</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm text-muted">
                Names you can call, text, or email. Samples use example.com until you change them.
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid size-11 place-items-center rounded-full text-fg" aria-label="Close">
              <X strokeWidth={1.75} />
            </Dialog.Close>
          </div>

          <form
            className="mt-5 flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              addContact();
            }}
          >
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Name"
              aria-label="Name"
              className="w-full rounded-xl border border-fg/15 bg-bg px-3 py-3 text-base text-fg outline-none placeholder:text-muted"
            />
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Email"
              aria-label="Email"
              inputMode="email"
              className="w-full rounded-xl border border-fg/15 bg-bg px-3 py-3 text-base text-fg outline-none placeholder:text-muted"
            />
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="Phone"
              aria-label="Phone"
              inputMode="tel"
              className="w-full rounded-xl border border-fg/15 bg-bg px-3 py-3 text-base text-fg outline-none placeholder:text-muted"
            />
            <button
              type="submit"
              className="flex h-12 items-center justify-center gap-2 rounded-full bg-fg text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.96]"
            >
              <Plus className="size-4" strokeWidth={1.75} />
              Add person
            </button>
          </form>

          <ul className="mt-6 flex flex-col">
            {contacts.map((contact) => (
              <li key={contact.id} className="flex items-center justify-between gap-3 border-t border-fg/10 py-3">
                <div>
                  <p className="text-base text-fg">{contact.name}</p>
                  <p className="text-sm text-muted">
                    {contact.email || formatPhone(contact.phone)}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${contact.name}`}
                  onClick={() => onChange(contacts.filter((item) => item.id !== contact.id))}
                  className="grid size-11 place-items-center text-muted"
                >
                  <Trash2 className="size-4" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
