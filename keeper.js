/* Isle Keeper desk. Needs supabase-config.js loaded first.
   Signs in with a normal Supabase account (email + password).
   The database only lets the registered Isle Keeper use keeper_list / keeper_reply. */

const K_MAX = 1500;
const K_STICKERS = {
    heart: "A6rQs1LuEYRsOYGtRU", plant: "ysE3dOXxJdhvK7z6vC", dino: "Pkl4gaW7ZLvLNKl8Hb",
    strawberry: "TYIBVkg579oxHUzCFG", chill: "lJtzeyJCf9sDB5MhJs"
};
const K_STORE = "isleKeeperSession";

let kSession = null;      // { access_token, refresh_token, expires_at }
let kLetters = [];
let kCurrent = null;

function $(id) { return document.getElementById(id); }
function show(viewId) {
    ["login-view", "desk-view", "reply-view"].forEach(id => { $(id).hidden = (id !== viewId); });
    window.scrollTo(0, 0);
}
function say(id, text) { $(id).textContent = text || ""; }

/* ---------- talking to Supabase ---------- */

function base() { return SUPABASE_URL.replace(/\/+$/, ""); }

async function post(path, body, token) {
    const headers = { "Content-Type": "application/json", "apikey": SUPABASE_KEY };
    if (token) headers["Authorization"] = "Bearer " + token;
    let response;
    try {
        response = await fetch(base() + path, { method: "POST", headers: headers, body: JSON.stringify(body) });
    } catch (e) {
        throw new Error("network");
    }
    let data = null;
    try { data = await response.json(); } catch (e) {}
    if (!response.ok) {
        throw new Error((data && (data.message || data.msg || data.error_description)) || "server_error");
    }
    return data;
}

function saveSession(data) {
    kSession = {
        access_token: data.access_token,
        refresh_token: data.refresh_token,
        expires_at: Date.now() + (Number(data.expires_in) || 3600) * 1000
    };
    try { localStorage.setItem(K_STORE, JSON.stringify({ refresh_token: kSession.refresh_token })); } catch (e) {}
}

function clearSession() {
    kSession = null;
    try { localStorage.removeItem(K_STORE); } catch (e) {}
}

async function signIn(email, password) {
    saveSession(await post("/auth/v1/token?grant_type=password", { email: email, password: password }));
}

async function refresh(refreshToken) {
    saveSession(await post("/auth/v1/token?grant_type=refresh_token", { refresh_token: refreshToken }));
}

async function token() {
    if (!kSession) throw new Error("signed_out");
    if (Date.now() > kSession.expires_at - 60000) {
        try { await refresh(kSession.refresh_token); } catch (e) { clearSession(); throw new Error("signed_out"); }
    }
    return kSession.access_token;
}

async function call(fn, args) {
    return post("/rest/v1/rpc/" + fn, args || {}, await token());
}

function friendly(code) {
    const map = {
        network: "Can't reach the server. Check your connection and try again.",
        signed_out: "Please sign in again.",
        not_keeper: "This account is not the Isle Keeper.",
        invalid_body: "A reply needs 1 to 1,500 characters.",
        invalid_stickers: "Something is wrong with the stickers.",
        letter_no_longer_available: "This letter was already answered.",
        "Invalid login credentials": "That email or password isn't right."
    };
    return map[code] || "Something went wrong. Please try again.";
}

/* ---------- desk ---------- */

function timeLeft(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    const mins = Math.round(Math.abs(ms) / 60000);
    const text = mins >= 60 ? Math.floor(mins / 60) + "h " + (mins % 60) + "m" : mins + "m";
    return ms >= 0 ? { text: "reply within " + text, late: false } : { text: "overdue by " + text, late: true };
}

function excerpt(body) {
    return body.length > 140 ? body.slice(0, 140) + "…" : body;
}

async function loadDesk() {
    show("desk-view");
    say("desk-status", "Opening your desk...");
    try {
        const data = await call("keeper_list");
        kLetters = data.letters || [];
        renderDesk(data.waiting_count || 0);
        say("desk-status", "");
    } catch (e) {
        if (e.message === "signed_out") { show("login-view"); say("login-status", friendly(e.message)); return; }
        say("desk-status", friendly(e.message));
    }
}

