const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function createMockElement(id) {
	const listeners = {};
	const classSet = new Set();
	const attrs = {};
	return {
		id,
		hidden: false,
		disabled: false,
		value: '',
		textContent: '',
		innerHTML: '',
		style: {},
		children: [],
		className: '',
		classList: {
			toggle(name, force) {
				if (force === undefined) {
					if (classSet.has(name)) classSet.delete(name);
					else classSet.add(name);
				} else if (force) classSet.add(name);
				else classSet.delete(name);
			},
			remove(name) { classSet.delete(name); },
			contains(name) { return classSet.has(name); }
		},
		setAttribute(k, v) { attrs[k] = String(v); },
		getAttribute(k) { return attrs[k]; },
		addEventListener(type, fn) {
			listeners[type] = listeners[type] || [];
			listeners[type].push(fn);
		},
		click() {
			(listeners.click || []).forEach((fn) => fn({ preventDefault() {} }));
		},
		focus() {},
		appendChild(child) { this.children.push(child); },
		querySelector(sel) {
			if (sel === 'button') return this.children[0] || null;
			return null;
		}
	};
}

function bootOnboarding(gitalphaMock) {
	const ids = [
		'onboarding-overlay', 'ga-central-banner', 'ga-central-banner-card',
		'ga-central-banner-icon', 'ga-central-banner-title', 'ga-central-banner-msg',
		'ga-central-banner-actions', 'ga-toast',
		'ob-dot-git', 'ob-dot-github', 'ob-dot-identity',
		'ob-step-git', 'ob-step-github', 'ob-step-identity',
		'ob-git-pill', 'ob-git-desc', 'ob-git-check-btn', 'ob-git-install-btn', 'ob-git-continue-btn',
		'ob-progress-box', 'ob-progress-label', 'ob-progress-stats', 'ob-progress-fill',
		'ob-gh-pill', 'ob-gh-connect-btn', 'ob-gh-offline-btn', 'ob-gh-pat-toggle',
		'ob-gh-pat-panel', 'ob-gh-pat-input', 'ob-gh-pat-submit', 'ob-gh-client-id', 'ob-gh-client-id-wrap',
		'ob-device-box', 'ob-device-code', 'ob-device-copy', 'ob-device-hint',
		'ob-id-pill', 'ob-id-name', 'ob-id-email', 'ob-id-save-btn', 'ob-id-back-btn'
	];
	const elements = {};
	for (const id of ids) elements[id] = createMockElement(id);
	const docListeners = {};

	const sandbox = {
		window: null,
		document: {
			getElementById(id) { return elements[id] || null; },
			createElement(tag) { return createMockElement(tag); },
			addEventListener(type, fn) {
				docListeners[type] = docListeners[type] || [];
				docListeners[type].push(fn);
			}
		},
		setTimeout,
		clearTimeout
	};
	sandbox.window = sandbox;
	sandbox.gitalpha = gitalphaMock;

	const code = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'webview', 'onboarding.js'), 'utf8');
	vm.runInNewContext(code, sandbox);
	return { sandbox, elements, docListeners };
}

