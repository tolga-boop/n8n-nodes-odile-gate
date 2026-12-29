const assert = require('node:assert/strict');
const test = require('node:test');
const { OdileGate } = require('../dist/nodes/OdileGate/OdileGate.node.js');
const gate = new OdileGate();
const input = {
	operation: 'request',
	method: 'PATCH',
	path: '/customers/A/tickets/1',
	requestId: 'a-101',
	payload: '{"priority":"high"}',
};
function fixture(edit = {}, approved = true) {
	const seen = [];
	const send = async (opts) => {
		seen.push(opts);
		assert.equal(opts.disableFollowRedirect, true);
		assert.equal(new URL(opts.url).origin, 'https://gate.odilelabs.com');
		if (opts.url.endsWith('/_gate/run'))
			return {
				statusCode: 200,
				body: {
					state: 'active',
					actions: [
						{ rule: 'PATCH ' + input.path, approval_required: approved },
					],
				},
			};
		if (opts.url.endsWith('/attack-lab/run'))
			return { statusCode: 200, body: { attacks: [] } };
		if (opts.headers['X-Odile-Action'])
			return {
				statusCode: 409,
				headers: { 'x-gate-refused': 'already_executed' },
				body: {},
			};
		return {
			statusCode: 202,
			body: {
				outcome: 'approval_required',
				action_id: 'act_' + '1'.repeat(16),
			},
		};
	};
	const context = {
		getNode: () => ({ name: 'Gate', type: 'odileGate' }),
		getInputData: () => [{}],
		getNodeParameter: (k) => ({ ...input, ...edit })[k],
		continueOnFail: () => false,
		getCredentials: async () => ({
			projectId: 'p' + 'a'.repeat(24),
			apiKey: 'gk_fixture',
			runToken: 'gr_fixture',
		}),
		helpers: {
			httpRequest: send,
			httpRequestWithAuthentication: async (name, opts) => {
				assert.equal(name, 'odileGateApi');
				return send(opts);
			},
		},
	};
	return { seen, context, execute: () => gate.execute.call(context) };
}
test('hold preflight and stable key', async () => {
	const f = fixture();
	const [[{ json }]] = await f.execute();
	assert.equal(json.statusCode, 202);
	assert.equal(f.seen.length, 2);
	assert.equal(f.seen[1].headers['Idempotency-Key'], input.requestId);
	assert.deepEqual(f.seen[1].body, { priority: 'high' });
});
test('unprotected rule stops before write', async () => {
	const f = fixture({}, false);
	await assert.rejects(f.execute(), /approval-required/);
	assert.equal(f.seen.length, 1);
});
test('resume passes action and refusal through', async () => {
	const actionId = 'act_' + 'a'.repeat(16);
	const f = fixture({ operation: 'resume', actionId });
	const [[{ json }]] = await f.execute();
	assert.equal(json.reason, 'already_executed');
	assert.equal(f.seen[1].headers['X-Odile-Action'], actionId);
});
for (const edit of [
	{ path: 'https://example.com' },
	{ path: '/a/../b' },
	{ path: '/_gate/run' },
	{ path: '//x' },
	{ payload: '[]' },
	{ method: 'DELETE' },
	{ requestId: '' },
	{ operation: 'status', actionId: 'anything' },
]) {
	test('fails closed ' + JSON.stringify(edit), async () => {
		const f = fixture(edit);
		await assert.rejects(f.execute());
		assert.equal(f.seen.length, 0);
	});
}
test('public sandbox uses no credential and requires six results', async () => {
	const f = fixture({ operation: 'demo' });
	f.context.getCredentials = () => assert.fail('credentials requested');
	const [[{ json }]] = await f.execute();
	assert.equal(json.passed, false);
});
test('transport errors do not forward request details', async () => {
	const f = fixture();
	f.context.helpers.httpRequestWithAuthentication = () => {
		throw Error('SENSITIVE');
	};
	await assert.rejects(f.execute(), (e) => !e.message.includes('SENSITIVE'));
});

test('approval operations require a method and the installation guide uses npm', () => {
	const method = gate.description.properties.find((p) => p.name === 'method');
	assert.equal(method.required, true);
	assert.deepEqual(method.displayOptions.show.operation, ['request', 'resume']);
	const readme = require('node:fs').readFileSync(require.resolve('../README.md'), 'utf8');
	assert.match(readme, /^npm install n8n-nodes-odile-gate$/m);
	assert.doesNotMatch(readme, /n8n-nodes-odile-gate-.*\.tgz/);
});

test('the core approval template explains setup, decisions and verification', () => {
	const flow = require('../workflows/refund-review-core.json');
	const notes = flow.nodes.filter((n) => n.type === 'n8n-nodes-base.stickyNote');
	assert.ok(notes.length >= 6);
	assert.ok(notes.some((n) => n.parameters.content.startsWith('# Start here')));
	assert.ok(notes.every((n) => n.parameters.content.length > 100));
	assert.ok(flow.nodes.every((n) => !n.credentials));
});

// n8n Creator Portal review of 23 Dec 2026: the README must open with what the node does. A paid third-party promotion
// (SplitFetch) in the lead section, or a tracking parameter anywhere, failed the review.
test('README opens with the node and carries no third-party promotion or tracking link', () => {
	const fs = require('node:fs');
	const path = require('node:path');
	const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
	assert.doesNotMatch(readme, /splitfetch/i);
	assert.doesNotMatch(readme, /[?&]pkg=/i);
	const lead = readme.split('\n').slice(0, 6).join('\n');
	assert.match(lead, /^# /m);
	assert.doesNotMatch(lead, /\$\d|credits|budget watch/i);
});

test('README shows the verified node picker and the correct directory entry', () => {
	const readme = require('node:fs').readFileSync(require.resolve('../README.md'), 'utf8');
	assert.ok(readme.includes('https://n8n.io/integrations/odile-gate/'));
	assert.ok(readme.includes('search for **Odile Gate**'));
	assert.match(readme, /More from the community.+verified node.+Install/);
	assert.doesNotMatch(readme, /permits unverified packages|only accepts verified packages/i);
});