function renderDesk(waiting) {
    const list = $("desk-list");
    list.textContent = "";
    $("desk-summary").textContent = kLetters.length === 0
        ? "No letters are waiting for you. 🌿"
        : kLetters.length + (kLetters.length === 1 ? " letter is" : " letters are") + " waiting for your reply.";
    if (waiting > 0) {
        $("desk-summary").textContent += " (" + waiting + " more still with visitors.)";
    }
    kLetters.forEach(letter => {
        const due = timeLeft(letter.keeper_due_at);
        const item = document.createElement("button");
        item.type = "button";
        item.className = "k-item";
        const meta = document.createElement("span");
        meta.className = "k-meta";
        meta.textContent = "Sent " + new Date(letter.created_at).toLocaleString();
        const text = document.createElement("span");
        text.className = "k-excerpt";
        text.textContent = excerpt(letter.body);
        const when = document.createElement("span");
        when.className = "k-due" + (due.late ? " late" : "");
        when.textContent = due.text;
        item.append(meta, text, when);
        item.addEventListener("click", () => openLetter(letter));
        list.appendChild(item);
    });
}

/* ---------- reply ---------- */

function openLetter(letter) {
    kCurrent = letter;
    const due = timeLeft(letter.keeper_due_at);
    say("reply-deadline", due.text);
    $("reply-letter").textContent = letter.body;
    const layer = $("reply-letter-stickers");
    layer.textContent = "";
    (Array.isArray(letter.stickers) ? letter.stickers : []).forEach(s => {
        const code = K_STICKERS[s.id];
        if (!code) return;
        const img = document.createElement("img");
        img.src = "https://media.giphy.com/media/" + code + "/giphy.gif";
        img.alt = "";
        img.style.left = Number(s.x) + "%";
        img.style.top = Number(s.y) + "%";
        layer.appendChild(img);
    });
    $("reply-body").value = "";
    updateCounter();
    say("reply-status", "");
    $("reply-send").disabled = false;
    show("reply-view");
}

function updateCounter() {
    const n = $("reply-body").value.length;
    const c = $("reply-counter");
    c.textContent = n + " / " + K_MAX;
    c.classList.toggle("too-long", n > K_MAX);
}

async function sendReply() {
    const body = $("reply-body").value.trim();
    if (body.length < 1) { say("reply-status", "Write something first."); return; }
    if (body.length > K_MAX) { say("reply-status", "That is over 1,500 characters."); return; }
    $("reply-send").disabled = true;
    say("reply-status", "Sending...");
    try {
        await call("keeper_reply", { p_letter_id: kCurrent.id, p_body: body, p_stickers: [] });
        kCurrent = null;
        await loadDesk();
        say("desk-status", "Reply sent. 💌");
    } catch (e) {
        say("reply-status", friendly(e.message));
        $("reply-send").disabled = false;
        if (e.message === "letter_no_longer_available") {
            setTimeout(loadDesk, 1500);
        }
    }
}

/* ---------- start-up ---------- */

$("login-form").addEventListener("submit", async event => {
    event.preventDefault();
    $("login-button").disabled = true;
    say("login-status", "Signing in...");
    try {
        await signIn($("login-email").value.trim(), $("login-password").value);
        $("login-password").value = "";
        say("login-status", "");
        await loadDesk();
    } catch (e) {
        say("login-status", friendly(e.message));
    }
    $("login-button").disabled = false;
});
$("signout-button").addEventListener("click", () => { clearSession(); show("login-view"); say("login-status", ""); });
$("desk-refresh").addEventListener("click", loadDesk);
$("reply-back").addEventListener("click", loadDesk);
$("reply-body").addEventListener("input", updateCounter);
$("reply-send").addEventListener("click", sendReply);

(async function start() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(K_STORE) || "null"); } catch (e) {}
    if (saved && saved.refresh_token) {
        try { await refresh(saved.refresh_token); await loadDesk(); return; } catch (e) { clearSession(); }
    }
    show("login-view");
})();