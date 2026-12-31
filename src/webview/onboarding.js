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

	function showToast(message, tone) {
		if (!toastElem) return;
		toastElem.textContent = message;
		toastElem.className = 'ga-toast' + (tone === 'error' ? ' is-error' : tone === 'warning' ? ' is-warning' : '');
		toastElem.hidden = false;
		if (toastTimer) window.clearTimeout(toastTimer);
		toastTimer = window.setTimeout(function () {
			toastElem.hidden = true;
		}, 3200);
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
	var ghAutoToggleBtn = document.getElementById('ob-gh-auto-toggle');
	var ghConnectBtn = document.getElementById('ob-gh-connect-btn');
	var ghAutoBackBtn = document.getElementById('ob-gh-auto-back');
	var ghAutoContinueBtn = document.getElementById('ob-gh-auto-continue');
	var ghAutoTestBannerBtn = document.getElementById('ob-gh-auto-test-banner');
	var ghMethodsView = document.getElementById('ob-gh-methods-view');
	var ghPageAuto = document.getElementById('ob-gh-page-auto');
	var ghAutoNotice = document.getElementById('ob-gh-auto-notice');
	var autoConnectedProfile = null;
	var ghPageOauth = document.getElementById('ob-gh-page-oauth');
	var ghPagePat = document.getElementById('ob-gh-page-pat');
	var ghPageSsh = document.getElementById('ob-gh-page-ssh');
	var ghBackButtons = document.querySelectorAll('[data-gh-back]');
	var ghOfflineBtn = document.getElementById('ob-gh-offline-btn');
	var ghOauthToggleBtn = document.getElementById('ob-gh-oauth-toggle');
	var ghOauthHowtoBtn = document.getElementById('ob-gh-oauth-howto');
	var ghOauthGuide = document.getElementById('ob-gh-oauth-guide');
	var ghOauthBackBtn = document.getElementById('ob-gh-oauth-back');
	var ghOauthStartBtn = document.getElementById('ob-gh-oauth-start');
	var oauthVerificationUri = null;
	var ghPatToggleBtn = document.getElementById('ob-gh-pat-toggle');
	var ghPatHowtoBtn = document.getElementById('ob-gh-pat-howto');
	var ghPatPanel = document.getElementById('ob-gh-pat-panel');
	var ghPatInput = document.getElementById('ob-gh-pat-input');
	var ghPatPasteBtn = document.getElementById('ob-gh-pat-paste');
	var ghPatSubmitBtn = document.getElementById('ob-gh-pat-submit');
	var ghSshToggleBtn = document.getElementById('ob-gh-ssh-toggle');
	var ghSshHowtoBtn = document.getElementById('ob-gh-ssh-howto');
	var ghSshDesc = document.getElementById('ob-gh-ssh-desc');
	var ghSshGuide = document.getElementById('ob-gh-ssh-guide');
	var ghSshPanel = document.getElementById('ob-gh-ssh-panel');
	var ghSshGenerateBtn = document.getElementById('ob-gh-ssh-generate');
	var ghSshOpenBtn = document.getElementById('ob-gh-ssh-open');
	var ghSshKeyWrap = document.getElementById('ob-gh-ssh-key-wrap');
	var ghSshPubKeyElem = document.getElementById('ob-gh-ssh-pubkey');
	var ghSshCopyBtn = document.getElementById('ob-gh-ssh-copy');
	var ghSshVerifyBtn = document.getElementById('ob-gh-ssh-verify');
	var ghClientIdInput = document.getElementById('ob-gh-client-id');
	var ghClientIdPasteBtn = document.getElementById('ob-gh-client-id-paste');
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

	function showAutoNotice(tone, message) {
		if (!ghAutoNotice) return;
		if (!message) {
			ghAutoNotice.hidden = true;
			ghAutoNotice.textContent = '';
			ghAutoNotice.className = 'ga-inline-notice';
			return;
		}
		ghAutoNotice.className = 'ga-inline-notice' + (tone ? ' is-' + tone : '');
		ghAutoNotice.textContent = message;
		ghAutoNotice.hidden = false;
	}

	var pendingSshKeyPath = null;

	function flashActionButton(btn, feedbackText) {
		if (!btn) return;
		if (!btn.dataset.originalLabel) {
			btn.dataset.originalLabel = btn.textContent || '';
		}
		if (btn._flashTimer) {
			window.clearTimeout(btn._flashTimer);
		}
		btn.textContent = feedbackText;
		btn.classList.add('is-feedback');
		btn._flashTimer = window.setTimeout(function () {
			btn.textContent = btn.dataset.originalLabel;
			btn.classList.remove('is-feedback');
			btn._flashTimer = null;
		}, 1500);
	}

	function cleanupPendingSshTrace() {
		if (pendingSshKeyPath && typeof gg.cleanupSshKey === 'function') {
			var toClean = pendingSshKeyPath;
			pendingSshKeyPath = null;
			gg.cleanupSshKey(toClean).catch(function () {});
		} else {
			pendingSshKeyPath = null;
		}
	}

	function showGithubMethodPage(page) {
		if (page === 'methods') {
			stopDevicePolling();
			cleanupPendingSshTrace();
			oauthVerificationUri = null;
			autoConnectedProfile = null;
			if (ghDeviceCodeElem) {
				ghDeviceCodeElem.textContent = '';
				ghDeviceCodeElem.removeAttribute('data-code');
			}
			if (ghDeviceBox) ghDeviceBox.hidden = true;
			if (ghPatInput) ghPatInput.value = '';
			if (ghPatSubmitBtn) {
				ghPatSubmitBtn.disabled = false;
				ghPatSubmitBtn.textContent = 'Connect';
			}
			if (ghSshPubKeyElem) ghSshPubKeyElem.textContent = '';
			if (ghSshKeyWrap) ghSshKeyWrap.hidden = true;
			setPill(ghStatusPill, '', 'Not Connected');
		}
		if (page === 'auto') {
			showAutoNotice('', '');
			autoConnectedProfile = null;
			if (ghAutoBackBtn) ghAutoBackBtn.hidden = false;
			if (ghConnectBtn) {
				ghConnectBtn.hidden = false;
				ghConnectBtn.disabled = false;
				ghConnectBtn.textContent = 'Auto-Connect';
			}
			if (ghAutoContinueBtn) ghAutoContinueBtn.hidden = true;
		}
		if (page === 'oauth') {
			oauthVerificationUri = null;
			if (ghOauthGuide) ghOauthGuide.hidden = false;
			if (ghClientIdWrap) ghClientIdWrap.hidden = hasDefaultClientId;
			if (ghDeviceBox) ghDeviceBox.hidden = true;
			if (ghOauthBackBtn) ghOauthBackBtn.hidden = false;
			if (ghOauthStartBtn) {
				ghOauthStartBtn.disabled = false;
				ghOauthStartBtn.textContent = 'Authorize';
			}
		}
		if (page === 'ssh') {
			if (ghSshDesc) ghSshDesc.textContent = 'Generate an Ed25519 SSH key, add it to GitHub, and verify your connection.';
			if (ghSshGuide) ghSshGuide.hidden = false;
			if (ghSshKeyWrap) ghSshKeyWrap.hidden = true;
			if (ghSshOpenBtn) {
				ghSshOpenBtn.hidden = true;
				ghSshOpenBtn.className = 'button-primary';
			}
			if (ghSshVerifyBtn) {
				ghSshVerifyBtn.hidden = true;
				ghSshVerifyBtn.disabled = false;
				ghSshVerifyBtn.textContent = 'Verify';
			}
			if (ghSshGenerateBtn) {
				ghSshGenerateBtn.hidden = false;
				ghSshGenerateBtn.disabled = false;
				ghSshGenerateBtn.textContent = 'Generate Key';
				ghSshGenerateBtn.className = 'button-primary';
			}
		}
		if (ghMethodsView) ghMethodsView.hidden = page !== 'methods';
		if (ghPageAuto) ghPageAuto.hidden = page !== 'auto';
		if (ghPageOauth) ghPageOauth.hidden = page !== 'oauth';
		if (ghPagePat) ghPagePat.hidden = page !== 'pat';
		if (ghPageSsh) ghPageSsh.hidden = page !== 'ssh';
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
		activeOAuthPoll = null;
	}

	function finishOnboarding() {
		stopDevicePolling();
		if (unsubProgress) {
			unsubProgress();
			unsubProgress = null;
		}
		try {
			window.sessionStorage.setItem('gitalpha-force-login-done', '1');
		} catch (_) {}
		overlay.hidden = true;
		var completePromise = typeof gg.completeOnboarding === 'function'
			? gg.completeOnboarding().catch(function () {})
			: Promise.resolve();
		completePromise.then(function () {
			var hasRepos = typeof window.initialState !== 'undefined'
				&& window.initialState
				&& window.initialState.repos
				&& Object.keys(window.initialState.repos).length > 0;
			if (!hasRepos && typeof gg.openLastProject === 'function') {
				return gg.openLastProject().catch(function () {});
			}
			return null;
		}).finally(function () {
			window.location.reload();
		});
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
				setPill(gitStatusPill, '', '');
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
					showToast('Added Git to PATH');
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
	function setIdentityLoading(isLoading, hasProfile) {
		[idNameInput, idEmailInput].forEach(function (input) {
			if (!input) return;
			input.classList.toggle('is-skeleton', isLoading);
			input.disabled = isLoading;
			input.setAttribute('aria-busy', isLoading ? 'true' : 'false');
			if (isLoading) input.value = '';
		});
		if (idSaveBtn) idSaveBtn.disabled = isLoading;
		if (isLoading) {
			setPill(idStatusPill, '', hasProfile ? 'Fetching identity...' : 'Checking...');
		}
	}

	function moveToIdentityStep(profile) {
		currentProfile = profile || null;
		var isOnlineProfile = Boolean(profile);
		if (idBackBtn) idBackBtn.hidden = isOnlineProfile;
		setStep('identity');
		setIdentityLoading(isOnlineProfile, isOnlineProfile);
		gg.checkGitConfig().then(function (cfg) {
			setIdentityLoading(false, isOnlineProfile);
			var hasName = cfg && cfg.userName;
			var hasEmail = cfg && cfg.userEmail;
			var fallbackName = (cfg && cfg.suggestedName) ? cfg.suggestedName : '';
			if (idNameInput) idNameInput.value = hasName ? cfg.userName : (profile && profile.name ? profile.name : fallbackName);
			if (idEmailInput) idEmailInput.value = hasEmail ? cfg.userEmail : (profile && profile.email ? profile.email : '');
			if (cfg && cfg.configured) {
				setPill(idStatusPill, 'is-ok', isOnlineProfile ? 'Configured' : 'Offline · Local Git');
			} else if (profile && (profile.name || profile.email)) {
				setPill(idStatusPill, 'is-warn', 'Auto-filled from GitHub');
			} else {
				setPill(idStatusPill, 'is-warn', isOnlineProfile ? 'Enter Name & Email' : 'Offline · Enter Name & Email');
			}
		}).catch(function () {
			setIdentityLoading(false, isOnlineProfile);
			if (idNameInput && profile && profile.name) idNameInput.value = profile.name;
			if (idEmailInput && profile && profile.email) idEmailInput.value = profile.email;
			setPill(
				idStatusPill,
				'is-warn',
				(profile && (profile.name || profile.email))
					? 'Auto-filled from GitHub'
					: (isOnlineProfile ? 'Enter Name & Email' : 'Offline · Enter Name & Email')
			);
		});
	}

	var activeOAuthPoll = null;
	if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
		window.addEventListener('offline', function () {
			if (oauthVerificationUri && ghPageOauth && !ghPageOauth.hidden && activeOAuthPoll) {
				stopDevicePolling();
				var p = activeOAuthPoll;
				showOfflineLoginBanner(
					function () { pollDevice(p.deviceCode, p.clientId, p.intervalSecs); },
					function () { showGithubMethodPage('methods'); }
				);
			}
		});
	}

	function pollDevice(deviceCode, clientId, intervalSecs) {
		stopDevicePolling();
		activeOAuthPoll = { deviceCode: deviceCode, clientId: clientId, intervalSecs: intervalSecs };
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
					showOfflineLoginBanner(
						function () { pollDevice(deviceCode, clientId, intervalSecs); },
						function () { showGithubMethodPage('methods'); }
					);
				} else {
					showBanner({
						tone: 'warning',
						title: 'GitHub Authorization Incomplete',
						message: res.message || 'Authorization did not complete. Please try again.',
						actions: [
							{ label: 'Back to Methods', onClick: function () { showGithubMethodPage('methods'); } },
							{ label: 'Try Again', primary: true, onClick: function () { showGithubMethodPage('oauth'); } }
						]
					});
				}
			}).catch(function () {
				showOfflineLoginBanner(
					function () { pollDevice(deviceCode, clientId, intervalSecs); },
					function () { showGithubMethodPage('methods'); }
				);
			});
		}, Math.max(2, intervalSecs || 5) * 1000);
	}

	function showOfflineLoginBanner(retryFn, backFn) {
		setPill(ghStatusPill, 'is-warn', 'Offline');
		showBanner({
			tone: 'warning',
			title: 'You Appear to Be Offline',
			message: 'Git Alpha could not reach GitHub. You can retry connecting or return to the sign-in methods.',
			actions: [
				{
					label: 'Continue Offline',
					onClick: typeof backFn === 'function' ? backFn : function () { showGithubMethodPage('methods'); }
				},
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

	function showAutoConnectFailedBanner(customMessage) {
		setPill(ghStatusPill, 'is-warn', 'No Local Session');
		showBanner({
			tone: 'warning',
			title: 'No Local GitHub Session Found',
			message: customMessage || 'No active gh CLI or Git credential session was detected on this machine. Choose another sign-in method to connect.',
			actions: [
				{
					label: 'Retry',
					onClick: function () { beginDeviceFlow(); }
				},
				{
					label: 'Try Other Methods',
					primary: true,
					onClick: function () { showGithubMethodPage('methods'); }
				}
			]
		});
	}

	function beginDeviceFlow() {
		if (ghConnectBtn) {
			ghConnectBtn.disabled = true;
			ghConnectBtn.textContent = 'Connecting...';
		}
		showAutoNotice('', '');
		setPill(ghStatusPill, '', 'Checking local session...');

		var tryAuto = (typeof gg.autoConnectGitHub === 'function')
			? gg.autoConnectGitHub()
			: Promise.resolve(null);

		tryAuto.then(function (autoProfile) {
			if (ghConnectBtn) {
				ghConnectBtn.disabled = false;
				ghConnectBtn.textContent = 'Auto-Connect';
			}
			if (autoProfile && autoProfile.login) {
				autoConnectedProfile = autoProfile;
				setPill(ghStatusPill, 'is-ok', 'Connected @' + autoProfile.login);
				showAutoNotice('info', 'Connected to GitHub as @' + autoProfile.login + '.');
				showToast('Auto-connected to GitHub');
				if (ghAutoBackBtn) ghAutoBackBtn.hidden = true;
				if (ghConnectBtn) ghConnectBtn.hidden = true;
				if (ghAutoContinueBtn) ghAutoContinueBtn.hidden = false;
				return;
			}
			showAutoConnectFailedBanner();
		}).catch(function (err) {
			if (ghConnectBtn) {
				ghConnectBtn.disabled = false;
				ghConnectBtn.textContent = 'Auto-Connect';
			}
			var msg = String(err || '');
			if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(beginDeviceFlow);
			} else {
				showAutoConnectFailedBanner(msg || null);
			}
		});
	}

	if (ghAutoTestBannerBtn) {
		ghAutoTestBannerBtn.addEventListener('click', function () {
			showAutoConnectFailedBanner();
		});
	}

	function renderDeviceCodeBoxes(code) {
		if (!ghDeviceCodeElem) return;
		var raw = String(code || '').trim();
		ghDeviceCodeElem.setAttribute('data-code', raw);
		ghDeviceCodeElem.innerHTML = '';
		for (var i = 0; i < raw.length; i++) {
			var ch = raw.charAt(i);
			var span = document.createElement('span');
			span.className = ch === '-' ? 'ga-device-sep' : 'ga-device-char';
			span.textContent = ch;
			ghDeviceCodeElem.appendChild(span);
		}
	}

	function startOAuthDeviceFlow(customClientId) {
		if (oauthVerificationUri) {
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl(oauthVerificationUri).catch(function () {});
			}
			return;
		}
		var clientId = typeof customClientId === 'string' ? customClientId.trim() : (ghClientIdInput ? ghClientIdInput.value.trim() : '');
		if (!clientId && !hasDefaultClientId) {
			showToast('Please enter a valid GitHub OAuth Client ID.', 'error');
			if (ghClientIdInput) ghClientIdInput.focus();
			return;
		}
		if (ghOauthStartBtn) {
			ghOauthStartBtn.disabled = true;
			ghOauthStartBtn.textContent = 'Generating Code...';
		}
		setPill(ghStatusPill, '', 'Starting OAuth...');
		gg.startDeviceFlow(clientId || null).then(function (start) {
			oauthVerificationUri = (start && start.verificationUri) || 'https://github.com/login/device';
			if (ghOauthGuide) ghOauthGuide.hidden = true;
			if (ghClientIdWrap) ghClientIdWrap.hidden = true;
			if (ghOauthBackBtn) ghOauthBackBtn.hidden = false;
			if (ghOauthStartBtn) {
				ghOauthStartBtn.disabled = false;
				ghOauthStartBtn.textContent = 'Open GitHub in Browser';
			}
			if (ghDeviceBox) ghDeviceBox.hidden = false;
			renderDeviceCodeBoxes(start.userCode);
			if (ghDeviceHint) ghDeviceHint.textContent = 'Enter this code on GitHub in your browser. Waiting for authorization...';
			if (typeof gg.copyText === 'function') {
				gg.copyText(start.userCode).catch(function () {});
			}
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl(oauthVerificationUri).catch(function () {});
			}
			pollDevice(start.deviceCode, clientId || null, start.interval || 5);
		}).catch(function (err) {
			if (ghOauthStartBtn) {
				ghOauthStartBtn.disabled = false;
				ghOauthStartBtn.textContent = 'Authorize';
			}
			var msg = String(err || '');
			if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(function () { startOAuthDeviceFlow(clientId); });
			} else {
				setPill(ghStatusPill, 'is-warn', 'Invalid Client ID');
				showToast('Invalid GitHub OAuth Client ID. Please verify your Client ID and try again.', 'error');
				if (ghClientIdInput) ghClientIdInput.focus();
			}
		});
	}

	if (ghAutoToggleBtn) {
		ghAutoToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('auto');
		});
	}
	if (ghConnectBtn) ghConnectBtn.addEventListener('click', beginDeviceFlow);
	if (ghAutoContinueBtn) {
		ghAutoContinueBtn.addEventListener('click', function () {
			moveToIdentityStep(autoConnectedProfile);
		});
	}
	if (ghOauthToggleBtn) {
		ghOauthToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('oauth');
		});
	}
	if (ghOauthHowtoBtn) {
		ghOauthHowtoBtn.addEventListener('click', function () {
			showBanner({
				tone: 'accent',
				title: 'Create a GitHub OAuth App',
				message:
					'1. Click Open GitHub OAuth Settings below.\n' +
					'2. Set Application name to Git Alpha.\n' +
					'3. Set Homepage URL to https://github.com.\n' +
					'4. Set Callback URL to http://127.0.0.1.\n' +
					'5. Click Register application, then enable Device Flow.\n' +
					'6. Copy the Client ID and paste it here.',
				actions: [
					{
						label: 'Open GitHub OAuth Settings',
						onClick: function () {
							if (typeof gg.openExternalUrl === 'function') {
								gg.openExternalUrl('https://github.com/settings/applications/new').catch(function () {});
							}
						}
					},
					{ label: 'Got it', primary: true }
				]
			});
		});
	}
	function attachPasteButton(btn, input, successMsg) {
		if (!btn || !input) return;
		btn.addEventListener('click', function () {
			var applyPasted = function (text) {
				var trimmed = String(text || '').trim();
				if (!trimmed) {
					showToast('Clipboard is empty', 'error');
					input.focus();
					return;
				}
				input.value = trimmed;
				input.focus();
				flashActionButton(btn, 'Pasted');
				showToast(successMsg);
			};
			var tryBrowserClipboard = function () {
				if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
					navigator.clipboard.readText().then(applyPasted).catch(function () {
						input.focus();
						showToast('Clipboard is empty', 'error');
					});
				} else {
					input.focus();
					showToast('Press Ctrl+V to paste');
				}
			};
			if (typeof gg.readText === 'function') {
				gg.readText().then(applyPasted).catch(tryBrowserClipboard);
			} else {
				tryBrowserClipboard();
			}
		});
	}

	if (ghOauthStartBtn) ghOauthStartBtn.addEventListener('click', function () { startOAuthDeviceFlow(); });
	attachPasteButton(ghClientIdPasteBtn, ghClientIdInput, 'Client ID pasted');
	attachPasteButton(ghPatPasteBtn, ghPatInput, 'Token pasted');
	if (ghOfflineBtn) ghOfflineBtn.addEventListener('click', handleContinueOffline);
	if (ghCopyCodeBtn && ghDeviceCodeElem) {
		ghCopyCodeBtn.addEventListener('click', function () {
			if (typeof gg.copyText === 'function') {
				var codeText = ghDeviceCodeElem.getAttribute('data-code') || ghDeviceCodeElem.textContent || '';
				gg.copyText(codeText).then(function () {
					flashActionButton(ghCopyCodeBtn, 'Copied');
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
	if (ghPatHowtoBtn) {
		ghPatHowtoBtn.addEventListener('click', function () {
			showBanner({
				tone: 'accent',
				title: 'Generate a GitHub Personal Access Token',
				message:
					'1. Click Open GitHub Token Settings below.\n' +
					'2. Confirm the note is Git Alpha and choose an expiration.\n' +
					'3. Keep repo, read:user, and user:email scopes selected.\n' +
					'4. Click Generate token at the bottom of the page.\n' +
					'5. Copy the generated token and paste it here.',
				actions: [
					{
						label: 'Open GitHub Token Settings',
						onClick: function () {
							if (typeof gg.openExternalUrl === 'function') {
								gg.openExternalUrl('https://github.com/settings/tokens/new?scopes=repo,read:user,user:email&description=Git%20Alpha').catch(function () {});
							}
						}
					},
					{ label: 'Got it', primary: true }
				]
			});
		});
	}
	ghBackButtons.forEach(function (btn) {
		btn.addEventListener('click', function () {
			showGithubMethodPage('methods');
		});
	});
	function submitPatLogin() {
		if (!ghPatSubmitBtn || !ghPatInput) return;
		var token = ghPatInput.value.trim();
		if (!token) {
			showToast('Please enter a GitHub Personal Access Token.', 'error');
			ghPatInput.focus();
			return;
		}
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			showOfflineLoginBanner(submitPatLogin, function () { showGithubMethodPage('methods'); });
			return;
		}
		ghPatSubmitBtn.disabled = true;
		ghPatSubmitBtn.textContent = 'Verifying...';
		gg.loginWithPat(token).then(function (profile) {
			ghPatSubmitBtn.disabled = false;
			ghPatSubmitBtn.textContent = 'Verify & Connect';
			setPill(ghStatusPill, 'is-ok', 'Connected @' + profile.login);
			showToast('Connected to GitHub');
			moveToIdentityStep(profile);
		}).catch(function (err) {
			ghPatSubmitBtn.disabled = false;
			ghPatSubmitBtn.textContent = 'Verify & Connect';
			var msg = String(err || '');
			if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(submitPatLogin, function () { showGithubMethodPage('methods'); });
			} else {
				setPill(ghStatusPill, 'is-warn', 'Invalid Token');
				showToast('Invalid Personal Access Token. Please check your token and try again.', 'error');
				ghPatInput.focus();
			}
		});
	}
	if (ghPatSubmitBtn && ghPatInput) {
		ghPatSubmitBtn.addEventListener('click', submitPatLogin);
	}

	/* ─── Option 4: SSH Key Generation & Verification ───────────────────── */
	function renderSshKey(status) {
		if (!status || !status.exists || !status.publicKey) return;
		if (ghSshDesc) ghSshDesc.textContent = 'Your SSH key is generated. Copy it and add it in your GitHub SSH settings.';
		if (ghSshPubKeyElem) ghSshPubKeyElem.textContent = status.publicKey;
		if (ghSshKeyWrap) ghSshKeyWrap.hidden = false;
		if (ghSshGuide) ghSshGuide.hidden = true;
		if (ghSshGenerateBtn) ghSshGenerateBtn.hidden = true;
		if (ghSshOpenBtn) {
			ghSshOpenBtn.hidden = false;
			ghSshOpenBtn.className = 'button-primary';
		}
		if (ghSshVerifyBtn) ghSshVerifyBtn.hidden = true;
	}

	if (ghSshToggleBtn) {
		ghSshToggleBtn.addEventListener('click', function () {
			showGithubMethodPage('ssh');
		});
	}

	if (ghSshHowtoBtn) {
		ghSshHowtoBtn.addEventListener('click', function () {
			showBanner({
				tone: 'accent',
				title: 'Add an SSH Key to GitHub',
				message:
					'1. Click Generate SSH Key to create an Ed25519 key.\n' +
					'2. Click Copy to copy your public SSH key.\n' +
					'3. Click Open GitHub SSH Settings below.\n' +
					'4. Set Title to Git Alpha, paste the key, and click Add SSH key.\n' +
					'5. Return here and click Verify & Connect.',
				actions: [
					{
						label: 'Open GitHub SSH Settings',
						onClick: function () {
							if (typeof gg.openExternalUrl === 'function') {
								gg.openExternalUrl('https://github.com/settings/ssh/new').catch(function () {});
							}
						}
					},
					{ label: 'Got it', primary: true }
				]
			});
		});
	}

	if (ghSshGenerateBtn) {
		ghSshGenerateBtn.addEventListener('click', function () {
			if (typeof gg.generateSshKey !== 'function') return;
			var isRegenerate = ghSshKeyWrap && !ghSshKeyWrap.hidden;
			ghSshGenerateBtn.disabled = true;
			ghSshGenerateBtn.textContent = 'Generating...';
			gg.generateSshKey('git-alpha@machine', isRegenerate).then(function (status) {
				ghSshGenerateBtn.disabled = false;
				pendingSshKeyPath = (status && status.keyPath) ? status.keyPath : null;
				renderSshKey(status);
				showToast('SSH key generated');
			}).catch(function (err) {
				ghSshGenerateBtn.disabled = false;
				ghSshGenerateBtn.textContent = isRegenerate ? 'Regenerate Key' : 'Generate SSH Key';
				showToast(String(err || 'Unable to generate Ed25519 SSH key.'), 'error');
			});
		});
	}

	if (ghSshCopyBtn && ghSshPubKeyElem) {
		ghSshCopyBtn.addEventListener('click', function () {
			if (typeof gg.copyText === 'function') {
				gg.copyText(ghSshPubKeyElem.textContent || '').then(function () {
					flashActionButton(ghSshCopyBtn, 'Copied');
					showToast('Public SSH key copied');
					if (ghSshOpenBtn) ghSshOpenBtn.className = 'button-quiet';
					if (ghSshVerifyBtn) ghSshVerifyBtn.hidden = false;
				}).catch(function () {});
			}
		});
	}

	if (ghSshOpenBtn) {
		ghSshOpenBtn.addEventListener('click', function () {
			if (typeof navigator !== 'undefined' && navigator.onLine === false) {
				showOfflineLoginBanner(function () { ghSshOpenBtn.click(); }, function () { showGithubMethodPage('methods'); });
				return;
			}
			if (typeof gg.openExternalUrl === 'function') {
				gg.openExternalUrl('https://github.com/settings/ssh/new').catch(function () {});
			}
			ghSshOpenBtn.className = 'button-quiet';
			if (ghSshVerifyBtn) ghSshVerifyBtn.hidden = false;
		});
	}

	function verifySshConnection() {
		if (!ghSshVerifyBtn || typeof gg.verifySshConnection !== 'function') return;
		if (typeof navigator !== 'undefined' && navigator.onLine === false) {
			showOfflineLoginBanner(verifySshConnection, function () { showGithubMethodPage('methods'); });
			return;
		}
		ghSshVerifyBtn.disabled = true;
		ghSshVerifyBtn.textContent = 'Verifying...';
		setPill(ghStatusPill, '', 'Verifying SSH...');
		gg.verifySshConnection().then(function (profile) {
			pendingSshKeyPath = null;
			ghSshVerifyBtn.disabled = false;
			ghSshVerifyBtn.textContent = 'Verify';
			setPill(ghStatusPill, 'is-ok', 'Connected @' + profile.login);
			showToast('SSH verified with GitHub');
			moveToIdentityStep(profile);
		}).catch(function (err) {
			ghSshVerifyBtn.disabled = false;
			ghSshVerifyBtn.textContent = 'Verify';
			var msg = String(err || '');
			if (msg.indexOf('offline:') !== -1) {
				showOfflineLoginBanner(verifySshConnection, function () { showGithubMethodPage('methods'); });
			} else {
				setPill(ghStatusPill, 'is-warn', 'SSH Key Not Added');
				showToast('SSH key not recognized by GitHub yet. Add your key on GitHub and try again.', 'error');
			}
		});
	}

	if (ghSshVerifyBtn) {
		ghSshVerifyBtn.addEventListener('click', verifySshConnection);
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

		var forceLoginDone = false;
		try {
			forceLoginDone = window.sessionStorage.getItem('gitalpha-force-login-done') === '1';
		} catch (_) {}
		var forceLogin = Boolean(window.__GITALPHA_FORCE_LOGIN__) && !forceLoginDone;

		// Returning user with valid Git: never block startup (even when offline).
		if (!forceLogin && auth.onboardingCompleted && git.installed && git.meetsMinimum) {
			overlay.hidden = true;
			return;
		}

		overlay.hidden = false;
		if (git.installed && git.meetsMinimum) {
			applyGitReadyState(git);
			setStep(forceLogin ? 'git' : 'github');
		} else {
			setStep('git');
			runGitCheck(false);
		}
	}).catch(function () {
		overlay.hidden = true;
	});
})();
