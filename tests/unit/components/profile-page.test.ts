import { describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import { parseHtml } from '../../helpers/parseHtml';
import { emergencyContactsSchema, profileSchema } from '$lib/schemas';
import { contactsToForm } from '$lib/emergencyContacts';
import Profile from '../../../src/routes/(authenticated)/profile/+page.svelte';

vi.mock('$lib/ui', () => ({ getToastStore: () => ({}) }));

// emergency-contacts: what the profile page renders for a tenant and an admin.

const maria = {
	name: 'Maria Rivera',
	relationship: 'Mother',
	phoneNumber: '(555) 555-0142',
	email: 'maria@example.com'
};
const dev = { name: 'Dev Patel', relationship: 'Friend', phoneNumber: '(555) 555-0187', email: '' };
const user = {
	firstName: 'Alex',
	lastName: 'Rivera',
	email: 'alex@example.com',
	phoneNumber: '(555) 555-0110'
};

async function profile(contacts: unknown, admin = false, message?: string) {
	const data = {
		user: { ...user, permissions: admin ? 'admin' : 'user' },
		form: await superValidate(user, zod(profileSchema), { id: 'contact' }),
		emergencyForm: admin
			? null
			: await superValidate(contactsToForm(contacts), zod(emergencyContactsSchema), {
					id: 'emergency',
					errors: false
				})
	};
	if (data.emergencyForm && message) Object.assign(data.emergencyForm, { message, posted: true });
	return parseHtml(render(Profile, { props: { data } as never }).body);
}

const card = (doc: Awaited<ReturnType<typeof profile>>) => doc.querySelector('#emergency-contacts');
const texts = (root: Element, selector: string) =>
	[...root.querySelectorAll(selector)].map((el) => el.textContent!.replace(/\s+/g, ' ').trim());
const values = (root: Element) =>
	Object.fromEntries(
		[...root.querySelectorAll('input')].map((el) => [
			el.getAttribute('name'),
			el.getAttribute('value') ?? ''
		])
	);

describe('emergency-contacts: card on the profile page', () => {
	it('shows a tenant with none on file one empty contact and no errors', async () => {
		const found = card(await profile(undefined))! as unknown as Element;
		expect(texts(found, 'h2')).toEqual(['Emergency contacts']);
		expect(texts(found, 'legend')).toEqual(['First contact']);
		expect(texts(found, 'label')).toEqual(['Name', 'Relationship', 'Phone', 'Email (optional)']);
		expect(texts(found, 'button')).toEqual(['Add a second contact', 'Save contacts']);
		expect(values(found)).toEqual({ name: '', relationship: '', phoneNumber: '', email: '' });
		expect(found.querySelector('[data-field-error]')).toBeNull();
		expect(found.querySelector('form')?.getAttribute('action')).toBe('?/emergency');
	});

	it('shows both saved contacts, with a way to remove the second', async () => {
		const found = card(await profile([maria, dev]))! as unknown as Element;
		expect(texts(found, 'legend')).toEqual(['First contact', 'Second contact']);
		expect(texts(found, 'button')).toEqual(['Remove', 'Save contacts']);
		expect(values(found)).toEqual({
			...maria,
			secondName: dev.name,
			secondRelationship: dev.relationship,
			secondPhoneNumber: dev.phoneNumber,
			secondEmail: ''
		});
	});

	it('Scenario: Save fails', async () => {
		const problem = 'Your emergency contacts could not be saved. Please try again.';
		const doc = await profile([maria], false, problem);
		const found = card(doc)! as unknown as Element;
		expect(texts(found, '[role="alert"]')).toEqual([problem]);
		expect(doc.querySelectorAll('[role="alert"]')).toHaveLength(1);
		expect(values(found)).toEqual(maria);
	});

	it('Scenario: Admin profile', async () => {
		const doc = await profile(undefined, true);
		expect(card(doc)).toBeNull();
		expect(doc.querySelector('form[action="?/contact"]')).not.toBeNull();
	});
});
