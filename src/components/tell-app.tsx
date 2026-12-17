import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useServerFn } from "@tanstack/react-start";
import {
  BookUser,
  Flashlight,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  SAMPLE_CONTACTS,
  appById,
  emailAddress,
  evaluateMath,
  formatPhone,
  interpret,
  isExactOpen,
  mapEmbed,
  nativeHref,
  phoneNumber,
  resolveContact,
  shouldAutoLaunch,
  type Contact,
  type Draft,
  type Intent,
  type Platform,
} from "@/lib/commands";
import { interpretWithGrok } from "@/lib/ask-tell";
import { findClip, lookupAnswer, readForecast, type Answer, type Forecast } from "@/lib/phone-lookup";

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

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

function handToPhone(href: string): boolean {
  if (
    !/^(?:tel:|sms:|mailto:|whatsapp:|instagram:|twitter:|spotify:|nflx:|reddit:|slack:|tg:|linkedin:|tiktok:|googledrive:|googledocs:|googlesheets:|youtube:|vnd\.youtube:|com\.amazon\.mobile\.shopping:)/i.test(
      href,
    )
  ) {
    return false;
  }
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.rel = "noreferrer";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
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
  const lookup = useServerFn(lookupAnswer);
  const clips = useServerFn(findClip);
  const forecastFor = useServerFn(readForecast);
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
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [clipId, setClipId] = useState<string | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [extra, setExtra] = useState<"idle" | "loading" | "done">("idle");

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
    const href = nativeHref(next, contactsRef.current, detectPlatform());
    if (!href) {
      setBlocked(false);
      setOpenedKey(null);
      return;
    }
    const recent = recentLaunch.current;
    if (recent && recent.key === href && Date.now() - recent.at < 4000) return;
    const didOpen = handToPhone(href);
    recentLaunch.current = { key: href, at: Date.now() };
    setOpenedKey(didOpen ? href : null);
    setBlocked(false);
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

  const showClock = intent?.kind === "clock" || intent?.kind === "calendar";
  useEffect(() => {
    if (!showClock) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [showClock]);

  const extraKey =
    intent?.kind === "search"
      ? `search:${intent.query}`
      : intent?.kind === "play" && intent.service === "youtube"
        ? `play:${intent.query}`
        : intent?.kind === "weather"
          ? `weather:${intent.place}`
          : "";

  useEffect(() => {
    if (!extraKey || !intent) {
      setExtra("idle");
      return;
    }
    let cancel = false;
    setExtra("loading");
    setAnswer(null);
    setClipId(null);
    setForecast(null);
    const finish = () => {
      if (!cancel) setExtra("done");
    };
    if (intent.kind === "search" && intent.query) {
      void lookup({ data: { query: intent.query } })
        .then((result) => {
          if (!cancel) setAnswer(result);
        })
        .finally(finish);
    } else if (intent.kind === "play" && intent.query) {
      void clips({ data: { query: intent.query } })
        .then((result) => {
          if (!cancel) setClipId(result.id);
        })
        .finally(finish);
    } else if (intent.kind === "weather") {
      const load = (latitude: number | null, longitude: number | null) => {
        void forecastFor({ data: { place: intent.place, latitude, longitude } })
          .then((result) => {
            if (!cancel) setForecast(result);
          })
          .finally(finish);
      };
      if (!intent.place && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => load(pos.coords.latitude, pos.coords.longitude),
          () => finish(),
        );
      } else if (intent.place) {
        load(null, null);
      } else {
        finish();
      }
    } else {
      finish();
    }
    return () => {
      cancel = true;
    };
  }, [clips, extraKey, forecastFor, intent, lookup]);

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
              answer={answer}
              clipId={clipId}
              forecast={forecast}
              extra={extra}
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
              Call Mom. Play a song. What’s the weather.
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
  answer: Answer | null;
  clipId: string | null;
  forecast: Forecast | null;
  extra: "idle" | "loading" | "done";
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
  answer: Answer | null;
  clipId: string | null;
  forecast: Forecast | null;
  extra: "idle" | "loading" | "done";
  onVideo: (node: HTMLVideoElement | null) => void;
  onCancelTimer: () => void;
  onDeleteNote: (id: string) => void;
}) {
  const { intent, contacts } = props;
  const handed = Boolean(props.openedKey);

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
        {intent.send ? (
          <p className="mt-4 text-sm text-muted">
            {handed ? "Handed to Mail on this phone." : "Ready in Mail."}
          </p>
        ) : (
          <p className="mt-4 text-sm text-muted">Say “send it” when the message is ready.</p>
        )}
      </div>
    );
  }

  if (intent.kind === "call" || intent.kind === "sms" || intent.kind === "whatsapp") {
    const contact = resolveContact(intent.to, contacts);
    const who = contact?.name || intent.to || (intent.kind === "call" ? "Phone" : "Messages");
    const phone = phoneNumber(intent.to, contacts);
    const title =
      intent.kind === "call" ? "Phone" : intent.kind === "whatsapp" ? "WhatsApp" : "Messages";
    const body = "body" in intent ? intent.body : "";
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">{title}</p>
        <p className="mt-2 font-serif text-4xl leading-none">{who}</p>
        {phone ? <p className="mt-2 text-sm text-muted tabular-nums">{formatPhone(phone)}</p> : (
          <p className="mt-2 text-sm text-muted">
            {intent.to ? "Add their number in People." : "Say who."}
          </p>
        )}
        {body ? <p className="mt-3 font-serif text-xl leading-snug">{body}</p> : null}
        {intent.kind === "call" ? <Dialer preset={phone} /> : null}
        {handed ? <p className="mt-3 text-sm text-muted">Your phone is doing this.</p> : null}
      </div>
    );
  }

  if (intent.kind === "navigate") {
    const query = intent.query.trim();
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Maps</p>
        <p className="mt-2 font-serif text-3xl leading-none">{query || "Nearby"}</p>
        <iframe
          title={query ? `Map of ${query}` : "Map nearby"}
          src={mapEmbed(query)}
          className="mt-4 aspect-[4/3] w-full rounded-2xl border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
    );
  }

  if (intent.kind === "play") {
    const name = intent.service === "spotify" ? "Spotify" : "YouTube";
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">{name}</p>
        <p className="mt-2 font-serif text-3xl leading-none">{intent.query || name}</p>
        {intent.service === "youtube" && props.clipId && /^[\w-]{11}$/.test(props.clipId) ? (
          <iframe
            title={intent.query || "YouTube"}
            src={`https://www.youtube.com/embed/${props.clipId}?autoplay=1&playsinline=1`}
            className="mt-4 aspect-video w-full rounded-2xl border-0"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <p className="mt-3 text-sm text-muted">
            {props.extra === "loading"
              ? "Starting it"
              : intent.service === "spotify"
                ? handed
                  ? "Playing in Spotify on this phone."
                  : "Spotify plays from the Spotify app on your phone."
                : intent.query
                  ? "That one didn’t start in the player."
                  : "Say what to play."}
          </p>
        )}
      </div>
    );
  }

  if (intent.kind === "search") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Search</p>
        <p className="mt-2 font-serif text-3xl leading-none">{props.answer?.title || intent.query || "Search"}</p>
        <p className="mt-3 text-pretty text-base text-fg">
          {props.extra === "loading"
            ? "Looking that up"
            : props.answer?.extract || (intent.query ? "Nothing short came back." : "Say what to look up.")}
        </p>
      </div>
    );
  }

  if (intent.kind === "weather") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Weather</p>
        {props.forecast ? (
          <>
            <p className="mt-2 font-serif text-6xl leading-none tabular-nums">{props.forecast.temp}°</p>
            <p className="mt-2 text-base text-fg">
              {props.forecast.summary} · {props.forecast.place}
            </p>
            <ul className="mt-4 grid grid-cols-4 gap-2">
              {props.forecast.days.map((day) => (
                <li key={day.label} className="text-center">
                  <p className="text-xs text-muted">{day.label}</p>
                  <p className="mt-1 text-sm tabular-nums">{day.high}°</p>
                  <p className="text-xs text-muted tabular-nums">{day.low}°</p>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="mt-3 text-sm text-muted">
            {props.extra === "loading" ? "Checking the sky" : "Say a city, like weather in Lisbon."}
          </p>
        )}
      </div>
    );
  }

  if (intent.kind === "calculate") {
    return <Calculator expression={intent.expression} result={intent.result} />;
  }

  if (intent.kind === "calendar") {
    return <MonthGrid date={props.now ?? new Date()} />;
  }

  if (intent.kind === "website") {
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Site</p>
        <p className="mt-2 font-serif text-3xl leading-none">{intent.host}</p>
        <iframe
          title={intent.host}
          src={`https://${intent.host}`}
          className="mt-4 h-72 w-full rounded-2xl border-0 bg-bg"
          sandbox="allow-scripts allow-forms allow-same-origin"
          referrerPolicy="no-referrer"
        />
      </div>
    );
  }

  if (intent.kind === "open") {
    const label = appById(intent.app)?.label ?? "App";
    if (intent.app === "gmail") {
      return (
        <div>
          <p className="text-xs tracking-widest text-muted uppercase">Gmail</p>
          <p className="mt-2 font-serif text-3xl leading-none">New message</p>
          <p className="mt-3 text-sm text-muted">Say who it’s for, and what it should say.</p>
        </div>
      );
    }
    return (
      <div>
        <p className="text-xs tracking-widest text-muted uppercase">Now</p>
        <p className="mt-2 font-serif text-4xl leading-none">{label}</p>
        <p className="mt-3 text-sm text-muted">
          {handed ? `${label} is opening on this phone.` : `${label} runs in its own app on your phone.`}
        </p>
      </div>
    );
  }

  return null;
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

