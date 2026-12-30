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
	var gitNotice = document.getElementById('ob-git-notice');
	var gitCheckBtn = document.getElementById('ob-git-check-btn');
	var gitLocateBtn = document.getElementById('ob-git-locate-btn');
	var gitInstallBtn = document.getElementById('ob-git-install-btn');
	var gitContinueBtn = document.getElementById('ob-git-continue-btn');
	var lastGitExecutablePath = null;
	var gitNeedsPathAdd = false;
	var progressBox = document.getElementById('ob-progress-box');
	var progressLabel = document.getElementById('ob-progress-label');
	var progressStats = document.getElementById('ob-progress-stats');
	var progressFill = document.getElementById('ob-progress-fill');

	var ghStatusPill = document.getElementById('ob-gh-pill');
	var ghConnectBtn = document.getElementById('ob-gh-connect-btn');
	var ghMethodsView = document.getElementById('ob-gh-methods-view');
	var ghPageOauth = document.getElementById('ob-gh-page-oauth');
	var ghPagePat = document.getElementById('ob-gh-page-pat');
	var ghPageSsh = document.getElementById('ob-gh-page-ssh');
	var ghBackButtons = document.querySelectorAll('[data-gh-back]');
	var ghOfflineBtn = document.getElementById('ob-gh-offline-btn');
	var ghOauthToggleBtn = document.getElementById('ob-gh-oauth-toggle');
	var ghOauthStartBtn = document.getElementById('ob-gh-oauth-start');
	var ghPatToggleBtn = document.getElementById('ob-gh-pat-toggle');
	var ghPatPanel = document.getElementById('ob-gh-pat-panel');
	var ghPatInput = document.getElementById('ob-gh-pat-input');
	var ghPatSubmitBtn = document.getElementById('ob-gh-pat-submit');
	var ghSshToggleBtn = document.getElementById('ob-gh-ssh-toggle');
	var ghSshPanel = document.getElementById('ob-gh-ssh-panel');
	var ghSshGenerateBtn = document.getElementById('ob-gh-ssh-generate');
	var ghSshOpenBtn = document.getElementById('ob-gh-ssh-open');
	var ghSshKeyWrap = document.getElementById('ob-gh-ssh-key-wrap');
	var ghSshPubKeyElem = document.getElementById('ob-gh-ssh-pubkey');
	var ghSshCopyBtn = document.getElementById('ob-gh-ssh-copy');
	var ghSshVerifyBtn = document.getElementById('ob-gh-ssh-verify');
	var ghClientIdInput = document.getElementById('ob-gh-client-id');
	var ghClientIdWrap = document.getElementById('ob-gh-client-id-wrap');
	var ghDeviceBox = document.getElementById('ob-device-box');
	var ghDeviceCodeElem = document.getElementById('ob-device-code');
	var ghCopyCodeBtn = document.getElementById('ob-device-copy');
	var ghDeviceHint = document.getElementById('ob-device-hint');
	var hasDefaultClientId = false;

	var idStatusPill = document.getElementById('ob-id-pill');
	var idNameInput = document.getElementById('ob-id-name');
	var idEmailInput = document.getElementById('ob-id-email');
	var idSaveBtn = document.getElementById('ob-id-save-btn');
	var idBackBtn = document.getElementById('ob-id-back-btn');

	var currentProfile = null;
	var pollTimer = null;
	var unsubProgress = null;

	function showGithubMethodPage(page) {
		if (page === 'methods') stopDevicePolling();
		if (ghMethodsView) ghMethodsView.hidden = page !== 'methods';
		if (ghPageOauth) ghPageOauth.hidden = page !== 'oauth';
		if (ghPagePat) ghPagePat.hidden = page !== 'pat';
		if (ghPageSsh) ghPageSsh.hidden = page !== 'ssh';
		if (page === 'ssh' && typeof gg.getSshStatus === 'function') {
			gg.getSshStatus().then(renderSshKey).catch(function () {});
		}
	}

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
		if (activeStep === 'github') {
			showGithubMethodPage('methods');
		}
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
	function formatGitVersion(ver) {
		var raw = String(ver || '').trim();
		var m = raw.match(/\d+\.\d+(?:\.\d+)?/);
		return m ? 'v' + m[0] : (raw ? 'v' + raw : 'Ready');
	}

	function showGitNotice(tone, message) {
		if (!gitNotice) return;
		if (!message) {
			gitNotice.hidden = true;
			gitNotice.textContent = '';
			gitNotice.className = 'ga-inline-notice';
			return;
		}
		gitNotice.className = 'ga-inline-notice' + (tone ? ' is-' + tone : '');
		gitNotice.textContent = message;
		gitNotice.hidden = false;
	}

	function applyGitReadyState(res) {
		lastGitExecutablePath = (res && res.executablePath) || null;
		gitNeedsPathAdd = Boolean(res && res.onPath === false);
		setPill(gitStatusPill, 'is-ok', formatGitVersion(res && res.version));
		if (gitDesc) gitDesc.textContent = 'Git is already installed on your system.';
		showGitNotice('', '');
		if (gitCheckBtn) gitCheckBtn.hidden = true;
		if (gitLocateBtn) gitLocateBtn.hidden = true;
		if (gitInstallBtn) gitInstallBtn.hidden = true;
		if (gitContinueBtn) {
			gitContinueBtn.hidden = false;
			gitContinueBtn.disabled = false;
			gitContinueBtn.textContent = gitNeedsPathAdd ? 'Add to PATH & Continue' : 'Continue';
		}
		if (progressBox) progressBox.hidden = true;
	}

	function runGitCheck(showFailureBanner) {
		setPill(gitStatusPill, '', 'Checking...');
		showGitNotice('', '');
		if (gitCheckBtn) gitCheckBtn.disabled = true;

		return gg.checkGitEnv().then(function (res) {
			if (gitCheckBtn) gitCheckBtn.disabled = false;
			if (res && res.installed && res.meetsMinimum) {
				applyGitReadyState(res);
				return true;
			}
			gitNeedsPathAdd = false;
			if (res && res.installed && !res.meetsMinimum) {
				setPill(gitStatusPill, 'is-warn', 'Outdated ' + formatGitVersion(res.version));
				if (gitDesc) gitDesc.textContent = 'Git 2.25+ is recommended for full compatibility. Update Git to continue.';
			} else {
				setPill(gitStatusPill, 'is-error', 'Not Installed');
				if (gitDesc) gitDesc.textContent = 'Git was not detected on your system. Download and install Git automatically below.';
			}
			if (gitCheckBtn) gitCheckBtn.hidden = false;
			if (gitLocateBtn) gitLocateBtn.hidden = true;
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
				applyGitReadyState(res);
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
	if (gitLocateBtn && typeof gg.locateGitExecutable === 'function') {
		gitLocateBtn.addEventListener('click', function () {
			gitLocateBtn.disabled = true;
			gg.locateGitExecutable().then(function (res) {
				gitLocateBtn.disabled = false;
				if (res && res.installed && res.meetsMinimum) {
					applyGitReadyState(res);
					showGitNotice('info', 'Git executable verified. Click ' + (res.onPath === false ? 'Add to PATH & Continue' : 'Continue') + ' to proceed.');
				}
			}).catch(function (err) {
				gitLocateBtn.disabled = false;
				showGitNotice('warning', String(err || 'The selected file is not a valid Git executable.'));
			});
		});
	}
	if (gitInstallBtn) gitInstallBtn.addEventListener('click', startGitInstall);
	if (gitContinueBtn) {
		gitContinueBtn.addEventListener('click', function () {
			if (gitNeedsPathAdd && typeof gg.addGitToPath === 'function') {
				gitContinueBtn.disabled = true;
				gitContinueBtn.textContent = 'Adding to PATH...';
				gg.addGitToPath(lastGitExecutablePath).then(function (res) {
					gitContinueBtn.disabled = false;
					gitNeedsPathAdd = false;
					lastGitExecutablePath = (res && res.executablePath) || lastGitExecutablePath;
					showGitNotice('info', 'Git has been added to your system PATH.');
					setStep('github');
				}).catch(function (err) {
					gitContinueBtn.disabled = false;
					gitNeedsPathAdd = false;
					gitContinueBtn.textContent = 'Continue';
					if (gitLocateBtn) gitLocateBtn.hidden = false;
					var detail = String(err || '').trim();
					var msg = detail
						? 'Could not update your system PATH automatically (' + detail + '). You can locate Git manually or continue without updating PATH.'
						: 'Could not update your system PATH automatically. You can locate Git manually or continue without updating PATH.';
					showGitNotice('warning', msg);
				});
				return;
			}
			setStep('github');
		});
	}

	/* ─── Step 2: GitHub Auth (Auto-Connect / OAuth ID / PAT / Offline) ── */
	function moveToIdentityStep(profile) {
		currentProfile = profile || null;
		setStep('identity');
		gg.checkGitConfig().then(function (cfg) {
			var hasName = cfg && cfg.userName;
			var hasEmail = cfg && cfg.userEmail;
			var fallbackName = (cfg && cfg.suggestedName) ? cfg.suggestedName : '';
			if (idNameInput) idNameInput.value = hasName ? cfg.userName : (profile && profile.name ? profile.name : fallbackName);
			if (idEmailInput) idEmailInput.value = hasEmail ? cfg.userEmail : (profile && profile.email ? profile.email : '');
			if (cfg && cfg.configured) {
				setPill(idStatusPill, 'is-ok', 'Configured');
			} else if (profile && (profile.name || profile.email)) {
				setPill(idStatusPill, 'is-warn', 'Auto-filled from GitHub');
			} else {
				setPill(idStatusPill, 'is-warn', 'Enter Name & Email');
			}
		}).catch(function () {});
	}

	function pollDevice(deviceCode, clientId, intervalSecs) {
		stopDevicePolling();
		pollTimer = window.setTimeout(function () {
			gg.pollDeviceFlow(deviceCode, clientId).then(function (res) {
				if (!res) return;
				if (res.status === 'authorized') {
					setPill(ghStatusPill, 'is-ok', 'Connected @' + (res.profile && res.profile.login ? res.profile.login : 'GitHub'));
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
		if (ghConnectBtn) ghConnectBtn.disabled = true;
		setPill(ghStatusPill, '', 'Checking local session...');

		var tryAuto = (typeof gg.autoConnectGitHub === 'function')
			? gg.autoConnectGitHub()
			: Promise.resolve(null);

		tryAuto.then(function (autoProfile) {
			if (ghConnectBtn) ghConnectBtn.disabled = false;
			if (autoProfile && autoProfile.login) {
				setPill(ghStatusPill, 'is-ok', 'Connected @' + autoProfile.login);
				showToast('Auto-connected to GitHub');
				moveToIdentityStep(autoProfile);
				return;
			}
			if (hasDefaultClientId) {
				startOAuthDeviceFlow('');
				return;
			}
			setPill(ghStatusPill, 'is-warn', 'No Local Session');
			if (ghClientIdWrap) ghClientIdWrap.hidden = false;
			showBanner({
				tone: 'accent',
				title: 'No Local GitHub Session Found',
				message: 'No existing gh CLI or Git Credential session was found on this machine. Use Option 2 (OAuth Client ID), Option 3 (Personal Access Token), or Continue Offline.',
				actions: [{ label: 'OK', primary: true }]
			});
		}).catch(function (err) {
			if (ghConnectBtn) ghConnectBtn.disabled = false;
			var msg = String(err || '');
			if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(beginDeviceFlow);
			} else {
				setPill(ghStatusPill, 'is-warn', 'Choose Option 2 or 3');
				if (ghClientIdWrap) ghClientIdWrap.hidden = false;
			}
		});
	}

	function startOAuthDeviceFlow(customClientId) {
		var clientId = typeof customClientId === 'string' ? customClientId.trim() : (ghClientIdInput ? ghClientIdInput.value.trim() : '');
		if (ghOauthStartBtn) ghOauthStartBtn.disabled = true;
		setPill(ghStatusPill, '', 'Starting OAuth...');
		gg.startDeviceFlow(clientId || null).then(function (start) {
			if (ghOauthStartBtn) ghOauthStartBtn.disabled = false;
			if (ghDeviceBox) ghDeviceBox.hidden = false;
			if (ghDeviceCodeElem) ghDeviceCodeElem.textContent = start.userCode;
			if (ghDeviceHint) ghDeviceHint.textContent = 'Enter this code on GitHub in your browser to authorize Git Alpha.';
			if (typeof gg.copyText === 'function') {
				gg.copyText(start.userCode).catch(function () {});
			}
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl(start.verificationUri).catch(function () {});
			}
			pollDevice(start.deviceCode, clientId || null, start.interval || 5);
		}).catch(function (err) {
			if (ghOauthStartBtn) ghOauthStartBtn.disabled = false;
			var msg = String(err || '');
			if (msg.indexOf('missing_client_id') !== -1) {
				if (ghClientIdWrap) ghClientIdWrap.hidden = false;
				setPill(ghStatusPill, 'is-warn', 'Client ID Needed');
				showBanner({
					tone: 'accent',
					title: 'GitHub OAuth Client ID Needed',
					message: 'Paste your GitHub OAuth App Client ID in Option 2, or sign in using Option 3 (Personal Access Token).',
					actions: [{ label: 'OK', primary: true }]
				});
			} else if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(function () { startOAuthDeviceFlow(clientId); });
			} else {
				setPill(ghStatusPill, 'is-error', 'Error');
				showBanner({
					tone: 'danger',
					title: 'Unable to Start GitHub Login',
					message: msg,
					actions: [
						{ label: 'Continue Offline', onClick: handleContinueOffline },
						{ label: 'Retry', primary: true, onClick: function () { startOAuthDeviceFlow(clientId); } }
					]
				});
			}
		});
	}

	if (ghConnectBtn) ghConnectBtn.addEventListener('click', beginDeviceFlow);
	if (ghOauthToggleBtn) {
		ghOauthToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('oauth');
		});
	}
	if (ghOauthStartBtn) ghOauthStartBtn.addEventListener('click', function () { startOAuthDeviceFlow(); });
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
	if (ghPatToggleBtn) {
		ghPatToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('pat');
			if (ghPatInput) ghPatInput.focus();
		});
	}
	ghBackButtons.forEach(function (btn) {
		btn.addEventListener('click', function () {
			showGithubMethodPage('methods');
		});
	});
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
				setPill(ghStatusPill, 'is-ok', 'Connected @' + profile.login);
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

	/* ─── Option 4: SSH Key Generation & Verification ───────────────────── */
	function renderSshKey(status) {
		if (!status || !status.exists || !status.publicKey) return;
		if (ghSshPubKeyElem) ghSshPubKeyElem.textContent = status.publicKey;
		if (ghSshKeyWrap) ghSshKeyWrap.hidden = false;
		if (ghSshGenerateBtn) ghSshGenerateBtn.textContent = 'Regenerate New Key';
	}

	if (ghSshToggleBtn) {
		ghSshToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('ssh');
		});
	}

	if (ghSshGenerateBtn) {
		ghSshGenerateBtn.addEventListener('click', function () {
			if (typeof gg.generateSshKey !== 'function') return;
			var isRegenerate = ghSshKeyWrap && !ghSshKeyWrap.hidden;
			ghSshGenerateBtn.disabled = true;
			gg.generateSshKey('git-alpha@machine', isRegenerate).then(function (status) {
				ghSshGenerateBtn.disabled = false;
				renderSshKey(status);
				if (status && status.publicKey && typeof gg.copyText === 'function') {
					gg.copyText(status.publicKey).catch(function () {});
				}
				showToast('SSH key ready & copied');
			}).catch(function (err) {
				ghSshGenerateBtn.disabled = false;
				showBanner({
					tone: 'danger',
					title: 'SSH Key Generation Failed',
					message: String(err || 'Unable to generate Ed25519 SSH key.')
				});
			});
		});
	}

	if (ghSshCopyBtn && ghSshPubKeyElem) {
		ghSshCopyBtn.addEventListener('click', function () {
			if (typeof gg.copyText === 'function') {
				gg.copyText(ghSshPubKeyElem.textContent || '').then(function () {
					showToast('Public SSH key copied');
				}).catch(function () {});
			}
		});
	}

	if (ghSshOpenBtn) {
		ghSshOpenBtn.addEventListener('click', function () {
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl('https://github.com/settings/ssh/new').catch(function () {});
			}
		});
	}

	if (ghSshVerifyBtn) {
		ghSshVerifyBtn.addEventListener('click', function () {
			if (typeof gg.verifySshConnection !== 'function') return;
			ghSshVerifyBtn.disabled = true;
			setPill(ghStatusPill, '', 'Verifying SSH...');
			gg.verifySshConnection().then(function (profile) {
				ghSshVerifyBtn.disabled = false;
				setPill(ghStatusPill, 'is-ok', 'Connected @' + profile.login);
				showToast('SSH verified with GitHub');
				moveToIdentityStep(profile);
			}).catch(function (err) {
				ghSshVerifyBtn.disabled = false;
				var msg = String(err || '');
				if (msg.indexOf('offline:') !== -1) {
					showOfflineLoginBanner(function () { ghSshVerifyBtn.click(); });
				} else {
					setPill(ghStatusPill, 'is-warn', 'SSH Key Not Added');
					showBanner({
						tone: 'warning',
						title: 'SSH Verification Failed',
						message: msg,
						actions: [
							{ label: 'Open GitHub SSH Settings', onClick: function () { if (ghSshOpenBtn) ghSshOpenBtn.click(); } },
							{ label: 'Retry Verify', primary: true, onClick: function () { ghSshVerifyBtn.click(); } }
						]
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

		hasDefaultClientId = Boolean(auth.hasDefaultClientId);
		if (hasDefaultClientId && ghClientIdWrap) {
			ghClientIdWrap.hidden = true;
		}

		// Returning user with valid Git: never block startup (even when offline).
		if (!window.__GITALPHA_FORCE_LOGIN__ && auth.onboardingCompleted && git.installed && git.meetsMinimum) {
			overlay.hidden = true;
			return;
		}

		overlay.hidden = false;
		if (git.installed && git.meetsMinimum) {
			applyGitReadyState(git);
			setStep(window.__GITALPHA_FORCE_LOGIN__ ? 'git' : 'github');
		} else {
			setStep('git');
			runGitCheck(false);
		}
	}).catch(function () {
		overlay.hidden = true;
	});
})();
