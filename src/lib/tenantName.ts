/** The name every account starts with, until its owner saves their profile. */
export const PLACEHOLDER_NAME = { firstName: 'New', lastName: 'User' };
const PLACEHOLDER = `${PLACEHOLDER_NAME.firstName} ${PLACEHOLDER_NAME.lastName}`;

type Person = { name: string; email?: string };

function adminLabel({ name, email }: Person): string {
	const known = name.trim();
	if (!known) return email || 'No name';
	return known === PLACEHOLDER && email ? `${known} (${email})` : known;
}

/**
 * How admins see people who are shown together: by name, with the email while the name is still the
 * placeholder or when two of them share it. Not for anything tenants see, which must not show another
 * person’s email.
 */
export function adminLabels(people: Person[]): string[] {
	const names = people.map((person) => person.name.trim());
	return people.map((person, i) =>
		person.email && names[i] && names.filter((name) => name === names[i]).length > 1
			? `${names[i]} (${person.email})`
			: adminLabel(person)
	);
}
