// Top-donate board: a titled card listing donors a page at a time -- ranks
// 1-5, then 6-10, then back. Rows change like a split-flap board: each row
// flips over in turn and the next page's entry flips down in its place.
// Data from GET /api/leaderboard -> { leaderboard: [{ name, amount }] }.
// Query string:
//   count   -- how many ranks in total (default 10, 1-10)
//   per     -- ranks per page (default 5)
//   seconds -- how long each page stays on screen (default 6, min 3)
//   title   -- heading text (default "จัดอันดับผู้ให้อาหารแมวมากที่สุด")
//   accent  -- hex without '#', colour for the amounts from rank 4 down (default white)
//   demo    -- 1 uses fake data so the source can be positioned in OBS
const POLL_MS = 60000;
// Flip timing; matches the row-out / row-in animations in the CSS.
const FLIP_OUT_MS = 240;
const FLIP_STAGGER_MS = 70;

const params = new URLSearchParams(location.search);
const COUNT = Math.min(10, Math.max(1, Number(params.get("count")) || 10));
const PER = Math.min(COUNT, Math.max(1, Number(params.get("per")) || 5));
const HOLD_MS = Math.max(3, Number(params.get("seconds")) || 6) * 1000;

const rootStyle = document.documentElement.style;
rootStyle.setProperty("--hold", `${HOLD_MS}ms`);
const accentParam = params.get("accent");
if (accentParam && /^[0-9a-f]{3,8}$/i.test(accentParam)) rootStyle.setProperty("--accent", `#${accentParam}`);
if (params.get("title")) document.getElementById("title").textContent = params.get("title");

const cardEl = document.getElementById("card");
const listEl = document.getElementById("list");
const pagerEl = document.getElementById("pager");

// A fixed set of PER rows; pages only swap their contents, so the card never
// changes height and each row can flip on its own.
const rows = Array.from({ length: PER }, () => {
  const li = document.createElement("li");
  for (const cls of ["rank", "name", "amt"]) {
    const span = document.createElement("span");
    span.className = cls;
    li.appendChild(span);
  }
  return li;
});
listEl.replaceChildren(...rows);

let board = [];
let pending = null; // fresh data, applied at the next page flip so nothing jumps mid-display
let page = 0;
let flipTimer = null;
let flipping = false;

function formatAmount(n) {
  // Whole baht stay bare (100฿); anything with satang always shows two places.
  const digits = Number.isInteger(Math.round(n * 100) / 100) ? 0 : 2;
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function sameBoard(a, b) {
  return a.length === b.length && a.every((e, i) => e.name === b[i].name && e.amount === b[i].amount);
}

function pagesIn(list) {
  return Math.ceil(list.length / PER);
}

// Re-adds an animation class so it plays again on an element that already had it.
function retrigger(el, cls) {
  el.classList.remove("enter", "leave", "bump");
  void el.offsetWidth;
  if (cls) el.classList.add(cls);
}

// Writes one entry into a row; no entry leaves the row blank (short last page).
function fillRow(li, entry, rank) {
  li.classList.remove("r1", "r2", "r3");
  li.classList.toggle("blank", !entry);
  const [rankEl, nameEl, amtEl] = li.children;
  if (!entry) {
    rankEl.textContent = nameEl.textContent = amtEl.textContent = "";
    return;
  }
  if (rank <= 3) li.classList.add(`r${rank}`);
  rankEl.textContent = rank <= 3 ? rank : `${rank})`; // top 3 sit on a plate, no ")"
  nameEl.textContent = entry.name;
  amtEl.textContent = `${formatAmount(entry.amount)}฿`;
}

function pageEntries() {
  const start = page * PER;
  return rows.map((_, i) => [board[start + i], start + i + 1]);
}

// Flips every row to the current page, top to bottom. On first show
// (`fromBlank`) there's nothing to flip away, so rows only flip in.
function flipToPage(fromBlank) {
  flipping = true;
  pageEntries().forEach(([entry, rank], i) => {
    const li = rows[i];
    setTimeout(() => {
      if (fromBlank) {
        fillRow(li, entry, rank);
        retrigger(li, "enter");
        return;
      }
      retrigger(li, "leave");
      setTimeout(() => {
        fillRow(li, entry, rank);
        retrigger(li, "enter");
      }, FLIP_OUT_MS);
    }, i * FLIP_STAGGER_MS);
  });
  setTimeout(() => {
    flipping = false;
    if (pending && !flipTimer) flip(); // data that arrived mid-flip on a single page
  }, (PER - 1) * FLIP_STAGGER_MS + (fromBlank ? 0 : FLIP_OUT_MS));
  renderPager();
  schedule();
}

function renderPager() {
  const n = pagesIn(board);
  cardEl.classList.toggle("is-empty", board.length === 0);
  cardEl.classList.toggle("single", n <= 1);
  if (pagerEl.children.length !== n) {
    pagerEl.replaceChildren(...Array.from({ length: n }, () => document.createElement("span")));
  }
  [...pagerEl.children].forEach((d, i) => {
    d.classList.remove("on");
    if (i === page) {
      void d.offsetWidth; // restart the fill even when the same pill stays on
      d.classList.add("on");
    }
  });
}

// Single page with nothing flipping: update in place, popping only the
// amounts that changed.
function refreshInPlace(next) {
  const before = new Map(board.map((e) => [e.name, e.amount]));
  board = next;
  pageEntries().forEach(([entry, rank], i) => {
    fillRow(rows[i], entry, rank);
    retrigger(rows[i], entry && before.get(entry.name) !== entry.amount ? "bump" : null);
  });
  renderPager();
}

function schedule() {
  clearTimeout(flipTimer);
  flipTimer = pagesIn(board) > 1 ? setTimeout(flip, HOLD_MS) : null;
}

function flip() {
  clearTimeout(flipTimer);
  flipTimer = null;
  const wasEmpty = board.length === 0;
  if (pending) {
    board = pending;
    pending = null;
    page = 0; // start again from #1 when the ranking changes
  } else {
    page = (page + 1) % pagesIn(board);
  }
  flipToPage(wasEmpty);
}

function apply(next) {
  if (sameBoard(next, pending || board)) return;
  if (board.length === 0) {
    board = next;
    page = 0;
    flipToPage(true);
  } else if (pagesIn(board) <= 1 && pagesIn(next) <= 1 && !flipping) {
    refreshInPlace(next);
  } else {
    // Wasn't paging yet, so no flip is coming to pick it up.
    pending = next;
    if (!flipTimer && !flipping) flip();
  }
}

async function refresh() {
  try {
    const res = await fetch("/api/leaderboard");
    const data = await res.json();
    apply((data.leaderboard || []).slice(0, COUNT));
  } catch (err) {
    console.error("Failed to load leaderboard:", err.message);
  }
}

if (params.get("demo") === "1") {
  const names = ["nicenathapong", "easydonate", "streamuser", "donator123", "viewer456", "มะปราง", "PloyPloy", "Toy Chan", "kiki_88", "ฟ้าใส"];
  apply([100, 50, 25, 15, 10, 8, 6, 5, 3, 1].slice(0, COUNT).map((amount, i) => ({ name: names[i], amount })));
} else {
  // Same refresh triggers as /top-donate: each donation announced over WS,
  // every (re)connect, and a slow timer as a safety net.
  connectWS(
    (data) => {
      if (data.type === "donation") refresh();
    },
    (connected) => {
      if (connected) refresh();
    }
  );
  refresh();
  setInterval(refresh, POLL_MS);
}
