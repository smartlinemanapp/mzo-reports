'use strict';

/**
 * Role matrix and page gate. No live portal rows and no Supabase.
 */

const crypto = require('crypto');
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

const pageAccess = require('../lib/page_access');

function testMapping() {
    assert.strictEqual(pageAccess.mapAccessRole({ role: 'admin', ccc_code: 'Manikchak' }), 'admin');
    assert.strictEqual(pageAccess.mapAccessRole({ role: 'Zone' }), 'zone');
    assert.strictEqual(pageAccess.mapAccessRole({ role: 'viewer', division_code: 'Malda' }), 'viewer');
    assert.strictEqual(pageAccess.mapAccessRole({ access_role: 'ccc', role: 'admin' }), 'ccc');
    assert.strictEqual(pageAccess.mapAccessRole({ ccc_code: 'Manikchak' }), 'ccc');
    assert.strictEqual(pageAccess.mapAccessRole({ ccc_code: '6611108' }), 'ccc');
    assert.strictEqual(pageAccess.mapAccessRole({ ccc_code: 'Malda' }), 'division');
    assert.strictEqual(pageAccess.mapAccessRole({ division_code: 'Raiganj' }), 'division');
    assert.strictEqual(pageAccess.mapAccessRole({ region_code: 'Balurghat' }), 'zone');
    assert.strictEqual(pageAccess.mapAccessRole({ zone_code: 'MZO' }), 'zone');
    assert.strictEqual(pageAccess.mapAccessRole({ role: 'user' }), 'legacy');
    assert.strictEqual(pageAccess.mapAccessRole({ role: '' }), 'legacy');
    assert.strictEqual(pageAccess.mapAccessRole({ role: 'guest' }), 'legacy');
    assert.strictEqual(pageAccess.storedAccessRole('division'), 'division');
    assert.strictEqual(pageAccess.storedAccessRole(''), null);
    assert.strictEqual(pageAccess.storedAccessRole('legacy'), null);
}

function testDefaultMatrix() {
    const matrix = pageAccess.defaultMatrix();
    assert.strictEqual(matrix.source, 'default');
    pageAccess.ROLES.forEach((role) => {
        assert.strictEqual(pageAccess.isAllowed(matrix, role, 'loss.html'), true, role + ' loss');
        assert.strictEqual(pageAccess.isAllowed(matrix, role, 'admin_users.html'), role === 'admin', role + ' admin page');
        assert.strictEqual(pageAccess.isAllowed(matrix, role, 'admin.html'), role === 'admin', role + ' structure');
        const briefing = role === 'admin' || role === 'zone';
        assert.strictEqual(pageAccess.isAllowed(matrix, role, 'executive_briefing.html'), briefing, role + ' briefing');
    });
    assert.strictEqual(pageAccess.isAllowed(matrix, 'legacy', 'executive_briefing.html'), true);
    assert.strictEqual(pageAccess.isAllowed(matrix, 'legacy', 'admin_users.html'), false);
    assert.strictEqual(pageAccess.isAllowed(matrix, 'legacy', 'not-a-portal-page.html'), true);
    assert.strictEqual(pageAccess.isAllowed(matrix, 'admin', 'admin_users.html'), true);

    const locked = pageAccess.matrixFromRows([
        { role: 'admin', page_key: 'admin_users.html', allowed: false },
        { role: 'zone', page_key: 'loss.html', allowed: false }
    ]);
    assert.strictEqual(locked.source, 'supabase');
    assert.strictEqual(pageAccess.isAllowed(locked, 'admin', 'admin_users.html'), true);
    assert.strictEqual(pageAccess.isAllowed(locked, 'zone', 'loss.html'), false);
    assert.strictEqual(pageAccess.isAllowed(locked, 'zone', 'nsc.html'), true);
    assert.strictEqual(pageAccess.pageKeyForApi('/api/executive/briefing'), 'executive_briefing.html');
    assert.strictEqual(pageAccess.pageKeyForApi('/api/admin/users'), 'admin_users.html');
    assert.strictEqual(pageAccess.pageKeyForApi('/api/structures/update'), 'admin.html');
    assert.strictEqual(pageAccess.pageKeyForApi('/api/hub/versions'), '');
    assert.strictEqual(pageAccess.normalizePageKey('/'), 'index.html');
    assert.strictEqual(pageAccess.normalizePageKey('/loss.html'), 'loss.html');
}

function testCatalogMatchesHomeAndSql() {
    const root = path.join(__dirname, '..');
    const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const keys = {};
    pageAccess.PAGES.forEach((page) => {
        keys[page.key] = true;
    });
    const seen = home.match(/data-page="([^"]+)"/g) || [];
    seen.forEach((attr) => {
        const key = attr.slice('data-page="'.length, -1);
        assert.ok(keys[key], 'home page missing from matrix: ' + key);
    });
    ['admin_users.html', 'admin.html', 'sheet_links.html', 'executive_briefing.html'].forEach((key) => {
        assert.ok(keys[key], key);
    });
    const sql = fs.readFileSync(path.join(root, 'scripts', 'create_mzo_insight_page_access.sql'), 'utf8');
    pageAccess.PAGES.forEach((page) => {
        assert.ok(sql.indexOf("'" + page.key + "'") !== -1, 'sql missing ' + page.key);
    });
    assert.ok(sql.indexOf('ENABLE ROW LEVEL SECURITY') !== -1);
    assert.ok(sql.indexOf('REVOKE ALL ON TABLE mzo_insight.page_access FROM anon') !== -1);
    assert.ok(sql.indexOf('access_role') !== -1);
}

