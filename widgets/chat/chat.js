const MAX_LINES = 20;
const chatBox = document.getElementById("chat-box");

// TTS settings, kept in sync with the server's tts-*-state broadcasts.
let ttsEnabled = true;
let ttsSpeed = 1.5;
let ttsReadChance = 1;

const SPAM_REPEAT_LIMIT = 3;
const lastCommentByUser = new Map();

function isSpamRepeat(userKey, comment) {
  const prev = lastCommentByUser.get(userKey);
  const count = prev && prev.text === comment ? prev.count + 1 : 1;
  lastCommentByUser.set(userKey, { text: comment, count });
  return count > SPAM_REPEAT_LIMIT;
}

function collapseRepeatsForSpeech(text) {
  const collapsed = (text + " ").replace(
    /(.{1,24}?)\1{2,}/g,
    (_match, group, offset) => group.repeat(offset === 0 ? 2 : 1)
  );
  return text.endsWith(" ") ? collapsed : collapsed.replace(/ $/, "");
}

const BLOCKED_TTS_PATTERN =
  /หี[่-๋]?(?![ก-ฮ])|แตด|[คฆขฅ][่-๋]?ว[่-๋]?ย(?!เขิน)|สั[ดส](?!ส่วน)|เย็ด|เงี่ยน|หำ|ชักว่าว|กระจู๋|มึง|กวนตีน|[ฉช]ิบหาย|เด็กเวร|ซัด|โง่|ปัญญาอ่อน|เ[หช]ี[่้]ย(?!ว|น)|อีดอก|ดอกทอง|(?<!แกง)ก(?:ระ|ะ)หรี่(?!ปั)|ร่าน|ไอ้?สัตว์|ส้นตีน|พ่อง(?!อน|ง|าน)|ไปตาย(?!าย)/;

const BLOCKED_GU_PATTERN = /(?<!ส)กู(?![่-๋]|เกิ|รู|ล|ด)/;
const MENTION_PATTERN = /@\S+/g;

const BLOCKED_LATIN_TTS_PATTERN = /\b(?:hee+|kuy+|kuay+|khuy+|khuay+|kuai|khuai|kvy|kxy|hia+|hiam)\b/i;

