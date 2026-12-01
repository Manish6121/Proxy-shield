let liveCodeInterval = null;
let facultyRefreshInterval = null;
let currentActiveCode = null;
let stateVersion = 0;
let isMutating = false;
let syncAbortController = null;
let facultyAbortController = null;

document.addEventListener('DOMContentLoaded', () => {
  checkAuthGuard(['faculty', 'admin']);
  const user = getAuthUser();
  if (user && document.getElementById('facultyInfo')) {
    const roleLabel = user.role === 'admin' ? 'Admin' : 'Teacher';
    document.getElementById('facultyInfo').textContent = `${user.name} (${user.identifier} • ${roleLabel})`;
  }

  loadFacultyData();
  syncAdminCodeDisplay();

  if (document.getElementById('adminLiveCode')) {
    liveCodeInterval = setInterval(syncAdminCodeDisplay, 1000);
  }
  facultyRefreshInterval = setInterval(loadFacultyData, 5000);
});

function abortPendingPolls() {
  if (syncAbortController) {
    syncAbortController.abort();
    syncAbortController = null;
  }
  if (facultyAbortController) {
    facultyAbortController.abort();
    facultyAbortController = null;
  }
}

function setFacultyStatus(type, message) {
  const status = document.getElementById('facultyStatus');
  if (!status) return;
  status.style.display = 'block';
  if (type === 'loading') {
    status.style.background = '#142038';
    status.style.color = '#fff';
  } else if (type === 'success') {
    status.style.background = 'rgba(0, 230, 118, 0.2)';
    status.style.color = '#00e676';
  } else {
    status.style.background = 'rgba(255, 23, 68, 0.2)';
    status.style.color = '#ff1744';
  }
  status.textContent = message;
}

function formatDuration(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

function renderActiveCodeState(payload) {
  const codeEl = document.getElementById('adminLiveCode');
  const timerEl = document.getElementById('adminCodeTimer');
  const metaEl = document.getElementById('activeSessionMeta');
  const geoEl = document.getElementById('adminGeoBadge');
  const badgeEl = document.getElementById('sessionStateBadge');
  const copyBtn = document.getElementById('copyCodeBtn');
  const endBtn = document.getElementById('endSessionBtn');

  if (!codeEl) return;

  if (payload && payload.active && payload.code) {
    currentActiveCode = payload.code;
    codeEl.textContent = payload.code;
    if (badgeEl) {
      badgeEl.className = 'badge-success';
      badgeEl.textContent = 'LIVE SESSION';
    }
    if (metaEl && payload.session) {
      metaEl.textContent = `${payload.session.course} | ${payload.session.room} (${payload.session.id})`;
    }
    if (timerEl) {
      if (payload.codeMode === 'totp') {
        timerEl.innerHTML = `Dynamic TOTP refreshes in <strong style="color: var(--cyan);">${payload.timeRemaining}s</strong>`;
      } else {
        timerEl.innerHTML = `Code expires in <strong style="color: var(--cyan);">${formatDuration(payload.timeRemaining)}</strong>`;
      }
    }
    if (geoEl && payload.session) {
      geoEl.textContent = payload.session.geofenceRequired
        ? '📍 3D Pentagon Geofence: ENABLED'
        : '🔓 Geofence: OFF (Code-only verification)';
    }
    if (copyBtn) copyBtn.disabled = false;
    if (endBtn) endBtn.disabled = false;
  } else {
    currentActiveCode = null;
    codeEl.textContent = '------';
    if (badgeEl) {
      badgeEl.className = 'badge-danger';
      badgeEl.textContent = 'NO ACTIVE CODE';
    }
    if (metaEl) {
      metaEl.textContent = 'Click "Generate Attendance Code" to start a session.';
    }
    if (timerEl) {
      timerEl.textContent = 'Waiting for code generation...';
    }
    if (geoEl) {
      geoEl.textContent = '';
    }
    if (copyBtn) copyBtn.disabled = true;
    if (endBtn) endBtn.disabled = true;
  }
}

async function syncAdminCodeDisplay() {
  if (!document.getElementById('adminLiveCode') || isMutating) return;

  const reqVersion = stateVersion;
  if (syncAbortController) {
    syncAbortController.abort();
  }
  syncAbortController = new AbortController();

  try {
    const res = await fetch('/api/totp', {
      cache: 'no-store',
      signal: syncAbortController.signal
    });
    const data = await res.json();
    if (reqVersion !== stateVersion || isMutating) return;
    renderActiveCodeState(data);
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error('Error syncing active code', err);
    }
  }
}

function getBrowserCoords() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is not supported by this browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        alt: pos.coords.altitude
      }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 6000 }
    );
  });
}

