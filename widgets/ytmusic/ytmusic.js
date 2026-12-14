// Now-playing card: current track + the single next one.
// Fed by ytmusic-state (pushed from ytmusic.user.js via server.js). Query string:
//   theme -- one of the shared themes; omit for the default dark + orange look
//   next  -- 0 hides the "next" line (default 1)
//   style -- pill: the old slim pill instead of the default big dark card
//   demo  -- 1 shows a fake track so the source can be positioned in OBS
const params = new URLSearchParams(location.search);
const SHOW_NEXT = params.get("next") !== "0";

if (params.get("theme")) applyCardTheme(params.get("theme")); // shared/themes.js
if (params.get("style") !== "pill") document.body.classList.add("card");

const pillEl = document.getElementById("pill");
const discEl = document.getElementById("disc");
const artImg = document.getElementById("art-img");
const titleEl = document.getElementById("title");
const artistEl = document.getElementById("artist");
const nextEl = document.getElementById("next");
const nextText = document.getElementById("next-text");
const coverEl = document.getElementById("cover");
const coverImg = document.getElementById("cover-img");
const timeEl = document.getElementById("time");
const progressFill = document.getElementById("progress-fill");

let shownTrackKey = null;

artImg.onerror = () => discEl.classList.add("empty");
coverImg.onerror = () => {
  coverEl.classList.add("empty");
  washWithFallback();
};

// Song progress, extrapolated between the userscript's ~5 s heartbeats.
// Anchored to the server's receive time, so a state replayed on (re)connect
// still lands at the right spot. The bar is one linear CSS transition to the
// end of the song (re-aimed on each update), so the compositor moves it and no
// JS runs per frame; only the clock text ticks, once a second.
let playhead = { positionSec: 0, durationSec: 0, paused: true, atMs: 0 };

function formatTime(sec) {
  const s = Math.floor(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function currentPosition() {
  const { positionSec, durationSec, paused, atMs } = playhead;
  const elapsed = paused ? 0 : (Date.now() - atMs) / 1000;
  return Math.min(durationSec, positionSec + elapsed);
}

function updateClock() {
  const { durationSec } = playhead;
  timeEl.textContent = durationSec > 0 ? `${formatTime(currentPosition())} / ${formatTime(durationSec)}` : "";
}

function aimProgress() {
  const { durationSec, paused } = playhead;
  const fill = progressFill.style;
  const pos = durationSec > 0 ? currentPosition() : 0;
  fill.transition = "none";
  fill.transform = `scaleX(${durationSec > 0 ? pos / durationSec : 0})`;
  if (durationSec > 0 && !paused && pos < durationSec) {
    void progressFill.offsetWidth; // commit the jump before transitioning from it
    fill.transition = `transform ${durationSec - pos}s linear`;
    fill.transform = "scaleX(1)";
  }
  updateClock();
}

setInterval(() => {
  if (pillEl.classList.contains("show") && !playhead.paused) updateClock();
}, 1000);

// A title too long for the pill scrolls as a seamless loop: rest at the start,
// slide one full title-width (plus gap) left, which lands on an identical copy,
// so the next rest looks like the start again.
const MARQUEE_SPEED = 40; // px per second
const MARQUEE_PAUSE_MS = 2500;
let marqueeAnim = null;
let marqueeText = null;

function setTitle(text) {
  if (text === marqueeText) return; // heartbeats re-send the same track; don't restart the scroll
  marqueeText = text;
  layoutTitle();
}

function layoutTitle() {
  if (marqueeAnim) {
    marqueeAnim.cancel();
    marqueeAnim = null;
  }
  titleEl.classList.remove("scrolling");
  titleEl.textContent = marqueeText || "";
  if (titleEl.scrollWidth <= titleEl.clientWidth) return;

  const track = document.createElement("span");
  track.className = "marquee-track";
  const first = document.createElement("span");
  first.textContent = marqueeText;
  const copy = first.cloneNode(true);
  copy.setAttribute("aria-hidden", "true");
  track.append(first, copy);
  titleEl.replaceChildren(track);
  titleEl.classList.add("scrolling");

  const distance = first.offsetWidth; // includes the trailing gap from CSS
  const total = (distance / MARQUEE_SPEED) * 1000 + MARQUEE_PAUSE_MS;
  marqueeAnim = track.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(0)", offset: MARQUEE_PAUSE_MS / total },
      { transform: `translateX(-${distance}px)` },
    ],
    { duration: total, iterations: Infinity, easing: "linear" }
  );
}

