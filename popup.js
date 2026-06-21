const addButton = document.getElementById('add-button');
const addForm = document.getElementById('add-form');
const saveButton = document.getElementById('save-button');
const cancelButton = document.getElementById('cancel-button');
const missionList = document.getElementById('mission-list');
const template = document.getElementById('list_template');
const exportBtn = document.getElementById('export-btn');
const importBtn = document.getElementById('import-btn');
const importFile = document.getElementById('import-file');
const statsStrip = document.getElementById('stats-strip');
const searchInput = document.getElementById('search-input');
const filterStatus = document.getElementById('filter-status');
const toast = document.getElementById('toast');

const formTitle = document.getElementById('form-title');
const formUrl = document.getElementById('form-url');
const formDeadline = document.getElementById('form-deadline');
const formUpdateDate = document.getElementById('form-update-date');
const formStatusSelect = document.getElementById('form-status-select');
const formNotes = document.getElementById('form-notes');
const editId = document.getElementById('edit-id');
const formHeader = document.getElementById('form-header');

let allMissions = [];
let toastTimer = null;

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeApp);
} else {
    initializeApp();
}

function initializeApp() {
    addButton.addEventListener('click', async () => {
        let tabTitle = '';
        let tabUrl = '';
        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tab) { tabTitle = tab.title || ''; tabUrl = tab.url || ''; }
        } catch (e) {}
        openForm({ title: tabTitle, url: tabUrl, appStatus: 'To Apply' }, false);
    });

    cancelButton.addEventListener('click', closeForm);

    saveButton.addEventListener('click', async () => {
        const title = formTitle.value.trim();
        const url = formUrl.value.trim();
        const deadline = formDeadline.value;
        const updateDate = formUpdateDate.value;
        const appStatus = formStatusSelect.value;
        const notes = formNotes.value.trim();
        const id = editId.value;

        if (!title || !url) {
            showToast('Title and URL are required.');
            return;
        }
        if (deadline && updateDate && updateDate > deadline) {
            showToast('Heads up: expected update is after the deadline.');
        }

        const missions = await DueListStorage.load();

        if (id) {
            const index = missions.findIndex((m) => m.id === id);
            if (index !== -1) {
                missions[index] = {
                    ...missions[index],
                    title, url, deadline, updateDate, appStatus, notes
                };
            }
        } else {
            missions.push(DueListStorage.createMission({ title, url, deadline, updateDate, appStatus, notes }));
        }

        await DueListStorage.save(missions);
        allMissions = missions;
        renderAll();
        closeForm();
        showToast(id ? 'Application updated.' : 'Application added.');
    });

    exportBtn.addEventListener('click', async () => {
        const missions = await DueListStorage.load();
        const blob = new Blob([JSON.stringify(missions, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `duelist-backup-${todayIso()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Backup downloaded.');
    });

    importBtn.addEventListener('click', () => importFile.click());

    importFile.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const imported = JSON.parse(event.target.result);
                if (!Array.isArray(imported)) {
                    showToast('That file is not a valid DueList backup.');
                    importFile.value = '';
                    return;
                }
                if (confirm(`Import ${imported.length} application(s)? This replaces your current list.`)) {
                    const { missions: normalized } = normalizeImported(imported);
                    await DueListStorage.save(normalized);
                    allMissions = normalized;
                    renderAll();
                    showToast('Backup imported.');
                }
            } catch (err) {
                showToast('Could not read that file — is it valid JSON?');
            }
            importFile.value = '';
        };
        reader.readAsText(file);
    });

    searchInput.addEventListener('input', renderAll);
    filterStatus.addEventListener('change', renderAll);

    document.addEventListener('keydown', (e) => {
        if (addForm.style.display === 'none') return;
        if (e.key === 'Escape') closeForm();
        if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA') saveButton.click();
    });

    init();
}

function normalizeImported(missions) {
    const seen = new Set();
    const out = missions.map((m) => {
        let id = m.id;
        if (!id || seen.has(id)) id = DueListStorage.genId();
        seen.add(id);
        return {
            id,
            title: m.title || 'Untitled',
            url: m.url || '',
            deadline: m.deadline || '',
            updateDate: m.updateDate || '',
            appStatus: m.appStatus || 'To Apply',
            status: m.status || 'pending',
            notes: m.notes || '',
            dateAdded: m.dateAdded || new Date().toISOString()
        };
    });
    return { missions: out };
}

function openForm(mission, isEdit) {
    formTitle.value = mission.title || '';
    formUrl.value = mission.url || '';
    formDeadline.value = mission.deadline || '';
    formUpdateDate.value = mission.updateDate || '';
    formStatusSelect.value = mission.appStatus || 'To Apply';
    formNotes.value = mission.notes || '';
    editId.value = isEdit ? mission.id : '';

    formHeader.textContent = isEdit ? 'Edit application' : 'Add application';
    saveButton.textContent = isEdit ? 'Update' : 'Save';

    addForm.style.display = 'block';
    addButton.style.display = 'none';
    formTitle.focus();
}

function closeForm() {
    addForm.style.display = 'none';
    addButton.style.display = 'block';
    formTitle.value = '';
    formUrl.value = '';
    formDeadline.value = '';
    formUpdateDate.value = '';
    formStatusSelect.value = 'To Apply';
    formNotes.value = '';
    editId.value = '';
}

async function init() {
    allMissions = await DueListStorage.load();
    renderAll();
}

function sortMissions(missions) {
    return [...missions].sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        if (a.deadline && b.deadline) return a.deadline.localeCompare(b.deadline);
        if (a.deadline) return -1;
        if (b.deadline) return 1;
        return new Date(b.dateAdded || 0) - new Date(a.dateAdded || 0);
    });
}

function daysUntil(dateString) {
    if (!dateString) return null;
    const parts = dateString.split('-');
    if (parts.length !== 3) return null;
    const [y, m, d] = parts.map(Number);
    const target = new Date(y, m - 1, d);
    if (isNaN(target.getTime())) return null;
    target.setHours(0, 0, 0, 0);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

function urgencyLevel(mission) {
    if (mission.appStatus === 'Rejected' || mission.appStatus === 'Offer') return 'none';
    const d = daysUntil(mission.deadline);
    if (d === null) return 'none';
    if (d <= 1) return 'urgent';
    if (d <= 5) return 'soon';
    return 'ok';
}

async function deleteMission(id) {
    if (!confirm('Delete this application? This cannot be undone.')) return;
    const missions = await DueListStorage.load();
    const filtered = missions.filter((m) => m.id !== id);
    await DueListStorage.save(filtered);
    allMissions = filtered;
    renderAll();
    showToast('Application deleted.');
}

function getFiltered() {
    const query = searchInput.value.trim().toLowerCase();
    const statusFilter = filterStatus.value;
    return allMissions.filter((m) => {
        if (statusFilter !== 'all' && (m.appStatus || 'To Apply') !== statusFilter) return false;
        if (!query) return true;
        const hay = `${m.title || ''} ${m.url || ''} ${m.notes || ''}`.toLowerCase();
        return hay.includes(query);
    });
}

function renderAll() {
    renderStats();
    renderMissions(sortMissions(getFiltered()));
}

function renderStats() {
    const counts = { 'To Apply': 0, 'Applied': 0, 'Interview': 0, 'Offer': 0 };
    let urgentCount = 0;
    allMissions.forEach((m) => {
        const status = m.appStatus || 'To Apply';
        if (counts[status] !== undefined) counts[status]++;
        if (urgencyLevel(m) === 'urgent') urgentCount++;
    });

    statsStrip.innerHTML = `
        <div class="stat-pill"><div class="num">${counts['To Apply']}</div><div class="lbl">To apply</div></div>
        <div class="stat-pill"><div class="num">${counts['Applied']}</div><div class="lbl">Applied</div></div>
        <div class="stat-pill"><div class="num">${counts['Interview']}</div><div class="lbl">Interview</div></div>
        <div class="stat-pill ${urgentCount > 0 ? 'urgent' : ''}"><div class="num">${urgentCount}</div><div class="lbl">Due soon</div></div>
    `;
}

function renderMissions(missions) {
    missionList.innerHTML = '';

    if (missions.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-state';
        empty.textContent = allMissions.length === 0
            ? 'No applications yet. Click "Add new" to track your first one.'
            : 'No applications match your search or filter.';
        missionList.appendChild(empty);
        return;
    }

    for (const item of missions) {
        const li = template.content.firstElementChild.cloneNode(true);
        const urgency = urgencyLevel(item);

        li.querySelector('.urgency-bar').classList.add(urgency === 'none' ? 'ok' : urgency);
        li.querySelector('.title').textContent = item.title;

        const badge = li.querySelector('.status-badge');
        const statusText = item.appStatus || 'To Apply';
        badge.textContent = statusText;
        badge.className = 'status-badge ' + statusText.toLowerCase().replace(/\s+/g, '-');

        const deadlineBadge = li.querySelector('.deadline-badge');
        deadlineBadge.textContent = formatDeadlineLabel(item.deadline, urgency);
        if (urgency === 'urgent') deadlineBadge.classList.add('urgent');
        if (urgency === 'soon') deadlineBadge.classList.add('soon');

        const updateDateElem = li.querySelector('.update-date');
        if (item.updateDate) {
            updateDateElem.textContent = 'Update: ' + formatDate(item.updateDate);
            updateDateElem.style.display = 'inline-block';
        } else {
            updateDateElem.style.display = 'none';
        }

        const notesRow = li.querySelector('.notes-row');
        if (item.notes) {
            notesRow.textContent = item.notes;
            notesRow.style.display = 'block';
        }

        const link = li.querySelector('.link');
        if (item.url) {
            link.href = item.url;
        } else {
            link.style.display = 'none';
        }

        li.querySelector('.delete-button').addEventListener('click', () => deleteMission(item.id));
        li.querySelector('.edit-button').addEventListener('click', () => openForm(item, true));

        missionList.appendChild(li);
    }
}

function formatDeadlineLabel(dateString, urgency) {
    if (!dateString) return 'No deadline';
    const d = daysUntil(dateString);
    const formatted = formatDate(dateString);
    if (d === null) return formatted;
    if (d < 0) return `${formatted} (overdue)`;
    if (d === 0) return `${formatted} (today)`;
    if (d === 1) return `${formatted} (tomorrow)`;
    if (urgency === 'soon') return `${formatted} (${d}d)`;
    return formatted;
}

function formatDate(dateString) {
    if (!dateString) return 'No deadline';
    const parts = dateString.split('-');
    if (parts.length === 3) return `${parts[1]}/${parts[2]}/${parts[0]}`;
    return dateString;
}

function todayIso() {
    return new Date().toISOString().slice(0, 10);
}

function showToast(message) {
    toast.textContent = message;
    toast.style.display = 'block';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast.style.display = 'none'; }, 2600);
}
