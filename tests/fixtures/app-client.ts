import { readable } from 'svelte/store';

// The parts of '$app/*' that sveltekit-superforms and the pages import, for component tests that
// render on the server in plain Node. Nothing here runs a request or a navigation.
export const browser = false;
export const dev = false;
export const building = false;

export const page = readable({
	form: null,
	data: {},
	status: 200,
	url: new URL('http://localhost/')
});
export const navigating = readable(null);
export const updated = readable(false);

const nothing = () => undefined;
export const applyAction = nothing;
export const deserialize = nothing;
export const enhance = nothing;
export const goto = nothing;
export const invalidateAll = nothing;
export const beforeNavigate = nothing;
export const afterNavigate = nothing;
