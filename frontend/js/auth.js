// Central Authentication & Route Guard Utilities
function getAuthUser() {
  const user = localStorage.getItem('user');
  return user ? JSON.parse(user) : null;
}

function getAuthToken() {
  return localStorage.getItem('token');
}

function getDashboardForRole(role) {
  if (role === 'student') return '/views/student/dashboard.html';
  if (role === 'faculty' || role === 'admin') return '/views/faculty/console.html';
  return '/views/login.html';
}

function checkAuthGuard(requiredRoles) {
  const user = getAuthUser();
  const token = getAuthToken();

  if (!user || !token) {
    window.location.href = '/views/login.html';
    return;
  }

  const allowed = Array.isArray(requiredRoles)
    ? requiredRoles
    : requiredRoles
    ? [requiredRoles]
    : null;

  if (allowed && !allowed.includes(user.role)) {
    window.location.href = getDashboardForRole(user.role);
  }
}

function logout() {
  localStorage.clear();
  window.location.href = '/views/login.html';
}

function fillDemoCredentials(identifier, password) {
  const idInput = document.getElementById('identifier');
  const pwInput = document.getElementById('password');
  if (idInput) idInput.value = identifier;
  if (pwInput) pwInput.value = password;
}

// Single Login Page Handler
if (document.getElementById('loginForm')) {
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = document.getElementById('identifier').value.trim();
    const password = document.getElementById('password').value;
    const alertBox = document.getElementById('loginAlert');

    alertBox.style.display = 'block';
    alertBox.style.background = '#142038';
    alertBox.style.color = '#fff';
    alertBox.textContent = 'Authenticating user credentials...';

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password })
      });

      const data = await res.json();
      if (data.success) {
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));

        alertBox.style.background = 'rgba(0, 230, 118, 0.2)';
        alertBox.style.color = '#00e676';
        alertBox.textContent = `✓ Welcome ${data.user.name}! Redirecting...`;

        setTimeout(() => {
          window.location.href = getDashboardForRole(data.user.role);
        }, 500);
      } else {
        alertBox.style.background = 'rgba(255, 23, 68, 0.2)';
        alertBox.style.color = '#ff1744';
        alertBox.textContent = '✕ ' + data.message;
      }
    } catch (err) {
      alertBox.style.background = 'rgba(255, 23, 68, 0.2)';
      alertBox.style.color = '#ff1744';
      alertBox.textContent = 'Network error during login.';
    }
  });
}