// Kanit loads after first paint; measuring with the fallback font would get
// the overflow (and the scroll distance) wrong.
document.fonts.ready.then(() => {
  if (marqueeText) layoutTitle();
});

// Tracks without artwork (or whose artwork fails to load) get a generated
// sleeve instead: a two-tone gradient picked from the song's own title, so the
// same song always gets the same colours, with its first letter printed big.
function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function firstLetter(text) {
  const chars = typeof Intl !== "undefined" && Intl.Segmenter
    ? Array.from(new Intl.Segmenter("th", { granularity: "grapheme" }).segment(text), (g) => g.segment)
    : Array.from(text);
  // Thai leading vowels (เ แ โ ใ ไ) say little on their own; use the consonant after.
  const letter = chars.find((c) => /[\p{L}\p{N}]/u.test(c) && !/^[เ-ไ]$/.test(c));
  return letter ? letter.toUpperCase() : "♪";
}

function paintFallbackArt(track) {
  const h = hashString(`${track.title}\u0000${track.artist}`);
  const hueA = h % 360;
  const hueB = (hueA + 35 + ((h >>> 9) % 50)) % 360;
  const a = `hsl(${hueA} 75% 58%)`;
  const b = `hsl(${hueB} 70% 30%)`;
  for (const el of [coverEl, discEl]) {
    el.style.setProperty("--fallback-a", a);
    el.style.setProperty("--fallback-b", b);
  }
  coverEl.dataset.initial = firstLetter(track.title || track.artist || "");
  if (!track.artwork) washWithFallback();
}

// The blurred card wash uses the generated colours when there's no real art.
function washWithFallback() {
  const a = coverEl.style.getPropertyValue("--fallback-a");
  const b = coverEl.style.getPropertyValue("--fallback-b");
  pillEl.style.setProperty("--art", `linear-gradient(135deg, ${a}, ${b})`);
}

function render(state) {
  const track = state.active ? state.track : null;

  if (!track) {
    pillEl.classList.remove("show");
    shownTrackKey = null;
    marqueeText = null; // re-measure on return; nothing can be measured while hidden
    return;
  }

  const key = `${track.title}\u0000${track.artist}`;
  if (key !== shownTrackKey) {
    shownTrackKey = key;
    pillEl.classList.remove("swap");
    void pillEl.offsetWidth; // restart the swap animation
    pillEl.classList.add("swap");
  }

  pillEl.classList.add("show");
  pillEl.classList.toggle("paused", Boolean(state.paused));
  setTitle(track.title); // after .show, so the title has a width to measure against
  artistEl.textContent = track.artist;

  if (track.artwork) {
    if (artImg.src !== track.artwork) {
      artImg.src = track.artwork;
      coverImg.src = track.artwork;
      pillEl.style.setProperty("--art", `url(${JSON.stringify(track.artwork)})`);
    }
    discEl.classList.remove("empty");
    coverEl.classList.remove("empty");
  } else {
    artImg.removeAttribute("src");
    coverImg.removeAttribute("src");
    discEl.classList.add("empty");
    coverEl.classList.add("empty");
  }
  paintFallbackArt(track);

  playhead = {
    positionSec: Number(state.positionSec) || 0,
    durationSec: Number(state.durationSec) || 0,
    paused: Boolean(state.paused),
    atMs: state.receivedAt || Date.now(),
  };
  aimProgress();

  const next = SHOW_NEXT && state.queue && state.queue[0];
  nextEl.classList.toggle("show", Boolean(next));
  nextText.textContent = next ? (next.artist ? `${next.title} — ${next.artist}` : next.title) : "";
}

if (params.get("demo") === "1") {
  render({
    active: true,
    paused: false,
    // Long on purpose, so the demo also previews the title scroll.
    track: { title: "ชื่อเพลงตัวอย่างที่ยาวเกินการ์ด (Official Music Video) feat. ศิลปินรับเชิญ", artist: "ศิลปินตัวอย่าง", artwork: "" },
    queue: [{ title: "เพลงถัดไป 1", artist: "ศิลปิน A", duration: "3:41" }],
    positionSec: 72,
    durationSec: 221,
  });
} else {
  const setWsStatus = attachStatusIndicator();
  connectWS((data) => {
    if (data.type !== "ytmusic-state") return;
    render(data);
  }, setWsStatus);
}
