const crypto = require('crypto');
const { authenticator } = require('otplib');
const { generateAutoPentagon, isInside3DGeofence } = require('../utils/geofence');
const db = require('../models/db');

const SECRET_KEY = 'PROXYSHIELD_PRODUCTION_SECRET_KEY_2026';

function sanitizeSession(session, includeCode = false) {
  if (!session) return null;
  const base = {
    id: session.id,
    course: session.course,
    faculty: session.faculty,
    room: session.room,
    isActive: session.isActive,
    codeMode: session.codeMode || 'session',
    geofenceRequired: Boolean(session.geofenceRequired),
    geofence: session.geofence || null,
    createdAt: session.createdAt || null,
    expiresAt: session.expiresAt || null,
    ttlSeconds: session.ttlSeconds || null,
    totpStep: session.totpStep || null
  };
  if (includeCode && session.code) {
    base.code = session.code;
  }
  return base;
}

function getActiveSessionState(currentDB) {
  const activeSession = currentDB.sessions.find(s => s.isActive);
  if (!activeSession) return null;

  if (
    (activeSession.codeMode || 'session') === 'session' &&
    activeSession.expiresAt &&
    Date.now() > activeSession.expiresAt
  ) {
    activeSession.isActive = false;
    db.saveDB(currentDB);
    return null;
  }

  return activeSession;
}

function computeCodePayload(session) {
  if (!session) {
    return { active: false, code: null, timeRemaining: 0, codeMode: null, session: null };
  }

  const mode = session.codeMode || 'session';
  if (mode === 'totp') {
    const step = session.totpStep || 15;
    authenticator.options = { step, window: 1 };
    const secret = session.totpSecret || SECRET_KEY;
    const code = authenticator.generate(secret);
    const timeRemaining = step - (Math.floor(Date.now() / 1000) % step);
    return {
      active: true,
      code,
      timeRemaining,
      codeMode: 'totp',
      step,
      session: sanitizeSession(session, false)
    };
  }

  const timeRemaining = session.expiresAt
    ? Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000))
    : 0;

  if (!session.code || timeRemaining <= 0) {
    return { active: false, code: null, timeRemaining: 0, codeMode: 'session', session: null };
  }

  return {
    active: true,
    code: session.code,
    timeRemaining,
    codeMode: 'session',
    session: sanitizeSession(session, true)
  };
}

function createSessionRecord({
  course,
  room,
  facultyName,
  codeMode,
  ttlSeconds,
  totpStep,
  geofenceRequired,
  lat,
  lng,
  alt
}) {
  const mode = codeMode === 'totp' ? 'totp' : 'session';
  const now = Date.now();
  const parsedLat = lat !== null && lat !== undefined && lat !== '' ? parseFloat(lat) : NaN;
  const parsedLng = lng !== null && lng !== undefined && lng !== '' ? parseFloat(lng) : NaN;
  const parsedAlt = alt !== null && alt !== undefined && alt !== '' ? parseFloat(alt) : NaN;
  const hasCoords = !Number.isNaN(parsedLat) && !Number.isNaN(parsedLng);

  const geofence =
    geofenceRequired && hasCoords
      ? generateAutoPentagon(parsedLat, parsedLng, !Number.isNaN(parsedAlt) ? parsedAlt : 212.0)
      : null;

  const session = {
    id: `SESS-${now.toString().slice(-5)}`,
    course: String(course || 'Cyber Security (BCA-508)').trim() || 'Cyber Security (BCA-508)',
    faculty: facultyName || 'System Admin',
    room:
      String(room || '').trim() ||
      (hasCoords ? `Auto-Room (${parsedLat.toFixed(4)}, ${parsedLng.toFixed(4)})` : 'Main Lecture Hall'),
    isActive: true,
    codeMode: mode,
    createdAt: now,
    geofenceRequired: Boolean(geofenceRequired && geofence),
    geofence
  };

  if (mode === 'totp') {
    const step = [15, 30, 60].includes(Number(totpStep)) ? Number(totpStep) : 15;
    session.totpStep = step;
    session.totpSecret = authenticator.generateSecret();
  } else {
    const ttl = Math.min(3600, Math.max(15, Number(ttlSeconds) || 300));
    session.ttlSeconds = ttl;
    session.code = crypto.randomInt(100000, 1000000).toString();
    session.expiresAt = now + ttl * 1000;
  }

  return session;
}

// 1. Get Live Code / TOTP State (for Projector & Admin Console)
exports.getLiveTOTP = (req, res) => {
  const currentDB = db.getDB();
  const activeSession = getActiveSessionState(currentDB);
  res.json(computeCodePayload(activeSession));
};

