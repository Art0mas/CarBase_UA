let currentUser = null;
let allCars = [];
let categories = [];

document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    await checkAuth();
    await loadCategories();
    await loadCars();
});

// Тема інтерфейсу
function initTheme() {
    const saved = localStorage.getItem('theme') || 'light';
    document.documentElement.setAttribute('data-bs-theme', saved);
    document.getElementById('themeToggle').addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-bs-theme');
        const next = current === 'light' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-bs-theme', next);
        localStorage.setItem('theme', next);
    });
}

// Перевірка авторизації
async function checkAuth() {
    const res = await fetch('/api/me');
    const data = await res.json();
    currentUser = data.user;
    updateUIForUser();
}

function updateUIForUser() {
    const guestControls = document.getElementById('guestControls');
    const userControls = document.getElementById('userControls');
    const addCarBtn = document.getElementById('addCarBtn');

    if (currentUser) {
        guestControls.classList.add('d-none');
        userControls.classList.remove('d-none');
        userControls.classList.add('d-flex');
        document.getElementById('userGreeting').textContent = `${currentUser.fullName} (${currentUser.role === 'admin' ? 'Адмін' : 'Клієнт'})`;
        if (currentUser.role === 'admin') {
            addCarBtn.classList.remove('d-none');
        } else {
            addCarBtn.classList.add('d-none');
        }
        loadNotifications();
    } else {
        guestControls.classList.remove('d-none');
        userControls.classList.add('d-none');
        addCarBtn.classList.add('d-none');
    }
}

async function login(e) {
    e.preventDefault();
    const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            username: document.getElementById('loginUsername').value,
            password: document.getElementById('loginPassword').value
        })
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error);
    bootstrap.Modal.getInstance(document.getElementById('loginModal')).hide();
    await checkAuth();
    loadCars();
}

async function register(e) {
    e.preventDefault();
    const res = await fetch('/api/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            first_name: document.getElementById('regFirstName').value,
            last_name: document.getElementById('regLastName').value,
            phone: document.getElementById('regPhone').value,
            driver_license: document.getElementById('regLicense').value,
            date_of_birth: document.getElementById('regDob').value,
            username: document.getElementById('regUsername').value,
            password: document.getElementById('regPassword').value
        })
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error);
    alert('Реєстрація успішна! Тепер увійдіть у систему.');
    bootstrap.Modal.getInstance(document.getElementById('registerModal')).hide();
}

async function logout() {
    await fetch('/api/logout', { method: 'POST' });
    currentUser = null;
    updateUIForUser();
    loadCars();
}

