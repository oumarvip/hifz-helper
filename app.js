const API = "https://api.quran.com/api/v4";
const WORD_CDN = "https://audio.qurancdn.com/";
const RECITERS = {
  "Mishary Alafasy": "Alafasy_128kbps",
  "Husary (clear, slow)": "Husary_128kbps",
  "Abdul Basit": "Abdul_Basit_Murattal_192kbps",
  "Minshawi": "Minshawy_Murattal_128kbps",
};
const DATA = "hifz-data-v1", AUDIO = "hifz-audio-v1";
const $ = id => document.getElementById(id);
const S = Object.assign(
  { page: 1, reciter: "Mishary Alafasy", repeat: 1, speed: "1", auto: false, words: true,
    dark: matchMedia("(prefers-color-scheme: dark)").matches },
  JSON.parse(localStorage.getItem("settings") || "{}")
);
const save = () => localStorage.setItem("settings", JSON.stringify(S));
const st = { mode: "ayah", token: 0, cur: null, chapters: [], verses: [] };

function applyTheme() {
  document.documentElement.dataset.theme = S.dark ? "dark" : "light";
  $("themeBtn").textContent = S.dark ? "☀️" : "🌙";
  document.querySelector('meta[name=theme-color]').content = S.dark ? "#101512" : "#2f7251";
}

async function getJSONCache(key) {
  const c = await caches.open(DATA);
  const r = await c.match(new URL(key, location).href);
  return r ? r.json() : null;
}
async function putJSONCache(key, obj) {
  const c = await caches.open(DATA);
  await c.put(new URL(key, location).href,
    new Response(JSON.stringify(obj), { headers: { "Content-Type": "application/json" } }));
}
async function fetchRetry(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
      err = new Error("HTTP " + r.status);
    } catch (e) { err = e; }
    await new Promise(r => setTimeout(r, 400 * (i + 1)));
  }
  throw err;
}

