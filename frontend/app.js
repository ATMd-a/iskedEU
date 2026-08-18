const API = "http://127.0.0.1:8000";

let TOKEN = null;
let CURRENT_ROLE = null;
let CURRENT_DEPT = null;

function show(id) {
    document.querySelectorAll(".section").forEach(s => s.classList.remove("active"));
    document.getElementById(id).classList.add("active");
}

function setStatus(msg) {
    document.getElementById("status").innerText = msg;
}

// -------------------------
// AUTH
// -------------------------
async function doLogin() {
    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value.trim();

    if (!username || !password) {
        setStatus("⚠️ Enter username and password");
        return;
    }

    const formData = new FormData();
    formData.append("username", username);
    formData.append("password", password);

    try {
        const res = await fetch(`${API}/auth/login`, { method: "POST", body: formData });
        const data = await res.json();

        if (!res.ok) {
            setStatus(`❌ ${data.detail || "Login failed"}`);
            return;
        }

        TOKEN = data.access_token;
        CURRENT_ROLE = data.role;
        CURRENT_DEPT = data.dept_code;

        document.getElementById("userInfo").style.display = "block";
        document.getElementById("userLabel").innerText =
            `👤 ${data.username} (${data.role}${data.dept_code ? " - " + data.dept_code : ""})`;

        setStatus("");

        if (CURRENT_ROLE === "admin") {
            show("adminScreen");
            loadAdminStatus();
        } else {
            document.getElementById("deptTitle").innerText = `Department: ${CURRENT_DEPT}`;
            show("deptScreen");
            loadSubjectLists();
        }

    } catch (err) {
        setStatus("❌ Login error");
    }
}

function logout() {
    TOKEN = null;
    CURRENT_ROLE = null;
    CURRENT_DEPT = null;
    document.getElementById("userInfo").style.display = "none";
    document.getElementById("loginUsername").value = "";
    document.getElementById("loginPassword").value = "";
    setStatus("");
    show("loginScreen");
}

function authHeaders() {
    return { "Authorization": `Bearer ${TOKEN}` };
}

// -------------------------
// SECRETARY UPLOADS
// -------------------------
async function uploadFile(kind) {
    const inputMap = { faculty: "facultyFile", rooms: "roomsFile" };
    const fileInput = document.getElementById(inputMap[kind]);
    if (!fileInput.files.length) {
        setStatus(`⚠️ Please select a ${kind} file`);
        return;
    }
    const formData = new FormData();
    formData.append("file", fileInput.files[0]);
    setStatus(`📤 Uploading ${kind}...`);
    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/upload/${kind}`, {
            method: "POST", body: formData, headers: authHeaders()
        });
        const data = await res.json();
        setStatus(`✅ Uploaded ${data.count} ${kind}.`);
    } catch (err) {
        setStatus(`❌ ${kind} upload failed`);
    }
}

async function uploadCurriculum(slot) {
    const programInput = document.getElementById(`prog-${slot}`);
    const fileInput = document.getElementById(`subjFile-${slot}`);
    const program = programInput.value.trim().toUpperCase();

    if (!program) { setStatus(`⚠️ Enter a program code for slot ${slot + 1}`); return; }
    if (!fileInput.files.length) { setStatus(`⚠️ Select a subjects file for ${program}`); return; }

    const formData = new FormData();
    formData.append("file", fileInput.files[0]);
    setStatus(`📤 Uploading ${program} subjects...`);

    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/upload/subjects/${program}`, {
            method: "POST", body: formData, headers: authHeaders()
        });
        const data = await res.json();

        const yearInputsDiv = document.getElementById(`yearInputs-${slot}`);
        yearInputsDiv.innerHTML = data.year_levels.map(y => `
            <div>Year ${y}: <input type="number" min="1" value="1" id="bc-${slot}-${y}" style="width:50px;"></div>
        `).join("");
        document.getElementById(`blockInputs-${slot}`).style.display = "block";

        setStatus(`✅ Uploaded ${data.count} subjects for ${program}.`);
        loadSubjectLists();
    } catch (err) {
        setStatus(`❌ Upload failed for slot ${slot + 1}`);
    }
}

