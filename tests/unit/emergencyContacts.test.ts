import { describe, expect, it } from 'vitest';
import {
	contactsToForm,
	formToContacts,
	secondContact,
	storedContacts,
	telHref
} from '$lib/emergencyContacts';
import { emergencyContactsSchema } from '$lib/schemas';

const maria = {
	name: 'Maria Rivera',
	relationship: 'Mother',
	phoneNumber: '(555) 555-0142',
	email: 'maria@example.com'
};
const dev = { name: 'Dev Patel', relationship: 'Friend', phoneNumber: '(555) 555-0187', email: '' };
const blank = { name: '', relationship: '', phoneNumber: '', email: '' };

const formOf = (first = maria, second = blank) => ({
	...first,
	secondName: second.name,
	secondRelationship: second.relationship,
	secondPhoneNumber: second.phoneNumber,
	secondEmail: second.email
});

/** The first error of each wrong field. */
const errorsOf = (form: object) => {
	const errors: Record<string, string> = {};
	for (const issue of emergencyContactsSchema.safeParse(form).error?.issues ?? [])
		errors[String(issue.path[0])] ??= issue.message;
	return errors;
};

describe('emergency-contacts: validation', () => {
	it('accepts one contact, with or without an email', () => {
		expect(errorsOf(formOf())).toEqual({});
		expect(errorsOf(formOf(dev))).toEqual({});
	});

	it('accepts two contacts', () => {
		expect(errorsOf(formOf(maria, dev))).toEqual({});
	});

	it('Scenario: Surrounding spaces', () => {
		const pad = (c: typeof maria) =>
			Object.fromEntries(Object.entries(c).map(([k, v]) => [k, `  ${v} `])) as typeof maria;
		expect(emergencyContactsSchema.parse(formOf(pad(maria), pad(dev)))).toEqual(formOf(maria, dev));
	});

	it('Scenario: Missing phone number', () => {
		expect(errorsOf(formOf({ ...maria, phoneNumber: '' }))).toEqual({
			phoneNumber: 'Please enter a valid phone number'
		});
	});

	it('Scenario: Only spaces', () => {
		expect(errorsOf(formOf({ ...maria, name: '  ', relationship: ' ' }))).toEqual({
			name: 'Please enter a name',
			relationship: 'Please say how you know them'
		});
	});

	it.each(['12', 'not a number'])('refuses the phone number "%s"', (phoneNumber) => {
		expect(errorsOf(formOf({ ...maria, phoneNumber }))).toHaveProperty('phoneNumber');
	});

	it('refuses an invalid email on either contact', () => {
		expect(errorsOf(formOf({ ...maria, email: 'nope' }, { ...dev, email: 'also nope' }))).toEqual({
			email: 'Please enter a valid email',
			secondEmail: 'Please enter a valid email'
		});
	});

	it('allows 100 characters and refuses 101', () => {
		const long = (n: number) => ({ ...maria, name: 'n'.repeat(n), relationship: 'r'.repeat(n) });
		expect(errorsOf(formOf(long(100), long(100)))).toEqual({});
		expect(Object.keys(errorsOf(formOf(long(101), long(101)))).sort()).toEqual([
			'name',
			'relationship',
			'secondName',
			'secondRelationship'
		]);
	});

	it.each([
		['name', { ...blank, name: 'Dev' }, ['secondPhoneNumber', 'secondRelationship']],
		['relationship', { ...blank, relationship: 'Friend' }, ['secondName', 'secondPhoneNumber']],
		['phone', { ...blank, phoneNumber: dev.phoneNumber }, ['secondName', 'secondRelationship']],
		[
			'email',
			{ ...blank, email: 'dev@example.com' },
			['secondName', 'secondPhoneNumber', 'secondRelationship']
		]
	])('Scenario: Incomplete second contact, only a %s', (_, second, fields) => {
		expect(Object.keys(errorsOf(formOf(maria, second))).sort()).toEqual(fields);
	});

	it('does not ignore punctuation typed in a second contact field other than the phone', () => {
		expect(Object.keys(errorsOf(formOf(maria, { ...blank, relationship: '-' }))).sort()).toEqual([
			'secondName',
			'secondPhoneNumber'
		]);
	});

	it('refuses an email over 320 characters', () => {
		const email = `a@${'b'.repeat(60)}.${`${'c'.repeat(60)}.`.repeat(5)}com`;
		expect(email.length).toBeGreaterThan(320);
		expect(errorsOf(formOf({ ...maria, email }))).toEqual({ email: 'Email is too long' });
	});

	it('shows errors of both contacts at once', () => {
		expect(
			Object.keys(errorsOf(formOf({ ...maria, phoneNumber: '' }, { ...dev, name: '' }))).sort()
		).toEqual(['phoneNumber', 'secondName']);
	});

	it('Scenario: Blank second contact', () => {
		expect(errorsOf(formOf(maria, { ...blank, name: '   ' }))).toEqual({});
		// What the phone mask leaves in a field that was focused but not filled in.
		expect(errorsOf(formOf(maria, { ...blank, phoneNumber: '(' }))).toEqual({});
	});
});

describe('emergency-contacts: form and stored values', () => {
	it.each([[[maria]], [[maria, dev]]])('stores and prefills the same contacts', (contacts) => {
		expect(formToContacts(contactsToForm(contacts))).toEqual(contacts);
	});

	it('leaves a blank second contact out', () => {
		expect(formToContacts(formOf(maria, { ...blank, email: ' ' }))).toEqual([maria]);
		expect(secondContact(formOf(maria))).toBeNull();
	});

	it.each([
		['missing', undefined],
		['null', null],
		['a string', 'Maria'],
		['an object', { name: 'Maria' }],
		['empty', []],
		['a list of nothing', [null, 3, {}]],
		['a contact without a phone number', [{ name: 'Maria', relationship: 'Mother' }]]
	])('treats a stored value that is %s as none on file', (_, value) => {
		expect(storedContacts(value)).toEqual([]);
		expect(contactsToForm(value)).toEqual(formOf(blank));
	});

	it('fills in missing fields, drops extra ones, and reads at most two contacts', () => {
		expect(storedContacts([{ name: 'Maria', phoneNumber: '1', secret: 'x' }, dev, maria])).toEqual([
			{ name: 'Maria', relationship: '', phoneNumber: '1', email: '' },
			dev
		]);
	});
});

describe('emergency-contacts: phone links', () => {
	it.each([
		['(555) 555-0142', 'tel:5555550142'],
		['+1 555-555-0142', 'tel:+15555550142'],
		[' +15555550142 ', 'tel:+15555550142']
	])('links %s to %s', (phoneNumber, href) => {
		expect(telHref(phoneNumber)).toBe(href);
	});
});
