// Keeps hosts out of a health report, the way the docs leave them out. Shared by the health-server survey and
// the health-odds check, so both mask the same forms.

export const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A host after a scheme. The path stays, and still says which feed it was
const AFTER_SCHEME = /\b([a-z][a-z0-9+.-]*:\/\/)[^/\s"'`<>]+/gi;
// A host with no scheme, after the words curl and PHP's resolver put in front of one. Only a dotted name or
// an address counts, so "connect to server" keeps its last word
const AFTER_WORDS = /\b((?:host(?: name)?|proxy|subject name|connect(?:ion)? to|getaddrinfo for):?\s+["']?)(?:\[[0-9a-f:.]+\]|(?:[a-z0-9_-]+\.)+[a-z0-9-]+|[0-9a-f]*:[0-9a-f:]+)/gi;

// Hosts a report knows by name, masked in any other form too
const known = [];
/*
	Masks one more host wherever it is named: on its own, under a longer name of the same site, or without its
	leading www. It isn't masked inside a longer word or a different domain, or as a folder of an absolute path,
	which a report shows on purpose
*/
export const alsoMask = (host) => {
	const name = host.toLowerCase().replace(/^www\.(?=.)/, '');
	if (name) known.push(new RegExp(`(?<![\\w./-])(?:[a-z0-9_-]+\\.)*${escapeRegExp(name)}(?![\\w-]|\\.\\w)`, 'gi'));
};

export const maskHosts = (text) => known.reduce(
	(masked, pattern) => masked.replace(pattern, '<host>'),
	text.replace(AFTER_SCHEME, '$1<host>').replace(AFTER_WORDS, '$1<host>'),
);
