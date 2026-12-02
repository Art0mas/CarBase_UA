const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Підключення до PostgreSQL
const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || '1111',
    database: process.env.DB_NAME || 'AutoRent'
});

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
    secret: process.env.SESSION_SECRET || 'autorent_secret_key',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Ініціалізація тестового адміністратора при старті, якщо БД порожня
async function ensureAdminUser() {
    try {
        const res = await pool.query("SELECT id FROM Users WHERE username = 'admin'");
        if (res.rows.length === 0) {
            const client = await pool.connect();
            try {
                await client.query('BEGIN');
                const custRes = await client.query(
                    `INSERT INTO Customers (first_name, last_name, phone, driver_license, date_of_birth)
                     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                    ['Адміністратор', 'Системи', '+380500000000', 'ADM000001', '1995-01-01']
                );
                const hash = await bcrypt.hash('admin123', 10);
                await client.query(
                    `INSERT INTO Users (customer_id, username, password, role)
                     VALUES ($1, $2, $3, 'admin')`,
                    [custRes.rows[0].id, 'admin', hash]
                );
                await client.query('COMMIT');
            } catch (e) {
                await client.query('ROLLBACK');
            } finally {
                client.release();
            }
        }
    } catch (err) {
        console.error('Помилка перевірки адміністратора:', err.message);
    }
}

// Middleware перевірки авторизації
function requireAuth(req, res, next) {
    if (!req.session.user) {
        return res.status(401).json({ error: 'Необхідна авторизація в системі' });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (!req.session.user || req.session.user.role !== 'admin') {
        return res.status(403).json({ error: 'Доступ дозволено лише адміністратору' });
    }
    next();
}

// Допоміжна функція створення сповіщення
async function addNotification(clientOrPool, userId, rentalId, type, message) {
    await clientOrPool.query(
        `INSERT INTO Notifications (user_id, rental_id, type, message) VALUES ($1, $2, $3, $4)`,
        [userId, rentalId, type, message]
    );
}

// ==================== АУТЕНТИФІКАЦІЯ ====================

app.post('/api/register', async (req, res) => {
    const { first_name, last_name, phone, driver_license, date_of_birth, username, password } = req.body;
    if (!first_name || !last_name || !phone || !driver_license || !username || !password) {
        return res.status(400).json({ error: 'Заповніть усі обов’язкові поля' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const custRes = await client.query(
            `INSERT INTO Customers (first_name, last_name, phone, driver_license, date_of_birth)
             VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [first_name, last_name, phone, driver_license, date_of_birth || null]
        );
        const hashedPassword = await bcrypt.hash(password, 10);
        const userRes = await client.query(
            `INSERT INTO Users (customer_id, username, password, role)
             VALUES ($1, $2, $3, 'client') RETURNING id, username, role`,
            [custRes.rows[0].id, username, hashedPassword]
        );
        await client.query('COMMIT');
        res.status(201).json({ message: 'Реєстрація успішна', user: userRes.rows[0] });
    } catch (err) {
        await client.query('ROLLBACK');
        if (err.code === '23505') {
            return res.status(400).json({ error: 'Користувач із таким логіном, телефоном або посвідченням вже існує' });
        }
        res.status(500).json({ error: 'Помилка сервера при реєстрації' });
    } finally {
        client.release();
    }
});

app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const result = await pool.query(
            `SELECT u.id, u.username, u.password, u.role, c.first_name, c.last_name
             FROM Users u
             JOIN Customers c ON u.customer_id = c.id
             WHERE u.username = $1`,
            [username]
        );
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Невірний логін або пароль' });
        }
        const user = result.rows[0];
        const valid = await bcrypt.compare(password, user.password);
        if (!valid) {
            return res.status(401).json({ error: 'Невірний логін або пароль' });
        }

        req.session.user = {
            id: user.id,
            username: user.username,
            role: user.role,
            fullName: `${user.first_name} ${user.last_name}`
        };

        await addNotification(pool, user.id, null, 'user_login', 'Здійснено вхід у систему AutoRent');
        res.json({ user: req.session.user });
    } catch (err) {
        res.status(500).json({ error: 'Помилка авторизації' });
    }
});

app.post('/api/logout', (req, res) => {
    req.session.destroy(() => {
        res.json({ message: 'Вихід виконано' });
    });
});

app.get('/api/me', (req, res) => {
    res.json({ user: req.session.user || null });
});

// ==================== КАТЕГОРІЇ ТА АВТОМОБІЛІ (CRUD + ПОШУК) ====================

