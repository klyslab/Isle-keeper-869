/* Isle Keeper desk: the chalkboard (write, edit, show or hide updates).
   Needs supabase-config.js, keeper.js and keeper-fireflies.js loaded first.
   Uses three database functions: keeper_list_chalkboard, keeper_save_chalkboard
   and keeper_set_chalkboard_visible. It adds its own little bit of styling. */

(function () {
    /* ---------- a screen that knows about show() ---------- */
    const originalShow = show;
    show = function (viewId) {
        originalShow(viewId);
        const view = $("chalkboard-view");
        if (view) view.hidden = (viewId !== "chalkboard-view");
    };

    // Keep the label you are on in view when the row of labels is swiped
    const showWithTabs = show;
    show = function (viewId) {
        showWithTabs(viewId);
        requestAnimationFrame(() => {
            const active = document.querySelector("main:not([hidden]) .k-main-tab.active");
            if (!active) return;
            const row = active.parentElement;
            row.scrollLeft = active.offsetLeft - (row.clientWidth - active.offsetWidth) / 2;
        });
    };

    const style = document.createElement("style");
    style.textContent = `
      #chalkboard-view .kc-form { background:#FFFDF7; box-shadow:0 4px 15px rgba(0,0,0,0.08); border-radius:8px; padding:18px 20px; margin:0 0 24px; text-align:left; }
      #chalkboard-view .kc-form h2 { margin:0 0 12px; font-size:18px; font-weight:normal; }
      #chalkboard-view .kc-form label { display:block; margin:0 0 4px; font-size:13px; color:#7a7467; }
      #chalkboard-view .kc-form input, #chalkboard-view .kc-form textarea { width:100%; box-sizing:border-box; margin:0 0 12px; padding:10px; font-family:inherit; font-size:15px; border:1px solid #D9D2C3; border-radius:8px; background:#fff; }
      #chalkboard-view .kc-form textarea { resize:vertical; }
      #chalkboard-view .kc-row { display:flex; gap:10px; flex-wrap:wrap; }
      #chalkboard-view .kc-row button { padding:9px 20px; font-size:15px; }
      #chalkboard-view .kc-item { background:#FFFDF7; box-shadow:0 2px 8px rgba(0,0,0,0.06); border-radius:8px; padding:14px 16px; margin:0 0 12px; text-align:left; }
      #chalkboard-view .kc-item.kc-hidden { opacity:0.6; }
      #chalkboard-view .kc-date { display:block; font-size:13px; color:#7a7467; }
      #chalkboard-view .kc-title { display:block; margin:4px 0 8px; font-size:16px; }
      #chalkboard-view .kc-tag { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:999px; font-size:12px; background:#EDE6D6; }
      #chalkboard-view .kc-actions button { padding:6px 14px; font-size:14px; margin-right:6px; }
    `;
    document.head.appendChild(style);

    let items = [];          // what the desk loaded
    let editingId = null;    // null = writing a new one

    function friendlyChalk(code) {
        if (code === "network" || code === "signed_out" || code === "not_keeper") return friendly(code);
        if (code === "invalid_body") return "Each update needs a title and some words (in English, 中文, or both). Titles up to 80 characters.";
        if (code === "update_not_found") return "That update isn't there any more.";
        return "Something went wrong. Please try again.";
    }

    function todayLocal() {
        const d = new Date();
        const pad = n => String(n).padStart(2, "0");
        return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    }

    function field(parent, labelText, el) {
        const label = document.createElement("label");
        label.textContent = labelText;
        parent.appendChild(label);
        parent.appendChild(el);
        return el;
    }
    function input(type, id, max) {
        const el = document.createElement("input");
        el.type = type; el.id = id;
        if (max) el.maxLength = max;
        return el;
    }
    function area(id, rows, max, ph) {
        const el = document.createElement("textarea");
        el.id = id; el.rows = rows; el.maxLength = max;
        if (ph) el.placeholder = ph;
        return el;
    }

    /* ---------- build the screen ---------- */
    const view = document.createElement("main");
    view.id = "chalkboard-view";
    view.className = "k-view";
    view.hidden = true;

    const tabs = document.createElement("div");
    tabs.className = "k-main-tabs";
    view.appendChild(tabs);

    const h1 = document.createElement("h1");
    h1.textContent = "Chalkboard";
    view.appendChild(h1);
    const sub = document.createElement("p");
    sub.className = "k-sub";
    sub.textContent = "Updates appear on the island's chalkboard straight away.";
    view.appendChild(sub);

    const form = document.createElement("section");
    form.className = "kc-form";
    const formTitle = document.createElement("h2");
    formTitle.id = "kc-form-title";
    form.appendChild(formTitle);
    field(form, "Date", input("date", "kc-date"));
    field(form, "Title (English)", input("text", "kc-title-en", 80));
    field(form, "標題 (中文)", input("text", "kc-title-zh", 80));
    field(form, "Words (English). Press Enter for a new paragraph.", area("kc-body-en", 5, 3000));
    field(form, "內容 (中文). 按 Enter 換段。", area("kc-body-zh", 5, 3000));

    const row = document.createElement("div");
    row.className = "kc-row";
    const save = document.createElement("button");
    save.type = "button"; save.id = "kc-save"; save.className = "k-approve";
    row.appendChild(save);
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.id = "kc-cancel"; cancel.className = "k-plain";
    cancel.textContent = "Cancel";
    cancel.hidden = true;
    row.appendChild(cancel);
    form.appendChild(row);
    const formStatus = document.createElement("p");
    formStatus.id = "kc-form-status"; formStatus.className = "k-status";
    formStatus.setAttribute("role", "status");
    form.appendChild(formStatus);
    view.appendChild(form);

    const listTitle = document.createElement("h2");
    listTitle.textContent = "On the chalkboard";
    view.appendChild(listTitle);
    const list = document.createElement("div");
    list.id = "kc-list"; list.className = "k-list";
    view.appendChild(list);
    const status = document.createElement("p");
    status.id = "kc-status"; status.className = "k-status";
    status.setAttribute("role", "status");
    view.appendChild(status);

    const refresh = document.createElement("button");
    refresh.type = "button"; refresh.className = "k-plain"; refresh.textContent = "Refresh";
    view.appendChild(refresh);
    const out = document.createElement("button");
    out.type = "button"; out.className = "k-plain"; out.textContent = "Sign out";
    view.appendChild(out);

    document.body.insertBefore(view, document.querySelector("script"));

    /* ---------- the "Chalkboard" label on every screen ---------- */
    function addTab(container, go, label, active) {
        const t = document.createElement("button");
        t.type = "button";
        t.className = "k-main-tab" + (active ? " active" : "");
        t.dataset.go = go;
        t.textContent = label;
        container.appendChild(t);
        return t;
    }
    // On the other screens: just add the new label
    document.querySelectorAll(".k-main-tabs").forEach(container => {
        if (container === tabs) return;
        const t = addTab(container, "chalkboard", "Chalkboard", false);
        t.addEventListener("click", openChalkboardDesk);
    });
    // On this screen: all labels, with Chalkboard active
    ["letters:Letters", "fireflies:Fireflies", "write:Write"].forEach(pair => {
        const go = pair.split(":")[0], label = pair.split(":")[1];
        const t = addTab(tabs, go, label, false);
        t.addEventListener("click", () => {
            if (go === "write") { show("write-view"); return; }
            // reuse the label that already works on the main desk
            const existing = document.querySelector('#desk-view .k-main-tab[data-go="' + go + '"]');
            if (existing) existing.click();
        });
    });
    addTab(tabs, "chalkboard", "Chalkboard", true);

    /* ---------- the form ---------- */
    function resetForm() {
        editingId = null;
        $("kc-form-title").textContent = "Write a new update";
        $("kc-date").value = todayLocal();
        $("kc-title-en").value = "";
        $("kc-title-zh").value = "";
        $("kc-body-en").value = "";
        $("kc-body-zh").value = "";
        save.textContent = "Post to the chalkboard";
        cancel.hidden = true;
    }

    function startEdit(item) {
        editingId = item.id;
        $("kc-form-title").textContent = "Edit this update";
        $("kc-date").value = item.posted_on;
        $("kc-title-en").value = item.title_en;
        $("kc-title-zh").value = item.title_zh;
        $("kc-body-en").value = item.body_en;
        $("kc-body-zh").value = item.body_zh;
        save.textContent = "Save changes";
        cancel.hidden = false;
        formStatus.textContent = "";
        form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    save.addEventListener("click", async () => {
        save.disabled = true;
        formStatus.textContent = "Saving...";
        try {
            const current = items.find(i => i.id === editingId);
            await call("keeper_save_chalkboard", {
                p_id: editingId,
                p_posted_on: $("kc-date").value || null,
                p_title_en: $("kc-title-en").value,
                p_title_zh: $("kc-title-zh").value,
                p_body_en: $("kc-body-en").value,
                p_body_zh: $("kc-body-zh").value,
                p_visible: current ? current.visible : true
            });
            formStatus.textContent = editingId ? "Saved ✨" : "Posted ✨ It is on the chalkboard now.";
            resetForm();
            await loadItems();
        } catch (e) {
            formStatus.textContent = friendlyChalk(e.message);
        } finally {
            save.disabled = false;
        }
    });
    cancel.addEventListener("click", () => { resetForm(); formStatus.textContent = ""; });

    /* ---------- the list ---------- */
    function render() {
        list.textContent = "";
        if (items.length === 0) {
            const p = document.createElement("p");
            p.className = "k-sub";
            p.textContent = "Nothing on the chalkboard yet.";
            list.appendChild(p);
            return;
        }
        items.forEach(item => {
            const box = document.createElement("div");
            box.className = "kc-item" + (item.visible ? "" : " kc-hidden");

            const date = document.createElement("span");
            date.className = "kc-date";
            date.textContent = item.posted_on;
            const tag = document.createElement("span");
            tag.className = "kc-tag";
            tag.textContent = item.visible ? "Showing" : "Hidden";
            date.appendChild(tag);
            box.appendChild(date);

            const title = document.createElement("span");
            title.className = "kc-title";
            title.textContent = [item.title_en, item.title_zh].filter(Boolean).join(" · ");
            box.appendChild(title);

            const actions = document.createElement("div");
            actions.className = "kc-actions";
            const edit = document.createElement("button");
            edit.type = "button"; edit.className = "k-plain"; edit.textContent = "Edit";
            edit.addEventListener("click", () => startEdit(item));
            const toggle = document.createElement("button");
            toggle.type = "button"; toggle.className = "k-plain";
            toggle.textContent = item.visible ? "Hide" : "Show again";
            toggle.addEventListener("click", async () => {
                toggle.disabled = true;
                try {
                    await call("keeper_set_chalkboard_visible", { p_id: item.id, p_visible: !item.visible });
                    await loadItems();
                } catch (e) {
                    status.textContent = friendlyChalk(e.message);
                    toggle.disabled = false;
                }
            });
            actions.appendChild(edit);
            actions.appendChild(toggle);
            box.appendChild(actions);
            list.appendChild(box);
        });
    }

    async function loadItems() {
        status.textContent = "Loading...";
        try {
            const rows = await call("keeper_list_chalkboard", {});
            items = Array.isArray(rows) ? rows : [];
            status.textContent = "";
            render();
        } catch (e) {
            status.textContent = friendlyChalk(e.message);
        }
    }

    function openChalkboardDesk() {
        show("chalkboard-view");
        if (editingId === null && !$("kc-date").value) resetForm();
        loadItems();
    }

    refresh.addEventListener("click", loadItems);
    out.addEventListener("click", () => {
        clearSession();
        show("login-view");
        say("login-status", "");
    });
    resetForm();
})();