function sign(profile, secret) {
    const body = Buffer.from(JSON.stringify({
        profile: profile,
        expiry: Date.now() + 60 * 60 * 1000
    })).toString('base64');
    const signature = crypto.createHmac('sha256', secret).update(body).digest('base64');
    return body + '.' + signature;
}

function request(server, method, urlPath, cookie) {
    return new Promise((resolve, reject) => {
        const headers = {};
        if (cookie) headers.Cookie = 'mzo_session=' + cookie;
        const req = http.request({
            hostname: '127.0.0.1',
            port: server.address().port,
            path: urlPath,
            method: method,
            headers: headers
        }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    body: Buffer.concat(chunks).toString('utf8')
                });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function testHttp() {
    process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(24).toString('hex');
    process.env.MZO_TEST = '1';
    const secret = process.env.JWT_SECRET;
    global.__mzoTestUsers = async function () {
        return [
            { Username: 'clerk', PIN: '1234', Name: 'Clerk', role: 'user' },
            { Username: 'boss', PIN: '9999', Name: 'Boss', role: 'admin' }
        ];
    };
    const app = require('../server.js');
    const server = await new Promise((resolve) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    try {
        const clerk = sign({ Username: 'clerk', Name: 'Clerk', role: 'admin' }, secret);
        const boss = sign({ Username: 'boss', Name: 'Boss', role: 'user' }, secret);
        const division = sign({ Username: 'mzo-access-probe-div', role: '', division_code: 'Malda' }, secret);
        const zone = sign({ Username: 'mzo-access-probe-zone', role: '', zone_code: 'MZO' }, secret);
        const viewer = sign({ Username: 'mzo-access-probe-viewer', role: 'viewer' }, secret);
        const legacy = sign({ Username: 'mzo-access-probe-legacy', role: 'user' }, secret);

        let res = await request(server, 'GET', '/api/executive/briefing');
        assert.strictEqual(res.status, 401);

        res = await request(server, 'GET', '/api/executive/briefing', division);
        assert.strictEqual(res.status, 403);
        assert.ok(res.body.indexOf('forbidden') !== -1);

        res = await request(server, 'GET', '/api/executive/briefing', viewer);
        assert.strictEqual(res.status, 403);

        res = await request(server, 'GET', '/api/executive/briefing', zone);
        assert.strictEqual(res.status, 200);

        res = await request(server, 'GET', '/api/executive/briefing', legacy);
        assert.strictEqual(res.status, 200);

        res = await request(server, 'GET', '/api/executive/briefing', boss);
        assert.strictEqual(res.status, 200);

        res = await request(server, 'GET', '/api/admin/users', division);
        assert.strictEqual(res.status, 403);

        res = await request(server, 'GET', '/api/admin/users', clerk);
        assert.strictEqual(res.status, 403);

        res = await request(server, 'GET', '/executive_briefing.html', division);
        assert.strictEqual(res.status, 403);
        assert.ok(res.body.indexOf('No access') !== -1);

        res = await request(server, 'GET', '/admin_users.html', zone);
        assert.strictEqual(res.status, 403);
        assert.ok(res.body.indexOf('No access') !== -1);

        res = await request(server, 'GET', '/admin_users.html', boss);
        assert.strictEqual(res.status, 200);
        assert.ok(res.body.indexOf('accessMatrix') !== -1);

        res = await request(server, 'GET', '/loss.html', viewer);
        assert.strictEqual(res.status, 200);

        res = await request(server, 'GET', '/index.html', division);
        assert.strictEqual(res.status, 200);

        res = await request(server, 'GET', '/api/me/access', division);
        assert.strictEqual(res.status, 200);
        const mine = JSON.parse(res.body);
        assert.strictEqual(mine.role, 'division');
        assert.ok(mine.denied.indexOf('executive_briefing.html') !== -1);
        assert.ok(mine.denied.indexOf('admin_users.html') !== -1);
        assert.ok(mine.denied.indexOf('loss.html') === -1);

        res = await request(server, 'GET', '/api/me/access', boss);
        const adminAccess = JSON.parse(res.body);
        assert.strictEqual(adminAccess.role, 'admin');
        assert.strictEqual(adminAccess.denied.length, 0);

        res = await request(server, 'GET', '/api/access/matrix', boss);
        assert.strictEqual(res.status, 200);
        const matrix = JSON.parse(res.body);
        assert.strictEqual(matrix.source, 'default');
        assert.strictEqual(matrix.cells.zone['executive_briefing.html'], true);
        assert.strictEqual(matrix.cells.division['executive_briefing.html'], false);

        res = await request(server, 'GET', '/api/access/matrix', division);
        assert.strictEqual(res.status, 403);

        res = await request(server, 'GET', '/api/users-csv', clerk);
        assert.strictEqual(res.status, 200);
        assert.ok(res.body.indexOf('1234') === -1);

        const forged = sign({ Username: 'mzo-access-probe-forged', role: 'admin' }, secret);
        res = await request(server, 'GET', '/api/admin/users', forged);
        assert.strictEqual(res.status, 403);
        res = await request(server, 'GET', '/api/executive/briefing', forged);
        assert.strictEqual(res.status, 200);
    } finally {
        server.close();
    }
}

async function main() {
    testMapping();
    testDefaultMatrix();
    testCatalogMatchesHomeAndSql();
    await testHttp();
    console.log('page access tests passed');
}

main().catch((err) => {
    console.error(err && err.stack ? err.stack : err);
    process.exit(1);
});
