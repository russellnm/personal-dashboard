(function () {
    'use strict';

    // ─────────────────────────────────────────────────────────────────
    // PROFILE MANAGER
    // ─────────────────────────────────────────────────────────────────
    function createProfileManager() {
        let profile = {
            name: '',
            email: '',
            color: '#2563eb',
            lastUpdated: null,
        };

        function saveToStorage() {
            try { localStorage.setItem('dashboard_profile', JSON.stringify(profile)); } catch (_) {}
        }

        return {
            get()         { return { ...profile }; },
            update(data)  { profile = { ...profile, ...data, lastUpdated: new Date().toISOString() }; saveToStorage(); },
            toJSON()      { return JSON.stringify(profile, null, 2); },
            fromJSON(raw) { const p = JSON.parse(raw); profile = { ...profile, ...p }; },
        };
    }

    // ─────────────────────────────────────────────────────────────────
    // TASK MANAGER
    // ─────────────────────────────────────────────────────────────────
    function createTaskManager() {
        let tasks  = [];
        let nextId = 1;

        function saveToStorage() {
            try { localStorage.setItem('dashboard_tasks', JSON.stringify(tasks)); } catch (_) {}
        }

        return {
            add(title, priority = 'medium') {
                tasks.push({ id: nextId++, title: title.trim(), priority, status: 'pending', createdAt: new Date().toISOString() });
                saveToStorage();
            },

            // map — immutably toggle status
            toggle(id) {
                tasks = tasks.map(t => t.id === id ? { ...t, status: t.status === 'pending' ? 'done' : 'pending' } : t);
                saveToStorage();
            },

            // filter — remove by id
            remove(id) { tasks = tasks.filter(t => t.id !== id); saveToStorage(); },

            // filter — by status
            getFiltered(status) { return status === 'all' ? [...tasks] : tasks.filter(t => t.status === status); },

            // sort — by criterion
            getSorted(by, sourceList) {
                const list = sourceList || [...tasks];
                const ORDER = { high: 0, medium: 1, low: 2 };
                return [...list].sort((a, b) => {
                    if (by === 'priority') return ORDER[a.priority] - ORDER[b.priority];
                    if (by === 'alpha')    return a.title.localeCompare(b.title);
                    return new Date(b.createdAt) - new Date(a.createdAt);
                });
            },

            // reduce — aggregate stats in one pass
            getStats() {
                return tasks.reduce((acc, t) => { acc.total++; acc[t.status]++; return acc; }, { total: 0, pending: 0, done: 0 });
            },

            toJSON()      { return JSON.stringify(tasks, null, 2); },
            fromJSON(raw) {
                const parsed = JSON.parse(raw);
                if (!Array.isArray(parsed)) throw new Error('Expected a JSON array of tasks.');
                tasks = parsed.map((t, i) => ({
                    id:        typeof t.id === 'number' ? t.id : i + 1,
                    title:     String(t.title || 'Untitled').trim(),
                    priority:  ['high', 'medium', 'low'].includes(t.priority) ? t.priority : 'medium',
                    status:    ['pending', 'done'].includes(t.status) ? t.status : 'pending',
                    createdAt: t.createdAt || new Date().toISOString(),
                }));
                nextId = tasks.reduce((max, t) => Math.max(max, t.id), 0) + 1;
                saveToStorage();
            },
        };
    }

    // ─────────────────────────────────────────────────────────────────
    // MARKET DATA MANAGER — CoinGecko API (no key required)
    // ─────────────────────────────────────────────────────────────────
    function createApiDataManager() {

        // Watchlist stored separately per tab
        const favorites = { users: new Set(), posts: new Set() };

        // Format a USD dollar value compactly (e.g. $1.23T, $890B, $1,234.56)
        function formatUSD(num) {
            if (num === null || num === undefined) return 'N/A';
            if (num >= 1e12) return `$${(num / 1e12).toFixed(2)}T`;
            if (num >= 1e9)  return `$${(num / 1e9).toFixed(2)}B`;
            if (num >= 1e6)  return `$${(num / 1e6).toFixed(2)}M`;
            return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 4 }).format(num);
        }

        function formatSupply(num, symbol) {
            if (!num) return 'N/A';
            if (num >= 1e9)  return `${(num / 1e9).toFixed(2)}B ${symbol.toUpperCase()}`;
            if (num >= 1e6)  return `${(num / 1e6).toFixed(2)}M ${symbol.toUpperCase()}`;
            return `${num.toLocaleString()} ${symbol.toUpperCase()}`;
        }

        // Fetch top 12 coins by market cap using async/await
        async function fetchUsers() {
            const url = 'https://api.coingecko.com/api/v3/coins/markets' +
                        '?vs_currency=usd&order=market_cap_desc&per_page=12&page=1&sparkline=false';
            const response = await fetch(url);
            if (!response.ok) throw new Error(`HTTP ${response.status} — could not load market data.`);
            const data = await response.json();

            // map — normalize each coin into a consistent display shape
            return data.map(coin => ({
                id:       coin.id,
                name:     coin.name,
                symbol:   coin.symbol,
                image:    coin.image,
                price:    formatUSD(coin.current_price),
                change24h: coin.price_change_percentage_24h,
                details: [
                    { label: 'Rank',       value: `#${coin.market_cap_rank}` },
                    { label: 'Market Cap', value: formatUSD(coin.market_cap) },
                    { label: 'Volume 24h', value: formatUSD(coin.total_volume) },
                    { label: '24h High',   value: formatUSD(coin.high_24h) },
                    { label: '24h Low',    value: formatUSD(coin.low_24h) },
                    { label: 'Supply',     value: formatSupply(coin.circulating_supply, coin.symbol) },
                ],
            }));
        }

        // Fetch trending coins (top 10 by search volume in last 24h) using async/await
        async function fetchPosts() {
            const response = await fetch('https://api.coingecko.com/api/v3/search/trending');
            if (!response.ok) throw new Error(`HTTP ${response.status} — could not load trending data.`);
            const json = await response.json();

            // filter — keep only coin entries (API also returns NFTs/categories)
            // map — normalize trending items to match the same shape as top coins
            return json.coins
                .filter(entry => entry.item)
                .map(entry => {
                    const item = entry.item;
                    const change = item.data?.price_change_percentage_24h?.usd ?? null;
                    const rawPrice = item.data?.price ?? null;
                    return {
                        id:       item.id,
                        name:     item.name,
                        symbol:   item.symbol,
                        image:    item.small || item.thumb,
                        price:    rawPrice ? formatUSD(rawPrice) : 'N/A',
                        change24h: change,
                        details: [
                            { label: 'Rank',       value: item.market_cap_rank ? `#${item.market_cap_rank}` : 'N/A' },
                            { label: 'Market Cap', value: item.data?.market_cap     || 'N/A' },
                            { label: 'Volume 24h', value: item.data?.total_volume   || 'N/A' },
                            { label: 'Score',      value: `#${item.score + 1} trending` },
                        ],
                    };
                });
        }

        // Simulate saving a watchlist entry to a backend API (mock POST)
        async function simulateSave(tab, item) {
            await new Promise(resolve => setTimeout(resolve, 700));
            if (Math.random() < 0.1) throw new Error('Network timeout — try again.');
            console.log(`[Mock API] POST /api/watchlist`, { tab, id: item.id, name: item.name });
            return { ok: true, savedAt: new Date().toISOString() };
        }

        return {
            fetchUsers,
            fetchPosts,
            simulateSave,
            isFavorited(tab, id)    { return favorites[tab].has(id); },
            toggleFavorite(tab, id) {
                if (favorites[tab].has(id)) favorites[tab].delete(id);
                else                        favorites[tab].add(id);
            },
            getFavoriteIds(tab) { return [...favorites[tab]]; },
        };
    }

    // ─────────────────────────────────────────────────────────────────
    // VALIDATION
    // ─────────────────────────────────────────────────────────────────
    function validateName(name) {
        if (!name || name.trim().length === 0) return 'Name is required.';
        if (name.trim().length < 2)            return 'Name must be at least 2 characters.';
        if (name.trim().length > 60)           return 'Name must be 60 characters or fewer.';
        return null;
    }

    function validateEmail(email) {
        if (!email || email.trim().length === 0) return 'Email address is required.';
        const pattern = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
        if (!pattern.test(email.trim()))         return 'Enter a valid email (e.g. you@example.com).';
        return null;
    }

    function showFieldError(inputEl, errorEl, message) {
        inputEl.classList.add('input-error');
        inputEl.classList.remove('input-success');
        errorEl.textContent = message;
        errorEl.classList.add('visible');
    }

    function clearFieldError(inputEl, errorEl) {
        inputEl.classList.remove('input-error');
        inputEl.classList.add('input-success');
        errorEl.textContent = '';
        errorEl.classList.remove('visible');
    }

    // ─────────────────────────────────────────────────────────────────
    // RENDER — Profile
    // ─────────────────────────────────────────────────────────────────
    function renderProfile(profile) {
        const displayName  = document.getElementById('displayName');
        const displayEmail = document.getElementById('displayEmail');
        const displayColor = document.getElementById('displayColor');
        const colorPreview = document.getElementById('colorPreview');
        const profileMeta  = document.getElementById('profileMeta');

        if (profile.name)  displayName.textContent  = profile.name;
        else               displayName.innerHTML     = '<span class="empty-state">Enter your name</span>';

        if (profile.email) displayEmail.textContent = profile.email;
        else               displayEmail.innerHTML   = '<span class="empty-state">Enter your email</span>';

        if (profile.color) {
            displayColor.textContent = profile.color.toUpperCase();
            colorPreview.style.backgroundColor = profile.color;
        }

        if (profile.lastUpdated) {
            profileMeta.textContent = `Last updated: ${new Date(profile.lastUpdated).toLocaleString()}`;
        }
    }

    // Prevent XSS before injecting user content into innerHTML
    function escapeHTML(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    // ─────────────────────────────────────────────────────────────────
    // RENDER — Tasks
    // ─────────────────────────────────────────────────────────────────
    function renderTasks(taskList, stats) {
        const listEl  = document.getElementById('taskList');
        const statsEl = document.getElementById('taskStats');

        statsEl.innerHTML = `
            <span class="stat-badge stat-total"   title="Total tasks">Total: ${stats.total}</span>
            <span class="stat-badge stat-pending" title="Tasks still pending">Pending: ${stats.pending}</span>
            <span class="stat-badge stat-done"    title="Completed tasks">Done: ${stats.done}</span>
        `;

        if (taskList.length === 0) {
            listEl.innerHTML = '<p class="task-empty">No tasks here — add one above.</p>';
            return;
        }

        // map — each task object into an HTML string
        listEl.innerHTML = taskList.map(task => {
            const date      = new Date(task.createdAt).toLocaleDateString();
            const doneClass = task.status === 'done' ? 'done' : '';
            return `
                <div class="task-item ${doneClass}" data-id="${task.id}">
                    <input type="checkbox" class="task-checkbox"
                        ${task.status === 'done' ? 'checked' : ''}
                        aria-label="Mark task as ${task.status === 'done' ? 'pending' : 'done'}">
                    <span class="task-title">${escapeHTML(task.title)}</span>
                    <span class="priority-badge priority-${task.priority}">${task.priority}</span>
                    <span class="task-date">${date}</span>
                    <button class="btn-delete-task" aria-label="Delete task" title="Delete task">&#10005;</button>
                </div>
            `;
        }).join('');
    }

    // ─────────────────────────────────────────────────────────────────
    // RENDER — Crypto market cards
    // ─────────────────────────────────────────────────────────────────
    function renderApiCards(items, tab, apiManager) {
        const resultsEl = document.getElementById('apiResults');
        const emptyEl   = document.getElementById('apiEmpty');

        if (!items || items.length === 0) {
            resultsEl.innerHTML = '';
            emptyEl.classList.add('visible');
            return;
        }

        emptyEl.classList.remove('visible');

        // map — each coin into a card HTML string
        resultsEl.innerHTML = items.map(item => {
            const isFav    = apiManager.isFavorited(tab, item.id);
            const favIcon  = isFav ? '&#9733;' : '&#9734;';
            const favClass = isFav ? 'favorited' : '';
            const favTip   = isFav ? 'Remove from watchlist' : 'Add to watchlist';

            // Determine change badge class and label
            const change   = item.change24h;
            let changeBadge = '';
            if (change === null || change === undefined) {
                changeBadge = '<span class="change-badge change-flat">N/A</span>';
            } else if (change >= 0) {
                changeBadge = `<span class="change-badge change-up">&#9650; ${change.toFixed(2)}%</span>`;
            } else {
                changeBadge = `<span class="change-badge change-down">&#9660; ${Math.abs(change).toFixed(2)}%</span>`;
            }

            // map detail cells into a two-column grid
            const detailCells = item.details.map(d => `
                <div class="detail-cell">
                    <span class="detail-label">${escapeHTML(d.label)}</span>
                    <span class="detail-value">${escapeHTML(String(d.value))}</span>
                </div>
            `).join('');

            return `
                <div class="api-card" data-id="${escapeHTML(item.id)}">
                    <div class="api-card-header">
                        <img
                            class="api-card-avatar"
                            src="${escapeHTML(item.image || '')}"
                            alt="${escapeHTML(item.name)}"
                            onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
                        >
                        <div class="api-card-avatar-fallback" style="display:none;">
                            ${escapeHTML(item.symbol.slice(0, 2).toUpperCase())}
                        </div>
                        <div class="api-card-info">
                            <div class="api-card-title">${escapeHTML(item.name)}</div>
                            <div class="api-card-symbol">${escapeHTML(item.symbol.toUpperCase())}</div>
                        </div>
                        <div class="api-card-price-block">
                            <div class="api-card-price">${escapeHTML(item.price)}</div>
                            ${changeBadge}
                        </div>
                        <div class="api-card-controls">
                            <button class="btn-favorite ${favClass}" data-id="${escapeHTML(item.id)}"
                                title="${favTip}" aria-label="${favTip}">${favIcon}</button>
                            <span class="api-card-chevron">&#9660;</span>
                        </div>
                    </div>
                    <div class="api-card-detail">
                        <div class="detail-grid">${detailCells}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    // Update the watchlist tray above the results
    function renderFavoritesBar(items, tab, apiManager) {
        const bar    = document.getElementById('apiFavoritesBar');
        const tagsEl = document.getElementById('apiFavoriteTags');
        const favIds = apiManager.getFavoriteIds(tab);

        // filter — only items the user has starred
        const favItems = items ? items.filter(i => favIds.includes(i.id)) : [];

        if (favItems.length === 0) { bar.classList.remove('visible'); return; }

        bar.classList.add('visible');
        // map — each favorite into a pill tag
        tagsEl.innerHTML = favItems.map(i =>
            `<span class="fav-tag">${escapeHTML(i.name)}</span>`
        ).join('');
    }

    // Update the last-fetched timestamp
    function updateTimestamp() {
        const el = document.getElementById('apiTimestamp');
        if (el) el.textContent = `via CoinGecko API · updated ${new Date().toLocaleTimeString()}`;
    }

    // ─────────────────────────────────────────────────────────────────
    // TOAST
    // ─────────────────────────────────────────────────────────────────
    function showToast(message, type) {
        const existing = document.getElementById('dashToast');
        if (existing) existing.remove();

        const BG = { success: '#16a34a', error: '#dc2626', info: '#2563eb' };
        const bg = BG[type] || BG.info;

        const toast = document.createElement('div');
        toast.id = 'dashToast';
        toast.textContent = message;
        toast.style.cssText = `
            position: fixed;
            top: 24px; right: 24px;
            background: ${bg};
            color: white;
            padding: 11px 20px;
            border-radius: 10px;
            box-shadow: 0 8px 24px rgba(0,0,0,0.18);
            font-family: 'Outfit', sans-serif;
            font-weight: 600;
            font-size: 13px;
            z-index: 3000;
            animation: slideInRight 0.3s ease;
            letter-spacing: 0.1px;
        `;
        document.body.appendChild(toast);

        setTimeout(() => {
            toast.style.animation = 'slideOutRight 0.3s ease';
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    }

    // ─────────────────────────────────────────────────────────────────
    // MAIN
    // ─────────────────────────────────────────────────────────────────
    document.addEventListener('DOMContentLoaded', function () {

        const profileManager = createProfileManager();
        const taskManager    = createTaskManager();
        const apiManager     = createApiDataManager();

        // Restore localStorage state
        try {
            const saved = localStorage.getItem('dashboard_profile');
            if (saved) { profileManager.fromJSON(saved); renderProfile(profileManager.get()); }
        } catch (_) {}

        try {
            const saved = localStorage.getItem('dashboard_tasks');
            if (saved) { taskManager.fromJSON(saved); refreshTaskView(); }
        } catch (_) {}

        // ── DOM refs ────────────────────────────────────────────────
        const form         = document.getElementById('userForm');
        const nameInput    = document.getElementById('userName');
        const emailInput   = document.getElementById('userEmail');
        const colorInput   = document.getElementById('userColor');
        const nameError    = document.getElementById('nameError');
        const emailError   = document.getElementById('emailError');

        const taskInput    = document.getElementById('taskInput');
        const taskPriority = document.getElementById('taskPriority');
        const addTaskBtn   = document.getElementById('addTaskBtn');
        const taskError    = document.getElementById('taskError');
        const filterStatus = document.getElementById('filterStatus');
        const sortBy       = document.getElementById('sortBy');
        const taskListEl   = document.getElementById('taskList');

        const exportBtn    = document.getElementById('exportBtn');
        const importBtn    = document.getElementById('importBtn');
        const jsonModal    = document.getElementById('jsonModal');
        const jsonInput    = document.getElementById('jsonInput');
        const modalClose   = document.getElementById('modalClose');
        const modalImport  = document.getElementById('modalImport');
        const modalTitle   = document.getElementById('modalTitle');

        const tabUsers     = document.getElementById('tabUsers');
        const tabPosts     = document.getElementById('tabPosts');
        const apiReloadBtn = document.getElementById('apiReloadBtn');
        const apiLoading   = document.getElementById('apiLoading');
        const apiError     = document.getElementById('apiError');
        const apiEmpty     = document.getElementById('apiEmpty');
        const apiResults   = document.getElementById('apiResults');
        const apiSaveSt    = document.getElementById('apiSaveStatus');

        colorInput.value = profileManager.get().color;

        // ── Market data state ───────────────────────────────────────
        let activeTab  = 'users';
        let cachedData = { users: null, posts: null };

        function setApiUiState(state, message) {
            apiLoading.classList.toggle('visible', state === 'loading');
            apiError.classList.toggle('visible',   state === 'error');
            apiEmpty.classList.toggle('visible',   state === 'empty');
            if (state === 'error') apiError.textContent = `⚠ ${message || 'Something went wrong.'}`;
            apiReloadBtn.disabled = (state === 'loading');
        }

        function showSaveStatus(state, message) {
            apiSaveSt.className = `api-save-status visible ${state}`;
            apiSaveSt.textContent = message;
            if (state !== 'saving') setTimeout(() => apiSaveSt.classList.remove('visible'), 3000);
        }

        // Main fetch — async/await with try/catch for error handling
        async function loadApiData(tab, forceRefresh) {
            if (cachedData[tab] && !forceRefresh) {
                renderApiCards(cachedData[tab], tab, apiManager);
                renderFavoritesBar(cachedData[tab], tab, apiManager);
                setApiUiState('done');
                return;
            }

            setApiUiState('loading');
            apiResults.innerHTML = '';

            try {
                const data = tab === 'users'
                    ? await apiManager.fetchUsers()
                    : await apiManager.fetchPosts();

                cachedData[tab] = data;

                if (data.length === 0) { setApiUiState('empty'); return; }

                setApiUiState('done');
                renderApiCards(data, tab, apiManager);
                renderFavoritesBar(data, tab, apiManager);
                updateTimestamp();

            } catch (err) {
                // Catch network errors and bad HTTP responses
                setApiUiState('error', err.message || 'Failed to fetch market data.');
            }
        }

        // ── Profile form ────────────────────────────────────────────
        form.addEventListener('submit', function (e) {
            e.preventDefault();
            const name  = nameInput.value.trim();
            const email = emailInput.value.trim();
            const color = colorInput.value;
            const nameErr  = validateName(name);
            const emailErr = validateEmail(email);
            let hasError = false;

            if (nameErr)  { showFieldError(nameInput,  nameError,  nameErr);  hasError = true; }
            else          { clearFieldError(nameInput,  nameError); }
            if (emailErr) { showFieldError(emailInput, emailError, emailErr); hasError = true; }
            else          { clearFieldError(emailInput, emailError); }
            if (hasError) return;

            profileManager.update({ name, email, color });
            renderProfile(profileManager.get());
            showToast('Profile updated!', 'success');
        });

        emailInput.addEventListener('blur', function () {
            const val = emailInput.value.trim();
            if (!val) return;
            const err = validateEmail(val);
            if (err) showFieldError(emailInput, emailError, err);
            else     clearFieldError(emailInput, emailError);
        });

        nameInput.addEventListener('input', function () {
            if (nameInput.classList.contains('input-error') && !validateName(nameInput.value.trim())) {
                clearFieldError(nameInput, nameError);
            }
        });

        colorInput.addEventListener('input', function () {
            document.getElementById('colorPreview').style.backgroundColor = colorInput.value;
        });

        // ── Task helpers ────────────────────────────────────────────
        function refreshTaskView() {
            const filtered = taskManager.getFiltered(filterStatus.value);
            const sorted   = taskManager.getSorted(sortBy.value, filtered);
            const stats    = taskManager.getStats();
            renderTasks(sorted, stats);
        }

        function addTask() {
            const title = taskInput.value.trim();
            if (!title) {
                taskError.textContent = 'Task title cannot be empty.';
                taskError.classList.add('visible');
                taskInput.focus();
                return;
            }
            if (title.length > 100) {
                taskError.textContent = 'Task title must be 100 characters or fewer.';
                taskError.classList.add('visible');
                return;
            }
            taskError.classList.remove('visible');
            taskManager.add(title, taskPriority.value);
            taskInput.value    = '';
            taskPriority.value = 'medium';
            refreshTaskView();
            showToast('Task added!', 'info');
        }

        addTaskBtn.addEventListener('click', addTask);
        taskInput.addEventListener('keydown', e => { if (e.key === 'Enter') addTask(); });
        taskInput.addEventListener('input', () => {
            if (taskInput.value.trim()) taskError.classList.remove('visible');
        });

        // Event delegation for task checkboxes and deletes
        taskListEl.addEventListener('click', function (e) {
            const item = e.target.closest('.task-item');
            if (!item) return;
            const id = parseInt(item.dataset.id, 10);
            if (e.target.classList.contains('task-checkbox')) { taskManager.toggle(id); refreshTaskView(); }
            if (e.target.classList.contains('btn-delete-task')) {
                taskManager.remove(id);
                refreshTaskView();
                showToast('Task removed.', 'error');
            }
        });

        filterStatus.addEventListener('change', refreshTaskView);
        sortBy.addEventListener('change', refreshTaskView);

        exportBtn.addEventListener('click', function () {
            jsonInput.value           = taskManager.toJSON();
            jsonInput.readOnly        = true;
            modalImport.style.display = 'none';
            modalTitle.textContent    = 'Export Tasks (JSON)';
            jsonModal.classList.add('open');
        });

        importBtn.addEventListener('click', function () {
            jsonInput.value           = '';
            jsonInput.readOnly        = false;
            modalImport.style.display = '';
            modalTitle.textContent    = 'Import Tasks (JSON)';
            jsonModal.classList.add('open');
            setTimeout(() => jsonInput.focus(), 50);
        });

        modalClose.addEventListener('click', () => jsonModal.classList.remove('open'));
        jsonModal.addEventListener('click', e => { if (e.target === jsonModal) jsonModal.classList.remove('open'); });

        modalImport.addEventListener('click', function () {
            const raw = jsonInput.value.trim();
            if (!raw) { showToast('Paste JSON data first.', 'error'); return; }
            try {
                taskManager.fromJSON(raw);
                refreshTaskView();
                jsonModal.classList.remove('open');
                showToast('Tasks imported!', 'success');
            } catch (_) {
                showToast('Invalid JSON — could not import.', 'error');
            }
        });

        // ── Market data tab switching ───────────────────────────────
        function switchTab(tab) {
            activeTab = tab;
            tabUsers.classList.toggle('active', tab === 'users');
            tabPosts.classList.toggle('active', tab === 'posts');
            tabUsers.setAttribute('aria-selected', tab === 'users');
            tabPosts.setAttribute('aria-selected', tab === 'posts');
            apiResults.innerHTML = '';
            renderFavoritesBar(cachedData[tab], tab, apiManager);
            loadApiData(tab, false);
        }

        tabUsers.addEventListener('click', () => switchTab('users'));
        tabPosts.addEventListener('click', () => switchTab('posts'));

        // Force a fresh fetch on reload
        apiReloadBtn.addEventListener('click', () => {
            cachedData[activeTab] = null;
            loadApiData(activeTab, true);
            showToast('Refreshing market data...', 'info');
        });

        // Event delegation for expand/collapse and watchlist starring
        apiResults.addEventListener('click', async function (e) {
            const card   = e.target.closest('.api-card');
            const favBtn = e.target.closest('.btn-favorite');
            const header = e.target.closest('.api-card-header');
            if (!card) return;

            const id   = card.dataset.id;
            const item = cachedData[activeTab] && cachedData[activeTab].find(i => i.id === id);

            // Watchlist star — simulate saving to API
            if (favBtn) {
                apiManager.toggleFavorite(activeTab, id);
                const isFav = apiManager.isFavorited(activeTab, id);
                favBtn.innerHTML = isFav ? '&#9733;' : '&#9734;';
                favBtn.title     = isFav ? 'Remove from watchlist' : 'Add to watchlist';
                favBtn.classList.toggle('favorited', isFav);
                renderFavoritesBar(cachedData[activeTab], activeTab, apiManager);

                if (isFav && item) {
                    showSaveStatus('saving', '⟳ Saving to watchlist...');
                    try {
                        await apiManager.simulateSave(activeTab, item);
                        showSaveStatus('saved', `✓ ${item.name} added to watchlist!`);
                        showToast(`${item.name} added to watchlist!`, 'success');
                    } catch (err) {
                        // Revert optimistic toggle if save fails
                        apiManager.toggleFavorite(activeTab, id);
                        favBtn.innerHTML = '&#9734;';
                        favBtn.classList.remove('favorited');
                        renderFavoritesBar(cachedData[activeTab], activeTab, apiManager);
                        showSaveStatus('error', `⚠ Save failed: ${err.message}`);
                        showToast('Could not save — please try again.', 'error');
                    }
                } else {
                    apiSaveSt.classList.remove('visible');
                }
                return;
            }

            // Expand / collapse detail panel
            if (header) card.classList.toggle('expanded');
        });

        // Initial data load on page ready
        loadApiData('users', false);
    });

})();