async function generateAttendanceCode() {
  if (isMutating) return;

  const generateBtn = document.getElementById('generateCodeBtn');
  const course = document.getElementById('courseInput')?.value.trim();
  const room = document.getElementById('roomInput')?.value.trim();
  const modeValue = document.getElementById('codeModeSelect')?.value || 'session:300';
  const requireGeofence = Boolean(document.getElementById('requireGeofence')?.checked);

  const [codeMode, durationStr] = modeValue.split(':');
  const duration = Number(durationStr) || 300;

  stateVersion += 1;
  isMutating = true;
  abortPendingPolls();
  if (generateBtn) generateBtn.disabled = true;

  let coords = { lat: null, lng: null, alt: null };
  try {
    if (requireGeofence) {
      setFacultyStatus('loading', 'Capturing GPS location for 3D Pentagon Geofence...');
      try {
        coords = await getBrowserCoords();
      } catch (err) {
        setFacultyStatus('error', `GPS Error: ${err.message}. Uncheck 3D Geofence to generate a code without GPS.`);
        return;
      }
    } else {
      setFacultyStatus('loading', 'Generating attendance code...');
    }

    const res = await fetch('/api/faculty/generate-code', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({
        course,
        room,
        codeMode,
        ttlSeconds: codeMode === 'session' ? duration : undefined,
        totpStep: codeMode === 'totp' ? duration : undefined,
        geofenceRequired: requireGeofence,
        lat: coords.lat,
        lng: coords.lng,
        alt: coords.alt
      })
    });

    const data = await res.json();
    if (data.success) {
      stateVersion += 1;
      isMutating = false;
      renderActiveCodeState(data);
      setFacultyStatus('success', `✓ ${data.message}`);
      loadFacultyData();
    } else {
      setFacultyStatus('error', `✕ ${data.message || 'Failed to generate code.'}`);
    }
  } catch (err) {
    setFacultyStatus('error', 'Network error while generating attendance code.');
  } finally {
    isMutating = false;
    if (generateBtn) generateBtn.disabled = false;
  }
}

async function endActiveSession() {
  if (isMutating) return;

  const endBtn = document.getElementById('endSessionBtn');
  stateVersion += 1;
  isMutating = true;
  abortPendingPolls();
  if (endBtn) endBtn.disabled = true;

  try {
    const res = await fetch('/api/faculty/end-session', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getAuthToken()}`
      }
    });
    const data = await res.json();
    if (data.success) {
      stateVersion += 1;
      isMutating = false;
      renderActiveCodeState({ active: false });
      setFacultyStatus('success', `✓ ${data.message}`);
      loadFacultyData();
    } else {
      setFacultyStatus('error', `✕ ${data.message}`);
    }
  } catch (err) {
    setFacultyStatus('error', 'Network error while closing session.');
  } finally {
    isMutating = false;
  }
}

async function copyActiveCode() {
  if (!currentActiveCode) return;
  try {
    await navigator.clipboard.writeText(currentActiveCode);
    setFacultyStatus('success', `✓ Copied code ${currentActiveCode} to clipboard.`);
  } catch (err) {
    setFacultyStatus('success', `Active code: ${currentActiveCode}`);
  }
}

async function triggerAutoFence() {
  if (isMutating) return;

  stateVersion += 1;
  isMutating = true;
  abortPendingPolls();
  setFacultyStatus('loading', 'Capturing faculty hardware GPS location...');

  try {
    const coords = await getBrowserCoords();
    const res = await fetch('/api/faculty/auto-fence', {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify(coords)
    });

    const data = await res.json();
    if (data.success) {
      stateVersion += 1;
      isMutating = false;
      renderActiveCodeState(data);
      setFacultyStatus(
        'success',
        `✓ 5-Point Pentagon Geofence & Code ${data.code} active around (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`
      );
      loadFacultyData();
    } else {
      setFacultyStatus('error', `✕ ${data.message}`);
    }
  } catch (err) {
    setFacultyStatus('error', 'GPS Error: ' + err.message);
  } finally {
    isMutating = false;
  }
}

async function loadFacultyData() {
  const auditTable = document.getElementById('auditTable');
  const attendanceTable = document.getElementById('attendanceTable');
  if ((!auditTable && !attendanceTable) || isMutating) return;

  const reqVersion = stateVersion;
  if (facultyAbortController) {
    facultyAbortController.abort();
  }
  facultyAbortController = new AbortController();

  try {
    const res = await fetch('/api/faculty/data', {
      cache: 'no-store',
      headers: { 'Authorization': `Bearer ${getAuthToken()}` },
      signal: facultyAbortController.signal
    });
    const data = await res.json();
    if (reqVersion !== stateVersion || isMutating) return;

    if (data.activeCode) {
      renderActiveCodeState(data.activeCode);
    }

    if (attendanceTable) {
      if (data.attendance && data.attendance.length > 0) {
        attendanceTable.innerHTML = data.attendance.map(r => `
          <tr>
            <td>${r.id}</td>
            <td>${r.date} ${r.time}</td>
            <td>${r.student} (${r.studentId})</td>
            <td>${r.course} • ${r.room}</td>
            <td><code>${r.codeUsed || '-'}</code></td>
            <td><span class="badge-success">${r.locationStatus || 'VERIFIED'}</span></td>
          </tr>
        `).join('');
      } else {
        attendanceTable.innerHTML = `<tr><td colspan="6" style="text-align:center; color: var(--muted);">No student check-ins recorded yet.</td></tr>`;
      }
    }

    if (auditTable) {
      if (data.incidents && data.incidents.length > 0) {
        auditTable.innerHTML = data.incidents.map(i => `
          <tr>
            <td>${i.id}</td>
            <td>${i.time}</td>
            <td>${i.student} (${i.studentId})</td>
            <td style="color:#ff1744; font-weight:bold;">${i.type}</td>
            <td><span class="badge-danger">REJECTED</span></td>
          </tr>
        `).join('');
      } else {
        auditTable.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--muted);">No security breaches recorded yet.</td></tr>`;
      }
    }
  } catch (err) {
    if (err.name !== 'AbortError') {
      console.error('Error loading faculty data', err);
    }
  }
}
