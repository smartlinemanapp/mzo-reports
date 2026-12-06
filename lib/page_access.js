/**
 * Role → page access.
 * Five roles: admin, zone, division, ccc, viewer.
 * Anyone who does not map to one of those stays on `legacy` (today's pages).
 * The Supabase table is optional. Callers fall back to defaultMatrix().
 */
'use strict';

const ROLES = ['admin', 'zone', 'division', 'ccc', 'viewer'];
const CACHE_MS = 30 * 1000;

const ADMIN_PAGES = {
    'admin_users.html': true,
    'admin.html': true
};

const BRIEFING_PAGE = 'executive_briefing.html';

/** Admin can always open these, so the matrix editor cannot be switched off. */
const ADMIN_LOCKED = {
    'admin_users.html': true,
    'admin.html': true
};

const OPEN_PAGES = {
    'index.html': true,
    'login.html': true,
    '403.html': true,
    '404.html': true,
    '500.html': true,
    'offline.html': true
};

const PAGES = [
    { key: 'executive_briefing.html', label: 'Critical Analytics' },
    { key: 'admin_users.html', label: 'Users' },
    { key: 'admin.html', label: 'Structure' },
    { key: 'sheet_links.html', label: 'Sheet links' },
    { key: 'puja.html', label: 'Puja Reports' },
    { key: 'nsc.html', label: 'Pending NSC' },
    { key: 'historical_nsc.html', label: 'Historical Analysis' },
    { key: 'nsc/kpi.html', label: 'KPIs' },
    { key: 'weekly.html', label: 'Weekly Deposit vs Disposal' },
    { key: 'pending_mc.html', label: 'Pending Master Card' },
    { key: 'withheld.html', label: 'Withheld' },
    { key: 'pending_load_extension.html', label: 'Pending Load Extension' },
    { key: 'solar.html', label: 'Solar Connection' },
    { key: 'jjm.html', label: 'JJM Connection' },
    { key: 'meter_utilization.html', label: 'Meter Utilization' },
    { key: 'wridd.html', label: 'WRIDD Schemes' },
    { key: 'bharatnet.html', label: 'Bharat Net' },
    { key: 'icds.html', label: 'ICDS Connections' },
    { key: 'loss.html', label: 'Losses' },
    { key: 'performance_index.html', label: 'Performance Index' },
    { key: 'collection.html', label: 'Collection' },
    { key: 'disconnection.html', label: 'Disconnection Tracker' },
    { key: 'theft_assessment.html', label: 'Theft Assessment' },
    { key: 'remosd5000.html', label: 'REM OSD >₹5000/-' },
    { key: 'rem/defaulters.html', label: 'REM Defaulters' },
    { key: 'dd/upcomingDD.html', label: 'Upcoming DD' },
    { key: 'dd/dd_visit.html', label: 'DD Visit' },
    { key: 'consumer/defective_meter.html', label: 'Defective Meter' },
    { key: 'consumer/consumer.html', label: 'Consumers' },
    { key: 'docket.html', label: 'Docket Call' },
    { key: 'docket/kpi.html', label: 'Docket KPI' },
    { key: 'smart_meter/dashboard.html', label: 'Smart Meter Utilization' },
    { key: 'capex_all.html', label: 'Capex Summary' },
    { key: 'advance_onm.html', label: 'O&M Summary' },
    { key: 'power_map/map.html', label: 'Power Map' },
    { key: 'power_map/nh_sh_crossings.html', label: 'Electric Line–Highway Crossings' },
    { key: 'prt-oil/index.html', label: 'PRT/Transformer Records' },
    { key: 'feeder_outage.html', label: 'Feeder Outage' },
    { key: 'cmo.html', label: 'CMO Grievance' },
    { key: 'pmsgy.html', label: 'PM Surya Ghar' },
    { key: 'si-works/si.html', label: 'Priority SI Works' },
    { key: 'accident/accident.html', label: 'Accident Reports' },
    { key: 'safety_inspection.html', label: 'Safety App Reports' },
    { key: 'manpower.html', label: 'Manpower Report' },
    { key: 'Upkeeping/index.html', label: 'Substation Upkeeping' },
    { key: 'dtr/index.html', label: 'DTR Records' },
    { key: 'dtr/load.html', label: 'Peak Load Measurements' },
    { key: 'stock/index.html', label: 'Stock' },
    { key: 'important_sheets.html', label: 'Important Data Sheets' },
    { key: 'media_news.html', label: 'Power News Hub' },
    { key: 'summary.html', label: 'Summary' }
];

