function formatProjectorDuration(seconds) {
  const s = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

let isProjectorSyncing = false;

async function syncTOTP() {
  if (isProjectorSyncing) return;
  isProjectorSyncing = true;
  try {
    const res = await fetch('/api/totp', { cache: 'no-store' });
    const data = await res.json();
    const codeEl = document.getElementById('liveTotpCode');
    const courseEl = document.getElementById('projCourse');
    const roomEl = document.getElementById('projRoom');
    const timerLineEl = document.getElementById('projTimerLine');

    if (data.active && data.code) {
      if (codeEl) codeEl.textContent = data.code;
      if (data.session) {
        if (courseEl) courseEl.textContent = data.session.course;
        if (roomEl) roomEl.textContent = `${data.session.room} | ${data.session.faculty}`;
      }
      if (timerLineEl) {
        if (data.codeMode === 'totp') {
          timerLineEl.innerHTML = `Dynamic passcode refreshes in <span id="totpTimer" style="color: var(--cyan); font-weight: 800;">${data.timeRemaining}</span>s`;
        } else {
          timerLineEl.innerHTML = `Attendance code expires in <span id="totpTimer" style="color: var(--cyan); font-weight: 800;">${formatProjectorDuration(data.timeRemaining)}</span>`;
        }
      }
    } else {
      if (codeEl) codeEl.textContent = '------';
      if (courseEl) courseEl.textContent = 'Waiting for Active Session';
      if (roomEl) roomEl.textContent = 'Generate an attendance code in the Admin/Faculty Console';
      if (timerLineEl) timerLineEl.textContent = 'No active code generated yet.';
    }
  } catch (e) {
    console.error('TOTP Sync Error', e);
  } finally {
    isProjectorSyncing = false;
  }
}

setInterval(syncTOTP, 1000);
syncTOTP();
