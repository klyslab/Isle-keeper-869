/* Isle Keeper desk: firefly messages (approve or hide).
   Needs supabase-config.js and keeper.js loaded first.
   Uses two database functions: keeper_list_fireflies and keeper_set_firefly_status. */

(function () {
    // Teach the desk's show() about the new screen, without changing keeper.js
    const originalShow = show;
    show = function (viewId) {
        originalShow(viewId);
        const view = $("fireflies-view");
        if (view) view.hidden = (viewId !== "fireflies-view");
        const write = $("write-view");
        if (write) write.hidden = (viewId !== "write-view");
    };

    let current = "pending";   // which tab is open: pending, approved or hidden
    const KINDS = {
        thought: "Thought of the island",
        words: "Positive words",
        wish: "Wish"
    };

    function kfFriendly(code) {
        if (code === "network" || code === "signed_out" || code === "not_keeper") {
            return friendly(code);
        }
        if (code === "firefly_not_found") return "That firefly isn't there any more.";
        if (code === "invalid_body") return "A firefly needs 1 to 250 characters and one of the three kinds.";
        return "Something went wrong. Please try again.";
    }

    function markTabs() {
        document.querySelectorAll("#fireflies-view .k-tab").forEach(tab => {
            tab.classList.toggle("active", tab.dataset.status === current);
        });
    }

    function addLine(parent, className, text) {
        const line = document.createElement("span");
        line.className = className;
        line.textContent = text;       // plain text only, never HTML
        parent.appendChild(line);
    }

    function addButton(parent, label, className, newStatus, id) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = className;
        button.textContent = label;
        button.addEventListener("click", () => changeStatus(id, newStatus, label));
        parent.appendChild(button);
    }

    function render(fireflies, pendingCount) {
        const list = $("kf-list");
        list.textContent = "";

        $("kf-summary").textContent = pendingCount === 0
            ? "No fireflies are waiting for you. 🌿"
            : pendingCount + (pendingCount === 1 ? " firefly is" : " fireflies are") + " waiting for you.";

        if (fireflies.length === 0) {
            const empty = document.createElement("p");
            empty.className = "k-status";
            empty.textContent = current === "pending" ? "Nothing to review right now."
                              : current === "approved" ? "No approved fireflies yet."
                              : "No hidden fireflies.";
            list.appendChild(empty);
            return;
        }

        fireflies.forEach(firefly => {
            const item = document.createElement("div");
            item.className = "k-ffitem";
            item.dataset.id = firefly.id;

            addLine(item, "k-meta", "Sent " + new Date(firefly.created_at).toLocaleString());
            addLine(item, "k-excerpt", firefly.message);

            const actions = document.createElement("div");
            actions.className = "k-actions";
            if (firefly.status !== "approved") addButton(actions, "Approve", "k-approve", "approved", firefly.id);
            if (firefly.status !== "hidden")   addButton(actions, "Hide", "k-hide", "hidden", firefly.id);
            item.appendChild(actions);

            list.appendChild(item);
        });
    }

    // Shows each firefly's kind (uses keeper_firefly_kinds; the desk still works without it)
    async function showKinds() {
        try {
            const rows = await call("keeper_firefly_kinds", {});
            const kinds = {};
            (Array.isArray(rows) ? rows : []).forEach(r => { kinds[r.id] = r.kind; });
            document.querySelectorAll("#kf-list .k-ffitem").forEach(item => {
                const kind = kinds[item.dataset.id];
                if (!KINDS[kind] || item.querySelector(".k-kind")) return;
                const tag = document.createElement("span");
                tag.className = "k-kind k-kind-" + kind;
                tag.textContent = KINDS[kind];
                const meta = item.querySelector(".k-meta");
                if (meta) meta.insertAdjacentElement("afterend", tag);
                else item.insertBefore(tag, item.firstChild);
            });
        } catch (e) { /* not set up yet: ignore */ }
    }

    async function loadFireflies(status) {
        if (status) current = status;
        show("fireflies-view");
        markTabs();
        say("kf-status", "Looking for fireflies...");
        try {
            const data = await call("keeper_list_fireflies", { p_status: current });
            render(data.fireflies || [], data.pending_count || 0);
            say("kf-status", "");
            showKinds();
        } catch (e) {
            if (e.message === "signed_out") {
                show("login-view");
                say("login-status", friendly(e.message));
                return;
            }
            say("kf-status", kfFriendly(e.message));
        }
    }

    async function changeStatus(id, newStatus, label) {
        document.querySelectorAll("#kf-list button").forEach(b => { b.disabled = true; });
        say("kf-status", "Saving...");
        try {
            await call("keeper_set_firefly_status", { p_id: id, p_status: newStatus });
            await loadFireflies();
            say("kf-status", label === "Approve" ? "Approved ✨" : "Hidden 🌿");
        } catch (e) {
            say("kf-status", kfFriendly(e.message));
            document.querySelectorAll("#kf-list button").forEach(b => { b.disabled = false; });
        }
    }

    // "Write as Isle Keeper": a firefly from you, shown on the island straight away
    (function buildWriteView() {
        if ($("write-view")) return;
        const view = document.createElement("main");
        view.id = "write-view";
        view.className = "k-view";
        view.hidden = true;

        const tabs = document.createElement("div");
        tabs.className = "k-main-tabs";
        view.appendChild(tabs);

        const heading = document.createElement("h1");
        heading.textContent = "Write a firefly";
        view.appendChild(heading);

        const intro = document.createElement("p");
        intro.className = "k-sub";
        intro.textContent = "Your words appear on the island straight away.";
        view.appendChild(intro);

        const box = document.createElement("section");
        box.id = "kf-write";
        box.className = "k-write";

        const kind = document.createElement("select");
        kind.id = "kf-write-kind";
        Object.keys(KINDS).forEach(key => {
            const o = document.createElement("option");
            o.value = key;
            o.textContent = KINDS[key];
            kind.appendChild(o);
        });
        kind.value = "words";
        box.appendChild(kind);

        const text = document.createElement("textarea");
        text.id = "kf-write-text";
        text.rows = 3;
        text.maxLength = 250;
        text.placeholder = "Welcome to the island...";
        box.appendChild(text);

        const count = document.createElement("p");
        count.className = "k-count";
        count.textContent = "0 / 250";
        box.appendChild(count);
        text.addEventListener("input", () => {
            count.textContent = Array.from(text.value).length + " / 250";
        });

        const send = document.createElement("button");
        send.type = "button";
        send.id = "kf-write-send";
        send.className = "k-approve";
        send.textContent = "Add to the island";
        box.appendChild(send);

        const status = document.createElement("p");
        status.id = "kf-write-status";
        status.className = "k-status";
        status.setAttribute("role", "status");
        box.appendChild(status);

        send.addEventListener("click", async () => {
            const message = text.value.trim();
            if (message === "") { status.textContent = "Write a few words first ♡"; return; }
            send.disabled = true;
            status.textContent = "Adding...";
            try {
                await call("keeper_add_firefly", { p_message: message, p_kind: kind.value });
                text.value = "";
                count.textContent = "0 / 250";
                status.textContent = "Added ✨ It is on the island now.";
            } catch (e) {
                status.textContent = kfFriendly(e.message);
            } finally {
                send.disabled = false;
            }
        });

        view.appendChild(box);

        const out = document.createElement("button");
        out.type = "button";
        out.className = "k-plain";
        out.textContent = "Sign out";
        out.addEventListener("click", () => {
            clearSession();
            show("login-view");
            say("login-status", "");
        });
        view.appendChild(out);

        document.body.insertBefore(view, document.querySelector("script"));
    })();

    // A third label, "Write", next to Letters and Fireflies on every screen that has them
    document.querySelectorAll(".k-main-tabs").forEach(tabs => {
        if (tabs.querySelector('[data-go="write"]')) return;
        const tab = document.createElement("button");
        tab.type = "button";
        tab.className = "k-main-tab";
        tab.dataset.go = "write";
        tab.textContent = "Write";
        tabs.appendChild(tab);
    });
    // On the Write screen itself, the "Write" label is the active one
    (function () {
        const tabs = $("write-view").querySelector(".k-main-tabs");
        [["letters", "Letters"], ["fireflies", "Fireflies"]].forEach(([go, label]) => {
            const t = document.createElement("button");
            t.type = "button";
            t.className = "k-main-tab";
            t.dataset.go = go;
            t.textContent = label;
            tabs.insertBefore(t, tabs.lastChild);
        });
        tabs.querySelector('[data-go="write"]').classList.add("active");
    })();

    // Connect the buttons
    // The two main labels at the top: Letters and Fireflies
    document.querySelectorAll(".k-main-tab").forEach(tab => {
        tab.addEventListener("click", () => {
            if (tab.dataset.go === "fireflies") {
                loadFireflies("pending");
            } else if (tab.dataset.go === "write") {
                show("write-view");
            } else {
                loadDesk();
            }
        });
    });

    $("kf-refresh").addEventListener("click", () => loadFireflies());
    $("kf-signout").addEventListener("click", () => {
        clearSession();
        show("login-view");
        say("login-status", "");
    });
    document.querySelectorAll("#fireflies-view .k-tab").forEach(tab => {
        tab.addEventListener("click", () => loadFireflies(tab.dataset.status));
    });
})();