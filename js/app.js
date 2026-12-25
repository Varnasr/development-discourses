/**
 * Development Discourses - Library Frontend
 * ImpactMojo (impactmojo.in)
 *
 * Vanilla JS, zero dependencies. Handles search, multi-facet filtering,
 * URL-synced state, export, and result rendering.
 */

(function () {
    'use strict';

    // State
    let allResources = [];
    let filteredResources = [];
    let currentTopic = 'all';
    let currentType = 'all';
    let currentAccess = 'all';
    let currentDecade = 'all';
    let currentSort = 'title';
    let currentSearch = '';
    let currentView = 'list';
    let displayCount = 50;
    let savedOnly = false;
    const PAGE_SIZE = 50;
    const RECENT_KEY = 'imx_recent';
    const BOOKMARK_KEY = 'imx_bookmarks';

    // ---- Bookmarks (saved reading list) ----
    function resKey(r) { return String(r.id || r.url || r.title || ''); }
    function getBookmarks() {
        try { return JSON.parse(localStorage.getItem(BOOKMARK_KEY)) || []; } catch (e) { return []; }
    }
    function isBookmarked(key) { return getBookmarks().indexOf(key) !== -1; }
    function toggleBookmark(key) {
        const m = getBookmarks(); const i = m.indexOf(key);
        if (i === -1) m.push(key); else m.splice(i, 1);
        try { localStorage.setItem(BOOKMARK_KEY, JSON.stringify(m)); } catch (e) { /* ignore */ }
        return i === -1;
    }
    function bookmarkSvg(filled) {
        return '<svg viewBox="0 0 24 24" fill="' + (filled ? 'currentColor' : 'none') +
            '" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
    }
    function updateSavedCount() {
        const el = document.querySelector('#savedBtn .saved-count');
        if (!el) return;
        const n = getBookmarks().length;
        el.textContent = n;
        el.classList.toggle('visible', n > 0);
    }

    // DOM refs
    const searchInput = document.getElementById('searchInput');
    const clearSearch = document.getElementById('clearSearch');
    const topicFilters = document.getElementById('topicFilters');
    const typeFilters = document.getElementById('typeFilters');
    const accessFilters = document.getElementById('accessFilters');
    const decadeFilters = document.getElementById('decadeFilters');
    const activeFilters = document.getElementById('activeFilters');
    const filterToggle = document.getElementById('filterToggle');
    const filterToggleCount = document.getElementById('filterToggleCount');
    const sortSelect = document.getElementById('sortSelect');
    const resourcesList = document.getElementById('resourcesList');
    const resultsCount = document.getElementById('resultsCount');
    const noResults = document.getElementById('noResults');
    const loadMoreContainer = document.getElementById('loadMoreContainer');
    const loadMoreBtn = document.getElementById('loadMoreBtn');
    const resetFilters = document.getElementById('resetFilters');
    const aboutTopics = document.getElementById('aboutTopics');
    const randomBtn = document.getElementById('randomBtn');
    const exportBtn = document.getElementById('exportBtn');
    const exportDropdown = document.getElementById('exportDropdown');
    const backToTop = document.getElementById('backToTop');

    // Stats
    const totalCount = document.getElementById('totalCount');
    const topicCount = document.getElementById('topicCount');
    const openCount = document.getElementById('openCount');
    const freeCount = document.getElementById('freeCount');
    const checkCount = document.getElementById('checkCount');
    let statsPromise = null;

    // Init
    async function init() {
        showLoadingSkeleton();
        try {
            // Both at once: the figures in the masthead come from stats.json,
            // the list from resources.json.
            loadStats().then(updateStats).catch(() => updateStats(null));
            const response = await fetch('data/resources.json');
            allResources = await response.json();
        } catch (e) {
            console.error('Failed to load resources:', e);
            resourcesList.innerHTML = '<p class="load-error">Could not load resources. Make sure data/resources.json exists.</p>';
            resultsCount.textContent = 'The library could not be loaded';
            return;
        }

        buildTopicFilters();
        buildDecadeFilters();
        buildAboutTopics();
        readStateFromURL();

        applyFilters();
        bindEvents();
        setupInsights();
        renderFeatured();
        setupYearbox();
    }

    // ---- Featured entry (rotates on every load) ----
    function renderFeatured() {
        const wrap = document.getElementById('featured');
        const link = document.getElementById('featuredLink');
        const meta = document.getElementById('featuredMeta');
        if (!wrap || !link || !meta || !allResources.length) return;
        // Prefer entries that have their own page and a summary to show.
        const pool = allResources.filter(r => r.id && r.description);
        const list = pool.length ? pool : allResources;
        const r = list[Math.floor(Math.random() * list.length)];
        link.textContent = r.title;
        link.href = r.id ? 'resource/' + encodeURIComponent(r.id) + '.html' : r.url;
        if (!r.id) { link.target = '_blank'; link.rel = 'noopener'; }
        const bits = [];
        if (r.authors) bits.push(r.authors.split(/,\s*/)[0] + (r.authors.indexOf(',') > -1 ? ' et al.' : ''));
        if (r.year) bits.push(String(r.year));
        bits.push(accessLabelOf(r.access_type || 'check_access'));
        meta.textContent = bits.join(' · ');
        wrap.hidden = false;
    }

    // ---- 2026-in-review notice (temporary, dismissible per visitor) ----
    function setupYearbox() {
        const box = document.getElementById('yearbox');
        const close = document.getElementById('yearboxClose');
        if (!box || !close) return;
        var dismissed = false;
        try { dismissed = localStorage.getItem('imx_dd_yearbox') === 'dismissed'; } catch (e) {}
        if (dismissed) { box.hidden = true; return; }
        close.addEventListener('click', function () {
            box.hidden = true;
            try { localStorage.setItem('imx_dd_yearbox', 'dismissed'); } catch (e) {}
        });
    }

    // ---- Insights dashboard ----
    function setupInsights() {
        const btn = document.getElementById('insightsBtn');
        const panel = document.getElementById('insightsPanel');
        if (!btn || !panel) return;
        let loaded = false;

        function barChart(title, obj, clickTopic) {
            const rows = Object.keys(obj || {}).map(k => ({ label: k, count: obj[k] }))
                .sort((a, b) => b.count - a.count);
            if (!rows.length) return '';
            const max = Math.max.apply(null, rows.map(r => r.count));
            const bars = rows.map(r => {
                const pct = Math.round((r.count / max) * 100);
                const attrs = clickTopic ? ` data-topic="${escapeAttr(r.label)}" role="button" tabindex="0"` : '';
                return `<div class="insight-bar${clickTopic ? ' clickable' : ''}"${attrs}>
                    <span class="insight-bar-label">${escapeHtml(prettyLabel(r.label))}</span>
                    <span class="insight-bar-track"><span class="insight-bar-fill" style="width:${pct}%"></span></span>
                    <span class="insight-bar-value">${r.count}</span>
                </div>`;
            }).join('');
            return `<div class="insight-group"><h3 class="insight-group-title">${escapeHtml(title)}</h3>${bars}</div>`;
        }

        function prettyLabel(k) {
            return ({ grey_literature: 'Grey literature', paper: 'Papers', book: 'Books',
                open_access: 'Open access', free_to_read: 'Free to read', check_access: 'Check access' })[k] || k;
        }

        function render(s) {
            const tiles = [
                { v: s.total, l: 'Resources' },
                { v: s.topic_count, l: 'Topics' },
                { v: (s.by_type && s.by_type.paper) || 0, l: 'Papers' },
                { v: (s.by_access && s.by_access.open_access) || 0, l: 'Open access' },
                { v: (s.year_min && s.year_max) ? (s.year_min + ' to ' + s.year_max) : 'n/a', l: 'Year span' },
            ];
            panel.innerHTML =
                '<div class="insight-tiles">' +
                tiles.map(x => `<div class="insight-tile"><span class="insight-tile-value">${x.v}</span><span class="insight-tile-label">${x.l}</span></div>`).join('') +
                '</div><div class="insight-charts">' +
                barChart('By topic', s.by_topic, true) +
                barChart('By type', s.by_type, false) +
                barChart('By access', s.by_access, false) +
                '</div><p class="insight-note">Generated from the library index. Select a topic to filter by it.</p>';

            panel.querySelectorAll('[data-topic]').forEach(el => {
                const apply = () => {
                    currentTopic = el.dataset.topic;
                    setActivePill(topicFilters, currentTopic);
                    displayCount = PAGE_SIZE;
                    applyFilters();
                    document.getElementById('library').scrollIntoView();
                };
                el.addEventListener('click', apply);
                el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); apply(); } });
            });
        }

        btn.addEventListener('click', function () {
            const open = panel.classList.toggle('open');
            btn.classList.toggle('active', open);
            btn.setAttribute('aria-expanded', String(open));
            if (open && !loaded) {
                loaded = true;
                panel.innerHTML = '<div class="insight-loading">Loading insights…</div>';
                loadStats()
                    .then(render)
                    .catch(() => { panel.innerHTML = '<div class="insight-loading">Insights unavailable.</div>'; });
            }
        });
    }

    function showLoadingSkeleton() {
        let html = '';
        for (let i = 0; i < 8; i++) {
            html += '<div class="loading-skeleton"></div>';
        }
        resourcesList.innerHTML = html;
    }

    // data/stats.json is written by the build from the same records, so the
    // masthead never carries a typed number.
    function loadStats() {
        if (!statsPromise) {
            statsPromise = fetch('data/stats.json').then(r => r.ok ? r.json() : Promise.reject());
        }
        return statsPromise;
    }

    function updateStats(s) {
        if (!s) return;
        const access = s.by_access || {};
        const n = v => Number(v || 0).toLocaleString('en-IN');
        totalCount.textContent = n(s.total);
        topicCount.textContent = n(s.topic_count);
        openCount.textContent = n(access.open_access);
        freeCount.textContent = n(access.free_to_read);
        checkCount.textContent = n(access.check_access);
    }

    // A resource curated into two topics belongs in both filters. The build
    // used to drop the second copy outright, so 24 assignments simply were not
    // there; `topics` carries all of them and `topic` remains the first.
    function topicsOf(r) {
        return (r.topics && r.topics.length) ? r.topics : (r.topic ? [r.topic] : []);
    }

    function buildTopicFilters() {
        const counts = {};
        allResources.forEach(r => topicsOf(r).forEach(t => { counts[t] = (counts[t] || 0) + 1; }));
        const topics = Object.keys(counts).sort();
        topics.forEach(topic => {
            const btn = document.createElement('button');
            btn.className = 'pill';
            btn.type = 'button';
            btn.setAttribute('aria-pressed', 'false');
            btn.dataset.filter = topic;
            btn.innerHTML = `${escapeHtml(topic)} <span class="pill-count">${counts[topic]}</span>`;
            topicFilters.appendChild(btn);
        });
    }

    function buildDecadeFilters() {
        const decades = new Set();
        allResources.forEach(r => {
            if (r.year) decades.add(decadeOf(r.year));
        });
        // Sort newest first
        const sorted = [...decades].sort((a, b) => b - a);
        sorted.forEach(d => {
            const btn = document.createElement('button');
            btn.className = 'pill';
            btn.type = 'button';
            btn.setAttribute('aria-pressed', 'false');
            btn.dataset.filter = String(d);
            btn.textContent = d < 2000 ? 'Pre-2000' : d + 's';
            decadeFilters.appendChild(btn);
        });
    }

    function decadeOf(year) {
        if (year < 2000) return 1990; // bucket everything pre-2000 together
        return Math.floor(year / 10) * 10;
    }

    function buildAboutTopics() {
        const topics = [...new Set(allResources.flatMap(topicsOf))].sort();
        aboutTopics.innerHTML = topics.map(t =>
            `<a class="topic-tag" href="?topic=${encodeURIComponent(t)}">${escapeHtml(t)}</a>`
        ).join('');
    }

    // ---- URL state ----
    function readStateFromURL() {
        const p = new URLSearchParams(window.location.search);
        const search = p.get('search') || p.get('q');
        if (search) {
            currentSearch = search.toLowerCase();
            searchInput.value = search;
            clearSearch.classList.add('visible');
        }
        if (p.get('topic')) currentTopic = p.get('topic');
        if (p.get('type')) currentType = p.get('type');
        if (p.get('access')) currentAccess = p.get('access');
        if (p.get('decade')) currentDecade = p.get('decade');
        if (p.get('sort')) currentSort = p.get('sort');
        if (p.get('view') === 'grid') currentView = 'grid';

        // Default sort to relevance when there is a search term
        if (currentSearch && !p.get('sort')) currentSort = 'relevance';

        // Reflect into controls
        sortSelect.value = currentSort;
        setActivePill(topicFilters, currentTopic);
        setActivePill(typeFilters, currentType);
        setActivePill(accessFilters, currentAccess);
        setActivePill(decadeFilters, currentDecade);
        if (currentView === 'grid') {
            setActiveView('grid');
            resourcesList.classList.add('grid-view');
        }
    }

    function setActiveView(view) {
        document.querySelectorAll('.view-btn').forEach(b => {
            const on = b.dataset.view === view;
            b.classList.toggle('active', on);
            b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
    }

    function setActivePill(container, value) {
        if (!container) return;
        let matched = false;
        container.querySelectorAll('.pill').forEach(p => {
            const on = p.dataset.filter === value;
            p.classList.toggle('active', on);
            // The selected filter was carried by a class alone, which is a
            // purely visual signal: a screen reader in one of these groups
            // heard five identically-named buttons with nothing to say which
            // one was in force.
            p.setAttribute('aria-pressed', on ? 'true' : 'false');
            if (on) matched = true;
        });
        if (!matched) {
            const fallback = container.querySelector('[data-filter="all"]');
            if (fallback) { fallback.classList.add('active'); fallback.setAttribute('aria-pressed', 'true'); }
        }
    }

    function writeStateToURL() {
        const p = new URLSearchParams();
        if (currentSearch) p.set('q', searchInput.value.trim());
        if (currentTopic !== 'all') p.set('topic', currentTopic);
        if (currentType !== 'all') p.set('type', currentType);
        if (currentAccess !== 'all') p.set('access', currentAccess);
        if (currentDecade !== 'all') p.set('decade', currentDecade);
        if (currentSort !== 'title' && currentSort !== 'relevance') p.set('sort', currentSort);
        if (currentView === 'grid') p.set('view', 'grid');
        const qs = p.toString();
        const url = qs ? '?' + qs : window.location.pathname;
        window.history.replaceState(null, '', url);
    }

    function bindEvents() {
        // Search
        searchInput.addEventListener('input', debounce(function () {
            currentSearch = this.value.trim().toLowerCase();
            clearSearch.classList.toggle('visible', currentSearch.length > 0);
            if (currentSearch && sortSelect.value === 'title') {
                currentSort = 'relevance';
                sortSelect.value = 'relevance';
            }
            displayCount = PAGE_SIZE;
            applyFilters();
        }, 180));

        clearSearch.addEventListener('click', function () {
            searchInput.value = '';
            currentSearch = '';
            clearSearch.classList.remove('visible');
            displayCount = PAGE_SIZE;
            searchInput.focus();
            applyFilters();
        });

        // Facet pill groups
        bindPillGroup(topicFilters, v => { currentTopic = v; });
        bindPillGroup(typeFilters, v => { currentType = v; });
        bindPillGroup(accessFilters, v => { currentAccess = v; });
        bindPillGroup(decadeFilters, v => { currentDecade = v; });

        // The three access figures in the masthead set the access filter.
        document.querySelectorAll('.figure[data-access]').forEach(a => {
            a.addEventListener('click', function (e) {
                e.preventDefault();
                currentAccess = this.dataset.access;
                setActivePill(accessFilters, currentAccess);
                displayCount = PAGE_SIZE;
                applyFilters();
                document.getElementById('library').scrollIntoView();
            });
        });

        // Sort
        sortSelect.addEventListener('change', function () {
            currentSort = this.value;
            applyFilters();
        });

        // View toggle
        document.querySelectorAll('.view-btn').forEach(btn => {
            btn.addEventListener('click', function () {
                currentView = this.dataset.view;
                setActiveView(currentView);
                resourcesList.classList.toggle('grid-view', currentView === 'grid');
                writeStateToURL();
            });
        });

        // Load more
        loadMoreBtn.addEventListener('click', function () {
            displayCount += PAGE_SIZE;
            renderResources();
        });

        // Reset
        resetFilters.addEventListener('click', resetAll);

        // Random resource
        if (randomBtn) randomBtn.addEventListener('click', function () {
            const pool = filteredResources.length ? filteredResources : allResources;
            if (!pool.length) return;
            const r = pool[Math.floor(Math.random() * pool.length)];
            window.location.href = r.id ? 'resource/' + encodeURIComponent(r.id) + '.html' : r.url;
        });

        // Bookmark toggle on cards (card is a link, so stop navigation)
        resourcesList.addEventListener('click', function (e) {
            const btn = e.target.closest('.rc-bookmark');
            if (!btn) return;
            e.preventDefault();
            e.stopPropagation();
            const key = decodeURIComponent(btn.dataset.key || '');
            const nowSaved = toggleBookmark(key);
            btn.classList.toggle('saved', nowSaved);
            btn.setAttribute('aria-pressed', String(nowSaved));
            btn.setAttribute('title', nowSaved ? 'Saved. Click to remove' : 'Save for later');
            btn.innerHTML = bookmarkSvg(nowSaved);
            updateSavedCount();
            if (savedOnly) { displayCount = PAGE_SIZE; applyFilters(); }
        });

        // Saved-only toggle
        const savedBtn = document.getElementById('savedBtn');
        if (savedBtn) savedBtn.addEventListener('click', function () {
            savedOnly = !savedOnly;
            savedBtn.classList.toggle('active', savedOnly);
            savedBtn.setAttribute('aria-pressed', String(savedOnly));
            displayCount = PAGE_SIZE;
            applyFilters();
        });
        updateSavedCount();

        // Export
        if (exportBtn) {
            exportBtn.addEventListener('click', function (e) {
                e.stopPropagation();
                const open = exportDropdown.style.display === 'block';
                exportDropdown.style.display = open ? 'none' : 'block';
                exportBtn.setAttribute('aria-expanded', String(!open));
            });
            exportDropdown.querySelectorAll('button').forEach(b => {
                b.addEventListener('click', function () {
                    exportResources(this.dataset.export);
                    exportDropdown.style.display = 'none';
                    exportBtn.setAttribute('aria-expanded', 'false');
                });
            });
            document.addEventListener('click', function () {
                exportDropdown.style.display = 'none';
                exportBtn.setAttribute('aria-expanded', 'false');
            });
        }

        // Back to top
        if (backToTop) {
            window.addEventListener('scroll', throttle(function () {
                backToTop.classList.toggle('visible', window.scrollY > 600);
            }, 200));
            backToTop.addEventListener('click', function () {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        }

        // Keyboard shortcut: focus search with /
        document.addEventListener('keydown', function (e) {
            if (e.key === '/' && document.activeElement !== searchInput) {
                e.preventDefault();
                searchInput.focus();
            }
            if (e.key === 'Escape' && document.activeElement === searchInput) {
                searchInput.blur();
            }
        });
    }

    function bindPillGroup(container, setter) {
        if (!container) return;
        container.addEventListener('click', function (e) {
            const pill = e.target.closest('.pill');
            if (!pill) return;
            setActivePill(container, pill.dataset.filter);
            setter(pill.dataset.filter);
            displayCount = PAGE_SIZE;
            applyFilters();
        });
    }

    function resetAll() {
        searchInput.value = '';
        currentSearch = '';
        currentTopic = 'all';
        currentType = 'all';
        currentAccess = 'all';
        currentDecade = 'all';
        currentSort = 'title';
        sortSelect.value = 'title';
        clearSearch.classList.remove('visible');
        [topicFilters, typeFilters, accessFilters, decadeFilters].forEach(c => setActivePill(c, 'all'));
        displayCount = PAGE_SIZE;
        applyFilters();
    }

    function applyFilters() {
        const terms = currentSearch ? currentSearch.split(/\s+/).filter(Boolean) : [];

        filteredResources = allResources.filter(r => {
            if (savedOnly && !isBookmarked(resKey(r))) return false;
            if (currentTopic !== 'all' && !topicsOf(r).includes(currentTopic)) return false;
            if (currentType !== 'all' && r.type !== currentType) return false;
            if (currentAccess !== 'all' && (r.access_type || 'check_access') !== currentAccess) return false;
            if (currentDecade !== 'all' && r.year && String(decadeOf(r.year)) !== currentDecade) return false;
            if (currentDecade !== 'all' && !r.year) return false;
            if (terms.length) {
                const haystack = `${r.title} ${r.authors} ${r.description} ${topicsOf(r).join(' ')} ${(r.tags || []).join(' ')}`.toLowerCase();
                if (!terms.every(term => haystack.includes(term))) return false;
            }
            return true;
        });

        sortResources(terms);
        renderActiveFilters();
        renderResources(terms);
        writeStateToURL();
    }

    function relevanceScore(r, terms) {
        const title = (r.title || '').toLowerCase();
        const authors = (r.authors || '').toLowerCase();
        const desc = (r.description || '').toLowerCase();
        let score = 0;
        terms.forEach(t => {
            if (title.includes(t)) score += 10;
            if (title.startsWith(t)) score += 5;
            if (authors.includes(t)) score += 4;
            if (desc.includes(t)) score += 1;
        });
        if (r.access_type === 'open_access') score += 0.5;
        return score;
    }

    function sortResources(terms) {
        filteredResources.sort((a, b) => {
            switch (currentSort) {
                case 'relevance':
                    if (terms && terms.length) {
                        const d = relevanceScore(b, terms) - relevanceScore(a, terms);
                        if (d !== 0) return d;
                    }
                    return a.title.localeCompare(b.title);
                case 'title':
                    return a.title.localeCompare(b.title);
                case 'title-desc':
                    return b.title.localeCompare(a.title);
                case 'year-desc':
                    return (b.year || 0) - (a.year || 0);
                case 'year-asc':
                    return (a.year || 0) - (b.year || 0);
                case 'author':
                    return (a.authors || '').localeCompare(b.authors || '');
                default:
                    return 0;
            }
        });
    }

    // Below 1024px the filter rail is behind a disclosure, so the button has
    // to say whether anything is on. A collapsed panel silently holding three
    // filters is a reader convinced the library is smaller than it is.
    if (filterToggle) {
        filterToggle.addEventListener('click', function () {
            const open = this.getAttribute('aria-expanded') === 'true';
            this.setAttribute('aria-expanded', open ? 'false' : 'true');
        });
    }

    function updateFilterToggleCount(n) {
        if (!filterToggleCount) return;
        filterToggleCount.hidden = n === 0;
        filterToggleCount.textContent = String(n);
    }

    function renderActiveFilters() {
        const chips = [];
        if (currentTopic !== 'all') chips.push({ k: 'topic', label: currentTopic });
        if (currentType !== 'all') chips.push({ k: 'type', label: typeLabelOf(currentType) });
        if (currentAccess !== 'all') chips.push({ k: 'access', label: accessLabelOf(currentAccess) });
        if (currentDecade !== 'all') chips.push({ k: 'decade', label: currentDecade < 2000 ? 'Pre-2000' : currentDecade + 's' });
        if (currentSearch) chips.push({ k: 'search', label: '"' + searchInput.value.trim() + '"' });

        updateFilterToggleCount(chips.filter(c => c.k !== 'search').length);

        if (!chips.length) {
            activeFilters.style.display = 'none';
            activeFilters.innerHTML = '';
            return;
        }
        activeFilters.style.display = 'flex';
        activeFilters.innerHTML =
            chips.map(c => `<button type="button" class="filter-chip" data-clear="${c.k}" aria-label="Remove filter: ${escapeAttr(c.label)}">${escapeHtml(c.label)} <span aria-hidden="true">&times;</span></button>`).join('') +
            '<button type="button" class="filter-chip filter-chip-clear" data-clear="allfilters">Clear all</button>';

        activeFilters.querySelectorAll('.filter-chip').forEach(chip => {
            chip.addEventListener('click', function () {
                const k = this.dataset.clear;
                if (k === 'allfilters') { resetAll(); return; }
                if (k === 'topic') { currentTopic = 'all'; setActivePill(topicFilters, 'all'); }
                if (k === 'type') { currentType = 'all'; setActivePill(typeFilters, 'all'); }
                if (k === 'access') { currentAccess = 'all'; setActivePill(accessFilters, 'all'); }
                if (k === 'decade') { currentDecade = 'all'; setActivePill(decadeFilters, 'all'); }
                if (k === 'search') { currentSearch = ''; searchInput.value = ''; clearSearch.classList.remove('visible'); }
                displayCount = PAGE_SIZE;
                applyFilters();
            });
        });
    }

    function renderResources(terms) {
        terms = terms || (currentSearch ? currentSearch.split(/\s+/).filter(Boolean) : []);
        const toShow = filteredResources.slice(0, displayCount);

        if (filteredResources.length === 0) {
            resourcesList.innerHTML = '';
            noResults.style.display = 'block';
            loadMoreContainer.style.display = 'none';
            resultsCount.textContent = 'No resources found';
            return;
        }

        noResults.style.display = 'none';
        resultsCount.innerHTML = `Showing ${toShow.length} of ${filteredResources.length}<span class="count-noun"> resources</span>`;

        const fragment = document.createDocumentFragment();

        toShow.forEach(r => {
            // An entry in the list, set like a line in a bibliography: the
            // title leads, then who and when, one or two lines of summary,
            // and a fixed row of type, access and topics.
            const card = document.createElement('article');
            card.className = 'resource-card';
            const href = r.id ? 'resource/' + encodeURIComponent(r.id) + '.html' : r.url;
            const ext = r.id ? '' : ' target="_blank" rel="noopener"';

            const accessClass = r.access_type || 'check_access';
            const accessLabel = accessLabelOf(accessClass);
            const bkey = resKey(r);
            const bsaved = isBookmarked(bkey);
            const year = r.year ? String(r.year) : 'n.d.';

            card.innerHTML = `
                <span class="resource-year">${year}</span>
                <div class="resource-body">
                    <h3 class="resource-title"><a href="${escapeAttr(href)}"${ext}>${highlight(r.title, terms)}</a></h3>
                    <p class="resource-byline"><span class="resource-authors">${highlight(r.authors || 'Unknown', terms)}</span><span class="resource-year-inline">${year}</span>${r.journal ? `<span class="resource-venue">${escapeHtml(r.journal)}</span>` : ''}</p>
                    ${r.description ? `<p class="resource-description">${highlight(truncate(r.description, 220), terms)}</p>` : ''}
                    <div class="resource-row">
                        <span class="resource-type">${typeLabelOf(r.type || 'paper')}</span>
                        <span class="access-badge access-${accessClass}">${accessLabel}</span>
                        <span class="resource-topics">${topicsOf(r).map(t => `<span class="resource-topic-tag">${escapeHtml(t)}</span>`).join('')}</span>
                    </div>
                </div>
                <button type="button" class="rc-bookmark${bsaved ? ' saved' : ''}" data-key="${encodeURIComponent(bkey)}" aria-pressed="${bsaved}" title="${bsaved ? 'Saved. Click to remove' : 'Save for later'}" aria-label="Save ${escapeAttr(r.title)}">${bookmarkSvg(bsaved)}</button>
            `;

            fragment.appendChild(card);
        });

        resourcesList.innerHTML = '';
        resourcesList.appendChild(fragment);

        loadMoreContainer.style.display = displayCount < filteredResources.length ? 'block' : 'none';
    }

    // ---- Export ----
    function exportResources(format) {
        if (!filteredResources.length) return;
        let content, mime, filename;
        if (format === 'bibtex') {
            content = filteredResources.map(toBibTeX).join('\n\n');
            mime = 'application/x-bibtex';
            filename = 'development-discourses.bib';
        } else if (format === 'csv') {
            content = toCSV(filteredResources);
            mime = 'text/csv';
            filename = 'development-discourses.csv';
        } else {
            content = JSON.stringify(filteredResources, null, 2);
            mime = 'application/json';
            filename = 'development-discourses.json';
        }
        downloadFile(content, mime, filename);
    }

    function toBibTeX(r) {
        const key = (r.id || 'resource').replace(/[^a-z0-9]+/gi, '_').substring(0, 32);
        const entryType = r.type === 'book' ? 'book' : (r.type === 'grey_literature' ? 'techreport' : 'article');
        return `@${entryType}{${key},
  author = {${r.authors || 'Unknown'}},
  title = {${r.title}},
  year = {${r.year || ''}},
  howpublished = {${escapeBib(topicsOf(r).join('; '))}},
  url = {${r.url}}${r.doi ? `,\n  doi = {${r.doi}}` : ''}
}`;
    }

    function escapeBib(s) { return (s || '').replace(/[{}]/g, ''); }

    function toCSV(rows) {
        const headers = ['title', 'authors', 'year', 'type', 'topics', 'access_type', 'url', 'alt_urls', 'description'];
        const esc = v => {
            const s = Array.isArray(v) ? v.join('; ')
                : String(v === undefined || v === null ? '' : v);
            return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
        };
        const lines = [headers.join(',')];
        rows.forEach(r => lines.push(headers.map(
            h => esc(h === 'topics' ? topicsOf(r) : r[h])).join(',')));
        return lines.join('\n');
    }

    function downloadFile(content, mime, filename) {
        const blob = new Blob([content], { type: mime + ';charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    // ---- Labels ----
    function typeLabelOf(t) {
        return t === 'grey_literature' ? 'Grey literature' : capitalize(t);
    }
    function accessLabelOf(a) {
        return a === 'open_access' ? 'Open access'
            : a === 'free_to_read' ? 'Free to read' : 'Check access';
    }

    // ---- Utilities ----
    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str == null ? '' : str;
        return div.innerHTML;
    }

    // escapeHtml leaves quotes alone, which is right in text and wrong inside
    // an attribute value.
    function escapeAttr(str) {
        return escapeHtml(str).replace(/"/g, '&quot;');
    }

    function highlight(str, terms) {
        const safe = escapeHtml(str);
        if (!terms || !terms.length) return safe;
        const escaped = terms
            .filter(t => t.length > 1)
            .map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .sort((a, b) => b.length - a.length);
        if (!escaped.length) return safe;
        const re = new RegExp('(' + escaped.join('|') + ')', 'gi');
        return safe.replace(re, '<mark>$1</mark>');
    }

    function capitalize(str) {
        return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
    }

    function truncate(str, len) {
        if (!str) return '';
        return str.length > len ? str.substring(0, len).trimEnd() + '…' : str;
    }

    function debounce(fn, delay) {
        let timer;
        return function (...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), delay);
        };
    }

    function throttle(fn, wait) {
        let last = 0, timer;
        return function (...args) {
            const now = Date.now();
            const remaining = wait - (now - last);
            if (remaining <= 0) {
                clearTimeout(timer);
                last = now;
                fn.apply(this, args);
            } else if (!timer) {
                timer = setTimeout(() => {
                    last = Date.now();
                    timer = null;
                    fn.apply(this, args);
                }, remaining);
            }
        };
    }

    // Start
    document.addEventListener('DOMContentLoaded', init);
})();
