import { adminDB } from './admin';

/** The email address of every admin user that has one. */
export async function adminEmails(): Promise<string[]> {
	const admins = await adminDB.collection('users').where('permissions', '==', 'admin').get();
	return admins.docs
		.map((doc) => doc.data().email as string | undefined)
		.filter((email): email is string => Boolean(email));
}
