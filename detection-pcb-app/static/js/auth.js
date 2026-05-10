// Authentication JavaScript for Flask session-based auth

// Show login form
function showLogin() {
    document.getElementById('login-tab').classList.add('active');
    document.getElementById('register-tab').classList.remove('active');
    document.getElementById('login-form').classList.remove('hidden');
    document.getElementById('register-form').classList.add('hidden');
}

// Show register form
function showRegister() {
    document.getElementById('register-tab').classList.add('active');
    document.getElementById('login-tab').classList.remove('active');
    document.getElementById('register-form').classList.remove('hidden');
    document.getElementById('login-form').classList.add('hidden');
}

// Handle login
async function handleLogin(event) {
    event.preventDefault();

    const email = document.getElementById('login-email').value;
    const password = document.getElementById('login-password').value;

    try {
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ email, password })
        });

        const data = await response.json();

        if (data.success) {
            window.location.href = '/';
        } else {
            showError('Login Failed', data.message || 'Invalid credentials');
        }
    } catch (error) {
        showError('Login Error', 'Network error occurred');
    }
}

// Handle register
async function handleRegister(event) {
    event.preventDefault();

    const name = document.getElementById('register-name').value;
    const email = document.getElementById('register-email').value;
    const password = document.getElementById('register-password').value;

    try {
        const response = await fetch('/api/auth/register', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ name, email, password })
        });

        const data = await response.json();

        if (data.success) {
            window.location.href = '/';
        } else {
            showError('Registration Failed', data.message || 'Registration failed');
        }
    } catch (error) {
        showError('Registration Error', 'Network error occurred');
    }
}

// Logout
async function logout() {
    try {
        await fetch('/logout', { method: 'GET' });
    } catch (error) {
        console.error('Logout error:', error);
    }
    window.location.href = '/login';
}

// Show error
function showError(title, message) {
    let errorPopup = document.getElementById('error-popup');
    if (!errorPopup) {
        errorPopup = document.createElement('div');
        errorPopup.id = 'error-popup';
        errorPopup.className = 'error-popup';
        errorPopup.innerHTML = `
            <div class="error-content">
                <h3 id="error-title"></h3>
                <p id="error-message"></p>
                <button onclick="hideError()">Close</button>
            </div>
        `;
        document.body.appendChild(errorPopup);
    }
    document.getElementById('error-title').textContent = title;
    document.getElementById('error-message').textContent = message;
    errorPopup.classList.remove('hidden');

    setTimeout(() => {
        errorPopup.classList.add('hidden');
    }, 5000);
}

// Hide error
function hideError() {
    document.getElementById('error-popup').classList.add('hidden');
}

// Show loading
function showLoading(text = 'Processing...') {
    document.getElementById('loading-text').textContent = text;
    document.getElementById('loading-overlay').classList.remove('hidden');
}

// Hide loading
function hideLoading() {
    document.getElementById('loading-overlay').classList.add('hidden');
}

// API request helper
async function apiRequest(endpoint, options = {}) {
    const defaultOptions = {
        headers: {
            'Content-Type': 'application/json'
        }
    };

    const response = await fetch(endpoint, { ...defaultOptions, ...options });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || 'API request failed');
    }

    return data;
}