function Calculator({ expression, result }: { expression: string; result: number | null }) {
  const [typed, setTyped] = useState(expression);
  useEffect(() => {
    setTyped(expression);
  }, [expression]);
  const solved = result !== null && typed === expression;
  const shown = solved ? String(result) : typed || "0";
  const keys = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "=", "+"];

  function press(key: string) {
    if (key === "=") {
      const math = evaluateMath(typed);
      if (math) setTyped(String(math.result));
      return;
    }
    setTyped((current) => (current === "0" || (solved && /[\d.]/.test(key)) ? key : `${current}${key}`));
  }

  return (
    <div>
      <p className="text-xs tracking-widest text-muted uppercase">Calculator</p>
      <p className="mt-2 truncate text-right font-serif text-5xl leading-none tabular-nums">{shown}</p>
      {solved && expression ? <p className="mt-2 text-right text-sm text-muted">{expression}</p> : null}
      <div className="mt-4 grid grid-cols-4 gap-2">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => press(key)}
            className="h-12 rounded-2xl bg-bg text-lg text-fg transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  );
}

function Dialer({ preset }: { preset: string }) {
  const [digits, setDigits] = useState(preset);
  useEffect(() => {
    setDigits(preset);
  }, [preset]);
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  return (
    <div className="mt-4">
      <p className="text-center font-serif text-2xl tabular-nums">{digits || " "}</p>
      <div className="mt-3 grid grid-cols-3 gap-2">
        {keys.map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setDigits((current) => `${current}${key}`.slice(0, 16))}
            className="h-12 rounded-full bg-bg text-lg transition-transform duration-150 ease-out active:scale-[0.96]"
          >
            {key}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={() => {
          const phone = digits.replace(/[^\d+*#]/g, "");
          if (phone) handToPhone(`tel:${phone}`);
        }}
        className="mt-3 h-12 w-full rounded-full bg-fg text-sm font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.96]"
      >
        Call
      </button>
    </div>
  );
}

function MonthGrid({ date }: { date: Date }) {
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: first }, () => null),
    ...Array.from({ length: count }, (_, index) => index + 1),
  ];
  const today = date.getDate();
  return (
    <div>
      <p className="text-xs tracking-widest text-muted uppercase">Calendar</p>
      <p className="mt-2 font-serif text-4xl leading-none">
        {date.toLocaleDateString([], { month: "long", day: "numeric" })}
      </p>
      <div className="mt-4 grid grid-cols-7 gap-y-2 text-center text-sm">
        {["S", "M", "T", "W", "T", "F", "S"].map((label, index) => (
          <span key={`${label}${index}`} className="text-xs text-muted">
            {label}
          </span>
        ))}
        {cells.map((day, index) => (
          <span
            key={`${day ?? "e"}-${index}`}
            className={
              day === today ? "mx-auto grid size-8 place-items-center rounded-full bg-fg text-bg" : "grid h-8 place-items-center"
            }
          >
            {day ?? ""}
          </span>
        ))}
      </div>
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
