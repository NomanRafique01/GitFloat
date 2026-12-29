/**
 * Git Alpha Onboarding, Git Environment Setup, GitHub Auth & Central Blurred Banner System.
 */
(function () {
	'use strict';

	var gg = window.gitalpha;
	if (!gg || typeof gg.checkGitEnv !== 'function') {
		return;
	}

	var overlay = document.getElementById('onboarding-overlay');
	var banner = document.getElementById('ga-central-banner');
	var bannerCard = document.getElementById('ga-central-banner-card');
	var bannerIcon = document.getElementById('ga-central-banner-icon');
	var bannerTitle = document.getElementById('ga-central-banner-title');
	var bannerMsg = document.getElementById('ga-central-banner-msg');
	var bannerActions = document.getElementById('ga-central-banner-actions');
	var toastElem = document.getElementById('ga-toast');

	if (!overlay || !banner) return;

	var toastTimer = null;
	var bannerDismissible = true;

	function showToast(message) {
		if (!toastElem) return;
		toastElem.textContent = message;
		toastElem.hidden = false;
		if (toastTimer) window.clearTimeout(toastTimer);
		toastTimer = window.setTimeout(function () {
			toastElem.hidden = true;
		}, 2600);
	}

	function closeBanner() {
		banner.hidden = true;
		if (bannerActions) bannerActions.innerHTML = '';
	}

	function showBanner(opts) {
		var tone = (opts && opts.tone) || 'accent';
		bannerDismissible = opts && typeof opts.dismissible === 'boolean' ? opts.dismissible : true;
		if (bannerCard) bannerCard.setAttribute('data-tone', tone);
		if (bannerIcon) {
			bannerIcon.textContent = tone === 'success' ? '✓' : tone === 'warning' ? '!' : tone === 'danger' ? '×' : 'i';
		}
		if (bannerTitle) bannerTitle.textContent = (opts && opts.title) || 'Notice';
		if (bannerMsg) bannerMsg.textContent = (opts && opts.message) || '';
		if (bannerActions) {
			bannerActions.innerHTML = '';
			var actions = (opts && Array.isArray(opts.actions) && opts.actions.length > 0)
				? opts.actions
				: [{ label: 'OK', primary: true, onClick: closeBanner }];
			actions.forEach(function (act) {
				var btn = document.createElement('button');
				btn.type = 'button';
				btn.className = act.primary ? 'button-primary' : 'button-quiet';
				btn.textContent = act.label;
				btn.addEventListener('click', function () {
					if (act.closeOnClick !== false) closeBanner();
					if (typeof act.onClick === 'function') act.onClick();
				});
				bannerActions.appendChild(btn);
			});
		}
		banner.hidden = false;
		var firstBtn = bannerActions && bannerActions.querySelector('button');
		if (firstBtn) firstBtn.focus();
	}

	document.addEventListener('keydown', function (e) {
		if (e.key === 'Escape' && !banner.hidden && bannerDismissible) {
			closeBanner();
		}
	});

	window.GitAlphaBanner = {
		show: showBanner,
		close: closeBanner,
		toast: showToast
	};

	/* ─── Step Elements ─────────────────────────────────────────────────── */
	var stepDots = {
		git: document.getElementById('ob-dot-git'),
		github: document.getElementById('ob-dot-github'),
		identity: document.getElementById('ob-dot-identity')
	};
	var stepPanes = {
		git: document.getElementById('ob-step-git'),
		github: document.getElementById('ob-step-github'),
		identity: document.getElementById('ob-step-identity')
	};

	var gitStatusPill = document.getElementById('ob-git-pill');
	var gitDesc = document.getElementById('ob-git-desc');
	var gitCheckBtn = document.getElementById('ob-git-check-btn');
	var gitInstallBtn = document.getElementById('ob-git-install-btn');
	var gitContinueBtn = document.getElementById('ob-git-continue-btn');
	var progressBox = document.getElementById('ob-progress-box');
	var progressLabel = document.getElementById('ob-progress-label');
	var progressStats = document.getElementById('ob-progress-stats');
	var progressFill = document.getElementById('ob-progress-fill');

	var ghStatusPill = document.getElementById('ob-gh-pill');
	var ghConnectBtn = document.getElementById('ob-gh-connect-btn');
	var ghOfflineBtn = document.getElementById('ob-gh-offline-btn');
	var ghPatToggleBtn = document.getElementById('ob-gh-pat-toggle');
	var ghPatPanel = document.getElementById('ob-gh-pat-panel');
	var ghPatInput = document.getElementById('ob-gh-pat-input');
	var ghPatSubmitBtn = document.getElementById('ob-gh-pat-submit');
	var ghClientIdInput = document.getElementById('ob-gh-client-id');
	var ghClientIdWrap = document.getElementById('ob-gh-client-id-wrap');
	var ghDeviceBox = document.getElementById('ob-device-box');
	var ghDeviceCodeElem = document.getElementById('ob-device-code');
	var ghCopyCodeBtn = document.getElementById('ob-device-copy');
	var ghDeviceHint = document.getElementById('ob-device-hint');

	var idStatusPill = document.getElementById('ob-id-pill');
	var idNameInput = document.getElementById('ob-id-name');
	var idEmailInput = document.getElementById('ob-id-email');
	var idSaveBtn = document.getElementById('ob-id-save-btn');
	var idBackBtn = document.getElementById('ob-id-back-btn');

	var currentProfile = null;
	var pollTimer = null;
	var unsubProgress = null;

	function setStep(activeStep) {
		var order = ['git', 'github', 'identity'];
		var activeIdx = order.indexOf(activeStep);
		order.forEach(function (name, idx) {
			if (stepPanes[name]) stepPanes[name].hidden = name !== activeStep;
			if (stepDots[name]) {
				stepDots[name].classList.toggle('is-active', name === activeStep);
				stepDots[name].classList.toggle('is-done', idx < activeIdx);
			}
		});
	}

	function setPill(elem, toneClass, text) {
		if (!elem) return;
		elem.className = 'ga-status-pill' + (toneClass ? ' ' + toneClass : '');
		elem.textContent = text;
	}

	function stopDevicePolling() {
		if (pollTimer) {
			window.clearTimeout(pollTimer);
			pollTimer = null;
		}
	}

	function finishOnboarding() {
		stopDevicePolling();
		if (unsubProgress) {
			unsubProgress();
			unsubProgress = null;
		}
		overlay.hidden = true;
		if (typeof gg.completeOnboarding === 'function') {
			gg.completeOnboarding().catch(function () {});
		}
	}

	/* ─── Step 1: Git Check & Streaming Install ─────────────────────────── */
	function runGitCheck(showFailureBanner) {
		setPill(gitStatusPill, '', 'Checking...');
		if (gitCheckBtn) gitCheckBtn.disabled = true;

		return gg.checkGitEnv().then(function (res) {
			if (gitCheckBtn) gitCheckBtn.disabled = false;
			if (res && res.installed && res.meetsMinimum) {
				setPill(gitStatusPill, 'is-ok', 'Installed · v' + (res.version || ''));
				if (gitDesc) gitDesc.textContent = 'Git is ready on your system. You can proceed to connect GitHub.';
				if (gitInstallBtn) gitInstallBtn.hidden = true;
				if (gitContinueBtn) gitContinueBtn.hidden = false;
				if (progressBox) progressBox.hidden = true;
				return true;
			}
			if (res && res.installed && !res.meetsMinimum) {
				setPill(gitStatusPill, 'is-warn', 'Outdated · v' + (res.version || ''));
				if (gitDesc) gitDesc.textContent = 'Git 2.25+ is recommended for full compatibility. Update Git to continue.';
			} else {
				setPill(gitStatusPill, 'is-error', 'Not Installed');
				if (gitDesc) gitDesc.textContent = 'Git was not detected on your system. Download and install Git automatically below.';
			}
			if (gitInstallBtn) {
				gitInstallBtn.hidden = false;
				gitInstallBtn.disabled = false;
				gitInstallBtn.textContent = 'Download Git';
			}
			if (gitContinueBtn) gitContinueBtn.hidden = true;
			if (showFailureBanner) {
				showBanner({
					tone: 'warning',
					title: 'Git Is Not Installed',
					message: 'Git Alpha requires Git on your system. Click Download Git to install it silently.',
					actions: [
						{ label: 'Re-check', onClick: function () { runGitCheck(false); } },
						{ label: 'Download Git', primary: true, onClick: startGitInstall }
					]
				});
			}
			return false;
		}).catch(function () {
			if (gitCheckBtn) gitCheckBtn.disabled = false;
			setPill(gitStatusPill, 'is-error', 'Check Failed');
			return false;
		});
	}

	function startGitInstall() {
		if (!gitInstallBtn) return;
		gitInstallBtn.disabled = true;
		if (gitCheckBtn) gitCheckBtn.disabled = true;
		if (progressBox) progressBox.hidden = false;
		if (progressLabel) progressLabel.textContent = 'Preparing download...';
		if (progressStats) progressStats.textContent = '0%';
		if (progressFill) {
			progressFill.style.width = '0%';
			progressFill.classList.remove('is-reconnecting');
		}

		if (unsubProgress) unsubProgress();
		unsubProgress = gg.onInstallProgress(function (ev) {
			if (!ev) return;
			if (progressLabel) progressLabel.textContent = ev.message || 'Downloading...';
			if (progressFill) {
				progressFill.style.width = (ev.percent || 0) + '%';
				progressFill.classList.toggle('is-reconnecting', ev.stage === 'reconnecting');
			}
			if (progressStats) {
				if (ev.stage === 'reconnecting' && ev.remainingSeconds != null) {
					progressStats.textContent = 'Reconnecting (' + ev.remainingSeconds + 's)';
				} else if (ev.totalMb > 0) {
					progressStats.textContent = ev.percent + '% (' + ev.downloadedMb + ' / ' + ev.totalMb + ' MB)';
				} else {
					progressStats.textContent = (ev.percent || 0) + '%';
				}
			}
		});

		gg.installGitEnv().then(function (res) {
			if (gitCheckBtn) gitCheckBtn.disabled = false;
			if (res && res.installed) {
				setPill(gitStatusPill, 'is-ok', 'Installed · v' + (res.version || ''));
				if (gitInstallBtn) gitInstallBtn.hidden = true;
				if (gitContinueBtn) gitContinueBtn.hidden = false;
				showToast('Git installed successfully');
			} else {
				gitInstallBtn.disabled = false;
				gitInstallBtn.textContent = 'Download Git';
			}
		}).catch(function (err) {
			if (gitCheckBtn) gitCheckBtn.disabled = false;
			if (progressBox) progressBox.hidden = true;
			gitInstallBtn.hidden = false;
			gitInstallBtn.disabled = false;
			gitInstallBtn.textContent = 'Download Git';

			var msg = String(err || '');
			var isAborted = msg.indexOf('offline_aborted') !== -1 || msg.toLowerCase().indexOf('network') !== -1;
			showBanner({
				tone: isAborted ? 'warning' : 'danger',
				title: isAborted ? 'Connection Lost — Download Cancelled' : 'Git Installation Failed',
				message: isAborted
					? 'Internet connection was lost for 15 seconds, so the Git download was cancelled. Click Download Git once reconnected.'
					: (msg || 'Unable to install Git automatically. You can retry or install Git manually and click Re-check.'),
				actions: [
					{ label: 'Re-check', onClick: function () { runGitCheck(false); } },
					{ label: 'Download Git', primary: true, onClick: startGitInstall }
				]
			});
		});
	}

	if (gitCheckBtn) gitCheckBtn.addEventListener('click', function () { runGitCheck(false); });
	if (gitInstallBtn) gitInstallBtn.addEventListener('click', startGitInstall);
	if (gitContinueBtn) gitContinueBtn.addEventListener('click', function () { setStep('github'); });

	/* ─── Step 2: GitHub OAuth Device Flow + PAT + Offline Fallback ──────── */
	function moveToIdentityStep(profile) {
		currentProfile = profile || null;
		setStep('identity');
		gg.checkGitConfig().then(function (cfg) {
			var hasName = cfg && cfg.userName;
			var hasEmail = cfg && cfg.userEmail;
			if (idNameInput) idNameInput.value = hasName ? cfg.userName : (profile && profile.name ? profile.name : '');
			if (idEmailInput) idEmailInput.value = hasEmail ? cfg.userEmail : (profile && profile.email ? profile.email : '');
			if (cfg && cfg.configured) {
				setPill(idStatusPill, 'is-ok', 'Configured');
			} else if (profile && (profile.name || profile.email)) {
				setPill(idStatusPill, 'is-warn', 'Auto-filled from GitHub');
			} else {
				setPill(idStatusPill, 'is-warn', 'Required');
			}
		}).catch(function () {});
	}

	function pollDevice(deviceCode, clientId, intervalSecs) {
		stopDevicePolling();
		pollTimer = window.setTimeout(function () {
			gg.pollDeviceFlow(deviceCode, clientId).then(function (res) {
				if (!res) return;
				if (res.status === 'authorized') {
					setPill(ghStatusPill, 'is-ok', 'Connected · @' + (res.profile && res.profile.login ? res.profile.login : 'GitHub'));
					if (ghDeviceBox) ghDeviceBox.hidden = true;
					showToast('Connected to GitHub');
					moveToIdentityStep(res.profile);
				} else if (res.status === 'pending') {
					pollDevice(deviceCode, clientId, intervalSecs);
				} else if (res.status === 'slow_down') {
					pollDevice(deviceCode, clientId, res.interval || intervalSecs + 5);
				} else if (res.status === 'offline') {
					if (ghDeviceBox) ghDeviceBox.hidden = true;
					if (ghConnectBtn) ghConnectBtn.disabled = false;
					showOfflineLoginBanner(function () { beginDeviceFlow(); });
				} else {
					if (ghDeviceBox) ghDeviceBox.hidden = true;
					if (ghConnectBtn) ghConnectBtn.disabled = false;
					showBanner({
						tone: 'warning',
						title: 'GitHub Authorization Incomplete',
						message: res.message || 'Authorization did not complete. Please try again.',
						actions: [
							{ label: 'Continue Offline', onClick: handleContinueOffline },
							{ label: 'Try Again', primary: true, onClick: beginDeviceFlow }
						]
					});
				}
			}).catch(function () {
				if (ghConnectBtn) ghConnectBtn.disabled = false;
				showOfflineLoginBanner(function () { beginDeviceFlow(); });
			});
		}, Math.max(2, intervalSecs || 5) * 1000);
	}

	function showOfflineLoginBanner(retryFn) {
		setPill(ghStatusPill, 'is-warn', 'Offline');
		showBanner({
			tone: 'warning',
			title: 'You Appear to Be Offline',
			message: 'Git Alpha could not reach GitHub. You can retry connecting or continue in Local Offline Mode and connect GitHub later.',
			actions: [
				{ label: 'Continue Offline', onClick: handleContinueOffline },
				{ label: 'Retry Connection', primary: true, onClick: retryFn }
			]
		});
	}

	function handleContinueOffline() {
		stopDevicePolling();
		gg.continueOffline().then(function () {
			setPill(ghStatusPill, 'is-warn', 'Offline Mode');
			moveToIdentityStep(null);
		}).catch(function () {
			moveToIdentityStep(null);
		});
	}

	function beginDeviceFlow() {
		var customClientId = ghClientIdInput ? ghClientIdInput.value.trim() : '';
		if (ghConnectBtn) ghConnectBtn.disabled = true;
		setPill(ghStatusPill, '', 'Connecting...');

		gg.startDeviceFlow(customClientId || null).then(function (start) {
			if (ghConnectBtn) ghConnectBtn.disabled = false;
			if (ghDeviceBox) ghDeviceBox.hidden = false;
			if (ghDeviceCodeElem) ghDeviceCodeElem.textContent = start.userCode;
			if (ghDeviceHint) ghDeviceHint.textContent = 'Enter this code on GitHub in your browser to authorize Git Alpha.';
			if (typeof gg.copyText === 'function') {
				gg.copyText(start.userCode).catch(function () {});
			}
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl(start.verificationUri).catch(function () {});
			}
			pollDevice(start.deviceCode, customClientId || null, start.interval || 5);
		}).catch(function (err) {
			if (ghConnectBtn) ghConnectBtn.disabled = false;
			var msg = String(err || '');
			if (msg.indexOf('missing_client_id') !== -1) {
				if (ghClientIdWrap) ghClientIdWrap.hidden = false;
				setPill(ghStatusPill, 'is-warn', 'Client ID Needed');
				showBanner({
					tone: 'accent',
					title: 'GitHub OAuth Client ID Needed',
					message: 'Enter your free GitHub OAuth App Client ID (with Device Flow enabled), or sign in using a Personal Access Token below.',
					actions: [{ label: 'OK', primary: true }]
				});
			} else if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(beginDeviceFlow);
			} else {
				setPill(ghStatusPill, 'is-error', 'Error');
				showBanner({
					tone: 'danger',
					title: 'Unable to Start GitHub Login',
					message: msg,
					actions: [
						{ label: 'Continue Offline', onClick: handleContinueOffline },
						{ label: 'Retry', primary: true, onClick: beginDeviceFlow }
					]
				});
			}
		});
	}

	if (ghConnectBtn) ghConnectBtn.addEventListener('click', beginDeviceFlow);
	if (ghOfflineBtn) ghOfflineBtn.addEventListener('click', handleContinueOffline);
	if (ghCopyCodeBtn && ghDeviceCodeElem) {
		ghCopyCodeBtn.addEventListener('click', function () {
			if (typeof gg.copyText === 'function') {
				gg.copyText(ghDeviceCodeElem.textContent || '').then(function () {
					showToast('Code copied to clipboard');
				}).catch(function () {});
			}
		});
	}
	if (ghPatToggleBtn && ghPatPanel) {
		ghPatToggleBtn.addEventListener('click', function () {
			ghPatPanel.hidden = !ghPatPanel.hidden;
		});
	}
	if (ghPatSubmitBtn && ghPatInput) {
		ghPatSubmitBtn.addEventListener('click', function () {
			var token = ghPatInput.value.trim();
			if (!token) {
				showBanner({ tone: 'warning', title: 'Token Required', message: 'Please paste a GitHub Personal Access Token.' });
				return;
			}
			ghPatSubmitBtn.disabled = true;
			gg.loginWithPat(token).then(function (profile) {
				ghPatSubmitBtn.disabled = false;
				setPill(ghStatusPill, 'is-ok', 'Connected · @' + profile.login);
				showToast('Connected to GitHub');
				moveToIdentityStep(profile);
			}).catch(function (err) {
				ghPatSubmitBtn.disabled = false;
				var msg = String(err || '');
				if (msg.indexOf('offline:') !== -1) {
					showOfflineLoginBanner(function () { ghPatSubmitBtn.click(); });
				} else {
					showBanner({
						tone: 'danger',
						title: 'Token Verification Failed',
						message: msg || 'Please check your Personal Access Token and try again.'
					});
				}
			});
		});
	}

	/* ─── Step 3: Git Identity Config ───────────────────────────────────── */
	if (idBackBtn) {
		idBackBtn.addEventListener('click', function () { setStep('github'); });
	}
	if (idSaveBtn) {
		idSaveBtn.addEventListener('click', function () {
			var name = idNameInput ? idNameInput.value.trim() : '';
			var email = idEmailInput ? idEmailInput.value.trim() : '';
			idSaveBtn.disabled = true;
			gg.saveGitConfig(name, email, 'main').then(function () {
				idSaveBtn.disabled = false;
				showToast('Git identity configured');
				finishOnboarding();
			}).catch(function (err) {
				idSaveBtn.disabled = false;
				showBanner({
					tone: 'warning',
					title: 'Invalid Git Identity',
					message: String(err || 'Please enter a valid name and email.')
				});
			});
		});
	}

	/* ─── Boot Gate (Offline-Safe for Returning Users) ──────────────────── */
	Promise.all([gg.getAuthStatus(), gg.checkGitEnv()]).then(function (results) {
		var auth = results[0] || {};
		var git = results[1] || {};

		if (auth.hasDefaultClientId && ghClientIdWrap) {
			ghClientIdWrap.hidden = true;
		}

		// Returning user with valid Git: never block startup (even when offline).
		if (auth.onboardingCompleted && git.installed && git.meetsMinimum) {
			overlay.hidden = true;
			return;
		}

		overlay.hidden = false;
		setStep('git');
		if (git.installed && git.meetsMinimum) {
			setPill(gitStatusPill, 'is-ok', 'Installed · v' + (git.version || ''));
			if (gitDesc) gitDesc.textContent = 'Git is ready on your system. You can proceed to connect GitHub.';
			if (gitInstallBtn) gitInstallBtn.hidden = true;
			if (gitContinueBtn) gitContinueBtn.hidden = false;
		} else {
			runGitCheck(false);
		}
	}).catch(function () {
		overlay.hidden = true;
	});
})();
