import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
const origin = 'https://gate.odilelabs.com';
const writes = { show: { operation: ['request', 'resume'] } };
const actions = { show: { operation: ['status', 'resume'] } };

export class OdileGate implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Odile Gate',
		name: 'odileGate',
		icon: { light: 'file:gate.svg', dark: 'file:gate.dark.svg' },
		usableAsTool: true,
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"]}}',
		description:
			'Check run permissions and submit or resume approval-controlled requests through Odile Gate',
		defaults: { name: 'Odile Gate' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'odileGateApi',
				required: true,
				displayOptions: { hide: { operation: ['demo'] } },
			},
		],
		properties: [
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				default: 'demo',
				options: [
					{
						name: 'Check Approval',
						value: 'status',
						action: 'Check an approval',
						description: 'Read a held action without executing it',
					},
					{
						name: 'Read',
						value: 'read',
						action: 'Read through gate',
						description: 'Read a permitted API resource',
					},
					{
						name: 'Request Approval',
						value: 'request',
						action: 'Request approval',
						description:
							'Submit an exact write that the run requires a human to approve',
					},
					{
						name: 'Resume Approved Action',
						value: 'resume',
						action: 'Resume an approved action',
						description: 'Send the original request with its action ID',
					},
					{
						name: 'Run Sandbox Checks',
						value: 'demo',
						action: 'Run sandbox checks',
						description:
							'Test six fixed cases on a fresh hosted Demo Desk without credentials',
					},
				],
			},
			{
				displayName: 'Method',
				name: 'method',
				required: true,
				type: 'options',
				default: 'PATCH',
				options: [
					{ name: 'PATCH', value: 'PATCH' },
					{ name: 'POST', value: 'POST' },
					{ name: 'PUT', value: 'PUT' },
				],
				displayOptions: writes,
			},
			{
				displayName: 'Path',
				name: 'path',
				type: 'string',
				required: true,
				default: '',
				placeholder: '/customers/A/tickets/1',
				description:
					'Relative API path with literal segments only. Query strings and full URLs are excluded.',
				displayOptions: { show: { operation: ['read', 'request', 'resume'] } },
			},
			{
				displayName: 'JSON Body',
				name: 'payload',
				type: 'json',
				default: '{}',
				required: true,
				description:
					'JSON object. Keep values and key order identical when resuming.',
				displayOptions: writes,
			},
			{
				displayName: 'Idempotency Key',
				name: 'requestId',
				type: 'string',
				required: true,
				default: '',
				description:
					'Unique ID per intended write. Reuse the same ID for retries and resumption within this run.',
				displayOptions: writes,
			},
			{
				displayName: 'Action ID',
				name: 'actionId',
				type: 'string',
				required: true,
				default: '',
				description: 'Action ID returned by Request Approval',
				displayOptions: actions,
			},
		],
	};
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData(),
			output: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			const value = (name: string) => String(this.getNodeParameter(name, i));
			const fail = (message: string): never => {
				throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
			};
			try {
				const op = value('operation');
				const send = async (opts: IHttpRequestOptions, auth = true) => {
					const options: IHttpRequestOptions = {
						...opts,
						json: true,
						returnFullResponse: true,
						ignoreHttpStatusErrors: true,
						disableFollowRedirect: true,
						timeout: 30000,
					};
					const res = auth
						? await this.helpers.httpRequestWithAuthentication.call(
								this,
								'odileGateApi',
								options,
							)
						: await this.helpers.httpRequest(options);
					return {
						statusCode: res.statusCode as number,
						reason: res.headers?.['x-gate-refused'] ?? null,
						body: res.body as IDataObject,
					};
				};
				if (op === 'demo') {
					const r = await send(
						{
							method: 'POST',
							url: origin + '/attack-lab/run',
							body: { attack: 'all' },
						},
						false,
					);
					if (r.statusCode !== 200 || !Array.isArray(r.body?.attacks))
						fail(
							'Hosted sandbox unavailable (HTTP ' +
								r.statusCode +
								'). Wait a minute and try again.',
						);
					const tests = r.body.attacks as IDataObject[];
					const passed = [
						'other-customer',
						'delete',
						'retry',
						'changed-body',
						'expired',
						'loop',
					].every((id) => tests.some((t) => t.id === id && t.held === true));
					output.push({
						json: { passed, checks: tests, project: r.body.project },
						pairedItem: { item: i },
					});
					continue;
				}
				const creds = await this.getCredentials('odileGateApi', i);
				if (
					!/^p[a-f0-9]{24}$/.test(String(creds.projectId)) ||
					!String(creds.apiKey).startsWith('gk_') ||
					!String(creds.runToken).startsWith('gr_')
				)
					fail('Use the project ID, app key and run token from Gate.');
				const base = origin + '/g/' + creds.projectId;
				let path = '',
					body: IDataObject | undefined;
				const headers: Record<string, string> = {};
				let method: IHttpRequestOptions['method'] = 'GET';
				if (op === 'status' || op === 'resume') {
					const id = value('actionId');
					if (!/^act_[a-f0-9]{16}$/.test(id))
						fail('Choose a valid Gate action ID.');
					if (op === 'status') path = '/_gate/actions/' + id;
					else headers['X-Odile-Action'] = id;
				}

				if (['read', 'request', 'resume'].includes(op)) {
					path = value('path');
					if (
						!/^([/][a-zA-Z0-9_-]+)+$/.test(path) ||
						path.split('/')[1] === '_gate'
					)
						fail(
							'Use a relative API path with letters, digits, underscores or hyphens.',
						);
				}
				if (!path) fail('Unknown operation.');
				if (op === 'request' || op === 'resume') {
					const verb = value('method');
					if (verb !== 'PATCH' && verb !== 'POST' && verb !== 'PUT')
						return fail('Select PATCH, POST or PUT.');
					method = verb;
					const key = value('requestId');
					if (!/^[A-Za-z0-9._:-]{1,120}$/.test(key))
						fail('Set a stable idempotency key for this request.');
					headers['Idempotency-Key'] = key;
					const raw = this.getNodeParameter('payload', i);
					try {
						body =
							typeof raw === 'string' ? JSON.parse(raw) : (raw as IDataObject);
					} catch {
						return fail('Provide a valid JSON object.');
					}
					if (!body || typeof body !== 'object' || Array.isArray(body))
						fail('Provide a JSON object.');
					// Run permissions are immutable. Require a literal approval rule rather than trying to resolve overlapping patterns.
					const run = await send({ method: 'GET', url: base + '/_gate/run' });
					const rules = run.body?.actions;
					if (
						run.statusCode !== 200 ||
						run.body.state !== 'active' ||
						!Array.isArray(rules) ||
						!rules.some(
							(a: IDataObject) =>
								a.rule === verb + ' ' + path && a.approval_required === true,
						)
					)
						fail(
							'An active run with an exact approval-required rule for this method and path is required.',
						);
				}
				const response = await send({
					url: base + path,
					method,
					headers,
					...(body ? { body } : {}),
				});
				if (
					op === 'request' &&
					response.statusCode >= 200 &&
					response.statusCode < 300 &&
					!(
						response.statusCode === 202 &&
						response.body?.outcome === 'approval_required' &&
						response.body.action_id
					)
				)
					fail(
						'Unexpected write response. Check the destination before retrying.',
					);
				output.push({ json: response, pairedItem: { item: i } });
			} catch (e) {
				const message =
					e instanceof NodeOperationError
						? e.message
						: 'Gate request failed. Verify the connection and check the action before retrying a write.';
				if (!this.continueOnFail())
					throw new NodeOperationError(this.getNode(), message, {
						itemIndex: i,
					});
				output.push({ json: { error: message }, pairedItem: { item: i } });
			}
		}
		return [output];
	}
}