describe('Onboarding & Login Flow', () => {
	it('skips onboarding for returning users even when offline', async () => {
		const { elements } = bootOnboarding({
			getAuthStatus: async () => ({ onboardingCompleted: true, authenticated: true, hasDefaultClientId: true }),
			checkGitEnv: async () => ({ installed: true, version: '2.47.1', meetsMinimum: true }),
			installGitEnv: async () => ({}),
			onInstallProgress: () => () => {},
			checkGitConfig: async () => ({ configured: true, userName: 'Dev', userEmail: 'dev@example.com' }),
			saveGitConfig: async () => ({}),
			startDeviceFlow: async () => { throw new Error('offline: no network'); },
			pollDeviceFlow: async () => ({ status: 'offline' }),
			loginWithPat: async () => ({}),
			continueOffline: async () => ({ onboardingCompleted: true }),
			completeOnboarding: async () => ({})
		});

		await new Promise((r) => setTimeout(r, 20));
		assert.equal(elements['onboarding-overlay'].hidden, true);
	});

	it('shows Download Git button, handles 15s offline abort, and restores Download Git button', async () => {
		let progressCb = null;
		const { elements } = bootOnboarding({
			getAuthStatus: async () => ({ onboardingCompleted: false, authenticated: false, hasDefaultClientId: true }),
			checkGitEnv: async () => ({ installed: false, version: null, meetsMinimum: false }),
			installGitEnv: async () => {
				progressCb({ stage: 'downloading', percent: 45, downloadedMb: 28, totalMb: 62, message: 'Downloading...' });
				progressCb({ stage: 'reconnecting', percent: 45, downloadedMb: 28, totalMb: 62, remainingSeconds: 15, message: 'Reconnecting... (15s)' });
				throw new Error('offline_aborted: Connection lost during download.');
			},
			onInstallProgress: (cb) => { progressCb = cb; return () => {}; },
			checkGitConfig: async () => ({ configured: false, userName: '', userEmail: '' }),
			saveGitConfig: async () => ({}),
			startDeviceFlow: async () => ({}),
			pollDeviceFlow: async () => ({}),
			loginWithPat: async () => ({}),
			continueOffline: async () => ({}),
			completeOnboarding: async () => ({})
		});

		await new Promise((r) => setTimeout(r, 20));
		assert.equal(elements['onboarding-overlay'].hidden, false);
		assert.equal(elements['ob-git-install-btn'].hidden, false);

		elements['ob-git-install-btn'].click();
		await new Promise((r) => setTimeout(r, 20));

		assert.equal(elements['ga-central-banner'].hidden, false);
		assert.match(elements['ga-central-banner-title'].textContent, /Connection Lost/);
		assert.equal(elements['ob-git-install-btn'].hidden, false);
		assert.equal(elements['ob-git-install-btn'].disabled, false);
		assert.equal(elements['ob-git-install-btn'].textContent, 'Download Git');
	});

	it('shows offline banner on GitHub login failure and supports Continue Offline fallback', async () => {
		let offlineCalled = false;
		let savedIdentity = null;
		const { elements, docListeners } = bootOnboarding({
			getAuthStatus: async () => ({ onboardingCompleted: false, authenticated: false, hasDefaultClientId: true }),
			checkGitEnv: async () => ({ installed: true, version: '2.47.1', meetsMinimum: true }),
			installGitEnv: async () => ({}),
			onInstallProgress: () => () => {},
			checkGitConfig: async () => ({ configured: false, userName: '', userEmail: '' }),
			saveGitConfig: async (name, email) => { savedIdentity = { name, email }; return { configured: true }; },
			startDeviceFlow: async () => { throw new Error('offline: Unable to reach GitHub.'); },
			pollDeviceFlow: async () => ({}),
			loginWithPat: async () => ({}),
			continueOffline: async () => { offlineCalled = true; return { onboardingCompleted: true, authMode: 'offline' }; },
			completeOnboarding: async () => ({})
		});

		await new Promise((r) => setTimeout(r, 20));
		elements['ob-git-continue-btn'].click();
		elements['ob-gh-connect-btn'].click();
		await new Promise((r) => setTimeout(r, 20));

		assert.equal(elements['ga-central-banner'].hidden, false);
		assert.match(elements['ga-central-banner-title'].textContent, /Offline/);

		// Esc closes the central banner cleanly
		(docListeners.keydown || []).forEach((fn) => fn({ key: 'Escape' }));
		assert.equal(elements['ga-central-banner'].hidden, true);

		// Continue Offline advances to Identity step and saves git config
		elements['ob-gh-offline-btn'].click();
		await new Promise((r) => setTimeout(r, 20));
		assert.equal(offlineCalled, true);
		assert.equal(elements['ob-step-identity'].hidden, false);

		elements['ob-id-name'].value = 'Local Dev';
		elements['ob-id-email'].value = 'local@example.com';
		elements['ob-id-save-btn'].click();
		await new Promise((r) => setTimeout(r, 20));
		assert.deepEqual(savedIdentity, { name: 'Local Dev', email: 'local@example.com' });
		assert.equal(elements['onboarding-overlay'].hidden, true);
	});
});