app.get('/api/categories', async (req, res) => {
    try {
        const result = await pool.query('SELECT * FROM Categories ORDER BY id ASC');
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Помилка отримання категорій' });
    }
});

// Інформаційно-пошуковий запит для каталогу авто з фільтрацією та сортуванням
app.get('/api/cars', async (req, res) => {
    const { search, category_id, status, sort } = req.query;
    let query = `
        SELECT c.id, c.brand, c.model, c.year, c.license_plate,
               c.transmission, c.fuel_type, c.daily_rate, c.status,
               cat.id AS category_id, cat.name AS category_name
        FROM Cars c
        JOIN Categories cat ON c.category_id = cat.id
        WHERE 1=1
    `;
    const params = [];

    if (search) {
        params.push(`%${search}%`);
        query += ` AND (c.brand ILIKE $${params.length} OR c.model ILIKE $${params.length} OR c.license_plate ILIKE $${params.length})`;
    }
    if (category_id) {
        params.push(category_id);
        query += ` AND c.category_id = $${params.length}`;
    }
    if (status) {
        params.push(status);
        query += ` AND c.status = $${params.length}`;
    }

    switch (sort) {
        case 'price_asc':
            query += ' ORDER BY c.daily_rate ASC';
            break;
        case 'price_desc':
            query += ' ORDER BY c.daily_rate DESC';
            break;
        case 'year_desc':
            query += ' ORDER BY c.year DESC';
            break;
        default:
            query += ' ORDER BY c.id ASC';
    }

    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Помилка пошуку автомобілів' });
    }
});