// 2. Admin / Faculty: Generate Attendance Code (with optional 3D Geofence)
exports.generateAttendanceCode = (req, res) => {
  const {
    course,
    room,
    codeMode,
    ttlSeconds,
    totpStep,
    geofenceRequired,
    lat,
    lng,
    alt
  } = req.body;

  if (geofenceRequired) {
    const parsedLat = parseFloat(lat);
    const parsedLng = parseFloat(lng);
    if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
      return res.status(400).json({
        success: false,
        message: 'GPS coordinates are required when 3D Geofence is enabled.'
      });
    }
  }

  const currentDB = db.getDB();
  currentDB.sessions.forEach(s => {
    s.isActive = false;
  });

  const newSession = createSessionRecord({
    course,
    room,
    facultyName: req.user ? req.user.name : 'System Admin',
    codeMode,
    ttlSeconds,
    totpStep,
    geofenceRequired: Boolean(geofenceRequired),
    lat,
    lng,
    alt
  });

  currentDB.sessions.unshift(newSession);
  db.saveDB(currentDB);

  const payload = computeCodePayload(newSession);
  res.json({
    success: true,
    message: `Attendance code ${payload.code} generated successfully!`,
    ...payload
  });
};

// 3. Faculty / Admin: Auto-Generate 3D Geofence Session + Attendance Code
exports.createAutoFenceSession = (req, res) => {
  const { lat, lng, alt, course, room, codeMode, ttlSeconds, totpStep } = req.body;
  const parsedLat = parseFloat(lat);
  const parsedLng = parseFloat(lng);

  if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
    return res.status(400).json({ success: false, message: 'Faculty GPS coordinates required.' });
  }

  const currentDB = db.getDB();
  currentDB.sessions.forEach(s => {
    s.isActive = false;
  });

  const newSession = createSessionRecord({
    course,
    room,
    facultyName: req.user ? req.user.name : 'Prof. Akansh Verma',
    codeMode: codeMode || 'session',
    ttlSeconds: ttlSeconds || 300,
    totpStep,
    geofenceRequired: true,
    lat: parsedLat,
    lng: parsedLng,
    alt
  });

  currentDB.sessions.unshift(newSession);
  db.saveDB(currentDB);

  const payload = computeCodePayload(newSession);
  res.json({
    success: true,
    message: `5-Point Pentagon Geofence & code ${payload.code} activated!`,
    ...payload
  });
};

// 4. Admin / Faculty: End Active Session
exports.endActiveSession = (req, res) => {
  const currentDB = db.getDB();
  let hadActive = false;
  currentDB.sessions.forEach(s => {
    if (s.isActive) hadActive = true;
    s.isActive = false;
  });
  db.saveDB(currentDB);

  res.json({
    success: true,
    message: hadActive ? 'Active attendance session closed.' : 'No active session was running.'
  });
};

// 5. Student: Get Active Session Info (without leaking secret code)
exports.getActiveSessionForStudent = (req, res) => {
  const currentDB = db.getDB();
  const activeSession = getActiveSessionState(currentDB);
  if (!activeSession) {
    return res.json({ success: true, active: false, session: null });
  }

  const payload = computeCodePayload(activeSession);
  res.json({
    success: true,
    active: payload.active,
    session: payload.active
      ? {
          id: activeSession.id,
          course: activeSession.course,
          faculty: activeSession.faculty,
          room: activeSession.room,
          codeMode: payload.codeMode,
          geofenceRequired: Boolean(activeSession.geofenceRequired),
          timeRemaining: payload.timeRemaining
        }
      : null
  });
};

