const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');

// Use Vercel writeable /tmp directory in production, local file in dev
const DB_FILE = process.env.VERCEL
  ? '/tmp/database.json'
  : path.join(__dirname, '../database.json');

function buildDefaultUsers() {
  const salt = bcrypt.genSaltSync(10);
  const studentHash = bcrypt.hashSync("student123", salt);
  const facultyHash = bcrypt.hashSync("faculty123", salt);
  const adminHash = bcrypt.hashSync("admin123", salt);

  return [
    {
      id: "USR-001",
      identifier: "240919106125",
      name: "Manish Kumar",
      role: "student",
      passwordHash: studentHash
    },
    {
      id: "USR-002",
      identifier: "240919106126",
      name: "Ananya Verma",
      role: "student",
      passwordHash: studentHash
    },
    {
      id: "USR-003",
      identifier: "240919106127",
      name: "Rohan Gupta",
      role: "student",
      passwordHash: studentHash
    },
    {
      id: "USR-004",
      identifier: "240919106128",
      name: "Sneha Patel",
      role: "student",
      passwordHash: studentHash
    },
    {
      id: "USR-005",
      identifier: "FAC101",
      name: "Prof. Akansh Verma",
      role: "faculty",
      passwordHash: facultyHash
    },
    {
      id: "USR-006",
      identifier: "FAC102",
      name: "Prof. Priya Sharma",
      role: "faculty",
      passwordHash: facultyHash
    },
    {
      id: "USR-007",
      identifier: "ADMIN",
      name: "System Admin",
      role: "admin",
      passwordHash: adminHash
    }
  ];
}

function initDB() {
  if (!fs.existsSync(DB_FILE)) {
    const initialData = {
      users: buildDefaultUsers(),
      sessions: [
        {
          id: "SESS-101",
          course: "Cyber Security (BCA-508)",
          faculty: "Prof. Akansh Verma",
          room: "Room 204 (2nd Floor)",
          isActive: false,
          geofenceRequired: false,
          geofence: {
            polygon: [
              [28.60150, 77.37120],
              [28.60160, 77.37130],
              [28.60140, 77.37150],
              [28.60120, 77.37110],
              [28.60130, 77.37100]
            ],
            zMin: 210.0,
            zMax: 214.0
          }
        }
      ],
      attendance: [],
      incidents: []
    };
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(initialData, null, 2), 'utf8');
    } catch (e) {
      console.error("Error creating DB file:", e);
    }
  }
}

function getDB() {
  initDB();
  try {
    const data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    data.users = Array.isArray(data.users) ? data.users : [];
    data.sessions = Array.isArray(data.sessions) ? data.sessions : [];
    data.attendance = Array.isArray(data.attendance) ? data.attendance : [];
    data.incidents = Array.isArray(data.incidents) ? data.incidents : [];

    // Ensure all default accounts (4 students, 2 teachers, 1 admin) exist
    const existingIds = new Set(data.users.map(u => u.identifier));
    const defaults = buildDefaultUsers();
    let updated = false;
    for (const defUser of defaults) {
      if (!existingIds.has(defUser.identifier)) {
        data.users.push(defUser);
        updated = true;
      }
    }
    if (updated) {
      saveDB(data);
    }

    return data;
  } catch (e) {
    return { users: [], sessions: [], attendance: [], incidents: [] };
  }
}

function saveDB(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) {
    console.error("Error writing to DB file:", e);
  }
}

module.exports = { getDB, saveDB, getUsers: () => getDB().users };