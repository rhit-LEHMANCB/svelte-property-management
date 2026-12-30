import { describe, expect, it } from 'vitest';
import { adminLabel, adminLabels } from '../../src/lib/tenantName';
import { serverProblem } from '../../src/lib/forms/serverProblem';

describe('adminLabel', () => {
	it.each([
		['a real name', { name: 'Alex Rivera', email: 'a@e.test' }, 'Alex Rivera'],
		['the placeholder', { name: 'New User', email: 'a@e.test' }, 'New User (a@e.test)'],
		['no name', { name: ' ', email: 'a@e.test' }, 'a@e.test'],
		['neither', { name: '', email: undefined }, 'No name'],
		['the placeholder without an email', { name: 'New User' }, 'New User']
	])('%s', (_case, person, label) => {
		expect(adminLabel(person)).toBe(label);
	});

	it('tells people with the same name apart, and leaves the others alone', () => {
		expect(
			adminLabels([
				{ name: 'Sam Chen', email: 's1@e.test' },
				{ name: 'Sam Chen', email: 's2@e.test' },
				{ name: 'Alex Rivera', email: 'a@e.test' }
			])
		).toEqual(['Sam Chen (s1@e.test)', 'Sam Chen (s2@e.test)', 'Alex Rivera']);
	});
});

describe('serverProblem', () => {
	it.each([
		['the message of the app', { message: 'Already void.' }, 'Already void.'],
		['the framework’s message for a crash', { message: 'Internal Error' }, 'Fallback.'],
		['no message', {}, 'Fallback.'],
		['no body', undefined, 'Fallback.'],
		['a message that is not text', { message: { code: 5 } }, 'Fallback.']
	])('%s', (_case, body, text) => {
		expect(serverProblem(body, 'Fallback.')).toBe(text);
	});
});