const PAGE_BY_KEY = {};
PAGES.forEach((page) => {
    PAGE_BY_KEY[page.key] = page;
});

const DIV_NAMES = {
    malda: true,
    chanchal: true,
    gazole: true,
    raiganj: true,
    islampur: true,
    balurghat: true,
    buniadpur: true
};

const CCC_NAMES = {};
[
    'Manikchak', 'Golapganj', 'Baishnabnagar', 'Kaliachak', 'Mothabari', 'Sujapur',
    'Rathbari', 'Fulbari', 'Mokdumpur', 'Bhaluka', 'Samsi', 'Paranpur', 'Chanchal',
    'Malatipur', 'Harishchandrapur', 'Kushida', 'Gazole', 'Aiho', 'Pandua', 'Bamongola',
    'Old Malda', 'Itahar', 'Hemtabad', 'Kaliyaganj', 'Raiganj', 'Birnagar', 'Karandighi',
    'Islampur', 'Chopra', 'Dalkhola', 'Goalpokher', 'Kanki', 'Balurghat', 'Tapan',
    'Kumarganj', 'Hili', 'Patiram', 'Buniadpur', 'Kusmandi', 'Harirampur', 'Gangarampur'
].forEach((name) => {
    CCC_NAMES[normOffice(name)] = true;
});