// Завантаження категорій
async function loadCategories() {
    const res = await fetch('/api/categories');
    categories = await res.json();
    const filter = document.getElementById('categoryFilter');
    const modalSelect = document.getElementById('carCategory');

    categories.forEach(c => {
        filter.innerHTML += `<option value="${c.id}">${c.name}</option>`;
        modalSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`;
    });
}

// Пошук, фільтрація та виведення каталогу авто
async function loadCars() {
    const params = new URLSearchParams({
        search: document.getElementById('searchInput').value,
        category_id: document.getElementById('categoryFilter').value,
        status: document.getElementById('statusFilter').value,
        sort: document.getElementById('sortSelect').value
    });

    const res = await fetch(`/api/cars?${params}`);
    allCars = await res.json();
    const container = document.getElementById('carsContainer');
    container.innerHTML = '';

    if (allCars.length === 0) {
        container.innerHTML = '<div class="col-12 text-center text-muted py-4">Автомобілів за заданими критеріями не знайдено.</div>';
        return;
    }

    const statusBadges = {
        available: '<span class="badge bg-success">Доступний</span>',
        rented: '<span class="badge bg-warning text-dark">В оренді</span>',
        maintenance: '<span class="badge bg-secondary">На ТО</span>'
    };

    allCars.forEach(car => {
        const isAdmin = currentUser && currentUser.role === 'admin';
        container.innerHTML += `
            <div class="col-md-6 col-lg-4">
                <div class="card h-100 shadow-sm car-card">
                    <div class="card-body d-flex flex-column">
                        <div class="d-flex justify-content-between align-items-start mb-2">
                            <span class="badge bg-primary-subtle text-primary">${car.category_name}</span>
                            ${statusBadges[car.status]}
                        </div>
                        <h5 class="card-title mb-1">${car.brand} ${car.model} (${car.year})</h5>
                        <p class="text-muted small mb-3">Держномер: <strong>${car.license_plate}</strong></p>
                        <ul class="list-unstyled small mb-3">
                            <li><i class="bi bi-gear me-2"></i>КПП: ${car.transmission}</li>
                            <li><i class="bi bi-fuel-pump me-2"></i>Пальне: ${car.fuel_type}</li>
                        </ul>
                        <div class="mt-auto pt-2 border-top d-flex justify-content-between align-items-center">
                            <div>
                                <span class="fs-5 fw-bold text-primary">${car.daily_rate} грн</span>
                                <small class="text-muted">/ добу</small>
                            </div>
                            <div class="d-flex gap-1">
                                ${car.status === 'available' ? `<button class="btn btn-primary btn-sm" onclick="openRentModal(${car.id})">Орендувати</button>` : ''}
                                ${isAdmin ? `
                                    <button class="btn btn-outline-secondary btn-sm" onclick="openCarModal(${car.id})"><i class="bi bi-pencil"></i></button>
                                    <button class="btn btn-outline-danger btn-sm" onclick="deleteCar(${car.id})"><i class="bi bi-trash"></i></button>
                                ` : ''}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        `;
    });
}

// Оренда авто
function openRentModal(carId) {
    if (!currentUser) {
        return alert('Для оформлення оренди необхідно увійти або зареєструватися в системі');
    }
    const car = allCars.find(c => c.id === carId);
    document.getElementById('rentCarId').value = car.id;
    document.getElementById('rentDailyRate').value = car.daily_rate;
    document.getElementById('rentCarTitle').textContent = `${car.brand} ${car.model} (${car.license_plate}) — ${car.daily_rate} грн/доба`;

    const today = new Date().toISOString().split('T')[0];
    document.getElementById('rentStartDate').value = today;
    document.getElementById('rentEndDate').value = today;
    calculateRentPrice();

    new bootstrap.Modal(document.getElementById('rentModal')).show();
}

function calculateRentPrice() {
    const start = new Date(document.getElementById('rentStartDate').value);
    const end = new Date(document.getElementById('rentEndDate').value);
    const rate = parseFloat(document.getElementById('rentDailyRate').value);
    if (!isNaN(start) && !isNaN(end) && end >= start) {
        const days = Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1;
        document.getElementById('rentTotalPreview').textContent = `${(days * rate).toFixed(2)} грн (${days} дн.)`;
    } else {
        document.getElementById('rentTotalPreview').textContent = 'Некоректні дати';
    }
}

async function submitRental(e) {
    e.preventDefault();
    const res = await fetch('/api/rentals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            car_id: document.getElementById('rentCarId').value,
            start_date: document.getElementById('rentStartDate').value,
            end_date: document.getElementById('rentEndDate').value
        })
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error);
    bootstrap.Modal.getInstance(document.getElementById('rentModal')).hide();
    loadCars();
    loadNotifications();
    alert('Договір оренди успішно оформлено!');
}

// Завантаження договорів оренди
async function loadRentals() {
    const tbody = document.getElementById('rentalsTableBody');
    if (!currentUser) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Увійдіть у систему для перегляду договорів оренди.</td></tr>';
        return;
    }

    const res = await fetch('/api/rentals');
    const rentals = await res.json();
    tbody.innerHTML = '';

    if (rentals.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">Договорів оренди ще немає.</td></tr>';
        return;
    }

    const statusMap = {
        active: '<span class="badge bg-primary">Активна</span>',
        completed: '<span class="badge bg-success">Завершена</span>',
        cancelled: '<span class="badge bg-danger">Скасована</span>'
    };

    rentals.forEach(r => {
        const start = new Date(r.start_date).toLocaleDateString('uk-UA');
        const end = new Date(r.end_date).toLocaleDateString('uk-UA');
        tbody.innerHTML += `
            <tr>
                <td>#${r.id}</td>
                <td><strong>${r.brand} ${r.model}</strong><br><small class="text-muted">${r.license_plate}</small></td>
                <td>${r.first_name} ${r.last_name}<br><small class="text-muted">${r.phone}</small></td>
                <td>${start} — ${end}</td>
                <td class="fw-bold">${r.total_price} грн</td>
                <td>${statusMap[r.status]}</td>
                <td>
                    ${r.status === 'active' ? `
                        <button class="btn btn-success btn-sm" onclick="changeRentalStatus(${r.id}, 'completed')">Завершити</button>
                        <button class="btn btn-outline-danger btn-sm" onclick="changeRentalStatus(${r.id}, 'cancelled')">Скасувати</button>
                    ` : `
                        <button class="btn btn-outline-secondary btn-sm" onclick="deleteRental(${r.id})"><i class="bi bi-trash"></i></button>
                    `}
                </td>
            </tr>
        `;
    });
}

async function changeRentalStatus(id, status) {
    const res = await fetch(`/api/rentals/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
    });
    if (res.ok) {
        loadRentals();
        loadCars();
        loadNotifications();
    }
}