// 6. Student: Attendance Check-In Verification
exports.studentCheckIn = (req, res) => {
  const submittedCode = String(req.body.code || '').trim();
  const { lat, lng, alt } = req.body;
  const currentDB = db.getDB();

  const studentName = req.user ? req.user.name : 'Manish Kumar';
  const studentId = req.user ? req.user.identifier : '240919106125';

  if (!/^\d{6}$/.test(submittedCode)) {
    return res.status(400).json({ success: false, message: 'Please enter a valid 6-digit numeric code.' });
  }

  const existingActive = currentDB.sessions.find(s => s.isActive);
  if (!existingActive) {
    return res.status(400).json({
      success: false,
      message: 'No active session. Please ask Admin/Faculty to generate an attendance code.'
    });
  }

  if (
    (existingActive.codeMode || 'session') === 'session' &&
    existingActive.expiresAt &&
    Date.now() > existingActive.expiresAt
  ) {
    existingActive.isActive = false;
    currentDB.incidents.unshift({
      id: `INC-${Date.now().toString().slice(-4)}`,
      time: new Date().toLocaleTimeString(),
      student: studentName,
      studentId,
      type: 'EXPIRED_CODE',
      ip: req.ip || '127.0.0.1'
    });
    db.saveDB(currentDB);
    return res.status(400).json({
      success: false,
      message: 'Attendance code has expired. Please ask Admin/Faculty to generate a new code.'
    });
  }

  // A. Code / Temporal Verification
  let isValidCode = false;
  if ((existingActive.codeMode || 'session') === 'totp') {
    const step = existingActive.totpStep || 15;
    authenticator.options = { step, window: 1 };
    isValidCode = authenticator.check(submittedCode, existingActive.totpSecret || SECRET_KEY);
  } else {
    isValidCode = submittedCode === existingActive.code;
  }

  if (!isValidCode) {
    currentDB.incidents.unshift({
      id: `INC-${Date.now().toString().slice(-4)}`,
      time: new Date().toLocaleTimeString(),
      student: studentName,
      studentId,
      type: (existingActive.codeMode || 'session') === 'totp' ? 'EXPIRED_TOTP' : 'INVALID_CODE',
      ip: req.ip || '127.0.0.1'
    });
    db.saveDB(currentDB);
    return res.status(400).json({
      success: false,
      message: 'Invalid or expired attendance code.'
    });
  }

  // B. Prevent duplicate submission for the same session & code
  const alreadyCheckedIn = currentDB.attendance.some(
    a =>
      a.studentId === studentId &&
      a.sessionId === existingActive.id &&
      a.codeUsed === submittedCode
  );
  if (alreadyCheckedIn) {
    return res.status(400).json({
      success: false,
      message: 'Your attendance is already recorded for this session code.'
    });
  }

  // C. Spatial Verification (3D Geofence when enabled on session)
  const parsedLat = lat !== null && lat !== undefined && lat !== '' ? parseFloat(lat) : NaN;
  const parsedLng = lng !== null && lng !== undefined && lng !== '' ? parseFloat(lng) : NaN;
  const parsedAlt = alt !== null && alt !== undefined && alt !== '' ? parseFloat(alt) : null;
  const hasCoords = !Number.isNaN(parsedLat) && !Number.isNaN(parsedLng);

  if (existingActive.geofenceRequired && existingActive.geofence) {
    if (!hasCoords) {
      currentDB.incidents.unshift({
        id: `INC-${Date.now().toString().slice(-4)}`,
        time: new Date().toLocaleTimeString(),
        student: studentName,
        studentId,
        type: 'GPS_LOCATION_MISSING',
        ip: req.ip || '127.0.0.1'
      });
      db.saveDB(currentDB);
      return res.status(403).json({
        success: false,
        message: 'GPS location is required for this geofenced classroom session.'
      });
    }

    const geoCheck = isInside3DGeofence(
      [parsedLat, parsedLng],
      existingActive.geofence.polygon,
      parsedAlt !== null && !Number.isNaN(parsedAlt) ? parsedAlt : null,
      existingActive.geofence.zMin,
      existingActive.geofence.zMax
    );

    if (!geoCheck.valid) {
      currentDB.incidents.unshift({
        id: `INC-${Date.now().toString().slice(-4)}`,
        time: new Date().toLocaleTimeString(),
        student: studentName,
        studentId,
        type: geoCheck.reason,
        ip: req.ip || '127.0.0.1'
      });
      db.saveDB(currentDB);
      return res.status(403).json({
        success: false,
        message: `Geofence Violation: ${geoCheck.reason}`
      });
    }
  }

  // D. Record Attendance Ledger
  const record = {
    id: `ATT-${Date.now().toString().slice(-4)}`,
    sessionId: existingActive.id,
    codeUsed: submittedCode,
    student: studentName,
    studentId,
    course: existingActive.course,
    room: existingActive.room,
    lat: hasCoords ? parsedLat : 'N/A',
    lng: hasCoords ? parsedLng : 'N/A',
    alt: parsedAlt !== null && !Number.isNaN(parsedAlt) ? parsedAlt : 'N/A',
    locationStatus: existingActive.geofenceRequired
      ? 'GEOFENCE_VERIFIED'
      : hasCoords
      ? 'GPS_LOGGED'
      : 'CODE_VERIFIED',
    time: new Date().toLocaleTimeString(),
    date: new Date().toLocaleDateString()
  };

  currentDB.attendance.unshift(record);
  db.saveDB(currentDB);

  res.json({ success: true, message: 'Attendance verified and recorded successfully!', record });
};

// 7. Fetch Student Dashboard / History Data
exports.getStudentData = (req, res) => {
  const currentDB = db.getDB();
  const studentId = req.user ? req.user.identifier : '240919106125';
  const history = currentDB.attendance.filter(a => a.studentId === studentId);
  res.json({ success: true, history });
};

// 8. Fetch Faculty / Admin Command Data
exports.getFacultyData = (req, res) => {
  const currentDB = db.getDB();
  const activeSession = getActiveSessionState(currentDB);
  res.json({
    activeCode: computeCodePayload(activeSession),
    sessions: currentDB.sessions.map(s => sanitizeSession(s, true)),
    attendance: currentDB.attendance,
    incidents: currentDB.incidents
  });
};

// 9. Reports: Export Master CSV Ledger
exports.exportCSV = (req, res) => {
  const currentDB = db.getDB();
  let csv = 'RecordID,StudentName,StudentID,Course,Room,Latitude,Longitude,Altitude,Date,Time\n';
  currentDB.attendance.forEach(r => {
    const safeStudent = String(r.student || '').replace(/"/g, '""');
    const safeCourse = String(r.course || '').replace(/"/g, '""');
    const safeRoom = String(r.room || '').replace(/"/g, '""');
    csv += `${r.id},"${safeStudent}",${r.studentId},"${safeCourse}","${safeRoom}",${r.lat},${r.lng},${r.alt},${r.date},${r.time}\n`;
  });
  res.header('Content-Type', 'text/csv');
  res.attachment('proxyshield_master_ledger.csv');
  res.send(csv);
};