function normOffice(value) {
    return String(value || '')
        .toLowerCase()
        .replace(/region|division|divn|\bdiv\b|\bccc\b/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function filled(value) {
    const text = String(value || '').trim();
    if (!text) return '';
    if (/^(all|none|na|n\/a|y|n|-)$/i.test(text)) return '';
    return text;
}

function explicitRole(value) {
    const role = String(value || '').trim().toLowerCase();
    if (role === 'administrator') return 'admin';
    if (ROLES.indexOf(role) !== -1 || role === 'legacy') return role;
    return '';
}

function officeCode(value) {
    const match = String(value || '').match(/66[123]\d{4}/);
    return match ? match[0] : '';
}

function isCccValue(value) {
    const text = filled(value);
    if (!text) return false;
    if (officeCode(text)) return true;
    const key = normOffice(text);
    if (!key) return false;
    if (CCC_NAMES[key]) return true;
    if (DIV_NAMES[key]) return false;
    return true;
}

function isDivisionValue(value) {
    const text = filled(value);
    if (!text) return false;
    if (DIV_NAMES[normOffice(text)]) return true;
    return /^\d{4}$/.test(text);
}

/**
 * Map a portal user to an access role.
 * Explicit access_role or role wins. Otherwise the office grain:
 * CCC, then division, then region or zone. Blank jurisdiction stays legacy.
 */
function mapAccessRole(user) {
    if (!user) return 'legacy';
    const fromColumn = explicitRole(user.access_role || user.accessRole);
    if (fromColumn) return fromColumn;
    const fromRole = explicitRole(user.role || user.Role);
    if (fromRole) return fromRole;

    const ccc = filled(user.ccc_code || user.cccCode);
    const division = filled(user.division_code || user.divisionCode);
    const region = filled(user.region_code || user.regionCode);
    const zone = filled(user.zone_code || user.zoneCode);

    if (isCccValue(ccc)) return 'ccc';
    if (division || isDivisionValue(ccc)) return 'division';
    if (region || zone) return 'zone';
    return 'legacy';
}

function storedAccessRole(role) {
    const explicit = explicitRole(role);
    if (!explicit || explicit === 'legacy') return null;
    return explicit;
}

function roleColumnForSave(role) {
    const raw = String(role || '').trim();
    const explicit = explicitRole(raw);
    if (!explicit || explicit === 'legacy') return explicit === 'legacy' ? '' : raw;
    return explicit;
}

function defaultAllowed(role, pageKey) {
    if (OPEN_PAGES[pageKey]) return true;
    if (role === 'admin') return true;
    if (ADMIN_PAGES[pageKey]) return false;
    if (pageKey === BRIEFING_PAGE) return role === 'zone';
    return true;
}

function legacyAllowed(pageKey) {
    if (OPEN_PAGES[pageKey]) return true;
    if (ADMIN_PAGES[pageKey]) return false;
    return true;
}

function matrixFromRows(rows) {
    const cells = {};
    ROLES.forEach((role) => {
        cells[role] = {};
    });
    let count = 0;
    if (Array.isArray(rows)) {
        rows.forEach((row) => {
            const role = explicitRole(row && row.role);
            const key = row && row.page_key != null ? String(row.page_key) : '';
            if (!role || role === 'legacy' || !PAGE_BY_KEY[key]) return;
            const flag = row.allowed;
            cells[role][key] = flag === true || flag === 'true' || flag === 't' || flag === 1 || flag === '1';
            count += 1;
        });
    }
    return {
        source: count > 0 ? 'supabase' : 'default',
        cells: cells
    };
}

function defaultMatrix() {
    return matrixFromRows([]);
}

function isAllowed(matrix, role, pageKey) {
    const key = String(pageKey || '');
    if (!key || OPEN_PAGES[key]) return true;
    const accessRole = explicitRole(role) || 'legacy';
    if (accessRole === 'admin' && ADMIN_LOCKED[key]) return true;
    if (accessRole === 'legacy') return legacyAllowed(key);
    if (!PAGE_BY_KEY[key]) return true;
    const cells = matrix && matrix.cells && matrix.cells[accessRole];
    if (cells && typeof cells[key] === 'boolean') return cells[key];
    return defaultAllowed(accessRole, key);
}

function deniedKeys(matrix, role) {
    const denied = [];
    PAGES.forEach((page) => {
        if (!isAllowed(matrix, role, page.key)) denied.push(page.key);
    });
    return denied;
}

function editorCells(matrix) {
    const cells = {};
    ROLES.forEach((role) => {
        cells[role] = {};
        PAGES.forEach((page) => {
            cells[role][page.key] = isAllowed(matrix, role, page.key);
        });
    });
    return cells;
}

function normalizePageKey(pathName) {
    let text = String(pathName || '').split('?')[0].split('#')[0];
    try {
        text = decodeURIComponent(text);
    } catch (err) {
        text = String(pathName || '').split('?')[0];
    }
    if (!text || text === '/') return 'index.html';
    text = text.replace(/^\/+/, '');
    if (text.endsWith('/')) text += 'index.html';
    return text;
}

function pageKeyForApi(pathName) {
    const path = String(pathName || '');
    if (path === '/api/executive/briefing' || path.startsWith('/api/executive/')) return BRIEFING_PAGE;
    if (path.startsWith('/api/admin/') || path === '/api/access' || path.startsWith('/api/access/')) {
        return 'admin_users.html';
    }
    if (path === '/api/structures' || path.startsWith('/api/structures/')) return 'admin.html';
    return '';
}

function pageByKey(key) {
    return PAGE_BY_KEY[String(key || '')] || null;
}

module.exports = {
    ROLES,
    CACHE_MS,
    PAGES,
    ADMIN_LOCKED,
    BRIEFING_PAGE,
    mapAccessRole,
    storedAccessRole,
    roleColumnForSave,
    defaultAllowed,
    legacyAllowed,
    matrixFromRows,
    defaultMatrix,
    isAllowed,
    deniedKeys,
    editorCells,
    normalizePageKey,
    pageKeyForApi,
    pageByKey
};