async function deleteRental(id) {
    if (!confirm('Видалити запис з історії?')) return;
    const res = await fetch(`/api/rentals/${id}`, { method: 'DELETE' });
    if (res.ok) loadRentals();
}

// CRUD операції адміністратора над автопарком
function openCarModal(carId = null) {
    document.getElementById('editCarId').value = carId || '';
    document.getElementById('carModalTitle').textContent = carId ? 'Редагувати автомобіль' : 'Додати автомобіль';
    document.getElementById('carStatusGroup').style.display = carId ? 'block' : 'none';

    if (carId) {
        const car = allCars.find(c => c.id === carId);
        document.getElementById('carCategory').value = car.category_id;
        document.getElementById('carBrand').value = car.brand;
        document.getElementById('carModel').value = car.model;
        document.getElementById('carYear').value = car.year;
        document.getElementById('carPlate').value = car.license_plate;
        document.getElementById('carTransmission').value = car.transmission;
        document.getElementById('carFuel').value = car.fuel_type;
        document.getElementById('carRate').value = car.daily_rate;
        document.getElementById('carStatus').value = car.status;
    } else {
        document.querySelector('#carModal form').reset();
    }
    new bootstrap.Modal(document.getElementById('carModal')).show();
}

async function saveCar(e) {
    e.preventDefault();
    const id = document.getElementById('editCarId').value;
    const payload = {
        category_id: document.getElementById('carCategory').value,
        brand: document.getElementById('carBrand').value,
        model: document.getElementById('carModel').value,
        year: document.getElementById('carYear').value,
        license_plate: document.getElementById('carPlate').value,
        transmission: document.getElementById('carTransmission').value,
        fuel_type: document.getElementById('carFuel').value,
        daily_rate: document.getElementById('carRate').value,
        status: document.getElementById('carStatus').value
    };

    const url = id ? `/api/cars/${id}` : '/api/cars';
    const method = id ? 'PUT' : 'POST';

    const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!res.ok) return alert(data.error);

    bootstrap.Modal.getInstance(document.getElementById('carModal')).hide();
    loadCars();
    loadNotifications();
}

async function deleteCar(id) {
    if (!confirm('Видалити автомобіль з бази даних?')) return;
    const res = await fetch(`/api/cars/${id}`, { method: 'DELETE' });
    const data = await res.json();
    if (!res.ok) return alert(data.error);
    loadCars();
}

// Сповіщення та експорт
async function loadNotifications() {
    if (!currentUser) return;
    const res = await fetch('/api/notifications');
    const items = await res.json();
    const unread = items.filter(n => !n.is_read).length;

    const badge = document.getElementById('notifBadge');
    if (unread > 0) {
        badge.textContent = unread;
        badge.classList.remove('d-none');
    } else {
        badge.classList.add('d-none');
    }

    const list = document.getElementById('notificationsList');
    list.innerHTML = items.length === 0
        ? '<p class="text-muted mb-0">Сповіщень немає</p>'
        : items.map(n => `
            <div class="p-2 mb-2 border rounded ${n.is_read ? '' : 'bg-primary-subtle'}">
                <div class="small">${n.message}</div>
                <div class="text-muted" style="font-size: 0.75rem;">${new Date(n.created_at).toLocaleString('uk-UA')}</div>
            </div>
        `).join('');
}

async function markAllRead() {
    await fetch('/api/notifications/read-all', { method: 'PUT' });
    loadNotifications();
}

function exportCarsJSON() {
    const blob = new Blob([JSON.stringify(allCars, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'autorent_catalog.json';
    a.click();
}