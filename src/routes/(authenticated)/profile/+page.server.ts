import type { PageServerLoad } from './$types';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 as zod } from 'sveltekit-superforms/adapters';
import { adminAuth, adminDB, adminStorage } from '$lib/server/admin';
import { error, fail } from '@sveltejs/kit';
import { emergencyContactsSchema, profileSchema } from '$lib/schemas';
import { contactsToForm, formToContacts } from '$lib/emergencyContacts';
import { PUBLIC_FB_STORAGE_BUCKET } from '$env/static/public';
import { stripe } from '$lib/server/stripe';
import { verifyPassword } from '$lib/server/verifyPassword';
import { getUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';

// Two forms on one page: each needs its own id so an answer reaches only the form that was sent.
const CONTACT_FORM = { id: 'contact' };
const EMERGENCY_FORM = { id: 'emergency' };

export const load = (async (event) => {
	const userId = getUserIdOrError(event.locals.userID);
	const userData = await getUserDataOrError(userId);

	// On a first login the stored name is a placeholder, so the form asks for the real one.
	const contact = userData.isFirstLogin ? { ...userData, firstName: '', lastName: '' } : userData;
	const form = await superValidate(contact, zod(profileSchema), CONTACT_FORM);
	// Only tenants have emergency contacts.
	const emergencyForm =
		userData.permissions === 'admin'
			? null
			: await superValidate(
					contactsToForm(userData.emergencyContacts),
					zod(emergencyContactsSchema),
					{ ...EMERGENCY_FORM, errors: false }
				);
	return {
		form,
		emergencyForm
	};
}) satisfies PageServerLoad;

export const actions = {
	contact: async (event) => {
		const form = await superValidate(event, zod(profileSchema), CONTACT_FORM);

		const userId = getUserIdOrError(event.locals.userID);

		if (!form.valid) {
			return message(form, 'Invalid form');
		}

		const { currentPassword, ...contact } = form.data;
		const userDoc = adminDB.collection('users').doc(userId);
		const previous = (await userDoc.get()).data();

		if (!previous) {
			throw error(500, 'Error retrieving user details to update');
		}

		const emailChanged = contact.email !== previous.email;
		// The address the account signs in with. It can differ from the profile's, and the password only
		// matches this one.
		let signInEmail: string = previous.email;

		if (emailChanged) {
			const unverified = () =>
				message(form, 'Could not verify your password. Please try again.', { status: 500 });
			let check: Awaited<ReturnType<typeof verifyPassword>> | null;
			try {
				signInEmail = (await adminAuth.getUser(userId)).email ?? previous.email;
				check = currentPassword ? await verifyPassword(signInEmail, currentPassword) : null;
			} catch (err) {
				console.log(err instanceof Error ? err.message : err);
				return unverified();
			}
			if (!check || ('error' in check && check.error === 'credentials')) {
				return setError(
					form,
					'currentPassword',
					'Enter your current password to change your email.'
				);
			}
			if ('error' in check) {
				return unverified();
			}
		}

		// Auth, then Stripe, then Firestore. Each finished step registers how to restore it, so a later
		// failure leaves all three systems with the previous values.
		const undo: (() => Promise<unknown>)[] = [];

		try {
			if (emailChanged) {
				await adminAuth.updateUser(userId, { email: contact.email });
				undo.push(() => adminAuth.updateUser(userId, { email: signInEmail }));
			}

			if (previous.stripeID) {
				await stripe.customers.update(previous.stripeID, {
					name: `${contact.firstName} ${contact.lastName}`,
					email: contact.email,
					phone: contact.phoneNumber
				});
				undo.push(() =>
					stripe.customers.update(previous.stripeID, {
						name: `${previous.firstName} ${previous.lastName}`,
						email: previous.email,
						phone: previous.phoneNumber
					})
				);
			}

			await userDoc.update({ ...contact, isFirstLogin: false });
		} catch (err) {
			console.log(err instanceof Error ? err.message : err);

			for (const step of undo.reverse()) {
				await step().catch((undoError) =>
					console.log(
						`Profile rollback failed for ${userId}:`,
						undoError instanceof Error ? undoError.message : undoError
					)
				);
			}

			return message(form, 'Your changes could not be saved. Please try again.', { status: 500 });
		}

		return message(form, 'Form submitted');
	},
	emergency: async (event) => {
		const userId = getUserIdOrError(event.locals.userID);
		const userData = await getUserDataOrError(userId);
		if (userData.permissions === 'admin') {
			throw error(403, 'Only tenants have emergency contacts.');
		}

		const form = await superValidate(event, zod(emergencyContactsSchema), EMERGENCY_FORM);
		if (!form.valid) {
			return message(form, 'Invalid form');
		}

		try {
			await adminDB
				.collection('users')
				.doc(userId)
				.update({ emergencyContacts: formToContacts(form.data) });
		} catch (err) {
			console.log(err instanceof Error ? err.message : err);
			return message(form, 'Your emergency contacts could not be saved. Please try again.', {
				status: 500
			});
		}

		return message(form, 'Form submitted');
	},
	photo: async ({ request, locals }) => {
		const userId = getUserIdOrError(locals.userID);

		const data = await request.formData();
		const file = data.get('photo') as File;
		if (file.size == 0) {
			return fail(400);
		}
		const storageRef = adminStorage.bucket(`gs://${PUBLIC_FB_STORAGE_BUCKET}`);
		await storageRef.deleteFiles({
			prefix: `users/${userId}/profile`
		});
		const ext = file.name.split('.').pop();
		const fileName = `${Date.now().toString()}.${ext}`;
		const blob = storageRef.file(`users/${userId}/profile/${fileName}`);
		const blobStream = blob.createWriteStream({ resumable: false });
		blobStream.end(new Uint8Array(await file.arrayBuffer()));

		await adminDB
			.collection('users')
			.doc(userId)
			.update({
				photoUrl: `https://firebasestorage.googleapis.com/v0/b/${PUBLIC_FB_STORAGE_BUCKET}/o/users%2F${userId}%2Fprofile%2F${fileName}?alt=media`
			});
	}
};