async function deleteProgram(slot) {
    const program = document.getElementById(`prog-${slot}`).value.trim().toUpperCase();
    if (!program) { setStatus("⚠️ No program code entered for that slot"); return; }

    try {
        await fetch(`${API}/dept/${CURRENT_DEPT}/programs/${program}`, {
            method: "DELETE", headers: authHeaders()
        });
        document.getElementById(`blockInputs-${slot}`).style.display = "none";
        document.getElementById(`yearInputs-${slot}`).innerHTML = "";
        setStatus(`🗑 Deleted ${program}`);
    } catch (err) {
        setStatus("❌ Delete failed");
    }
}

async function markReady() {
    const program_block_counts = {};

    for (let slot = 0; slot < 3; slot++) {
        const program = document.getElementById(`prog-${slot}`).value.trim().toUpperCase();
        if (!program) continue;
        const blockInputsDiv = document.getElementById(`blockInputs-${slot}`);
        if (blockInputsDiv.style.display === "none") continue;

        const counts = {};
        blockInputsDiv.querySelectorAll("input[type=number]").forEach(input => {
            const year = input.id.split("-")[2];
            counts[year] = parseInt(input.value) || 1;
        });
        program_block_counts[program] = counts;
    }

    if (Object.keys(program_block_counts).length === 0) {
        setStatus("⚠️ Upload at least one curriculum first");
        return;
    }

    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/ready`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ program_block_counts })
        });
        const data = await res.json();
        setStatus(`✅ ${CURRENT_DEPT} marked as Ready.`);
    } catch (err) {
        setStatus("❌ Failed to mark ready");
    }
}

// -------------------------
// SCHEDULE CONFIG
// -------------------------
async function loadSubjectLists() {
    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/subjects`, {
            headers: authHeaders()
        });
        const subjects = await res.json();

        const cfgRes = await fetch(`${API}/dept/${CURRENT_DEPT}/schedule_config`, {
            headers: authHeaders()
        });
        const cfg = await cfgRes.json();

        const satSet = new Set(cfg.saturday_subjects || []);
        const sunSet = new Set(cfg.sunday_subjects || []);

        ["MW", "TTH", "F", "SAT", "SUN"].forEach(d => {
            const lecEl = document.querySelector(`.lec-day[value="${d}"]`);
            const labEl = document.querySelector(`.lab-day[value="${d}"]`);
            if (lecEl) lecEl.checked = (cfg.lecture_days || ["MW", "TTH", "F"]).includes(d);
            if (labEl) labEl.checked = (cfg.lab_days || ["MW", "TTH", "F"]).includes(d);
        });

        const satHtml = subjects.length
            ? subjects.map(s => `
                <label>
                    <input type="checkbox" class="sat-subj" value="${s.code}" ${satSet.has(s.code) ? "checked" : ""}>
                    ${s.code} — ${s.name} <small>(${s.program})</small>
                </label>`).join("")
            : "<i>No subjects uploaded yet.</i>";

        const sunHtml = subjects.length
            ? subjects.map(s => `
                <label>
                    <input type="checkbox" class="sun-subj" value="${s.code}" ${sunSet.has(s.code) ? "checked" : ""}>
                    ${s.code} — ${s.name} <small>(${s.program})</small>
                </label>`).join("")
            : "<i>No subjects uploaded yet.</i>";

        document.getElementById("satSubjectList").innerHTML = satHtml;
        document.getElementById("sunSubjectList").innerHTML = sunHtml;

        setStatus("✅ Subject lists loaded.");
    } catch (err) {
        setStatus("❌ Failed to load subjects");
    }
}

async function saveScheduleConfig() {
    const lecture_days = [...document.querySelectorAll(".lec-day:checked")].map(el => el.value);
    const lab_days = [...document.querySelectorAll(".lab-day:checked")].map(el => el.value);
    const saturday_subjects = [...document.querySelectorAll(".sat-subj:checked")].map(el => el.value);
    const sunday_subjects = [...document.querySelectorAll(".sun-subj:checked")].map(el => el.value);

    if (!lecture_days.length && !lab_days.length) {
        setStatus("⚠️ Select at least one day for lecture or lab.");
        return;
    }

    try {
        await fetch(`${API}/dept/${CURRENT_DEPT}/schedule_config`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ lecture_days, lab_days, saturday_subjects, sunday_subjects })
        });
        setStatus(`✅ Schedule config saved for ${CURRENT_DEPT}.`);
    } catch (err) {
        setStatus("❌ Failed to save schedule config");
    }
}

