import type { EmergencyContactsInput } from '$lib/schemas';

/** Who to call for a tenant in an emergency, as stored in `users/{uid}.emergencyContacts`. */
export type EmergencyContact = {
	name: string;
	relationship: string;
	phoneNumber: string;
	/** Empty when the tenant gave none. */
	email: string;
};

const MAX_CONTACTS = 2;

const text = (value: unknown) => (typeof value === 'string' ? value : '');

/**
 * The contacts saved on a user document. A missing value, or one that is not a contact that could be
 * called (no name or no phone number), counts as none on file.
 */
export function storedContacts(value: unknown): EmergencyContact[] {
	if (!Array.isArray(value)) return [];
	return value
		.map((contact) => ({
			name: text(contact?.name),
			relationship: text(contact?.relationship),
			phoneNumber: text(contact?.phoneNumber),
			email: text(contact?.email)
		}))
		.filter((contact) => contact.name && contact.phoneNumber)
		.slice(0, MAX_CONTACTS);
}

/** The form's values for the contacts saved on a user document. */
export function contactsToForm(value: unknown): EmergencyContactsInput {
	const [first, second] = storedContacts(value);
	return {
		name: first?.name ?? '',
		relationship: first?.relationship ?? '',
		phoneNumber: first?.phoneNumber ?? '',
		email: first?.email ?? '',
		secondName: second?.name ?? '',
		secondRelationship: second?.relationship ?? '',
		secondPhoneNumber: second?.phoneNumber ?? '',
		secondEmail: second?.email ?? ''
	};
}

/** Nothing but spaces and the punctuation the phone mask puts in a field that is only focused. */
const isBlankPhone = (value: string) => /^[\s()-]*$/.test(value);

/** The second contact's values, or null when all of them are blank. */
export function secondContact(form: EmergencyContactsInput): EmergencyContact | null {
	const second = {
		name: form.secondName,
		relationship: form.secondRelationship,
		phoneNumber: form.secondPhoneNumber,
		email: form.secondEmail
	};
	const { phoneNumber, ...others } = second;
	const blank = isBlankPhone(phoneNumber) && Object.values(others).every((v) => v.trim() === '');
	return blank ? null : second;
}

/** What to store for a valid form: the first contact, then the second unless it is blank. */
export function formToContacts(form: EmergencyContactsInput): EmergencyContact[] {
	const { name, relationship, phoneNumber, email } = form;
	const second = secondContact(form);
	return [{ name, relationship, phoneNumber, email }, ...(second ? [second] : [])];
}

/** A `tel:` link: digits only, keeping a leading plus. */
export function telHref(phoneNumber: string) {
	const plus = phoneNumber.trim().startsWith('+') ? '+' : '';
	return `tel:${plus}${phoneNumber.replace(/\D/g, '')}`;
}