const BLOCKED_SPELLED_PATTERN = /(?<![ก-๛])[คฆขฅ][\s.\-_*xX#@!?]+(?:[วw][\s.\-_*xX#@!?]+)?ย(?![ก-๛])/;

function containsBlockedWord(text) {
  const normalized = collapseSpacedSingleChars(text);
  return (
    BLOCKED_TTS_PATTERN.test(text) ||
    BLOCKED_TTS_PATTERN.test(normalized) ||
    BLOCKED_LATIN_TTS_PATTERN.test(normalized) ||
    BLOCKED_SPELLED_PATTERN.test(text) ||
    BLOCKED_GU_PATTERN.test(normalized.replace(MENTION_PATTERN, ""))
  );
}

const MALFORMED_THAI_PATTERN = /[เ-ไ][ัิ-ฺ็-๎]/;

const STACKED_TONE_MARKS_PATTERN = /([่-๋])(?!\1)[่-๋]/;

function isMalformedThai(text) {
  return MALFORMED_THAI_PATTERN.test(text || "") || STACKED_TONE_MARKS_PATTERN.test(text || "");
}

function collapseSpacedSingleChars(text) {
  const tokens = text.split(/\s+/);
  const result = [];
  let i = 0;
  while (i < tokens.length) {
    if (tokens[i].length === 1) {
      let j = i;
      let combined = "";
      while (j < tokens.length && tokens[j].length === 1) {
        combined += tokens[j];
        j++;
      }
      result.push(j - i >= 2 ? combined : tokens[i]);
      i = j;
    } else {
      result.push(tokens[i]);
      i++;
    }
  }
  return result.join(" ");
}

const GAY_WORD_PATTERN = /^(?:เกย์?|เก|gay)$/i;

function containsGayWord(text) {
  const normalized = collapseSpacedSingleChars(text);
  return normalized.split(/\s+/).some((word) => GAY_WORD_PATTERN.test(word));
}

function containsMathSymbolSpam(text) {
  return text.includes("+");
}

const GIBBERISH_SPAM_PATTERN = /(.{2,24}?)\1{2,}/;

function isGibberishSpam(collapsedText) {
  const compact = collapsedText.replace(/\s+/g, "");
  const match = compact.match(GIBBERISH_SPAM_PATTERN);
  return !!match && match[0].length >= 12;
}

const HANDLE_DIGITS_SPOKEN = 3;

const THAI_DIGIT_WORDS = ["ศูนย์", "หนึ่ง", "สอง", "สาม", "สี่", "ห้า", "หก", "เจ็ด", "แปด", "เก้า"];

// 0..999 as Thai words ("200" -> "สองร้อย", "21" -> "ยี่สิบเอ็ด"), so TTS
// reads a handle's number as a number instead of digit by digit.
function thaiNumberWords(n) {
  if (n === 0) return THAI_DIGIT_WORDS[0];
  const hundreds = Math.floor(n / 100);
  const tens = Math.floor(n / 10) % 10;
  const ones = n % 10;
  let words = hundreds ? THAI_DIGIT_WORDS[hundreds] + "ร้อย" : "";
  if (tens) words += (tens === 1 ? "" : tens === 2 ? "ยี่" : THAI_DIGIT_WORDS[tens]) + "สิบ";
  if (ones) words += ones === 1 && n > 1 ? "เอ็ด" : THAI_DIGIT_WORDS[ones];
  return words;
}

function sanitizeNicknameForSpeech(nickname) {
  const raw = (nickname || "").trim();

  const handle = /^@?([\p{L}\p{M}]+(?:[\s._-]+[\p{L}\p{M}]+)*)[\s._-]*(\d+)$/u.exec(raw);
  if (handle) {
    const name = handle[1].replace(/[._-]+/g, " ").replace(/\s+/g, " ").trim();
    return name + " " + thaiNumberWords(Number(handle[2].slice(0, HANDLE_DIGITS_SPOKEN)));
  }

  return raw
    .replace(/[^\p{L}\p{M}\s]+/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

// TikTok @mentions are uniqueIds (ASCII letters, digits, _ and .), so a
// mention stops at the first other character. Default handles ("user" plus
// digits) carry no name worth reading and are dropped.
const SPOKEN_MENTION_PATTERN = /(?<![A-Za-z0-9_.])@[A-Za-z0-9_.]*[A-Za-z0-9_]/g;
const LEADING_MENTIONS_PATTERN = /^(?:\s*@[A-Za-z0-9_.]*[A-Za-z0-9_])+/;
const DEFAULT_HANDLE_PATTERN = /^@user\d+$/i;

const mentionName = (mention) => (DEFAULT_HANDLE_PATTERN.test(mention) ? "" : sanitizeNicknameForSpeech(mention));

// Splits a Comment into what TTS says: mentions at the start become an
// addressee prefix ("ถึง mint200, " or "ถึง mint200 และอีก 2 คน, "), mentions
// in the middle are read as names. body is empty when the Comment was only
// mentions.
function mentionsForSpeech(comment) {
  const leading = (comment.match(LEADING_MENTIONS_PATTERN) || [""])[0];
  const leadingMentions = leading.match(SPOKEN_MENTION_PATTERN) || [];
  const firstName = leadingMentions.map(mentionName).find(Boolean);
  const others = leadingMentions.length - 1;
  const prefix = firstName ? `ถึง ${firstName}${others > 0 ? ` และอีก ${others} คน` : ""}, ` : "";
  const body = comment
    .slice(leading.length)
    .replace(SPOKEN_MENTION_PATTERN, mentionName)
    .replace(/\s+/g, " ")
    .replace(/^[\s,.:;!?-]+/, "")
    .trim();
  return { prefix, body };
}

const GIBBERISH_MIN_LENGTH = 8;
const GIBBERISH_DIGIT_RATIO = 0.5;

function isAlphanumericGibberish(text) {
  const compact = (text || "").replace(/\s+/g, "");
  if (compact.length < GIBBERISH_MIN_LENGTH) return false;
  if (/[\u0E00-\u0E7F]/.test(compact)) return false;
  const digits = (compact.match(/\d/g) || []).length;
  return digits / compact.length >= GIBBERISH_DIGIT_RATIO;
}

// Gift tiers, by the coins of the whole Gift streak: tier 1 is a plain line
// in the chat, tiers 2 and 3 are a card in the same list (see addGiftCard).
// Query string: ?mid= coins for tier 2 (default 100), ?big= for tier 3 (1000).
const pageParams = new URLSearchParams(location.search);
const coinsParam = (key, fallback) => {
  const value = Number(pageParams.get(key));
  return pageParams.has(key) && Number.isFinite(value) && value >= 0 ? value : fallback;
};
const GIFT_MID_COINS = coinsParam("mid", 100);
const GIFT_BIG_COINS = Math.max(GIFT_MID_COINS, coinsParam("big", 1000));
const giftTier = (coins) => (coins >= GIFT_BIG_COINS ? 3 : coins >= GIFT_MID_COINS ? 2 : 1);

// How long a tier 2 / tier 3 Gift card keeps its moving effects (sweep,
// wobble, rays) before settling into a still card. Twenty of them animating
// forever would cost a browser source for nothing.
const GIFT_LIVE_MS = { 2: 5000, 3: 8000 };
const GIFT_LABEL = { 2: "BIG GIFT · ของขวัญชิ้นใหญ่", 3: "MEGA GIFT · ของขวัญสุดพิเศษ" };

// Tier 1: a small burst from the chat's corner. Tiers 2 and 3: from the Gift
// picture on the card (`sourceEl`), so it reads as coming out of it.
function celebrateGift(tier, sourceEl) {
  if (typeof confetti !== "function") return;
  if (tier === 1 || !sourceEl) {
    confetti({
      particleCount: 30,
      spread: 60,
      startVelocity: 38,
      origin: { x: 0.15, y: 0.85 },
      colors: ["#ffd54a", "#ff8a5c", "#ff5b7a", "#7c5cff"],
    });
    return;
  }
  const colors = tier === 3 ? ["#fff1bf", "#f5c451", "#ffd76a", "#ffffff", "#ff8a5c"] : ["#ff8a3d", "#ffc88f", "#ffffff", "#ff5b7a"];
  // Measured at each burst: the card has moved up the list by then.
  const burst = (particleCount, spread, startVelocity) => {
    if (!sourceEl.isConnected) return; // scrolled out of the list already
    const rect = sourceEl.getBoundingClientRect();
    confetti({
      particleCount,
      spread,
      startVelocity,
      colors,
      scalar: 0.8,
      ticks: 160,
      origin: { x: (rect.left + rect.width / 2) / innerWidth, y: (rect.top + rect.height / 2) / innerHeight },
    });
  };
  if (tier === 2) {
    setTimeout(() => burst(50, 75, 30), 350);
  } else {
    setTimeout(() => burst(80, 90, 38), 350);
    setTimeout(() => burst(60, 120, 30), 1100);
    setTimeout(() => burst(60, 120, 30), 2100);
  }
}

const GIFT_CARD_HTML = `
  <div class="gc-sweep-clip"><div class="gc-sweep"></div></div>
  <div class="gc-avatar"><span class="gc-initial"></span></div>
  <div class="gc-text">
    <div class="gc-label">
      <svg viewBox="0 0 24 24"><path d="M12 0 Q12 12 24 12 Q12 12 12 24 Q12 12 0 12 Q12 12 12 0 Z"></path></svg>
      <span class="gc-label-text"></span>
    </div>
    <div class="gc-name"></div>
    <div class="gc-what">ส่ง <b class="gc-gift-name"></b><span class="gc-count"></span></div>
  </div>
  <div class="gc-gift">
    <div class="gc-rays"></div>
    <svg class="gc-gift-fallback" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="8" width="18" height="4" rx="1"></rect>
      <path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-4-6-4-5-1 .5 1.2 2.5 1 5 1zm0 0c1.5-4 6-4 5-1-.5 1.2-2.5 1-5 1z"></path>
    </svg>
  </div>
  <div class="gc-coins">
    <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.28"></circle><circle cx="12" cy="12" r="6.5" fill="currentColor"></circle></svg>
    <span class="gc-coin-count"></span>
  </div>`;

// A tier 2 / tier 3 Gift: a card in the chat list instead of a plain line.
// Returns the Gift picture element, for the confetti to come out of.
function addGiftCard(gift, tier) {
  const line = document.createElement("div");
  line.className = `chat-line gift-card t${tier} live`;
  line.innerHTML = GIFT_CARD_HTML;
  const part = (name) => line.querySelector(`.gc-${name}`);

  const nickname = gift.nickname || gift.user || "";
  const count = gift.repeatCount || 1;
  part("name").textContent = nickname;
  part("initial").textContent = (Array.from(nickname)[0] || "?").toUpperCase();
  part("label-text").textContent = GIFT_LABEL[tier];
  part("gift-name").textContent = gift.giftName || "ของขวัญ";
  part("count").textContent = count > 1 ? `×${count.toLocaleString("en-US")}` : "";
  part("coin-count").textContent = (gift.diamondCount || 0).toLocaleString("en-US");

  if (gift.avatarUrl) {
    const avatar = createImg(gift.avatarUrl);
    avatar.onerror = () => avatar.remove(); // the initial underneath shows instead
    part("avatar").appendChild(avatar);
  }
  const picture = part("gift");
  if (gift.giftImage) {
    const img = createImg(gift.giftImage);
    img.onload = () => picture.classList.add("has-img");
    img.onerror = () => img.remove();
    picture.appendChild(img);
  }

  pushLine(chatBox, line, MAX_LINES);
  setTimeout(() => line.classList.remove("live"), GIFT_LIVE_MS[tier]);
  return picture;
}

// TikTok and YouTube chat share this overlay; a small icon before the name
// says which one a line came from -- a music note for TikTok, a play button
// for YouTube. Drawn here as simple shapes, not the official logo files.
const PLATFORM_ICONS = {
  tiktok:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 1.5h2.3c.2 1.6 1.2 2.7 2.7 2.9v2.3c-1 0-1.9-.3-2.7-.8v4.6a3.9 3.9 0 1 1-3.9-3.9c.2 0 .4 0 .6.1v2.4a1.6 1.6 0 1 0 1 1.5z"/></svg>',
  youtube:
    '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="0.5" y="3" width="15" height="10" rx="3"/><path class="play" d="M6.5 5.6v4.8L10.6 8z"/></svg>',
};

function platformIcon(platform) {
  const key = platform === "youtube" ? "youtube" : "tiktok";
  const icon = document.createElement("span");
  icon.className = `platform-icon platform-${key}`;
  icon.innerHTML = PLATFORM_ICONS[key];
  return icon;
}

function addChatLine(nickname, comment, avatarUrl, platform) {
  // Platform icon hidden for now; swap null back to platformIcon(platform) to show it.
  // const { line, bubble } = buildLine("", "@" + nickname, avatarUrl, platformIcon(platform));
  const { line, bubble } = buildLine("", "@" + nickname, avatarUrl, null);
  line.querySelector(".nickname").textContent += " :";
  bubble.innerHTML = `<span class="comment">${escapeHtml(comment)}</span>`;
  pushLine(chatBox, line, MAX_LINES);
}

function addEmoteLine(nickname, emoteImages, avatarUrl, platform) {
  // Platform icon hidden for now; swap null back to platformIcon(platform) to show it.
  // const { line, bubble } = buildLine("emote-line", "@" + nickname, avatarUrl, platformIcon(platform));
  const { line, bubble } = buildLine("emote-line", "@" + nickname, avatarUrl, null);
  line.querySelector(".nickname").textContent += " :";
  for (const src of emoteImages) {
    const img = createImg(src, "emote-image");
    img.onerror = () => {
      img.remove();
      if (!bubble.querySelector(".emote-image")) line.remove();
    };
    bubble.appendChild(img);
  }
  pushLine(chatBox, line, MAX_LINES);
}

// A tier 1 Gift: the plain line. Tiers 2 and 3 use addGiftCard instead.
function addGiftLine(gift) {
  const { line, bubble } = buildLine("gift-line", "@" + gift.nickname, gift.avatarUrl, null);
  const times = gift.repeatCount > 1 ? ` <span class="gift-count">x${gift.repeatCount}</span>` : "";
  bubble.innerHTML = `<span class="comment">ส่ง ${escapeHtml(gift.giftName)}${times}</span>`;
  if (gift.giftImage) {
    const thumb = createImg(gift.giftImage, "gift-thumb");
    thumb.onerror = () => thumb.remove();
    bubble.appendChild(thumb);
  }
  pushLine(chatBox, line, MAX_LINES);
}

const setWsStatus = attachStatusIndicator();

function reportToLiveLog(report) {
  ws.send({ type: "overlay-log", page: location.pathname, ...report });
}

const ws = connectWS((data) => {
  try {
    handleWsMessage(data);
    if (data.logId) reportToLiveLog({ event: "rendered", logId: data.logId, lines: chatBox.children.length });
  } catch (err) {
    console.error("[chat] handler threw for", JSON.stringify(data), err);
    reportToLiveLog({ event: "handler-error", logId: data.logId, error: String(err && err.message) });
  }
}, (connected) => {
  setWsStatus(connected);
  if (connected) reportToLiveLog({ event: "hello", size: `${innerWidth}x${innerHeight}`, userAgent: navigator.userAgent });
});

function handleWsMessage(data) {
  if (data.type === "tts-enabled-state") {
    ttsEnabled = data.enabled;
    if (!ttsEnabled) stopSpeaking();
    return;
  }

  if (data.type === "tts-speed-state") {
    ttsSpeed = data.speed;
    return;
  }

  if (data.type === "tts-read-chance-state") {
    ttsReadChance = data.chance;
    return;
  }

  if (data.type === "gift") {
    const tier = giftTier(data.diamondCount || 0);
    if (tier === 1) {
      addGiftLine(data);
      celebrateGift(1);
    } else {
      celebrateGift(tier, addGiftCard(data, tier));
    }
    const times = data.repeatCount > 1 ? ` ${data.repeatCount} ชิ้น` : "";
    const gifterName = sanitizeNicknameForSpeech(data.nickname);
    speak(`ขอบคุณ ${gifterName} ที่ส่ง ${data.giftName}${times}`.replace(/\s+/g, " "), { keep: true });
    return;
  }

  if (data.type === "member") return;

  if (data.type === "emote") {
    addEmoteLine(data.nickname, data.emoteImages || [], data.avatarUrl, data.platform);
    return;
  }

  if (data.type !== "chat") return;
  addChatLine(data.nickname, data.comment, data.avatarUrl, data.platform);
  const userKey = data.user || data.nickname;
  const { prefix, body } = mentionsForSpeech(data.comment);
  const collapsedComment = collapseRepeatsForSpeech(body);
  const skipReasons = [];
  if (!body) skipReasons.push("mention-only");
  if (isSpamRepeat(userKey, data.comment)) skipReasons.push("spam-repeat");
  if (containsBlockedWord(data.comment)) skipReasons.push("blocked-word");
  if (containsGayWord(data.comment)) skipReasons.push("gay-word");
  if (isMalformedThai(data.comment)) skipReasons.push("malformed-thai");
  if (containsMathSymbolSpam(data.comment)) skipReasons.push("math-symbol-spam");
  if (isGibberishSpam(collapsedComment)) skipReasons.push("gibberish-spam");
  if (isAlphanumericGibberish(body)) skipReasons.push("alphanumeric-gibberish");
  if (data.isSongRequest) skipReasons.push("song-request");
  // Rolled last so the log only blames chance for Comments that would
  // otherwise have been read.
  if (!skipReasons.length && Math.random() >= ttsReadChance) skipReasons.push("read-chance");
  if (skipReasons.length) {
    console.warn("[tts] skipped", JSON.stringify({ nickname: data.nickname, user: data.user, comment: data.comment, userKey, skipReasons }));
  } else {
    speak(prefix + collapsedComment);
  }
}

const TTS_CHUNK_LIMIT = 200;
const TTS_VOLUME = 0.4;
// A busy chat is read late, not never: each line takes a couple of seconds to
// say, so without a limit the voice falls further and further behind the
// screen. Two limits keep it close -- a Comment that has waited longer than
// TTS_MAX_WAIT_MS is skipped when its turn comes, and past TTS_MAX_QUEUE
// waiting Comments the oldest one is dropped. Gift thanks are exempt from
// both: a viewer who paid always gets heard.
const TTS_MAX_QUEUE = 8;
const TTS_MAX_WAIT_MS = 20000;
const speakQueue = []; // { chunks, at, keep }
let isSpeaking = false;
let currentAudio = null;
let cancelCurrentWatchdog = null;

// The next chunk's audio, requested while the current one is still playing so
// there's no silent gap for the round-trip between lines. One slot only.
let prefetched = null; // { url, audio }

const ttsUrl = (chunk) => "/tts?text=" + encodeURIComponent(chunk);

function discardPrefetch() {
  if (!prefetched) return;
  // Dropping the src aborts the download instead of leaving it to finish.
  prefetched.audio.removeAttribute("src");
  prefetched.audio.load();
  prefetched = null;
}

// fromQueue: it's the head of speakQueue rather than the next chunk of the
// line being read -- the only kind a Gift cutting in is allowed to replace.
function prefetch(url, fromQueue) {
  if (!url || (prefetched && prefetched.url === url)) return;
  discardPrefetch();
  const audio = new Audio();
  audio.preload = "auto";
  audio.src = url;
  prefetched = { url, audio, fromQueue };
}

// The prefetched audio if it's the one wanted, otherwise a fresh request.
function takeAudio(url) {
  if (prefetched && prefetched.url === url && !prefetched.audio.error) {
    const { audio } = prefetched;
    prefetched = null;
    return audio;
  }
  discardPrefetch();
  return new Audio(url);
}

function speak(text, { keep = false } = {}) {
  if (!ttsEnabled) return;
  const chunks = splitForTts(text, TTS_CHUNK_LIMIT);
  if (!chunks.length) return;
  const item = { chunks, at: Date.now(), keep };
  // Gift thanks cut ahead of every waiting Comment (but behind earlier Gifts,
  // which are all at the front already), so a fast chat can't bury them. The
  // line being read right now still finishes first.
  const firstComment = speakQueue.findIndex((queued) => !queued.keep);
  if (keep && firstComment !== -1) {
    speakQueue.splice(firstComment, 0, item);
  } else {
    speakQueue.push(item);
  }
  if (speakQueue.filter((queued) => !queued.keep).length > TTS_MAX_QUEUE) {
    const [dropped] = speakQueue.splice(speakQueue.findIndex((queued) => !queued.keep), 1);
    console.warn("[tts] dropped (queue full)", dropped.chunks.join(" "));
  }
  if (!isSpeaking) {
    processQueue();
  } else if (!prefetched || prefetched.fromQueue) {
    // Either nothing was queued behind the line being read until now, or the
    // head of the queue just changed (a Gift cut in, or the cap dropped it).
    prefetch(ttsUrl(speakQueue[0].chunks[0]), true);
  }
}

function stopSpeaking() {
  speakQueue.length = 0;
  discardPrefetch();
  if (cancelCurrentWatchdog) {
    cancelCurrentWatchdog();
    cancelCurrentWatchdog = null;
  }
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio = null;
  }
  isSpeaking = false;
}

function processQueue() {
  while (speakQueue.length && !speakQueue[0].keep && Date.now() - speakQueue[0].at > TTS_MAX_WAIT_MS) {
    console.warn("[tts] dropped (waited too long)", speakQueue.shift().chunks.join(" "));
  }
  if (speakQueue.length === 0) {
    isSpeaking = false;
    discardPrefetch();
    return;
  }
  isSpeaking = true;
  playChunks(speakQueue.shift().chunks, 0, processQueue);
}

function splitForTts(text, maxLen) {
  const chunks = [];
  let rest = text;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf(" ", maxLen);
    if (cut <= 0) cut = maxLen;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

const TTS_CHUNK_TIMEOUT_MS = 20000;

function playChunks(chunks, i, onDone) {
  if (i >= chunks.length) {
    onDone();
    return;
  }
  const audio = takeAudio(ttsUrl(chunks[i]));
  audio.volume = TTS_VOLUME;
  audio.playbackRate = ttsSpeed;
  currentAudio = audio;
  if (i + 1 < chunks.length) {
    prefetch(ttsUrl(chunks[i + 1]), false);
  } else if (speakQueue.length) {
    prefetch(ttsUrl(speakQueue[0].chunks[0]), true);
  }

  let settled = false;
  const watchdog = setTimeout(() => {
    if (settled) return;
    console.warn("TTS chunk timed out, ข้ามท่อนนี้ไป:", chunks[i]);
    next();
  }, TTS_CHUNK_TIMEOUT_MS);
  cancelCurrentWatchdog = () => {
    settled = true;
    clearTimeout(watchdog);
  };

  const next = () => {
    if (settled) return;
    settled = true;
    clearTimeout(watchdog);
    cancelCurrentWatchdog = null;
    audio.onended = null;
    audio.onerror = null;
    playChunks(chunks, i + 1, onDone);
  };
  audio.onended = next;
  audio.onerror = () => {
    console.warn("TTS โหลดเสียงไม่สำเร็จ ข้ามท่อนนี้ไป:", chunks[i]);
    next();
  };
  audio.play().catch((err) => {
    console.warn("audio.play() ถูกบล็อก:", err.name, err.message);
    next();
  });
}
