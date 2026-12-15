import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class OdileGateApi implements ICredentialType {
	name = 'odileGateApi';
	displayName = 'Odile Gate API';
	icon: Icon = {
		light: 'file:../nodes/OdileGate/gate.svg',
		dark: 'file:../nodes/OdileGate/gate.dark.svg',
	};
	documentationUrl = 'https://gate.odilelabs.com/docs';
	properties: INodeProperties[] = [
		{
			displayName: 'Project ID',
			name: 'projectId',
			type: 'string',
			default: '',
			required: true,
			description: 'Gate project ID beginning with p',
		},
		{
			displayName: 'App Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Scoped app key beginning with gk_. Never use an admin key.',
		},
		{
			displayName: 'Run Token',
			name: 'runToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description: 'Short-lived token for the current run, beginning with gr_',
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
				'X-Odile-Run': '={{$credentials.runToken}}',
			},
		},
	};
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://gate.odilelabs.com',
			url: '=/g/{{$credentials.projectId}}/_gate/run',
		},
	};
}