async function getChapters() {
  let c = await getJSONCache("__data/chapters");
  if (c) return c;
  const j = await (await fetchRetry(API + "/chapters")).json();
  c = j.chapters.map(x => ({
    id: x.id, name: x.name_simple, ar: x.name_arabic, pages: x.pages, n: x.verses_count,
  }));
  await putJSONCache("__data/chapters", c);
  return c;
}
async function getPage(p) {
  const key = "__data/page/" + p;
  let v = await getJSONCache(key);
  if (v) return v;
  const j = await (await fetchRetry(
    `${API}/verses/by_page/${p}?words=true&word_fields=text_uthmani&per_page=50`)).json();
  v = j.verses.map(x => {
    const [s, a] = x.verse_key.split(":").map(Number);
    return {
      s, a,
      words: x.words.map(w => ({
        t: w.text_uthmani,
        audio: w.audio_url ? WORD_CDN + w.audio_url.replace(/^\//, "") : null,
      })),
    };
  });
  await putJSONCache(key, v);
  return v;
}

const pad = (n, l) => String(n).padStart(l, "0");
const ayahUrl = (s, a) =>
  `https://everyayah.com/data/${RECITERS[S.reciter]}/${pad(s, 3)}${pad(a, 3)}.mp3`;

async function audioSrc(url) {
  try {
    const c = await caches.open(AUDIO);
    const r = await c.match(url);
    if (r && r.type !== "opaque") return URL.createObjectURL(await r.blob());
  } catch (e) {}
  return url;
}
async function saveAudio(url) {
  const c = await caches.open(AUDIO);
  if (await c.match(url)) return;
  const r = await fetch(url, { mode: "cors" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  await c.put(url, r);
}

function stopAll() {
  st.token++;
  if (st.cur) { st.cur.a.pause(); st.cur.res(); st.cur = null; }
  document.querySelectorAll(".hl,.hw").forEach(e => e.classList.remove("hl", "hw"));
}
async function playUrl(url, my) {
  if (my !== st.token) return;
  const src = await audioSrc(url);
  if (my !== st.token) return;
  await new Promise(res => {
    const a = new Audio(src);
    a.playbackRate = parseFloat(S.speed);
    const done = () => { if (src.startsWith("blob:")) URL.revokeObjectURL(src); res(); };
    st.cur = { a, res: done };
    a.onended = done; a.onerror = done;
    a.play().catch(done);
  });
}
const spans = vi => document.querySelectorAll(`[data-v="${vi}"]`);

async function playAyah(vi) {
  stopAll();
  const my = st.token;
  let i = vi;
  while (i < st.verses.length && my === st.token) {
    const els = spans(i), v = st.verses[i];
    els.forEach(e => e.classList.add("hl"));
    els[0].scrollIntoView({ block: "center", behavior: "smooth" });
    for (let r = 0; r < S.repeat && my === st.token; r++) await playUrl(ayahUrl(v.s, v.a), my);
    if (my !== st.token) return;
    els.forEach(e => e.classList.remove("hl"));
    if (!S.auto) break;
    i++;
  }
}
async function playWord(vi, wi) {
  stopAll();
  const my = st.token;
  const w = st.verses[vi].words[wi];
  if (!w.audio) return;
  const el = spans(vi)[wi];
  el.classList.add("hw");
  await playUrl(w.audio, my);
  if (my === st.token) el.classList.remove("hw");
}

function showMsg(t) {
  $("msg").hidden = !t; $("msg").textContent = t || "";
}
function chapterOfPage(p) {
  let c = st.chapters[0];
  for (const x of st.chapters) if (x.pages[0] <= p) c = x;
  return c;
}

async function render() {
  stopAll();
  const p = S.page;
  $("page").value = p;
  $("text").innerHTML = "";
  showMsg("");
  try {
    st.verses = await getPage(p);
  } catch (e) {
    st.verses = [];
    showMsg("This page needs internet the first time. Use Settings → Download all text to read offline.");
    return;
  }
  const box = $("text");
  st.verses.forEach((v, vi) => {
    if (v.a === 1) {
      const ch = st.chapters.find(c => c.id === v.s);
      if (ch) {
        const h = document.createElement("span");
        h.className = "sname"; h.textContent = "سورة " + ch.ar.replace(/^سورة\s*/, "");
        box.appendChild(h);
      }
    }
    v.words.forEach((w, wi) => {
      const s = document.createElement("span");
      s.className = "w" + (w.audio ? "" : " end");
      s.textContent = w.t + " ";
      s.dataset.v = vi;
      s.onclick = () => (st.mode === "word" ? playWord(vi, wi) : playAyah(vi));
      box.appendChild(s);
    });
  });
  const ch = chapterOfPage(p);
  $("surah").value = ch.id;
  window.scrollTo(0, 0);
  save();
}
function goPage(p) {
  S.page = Math.min(604, Math.max(1, p | 0 || 1));
  render();
}

function buildSurahList() {
  const sel = $("surah"), cur = sel.value;
  sel.innerHTML = "";
  st.chapters.forEach(c => {
    const o = document.createElement("option");
    const done = localStorage.getItem(`dl:${RECITERS[S.reciter]}:${c.id}`) ? " ✓" : "";
    o.value = c.id; o.textContent = `${c.id}. ${c.name}  ${c.ar}${done}`;
    sel.appendChild(o);
  });
  if (cur) sel.value = cur;
}

function prog(done, total, fail) {
  $("dlstatus").textContent = `Downloading ${done}/${total}` + (fail ? ` (${fail} failed)` : "");
}
async function pool(items, limit, fn) {
  let i = 0, done = 0, fail = 0;
  const total = items.length;
  async function worker() {
    while (i < items.length) {
      const it = items[i++];
      try { await fn(it); } catch (e) { fail++; }
      done++; prog(done, total, fail);
    }
  }
  await Promise.all(Array.from({ length: limit }, worker));
  return { total, fail };
}
async function probe(url) {
  try { await saveAudio(url); return true; }
  catch (e) {
    $("dlstatus").textContent =
      "Could not save audio. Check your internet. If it keeps failing, this audio server may not allow offline saving (playing online still works).";
    return false;
  }
}
async function collectWordUrls(p1, p2) {
  const urls = new Set();
  for (let p = p1; p <= p2; p++) {
    $("dlstatus").textContent = `Preparing page ${p}…`;
    const vs = await getPage(p);
    vs.forEach(v => v.words.forEach(w => w.audio && urls.add(w.audio)));
  }
  return [...urls];
}
async function persistAsk() {
  try { await navigator.storage?.persist?.(); } catch (e) {}
}
async function storageInfo() {
  try {
    const e = await navigator.storage.estimate();
    return ` Storage used: ${(e.usage / 1048576).toFixed(0)} MB.`;
  } catch (e) { return ""; }
}
async function downloadSurah() {
  const id = +$("surah").value;
  const ch = st.chapters.find(c => c.id === id);
  await persistAsk();
  const urls = [];
  for (let a = 1; a <= ch.n; a++) urls.push(ayahUrl(id, a));
  if (!(await probe(urls[0]))) return;
  if ($("withWords").checked) {
    try { urls.push(...await collectWordUrls(ch.pages[0], ch.pages[1])); }
    catch (e) { $("dlstatus").textContent = "Need internet to prepare word audio."; return; }
  }
  const r = await pool(urls, 4, saveAudio);
  if (!r.fail) localStorage.setItem(`dl:${RECITERS[S.reciter]}:${id}`, "1");
  buildSurahList();
  $("dlstatus").textContent = r.fail
    ? `Done with ${r.fail} failed files. Try again to finish.`
    : `Saved ${ch.name} for offline use.` + await storageInfo();
}
async function downloadPage() {
  await persistAsk();
  const urls = st.verses.map(v => ayahUrl(v.s, v.a));
  if (!urls.length || !(await probe(urls[0]))) return;
  if ($("withWords").checked)
    st.verses.forEach(v => v.words.forEach(w => w.audio && urls.push(w.audio)));
  const r = await pool(urls, 4, saveAudio);
  $("dlstatus").textContent = r.fail
    ? `Done with ${r.fail} failed files.` : "Saved this page for offline use." + await storageInfo();
}
async function downloadText() {
  await persistAsk();
  const pages = Array.from({ length: 604 }, (_, i) => i + 1);
  const r = await pool(pages, 4, getPage);
  $("dlstatus").textContent = r.fail
    ? `Text saved with ${r.fail} pages missing. Try again.`
    : "All 604 pages saved for offline reading." + await storageInfo();
}
async function removeAudio() {
  if (!confirm("Remove all downloaded audio?")) return;
  await caches.delete(AUDIO);
  Object.keys(localStorage).filter(k => k.startsWith("dl:")).forEach(k => localStorage.removeItem(k));
  buildSurahList();
  $("dlstatus").textContent = "Downloaded audio removed.";
}

function setMode(m) {
  st.mode = m; stopAll();
  $("bA").className = m === "ayah" ? "on" : "";
  $("bW").className = m === "word" ? "on" : "";
}

async function init() {
  applyTheme();
  Object.keys(RECITERS).forEach(r => {
    const o = document.createElement("option"); o.textContent = r; $("reciter").appendChild(o);
  });
  $("reciter").value = S.reciter;
  $("repeat").value = S.repeat; $("repVal").textContent = S.repeat;
  $("speed").value = S.speed;
  $("auto").checked = S.auto; $("withWords").checked = S.words;

  $("themeBtn").onclick = () => { S.dark = !S.dark; applyTheme(); save(); };
  $("prev").onclick = () => goPage(S.page - 1);
  $("next").onclick = () => goPage(S.page + 1);
  $("page").onchange = e => goPage(+e.target.value);
  $("surah").onchange = e => goPage(st.chapters.find(c => c.id === +e.target.value).pages[0]);
  $("reciter").onchange = e => { S.reciter = e.target.value; save(); buildSurahList(); };
  $("repeat").oninput = e => { S.repeat = +e.target.value; $("repVal").textContent = S.repeat; save(); };
  $("speed").onchange = e => { S.speed = e.target.value; save(); };
  $("auto").onchange = e => { S.auto = e.target.checked; save(); };
  $("withWords").onchange = e => { S.words = e.target.checked; save(); };
  $("bA").onclick = () => setMode("ayah");
  $("bW").onclick = () => setMode("word");
  $("stop").onclick = stopAll;
  $("dlSurah").onclick = downloadSurah;
  $("dlPage").onclick = downloadPage;
  $("dlText").onclick = downloadText;
  $("rmAudio").onclick = removeAudio;

  try {
    st.chapters = await getChapters();
  } catch (e) {
    showMsg("Please connect to the internet once to start the app.");
    return;
  }
  buildSurahList();
  await render();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
init();
