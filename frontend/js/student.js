let currentStudentSession = null;

document.addEventListener('DOMContentLoaded', () => {
  checkAuthGuard('student');
  const user = getAuthUser();
  if (user && document.getElementById('studentInfo')) {
    document.getElementById('studentInfo').textContent = `${user.name} (Roll: ${user.identifier})`;
  }

  const codeInput = document.getElementById('studentTotp');
  if (codeInput) {
    codeInput.addEventListener('input', () => {
      codeInput.value = codeInput.value.replace(/\D/g, '').slice(0, 6);
    });
    codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitStudentCheckIn();
      }
    });
  }

  loadActiveSession();
  loadAttendanceHistory();
  setInterval(loadActiveSession, 3000);
});

function setStudentStatus(type, message) {
  const status = document.getElementById('studentStatus');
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

function formatRemaining(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

let isPollingSession = false;

async function loadActiveSession() {
  const banner = document.getElementById('activeSessionBanner');
  const badge = document.getElementById('studentSessionBadge');
  const submitBtn = document.getElementById('studentSubmitBtn');
  if (!banner || !badge || isPollingSession) return;

  isPollingSession = true;
  try {
    const res = await fetch('/api/student/active-session', {
      cache: 'no-store',
      headers: { 'Authorization': `Bearer ${getAuthToken()}` }
    });
    const data = await res.json();

    if (data.success && data.active && data.session) {
      currentStudentSession = data.session;
      const s = data.session;
      badge.className = 'badge-success';
      badge.textContent = 'SESSION LIVE';
      const geoNote = s.geofenceRequired
        ? '📍 3D GPS Geofence Required'
        : '🔓 Code Verification (GPS Optional)';
      const timeLabel = s.codeMode === 'totp'
        ? `Dynamic TOTP (${s.timeRemaining}s cycle)`
        : `Expires in ${formatRemaining(s.timeRemaining)}`;
      banner.innerHTML = `<strong>${s.course}</strong> • ${s.room} (${s.faculty})<br><span style="font-size: 0.85rem;">${timeLabel} • ${geoNote}</span>`;
      if (submitBtn) {
        submitBtn.textContent = s.geofenceRequired
          ? 'Verify Device GPS & Submit Code'
          : 'Submit Attendance Code';
      }
    } else {
      currentStudentSession = null;
      badge.className = 'badge-danger';
      badge.textContent = 'WAITING';
      banner.textContent = 'No active attendance session right now. Ask Admin/Faculty to generate a code.';
      if (submitBtn) {
        submitBtn.textContent = 'Submit Attendance Code';
      }
    }
  } catch (err) {
    console.error('Error loading active session', err);
  } finally {
    isPollingSession = false;
  }
}

function tryGetGPS(timeoutMs) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation not supported by browser.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        alt: pos.coords.altitude
      }),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: timeoutMs }
    );
  });
}

async function submitStudentCheckIn() {
  const codeInput = document.getElementById('studentTotp');
  const code = (codeInput ? codeInput.value : '').trim();

  if (!/^\d{6}$/.test(code)) {
    setStudentStatus('error', '✕ Please enter a valid 6-digit numeric attendance code.');
    return;
  }

  const geofenceRequired = Boolean(currentStudentSession && currentStudentSession.geofenceRequired);
  let coords = { lat: null, lng: null, alt: null };

  if (geofenceRequired) {
    setStudentStatus('loading', 'Capturing device GPS & verifying attendance code...');
    try {
      coords = await tryGetGPS(6000);
    } catch (err) {
      setStudentStatus('error', '✕ GPS Permission Required for this geofenced session: ' + err.message);
      return;
    }
  } else {
    setStudentStatus('loading', 'Verifying attendance code...');
    try {
      coords = await tryGetGPS(1500);
    } catch (_) {
      // GPS is optional when geofence is disabled
      coords = { lat: null, lng: null, alt: null };
    }
  }

  try {
    const res = await fetch('/api/student/checkin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${getAuthToken()}`
      },
      body: JSON.stringify({
        code,
        lat: coords.lat,
        lng: coords.lng,
        alt: coords.alt
      })
    });

    const data = await res.json();
    if (data.success) {
      setStudentStatus('success', '✓ ' + data.message);
      if (codeInput) codeInput.value = '';
      loadAttendanceHistory();
      loadActiveSession();
    } else {
      setStudentStatus('error', '✕ Rejection: ' + data.message);
    }
  } catch (err) {
    setStudentStatus('error', 'Network error processing check-in.');
  }
}

async function loadAttendanceHistory() {
  const historyTable = document.getElementById('historyTable');
  if (!historyTable) return;

  try {
    const res = await fetch('/api/student/history', {
      cache: 'no-store',
      headers: { 'Authorization': `Bearer ${getAuthToken()}` }
    });
    const data = await res.json();

    if (data.success && data.history.length > 0) {
      historyTable.innerHTML = data.history.map(r => `
        <tr>
          <td>${r.date} ${r.time}</td>
          <td>${r.course}</td>
          <td>${r.room}</td>
          <td><code>${r.codeUsed || '-'}</code></td>
          <td><span class="badge-success">${r.locationStatus || 'VERIFIED'}</span></td>
        </tr>
      `).join('');
    } else {
      historyTable.innerHTML = `<tr><td colspan="5" style="text-align:center; color: var(--muted);">No verified check-ins recorded yet.</td></tr>`;
    }
  } catch (err) {
    console.error('Error loading history', err);
  }
}
