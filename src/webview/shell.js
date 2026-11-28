/**
 * GitFloat chrome glue: welcome overlay, project picking, git status pill.
 * All repository UI is handled by the vendored Git Graph webview code.
 */
(function () {
	'use strict';

	var payload = window.__ggPayload;
	var welcome = document.getElementById('welcome-overlay');
	var gitStatus = document.getElementById('git-status');

	function hasProject() {
		return payload.initialState.repos && Object.keys(payload.initialState.repos).length > 0;
	}

	function setWelcomeVisible(visible) {
		welcome.hidden = !visible;
	}

	function refreshStatus() {
		window.gitfloat.getGitStatus().then(function (status) {
			gitStatus.textContent = status.available ? 'Git ' + (status.version || '') : 'Git not found';
		}, function () {
			gitStatus.textContent = 'Git status unknown';
		});
	}

	function openProject(kind) {
		var p = kind === 'last' ? window.gitfloat.openLastProject() : window.gitfloat.chooseProject();
		p.then(function (result) {
			if (result && result.root) window.location.reload();
		});
	}

	document.getElementById('open-project').addEventListener('click', function () { openProject('choose'); });
	document.getElementById('choose-project').addEventListener('click', function () { openProject('choose'); });
	document.getElementById('open-last').addEventListener('click', function () { openProject('last'); });

	// Once the vendored view has rendered a repo, retire the welcome overlay.
	window.addEventListener('message', function (event) {
		var msg = event.data;
		if (msg && msg.command === 'loadCommits' && hasProject()) setWelcomeVisible(false);
	});

	setWelcomeVisible(!hasProject());
	if (payload.lastProjectPath) {
		document.getElementById('open-last').hidden = false;
	}
	refreshStatus();
})();
