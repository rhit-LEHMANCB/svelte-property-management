import { MaskedTextChangedListener } from 'ts-input-mask';

/**
 * Formats a US phone number while it is typed and hands on what shows. It must be the only thing that
 * writes the value: with `bind:value` as well, the two move the caret and undo each other.
 */
export function phoneMask(input: HTMLInputElement, onValue: (value: string) => void) {
	// US area codes never start with 1, so a leading 1 is the country code. Runs before the mask,
	// which would keep it and cut off the last digit.
	const dropCountryCode = () => {
		const digits = input.value.replace(/\D/g, '');
		if (/^1\d{10}/.test(digits)) input.value = digits.slice(1);
	};
	input.addEventListener('input', dropCountryCode, { capture: true });
	const mask = MaskedTextChangedListener.installOn(
		'([000]) [000]-[0000]',
		input,
		{ onTextChanged: () => onValue(input.value) },
		undefined,
		undefined,
		undefined,
		// No autocomplete: it puts a "(" in an empty field as soon as it gets focus.
		false
	);
	// Deleting every digit can leave the "(".
	const clearUnused = () => {
		if (!/\d/.test(input.value)) onValue((input.value = ''));
	};
	input.addEventListener('blur', clearUnused);
	return {
		destroy: () => {
			input.removeEventListener('input', dropCountryCode, { capture: true });
			input.removeEventListener('blur', clearUnused);
			mask.dispose();
		}
	};
}