// Додавання авто (Create)
app.post('/api/cars', requireAdmin, async (req, res) => {
    const { category_id, brand, model, year, license_plate, transmission, fuel_type, daily_rate } = req.body;
    try {
        const result = await pool.query(
            `INSERT INTO Cars (category_id, brand, model, year, license_plate, transmission, fuel_type, daily_rate)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
            [category_id, brand, model, year, license_plate, transmission, fuel_type, daily_rate]
        );
        await addNotification(pool, req.session.user.id, null, 'car_added', `Додано автомобіль: ${brand} ${model} (${license_plate})`);
        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: 'Не вдалося додати автомобіль. Перевірте унікальність держномера' });
    }
});

// Редагування авто (Update)
app.put('/api/cars/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    const { category_id, brand, model, year, license_plate, transmission, fuel_type, daily_rate, status } = req.body;
    try {
        const result = await pool.query(
            `UPDATE Cars
             SET category_id = $1, brand = $2, model = $3, year = $4,
                 license_plate = $5, transmission = $6, fuel_type = $7,
                 daily_rate = $8, status = $9
             WHERE id = $10 RETURNING *`,
            [category_id, brand, model, year, license_plate, transmission, fuel_type, daily_rate, status, id]
        );
        if (result.rows.length === 0) return res.status(404).json({ error: 'Автомобіль не знайдено' });
        await addNotification(pool, req.session.user.id, null, 'car_updated', `Оновлено дані авто: ${brand} ${model}`);
        res.json(result.rows[0]);
    } catch (err) {
        res.status(400).json({ error: 'Помилка оновлення автомобіля' });
    }
});

// Видалення авто (Delete)
app.delete('/api/cars/:id', requireAdmin, async (req, res) => {
    try {
        await pool.query('DELETE FROM Cars WHERE id = $1', [req.params.id]);
        res.json({ message: 'Автомобіль видалено' });
    } catch (err) {
        res.status(400).json({ error: 'Неможливо видалити авто, яке має історію оренд' });
    }
});

// ==================== ДОГОВОРИ ОРЕНДИ (CRUD + ТРАНЗАКЦІЇ) ====================

app.get('/api/rentals', requireAuth, async (req, res) => {
    const isAdmin = req.session.user.role === 'admin';
    let query = `
        SELECT r.id, r.start_date, r.end_date, r.total_price, r.status, r.created_at,
               c.id AS car_id, c.brand, c.model, c.license_plate, c.daily_rate,
               u.username, cust.first_name, cust.last_name, cust.phone
        FROM Rentals r
        JOIN Cars c ON r.car_id = c.id
        JOIN Users u ON r.user_id = u.id
        JOIN Customers cust ON u.customer_id = cust.id
    `;
    const params = [];
    if (!isAdmin) {
        params.push(req.session.user.id);
        query += ' WHERE r.user_id = $1';
    }
    query += ' ORDER BY r.created_at DESC';

    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Помилка завантаження оренд' });
    }
});

// Оформлення нової оренди
app.post('/api/rentals', requireAuth, async (req, res) => {
    const { car_id, start_date, end_date } = req.body;
    const start = new Date(start_date);
    const end = new Date(end_date);
    if (isNaN(start) || isNaN(end) || end < start) {
        return res.status(400).json({ error: 'Некоректний період оренди' });
    }

    const days = Math.max(1, Math.ceil((end - start) / (1000 * 60 * 60 * 24)) + 1);
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        const carRes = await client.query('SELECT * FROM Cars WHERE id = $1 FOR UPDATE', [car_id]);
        if (carRes.rows.length === 0) {
            throw new Error('Автомобіль не знайдено');
        }
        const car = carRes.rows[0];
        if (car.status !== 'available') {
            throw new Error('Обраний автомобіль зараз недоступний для оренди');
        }

        const totalPrice = (days * parseFloat(car.daily_rate)).toFixed(2);
        const rentalRes = await client.query(
            `INSERT INTO Rentals (user_id, car_id, start_date, end_date, total_price, status)
             VALUES ($1, $2, $3, $4, $5, 'active') RETURNING *`,
            [req.session.user.id, car_id, start_date, end_date, totalPrice]
        );

        await client.query(`UPDATE Cars SET status = 'rented' WHERE id = $1`, [car_id]);
        await addNotification(
            client,
            req.session.user.id,
            rentalRes.rows[0].id,
            'rental_created',
            `Оформлено оренду ${car.brand} ${car.model} (${days} дн., ${totalPrice} грн)`
        );

        await client.query('COMMIT');
        res.status(201).json(rentalRes.rows[0]);
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: err.message });
    } finally {
        client.release();
    }
});

// Зміна статусу оренди (завершення або скасування)
app.put('/api/rentals/:id/status', requireAuth, async (req, res) => {
    const { id } = req.params;
    const { status } = req.body; // 'completed' або 'cancelled'
    if (!['completed', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: 'Невірний статус' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const rentalRes = await client.query('SELECT * FROM Rentals WHERE id = $1 FOR UPDATE', [id]);
        if (rentalRes.rows.length === 0) throw new Error('Договір оренди не знайдено');

        const rental = rentalRes.rows[0];
        if (req.session.user.role !== 'admin' && rental.user_id !== req.session.user.id) {
            throw new Error('Недостатньо прав для зміни цього договору');
        }

        await client.query(
            `UPDATE Rentals SET status = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
            [status, id]
        );
        await client.query(`UPDATE Cars SET status = 'available' WHERE id = $1`, [rental.car_id]);

        const notifType = status === 'completed' ? 'rental_completed' : 'rental_cancelled';
        const notifText = status === 'completed'
            ? `Оренду №${id} успішно завершено. Автомобіль повернуто.`
            : `Оренду №${id} скасовано.`;

        await addNotification(client, rental.user_id, rental.id, notifType, notifText);
        await client.query('COMMIT');
        res.json({ message: 'Статус оренди оновлено' });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: err.message });
    } finally {
        client.release();
    }
});

// Видалення запису про завершену/скасовану оренду
app.delete('/api/rentals/:id', requireAuth, async (req, res) => {
    try {
        const resDel = await pool.query(
            `DELETE FROM Rentals WHERE id = $1 AND status != 'active' RETURNING id`,
            [req.params.id]
        );
        if (resDel.rows.length === 0) {
            return res.status(400).json({ error: 'Можна видалити лише завершені або скасовані договори' });
        }
        res.json({ message: 'Запис видалено' });
    } catch (err) {
        res.status(500).json({ error: 'Помилка видалення запису' });
    }
});

// ==================== СПОВІЩЕННЯ ====================

app.get('/api/notifications', requireAuth, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT * FROM Notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
            [req.session.user.id]
        );
        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: 'Помилка завантаження сповіщень' });
    }
});

app.put('/api/notifications/read-all', requireAuth, async (req, res) => {
    try {
        await pool.query(`UPDATE Notifications SET is_read = TRUE WHERE user_id = $1`, [req.session.user.id]);
        res.json({ message: 'Усі сповіщення прочитано' });
    } catch (err) {
        res.status(500).json({ error: 'Помилка оновлення сповіщень' });
    }
});

app.listen(PORT, async () => {
    await ensureAdminUser();
    console.log(`Сервер CarBase UA запущено на http://localhost:${PORT}`);
});