// -------------------------
// SECRETARY RUNS
// -------------------------
async function loadMyRuns() {
    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/schedule/runs`, {
            headers: authHeaders()
        });
        const runs = await res.json();

        const tabsEl = document.getElementById("deptRunTabs");

        if (!runs.length) {
            document.getElementById("dept-view-full").innerHTML = "<p>No runs yet.</p>";
            if (tabsEl) tabsEl.style.display = "none";
            return;
        }

        const latest = runs[0];
        if (tabsEl) tabsEl.style.display = "block";
        renderScheduleTabs("dept", latest.assignments, latest.conflicts);

        let historyHtml = "<hr><h4>Past Runs</h4>";
        runs.forEach((run, i) => {
            const assignStr = encodeURIComponent(JSON.stringify(run.assignments));
            const conflictStr = encodeURIComponent(JSON.stringify(run.conflicts));
            historyHtml += `
                <details ${i === 0 ? "open" : ""} style="margin-bottom:8px;">
                    <summary style="cursor:pointer;">
                        <b>${run.label}</b> — ${run.assignments.length} assignments, ${run.conflicts.length} conflicts
                        <button onclick="loadRunIntoTabs('dept', decodeAndParse('${assignStr}'), decodeAndParse('${conflictStr}'))" style="margin-left:8px;">View</button>
                    </summary>
                </details>`;
        });

        document.getElementById("dept-view-full").innerHTML =
            buildFullTable(latest.assignments) +
            (latest.conflicts.length
                ? "<h4>Conflicts</h4>" + latest.conflicts.map(c =>
                    `<div class="conflict">${JSON.stringify(c)}</div>`).join("")
                : "") +
            historyHtml;

    } catch (err) {
        setStatus("❌ Failed to load runs");
    }
}

function decodeAndParse(encoded) {
    return JSON.parse(decodeURIComponent(encoded));
}

function loadRunIntoTabs(scope, assignments, conflicts) {
    renderScheduleTabs(scope, assignments, conflicts);
    window.scrollTo(0, 0);
}

// -------------------------
// DEPARTMENTAL ASSISTANT
// -------------------------
async function sendAssistantMessage() {
    const input = document.getElementById("assistantInput");
    const message = input.value.trim();
    if (!message) return;

    const log = document.getElementById("assistantChatLog");
    log.innerHTML += `<div class="chat-bubble-user"><span>${message}</span></div>`;
    input.value = "";
    log.scrollTop = log.scrollHeight;

    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/assistant/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ message })
        });
        const data = await res.json();

        log.innerHTML += `<div class="chat-bubble-agent"><span>${data.reply}</span></div>`;
        log.scrollTop = log.scrollHeight;

        const actionDiv = document.getElementById("assistantProposedAction");
        if (data.proposed_action) {
            actionDiv.style.display = "block";
            actionDiv.innerHTML = `
                <b>💡 Proposed action:</b> ${data.proposed_action.type}<br>
                ${data.proposed_action.details}<br>
                <small><i>Nothing has been changed yet — this is a suggestion only.</i></small>
            `;
        } else {
            actionDiv.style.display = "none";
        }
    } catch (err) {
        log.innerHTML += `<div class="chat-bubble-agent"><span>❌ Assistant unavailable right now.</span></div>`;
        log.scrollTop = log.scrollHeight;
    }
}

// -------------------------
// ADMIN STATUS
// -------------------------
async function loadAdminStatus() {
    try {
        const res = await fetch(`${API}/admin/status`, { headers: authHeaders() });
        const data = await res.json();

        let html = "<table><tr><th>Department</th><th>Programs</th><th>Subjects</th><th>Faculty</th><th>Rooms</th><th>Ready</th><th>Pattern</th></tr>";
        for (const dept in data) {
            const d = data[dept];
            html += `<tr>
                <td>${dept}</td>
                <td>${d.programs.join(", ") || "-"}</td>
                <td>${d.total_subjects}</td>
                <td>${d.faculty}</td>
                <td>${d.rooms}</td>
                <td>${d.ready ? "✅ Ready" : "⏳ Not Ready"}</td>
                <td>${d.pattern || "standard"}</td>
            </tr>`;
        }
        html += "</table>";
        document.getElementById("deptStatusList").innerHTML = html;

        let patternHtml = "";
        for (const dept in data) {
            const current = data[dept].pattern || "standard";
            patternHtml += `
                <div style="margin-bottom:6px;">
                    <b>${dept}:</b>
                    <select id="pattern-${dept}" style="margin-left:8px;">
                        <option value="standard" ${current === "standard" ? "selected" : ""}>Standard (MW/TTH/F)</option>
                        <option value="lecture_lab_split" ${current === "lecture_lab_split" ? "selected" : ""}>Lecture/Lab Split</option>
                    </select>
                    <button onclick="savePattern('${dept}')">Save</button>
                </div>`;
        }
        document.getElementById("patternRows").innerHTML = patternHtml;

    } catch (err) {
        setStatus("❌ Failed to load admin status");
    }
}

async function savePattern(dept) {
    const pattern = document.getElementById(`pattern-${dept}`).value;
    try {
        const res = await fetch(`${API}/admin/dept/${dept}/pattern`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ pattern })
        });
        const data = await res.json();
        setStatus(`✅ Pattern saved for ${dept}: ${data.pattern}`);
        loadAdminStatus();
    } catch (err) {
        setStatus("❌ Failed to save pattern");
    }
}

// -------------------------
// ADMIN SCHEDULE RUN
// -------------------------
async function runAdminSchedule(semester) {
    setStatus(`📅 Running combined schedule for semester ${semester}...`);
    try {
        const res = await fetch(`${API}/admin/run_schedule`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ semester })
        });
        const data = await res.json();
        renderTable(data);
        renderAgentInsights(data);
        setStatus(`✅ Schedule complete — Run: ${data.label}`);
    } catch (err) {
        setStatus("❌ Scheduling failed");
    }
}

function renderTable(data) {
    renderScheduleTabs("admin", data.assignments, data.conflicts);
    document.getElementById("conflicts").innerHTML =
        data.conflicts && data.conflicts.length
            ? data.conflicts.map(c => `<div class="conflict">${JSON.stringify(c)}</div>`).join("")
            : "<p>No conflicts.</p>";
}

// -------------------------
// AI AGENT INSIGHTS
// -------------------------
function renderAgentInsights(data) {
    const brief = data.scheduling_brief || {};
    document.getElementById("schedulingBrief").innerHTML = `
        <h4>🧭 Orchestrator — Scheduling Brief</h4>
        <p>${brief.brief || brief.summary || "No brief available."}</p>
        ${(brief.bottlenecks && brief.bottlenecks.length)
            ? "<ul>" + brief.bottlenecks.map(b => `<li class="bottleneck">⚠️ ${b}</li>`).join("") + "</ul>"
            : "<p><i>No bottlenecks flagged.</i></p>"}
    `;

    const reflection = data.reflection || {};
    document.getElementById("reflectionPanel").innerHTML = `
        <h4>🔎 Reflection Agent — Post-Run Review</h4>
        <p>${reflection.summary || "No reflection available."}</p>
        ${(reflection.flags && reflection.flags.length)
            ? "<ul>" + reflection.flags.map(f => `<li class="flag-item">🚩 ${f}</li>`).join("") + "</ul>"
            : "<p><i>No issues flagged.</i></p>"}
        <p><b>Second-pass refinement suggested:</b> ${reflection.refinement_suggested ? "✅ Yes" : "❌ No"}</p>
        ${(reflection.refinement_targets && reflection.refinement_targets.length)
            ? `<p><b>Targets:</b> ${reflection.refinement_targets.join(", ")}</p>` : ""}
    `;

    const resolutions = data.resolved_conflicts || data.conflict_resolutions || [];
    document.getElementById("conflictResolutions").innerHTML = resolutions.length
        ? resolutions.map(r => `
            <div class="resolution-card">
                <b>${r.conflict?.block || ""} — ${r.conflict?.subject || ""}</b>
                <div style="color:#888; font-size:12px;">reason: ${r.conflict?.reason || ""} (${r.source || ""})</div>
                ${(r.options || []).map(o => `
                    <div style="margin-top:6px; padding-left:8px; border-left:3px solid #ccc;">
                        <b>${o.title}</b>
                        <span class="confidence-badge confidence-${o.confidence}">${o.confidence}</span>
                        <div>${o.description}</div>
                        <div style="color:#777; font-size:12px;"><i>Trade-off: ${o.trade_offs}</i></div>
                    </div>
                `).join("")}
            </div>`).join("")
        : "<p><i>No conflicts this run.</i></p>";

    const trace = data.trace || [];
    const relevant = trace.filter(t =>
        ["ANNOUNCE", "BID_SUBMITTED", "CNP_WINNER_SELECTED"].includes(t.event)
    );
    document.getElementById("traceLog").innerHTML = relevant.length
        ? relevant.map(t => {
            if (t.event === "ANNOUNCE")
                return `<div class="trace-entry trace-ANNOUNCE">📢 ${t.block} needs ${t.subject} (priority: ${t.priority})</div>`;
            if (t.event === "BID_SUBMITTED")
                return `<div class="trace-entry trace-BID_SUBMITTED">🙋 ${t.faculty_name} bid on ${t.subject} — utility ${t.utility} — "${t.rationale || ""}"</div>`;
            if (t.event === "CNP_WINNER_SELECTED")
                return `<div class="trace-entry trace-CNP_WINNER_SELECTED">🏆 ${t.faculty_name} won ${t.subject} for ${t.block} — "${t.rationale || ""}"</div>`;
            return "";
        }).join("")
        : "<p><i>No agent reasoning events recorded.</i></p>";
}

function toggleTraceLog() {
    const el = document.getElementById("traceLog");
    el.style.display = el.style.display === "none" ? "block" : "none";
}

// -------------------------
// ADMIN RUNS HISTORY
// -------------------------
async function loadAllRuns() {
    try {
        const res = await fetch(`${API}/admin/schedule/runs`, { headers: authHeaders() });
        const runs = await res.json();

        if (!runs.length) {
            document.getElementById("allRuns").innerHTML = "<p>No runs yet.</p>";
            return;
        }

        let html = "<table><tr><th>Run ID</th><th>Label</th><th>Semester</th><th>Created At</th><th>By</th></tr>";
        runs.forEach(r => {
            html += `<tr>
                <td>${r.run_id}</td>
                <td>${r.label}</td>
                <td>${r.semester}</td>
                <td>${r.created_at}</td>
                <td>${r.created_by}</td>
            </tr>`;
        });
        html += "</table>";
        document.getElementById("allRuns").innerHTML = html;
    } catch (err) {
        setStatus("❌ Failed to load runs");
    }
}

// -------------------------
// USER MANAGEMENT
// -------------------------
async function createUser() {
    const username = document.getElementById("newUsername").value.trim();
    const password = document.getElementById("newPassword").value.trim();
    const role = document.getElementById("newRole").value;
    const dept_code = document.getElementById("newDept").value.trim().toUpperCase() || null;

    if (!username || !password) { setStatus("⚠️ Enter username and password"); return; }

    try {
        const res = await fetch(`${API}/admin/users/create`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ username, password, role, dept_code })
        });
        const data = await res.json();
        setStatus(`✅ User created: ${data.username} (${data.role})`);
        loadUsers();
    } catch (err) {
        setStatus("❌ Failed to create user");
    }
}

async function loadUsers() {
    try {
        const res = await fetch(`${API}/admin/users`, { headers: authHeaders() });
        const users = await res.json();

        let html = "<table><tr><th>ID</th><th>Username</th><th>Role</th><th>Dept</th><th>Created</th><th>Action</th></tr>";
        users.forEach(u => {
            html += `<tr>
                <td>${u.id}</td>
                <td>${u.username}</td>
                <td>${u.role}</td>
                <td>${u.dept_code || "-"}</td>
                <td>${u.created_at}</td>
                <td><button onclick="deleteUser(${u.id})" style="color:red;">🗑</button></td>
            </tr>`;
        });
        html += "</table>";
        document.getElementById("userList").innerHTML = html;
    } catch (err) {
        setStatus("❌ Failed to load users");
    }
}

async function deleteUser(id) {
    try {
        await fetch(`${API}/admin/users/${id}`, { method: "DELETE", headers: authHeaders() });
        setStatus("🗑 User deleted");
        loadUsers();
    } catch (err) {
        setStatus("❌ Failed to delete user");
    }
}

// -------------------------
// TAB SWITCHING
// -------------------------
function switchTab(scope, view) {
    const views = ["full", "faculty", "room"];
    views.forEach(v => {
        const el = document.getElementById(`${scope}-view-${v}`);
        const btn = document.getElementById(`${scope}-tab-${v}`);
        if (el) el.style.display = v === view ? "block" : "none";
        if (btn) btn.classList.toggle("active-tab", v === view);
    });
}

// -------------------------
// SCHEDULE TABLE BUILDERS
// -------------------------
function buildFullTable(assignments) {
    if (!assignments || !assignments.length) return "<p>No assignments.</p>";
    let t = `<table class="schedule-table"><tr>
        <th>Block</th><th>Subject</th><th>Faculty</th><th>Room</th><th>Day</th><th>Time</th>
    </tr>`;
    assignments.forEach(a => {
        const [day, time] = splitTime(a.time);
        t += `<tr>
            <td>${a.block}</td><td>${a.subject}</td>
            <td>${a.faculty}</td><td>${a.room}</td>
            <td>${day}</td><td>${time}</td>
        </tr>`;
    });
    return t + "</table>";
}

function buildFacultyTable(assignments) {
    if (!assignments || !assignments.length) return "<p>No assignments.</p>";

    const SLOTS = getAllSlots(assignments);
    const byFaculty = {};
    assignments.forEach(a => {
        if (!byFaculty[a.faculty]) byFaculty[a.faculty] = {};
        byFaculty[a.faculty][a.time] = a;
    });

    let t = `<table class="schedule-table"><tr><th>Faculty</th>`;
    SLOTS.forEach(s => t += `<th style="font-size:11px;">${s}</th>`);
    t += "</tr>";

    Object.keys(byFaculty).sort().forEach(faculty => {
        t += `<tr><td><b>${faculty}</b></td>`;
        SLOTS.forEach(slot => {
            const a = byFaculty[faculty][slot];
            t += a
                ? `<td>${a.subject}<br><span class="cell-block">${a.block}<br>${a.room}</span></td>`
                : "<td></td>";
        });
        t += "</tr>";
    });
    return t + "</table>";
}

function buildRoomTable(assignments) {
    if (!assignments || !assignments.length) return "<p>No assignments.</p>";

    const SLOTS = getAllSlots(assignments);
    const byRoom = {};
    assignments.forEach(a => {
        if (!byRoom[a.room]) byRoom[a.room] = {};
        byRoom[a.room][a.time] = a;
    });

    let t = `<table class="schedule-table"><tr><th>Room</th>`;
    SLOTS.forEach(s => t += `<th style="font-size:11px;">${s}</th>`);
    t += "</tr>";

    Object.keys(byRoom).sort().forEach(room => {
        t += `<tr><td><b>${room}</b></td>`;
        SLOTS.forEach(slot => {
            const a = byRoom[room][slot];
            t += a
                ? `<td>${a.subject}<br><span class="cell-block">${a.block}<br>${a.faculty}</span></td>`
                : "<td></td>";
        });
        t += "</tr>";
    });
    return t + "</table>";
}

function getAllSlots(assignments) {
    const dayOrder = { "MW": 1, "TTH": 2, "F": 3, "SAT": 4, "SUN": 5 };
    const slots = [...new Set(assignments.map(a => a.time))];
    return slots.sort((a, b) => {
        const [dayA, timeA] = splitTime(a);
        const [dayB, timeB] = splitTime(b);
        if (dayA !== dayB) return (dayOrder[dayA] || 9) - (dayOrder[dayB] || 9);
        return timeA.localeCompare(timeB);
    });
}

function splitTime(timeStr) {
    const parts = (timeStr || "").trim().split(" ");
    return parts.length >= 2 ? [parts[0], parts.slice(1).join(" ")] : [timeStr, ""];
}

function renderScheduleTabs(scope, assignments, conflicts) {
    document.getElementById(`${scope}-view-full`).innerHTML =
        buildFullTable(assignments) +
        (conflicts && conflicts.length
            ? "<h4>Conflicts</h4>" + conflicts.map(c =>
                `<div class="conflict">${JSON.stringify(c)}</div>`).join("")
            : "");
    document.getElementById(`${scope}-view-faculty`).innerHTML = buildFacultyTable(assignments);
    document.getElementById(`${scope}-view-room`).innerHTML = buildRoomTable(assignments);
    switchTab(scope, "full");
}

async function savePattern(dept) {
    const pattern = document.getElementById(`pattern-${dept}`).value;
    try {
        const res = await fetch(`${API}/admin/dept/${dept}/pattern`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ pattern })
        });
        const data = await res.json();
        setStatus(`✅ Pattern saved for ${dept}: ${data.pattern}`);
        loadAdminStatus();
    } catch (err) {
        setStatus("❌ Failed to save pattern");
    }
}

async function loadSubjectLists() {
    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/subjects`, {
            headers: authHeaders()
        });
        const subjects = await res.json();

        // also load existing config
        const cfgRes = await fetch(`${API}/dept/${CURRENT_DEPT}/schedule_config`, {
            headers: authHeaders()
        });
        const cfg = await cfgRes.json();

        const satSet = new Set(cfg.saturday_subjects || []);
        const sunSet = new Set(cfg.sunday_subjects || []);

        // set checkboxes for days
        ["MW","TTH","F","SAT","SUN"].forEach(d => {
            const lecEl = document.querySelector(`.lec-day[value="${d}"]`);
            const labEl = document.querySelector(`.lab-day[value="${d}"]`);
            if (lecEl) lecEl.checked = (cfg.lecture_days || ["MW","TTH","F"]).includes(d);
            if (labEl) labEl.checked = (cfg.lab_days || ["MW","TTH","F"]).includes(d);
        });

        // render subject checklists
        const satHtml = subjects.map(s => `
            <label style="display:block;">
                <input type="checkbox" class="sat-subj" value="${s.code}" ${satSet.has(s.code) ? "checked" : ""}>
                ${s.code} — ${s.name} <small>(${s.program})</small>
            </label>`).join("");

        const sunHtml = subjects.map(s => `
            <label style="display:block;">
                <input type="checkbox" class="sun-subj" value="${s.code}" ${sunSet.has(s.code) ? "checked" : ""}>
                ${s.code} — ${s.name} <small>(${s.program})</small>
            </label>`).join("");

        document.getElementById("satSubjectList").innerHTML = satHtml || "<i>No subjects uploaded yet.</i>";
        document.getElementById("sunSubjectList").innerHTML = sunHtml || "<i>No subjects uploaded yet.</i>";

        setStatus("✅ Subject lists loaded.");
    } catch (err) {
        setStatus("❌ Failed to load subjects");
    }
}

async function saveScheduleConfig() {
    const lecture_days = [...document.querySelectorAll(".lec-day:checked")].map(el => el.value);
    const lab_days = [...document.querySelectorAll(".lab-day:checked")].map(el => el.value);
    const saturday_subjects = [...document.querySelectorAll(".sat-subj:checked")].map(el => el.value);
    const sunday_subjects = [...document.querySelectorAll(".sun-subj:checked")].map(el => el.value);

    if (!lecture_days.length && !lab_days.length) {
        setStatus("⚠️ Select at least one day for lecture or lab.");
        return;
    }

    try {
        const res = await fetch(`${API}/dept/${CURRENT_DEPT}/schedule_config`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders() },
            body: JSON.stringify({ lecture_days, lab_days, saturday_subjects, sunday_subjects })
        });
        const data = await res.json();
        setStatus(`✅ Schedule config saved for ${CURRENT_DEPT}.`);
    } catch (err) {
        setStatus("❌ Failed to save schedule config");
    }
}