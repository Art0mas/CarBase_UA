-- Створення користувацьких типів (ENUM)
CREATE TYPE user_role AS ENUM ('client', 'admin');
CREATE TYPE car_status AS ENUM ('available', 'rented', 'maintenance');
CREATE TYPE rental_status AS ENUM ('active', 'completed', 'cancelled');
CREATE TYPE notification_type AS ENUM (
    'user_login',
    'rental_created',
    'rental_completed',
    'rental_cancelled',
    'car_added',
    'car_updated'
);

-- 1. Таблиця клієнтів
CREATE TABLE Customers (
    id SERIAL PRIMARY KEY,
    first_name VARCHAR(50) NOT NULL,
    last_name VARCHAR(50) NOT NULL,
    phone VARCHAR(20) NOT NULL UNIQUE,
    driver_license VARCHAR(30) NOT NULL UNIQUE,
    date_of_birth DATE
);

-- 2. Таблиця облікових записів користувачів
CREATE TABLE Users (
    id SERIAL PRIMARY KEY,
    customer_id INTEGER NOT NULL UNIQUE,
    username VARCHAR(50) NOT NULL UNIQUE,
    password VARCHAR(255) NOT NULL,
    role user_role DEFAULT 'client' NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (customer_id) REFERENCES Customers (id) ON DELETE CASCADE
);

-- 3. Таблиця категорій (класів) автомобілів
CREATE TABLE Categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE,
    description VARCHAR(255)
);

-- 4. Таблиця автомобілів
CREATE TABLE Cars (
    id SERIAL PRIMARY KEY,
    category_id INTEGER NOT NULL,
    brand VARCHAR(50) NOT NULL,
    model VARCHAR(50) NOT NULL,
    year INTEGER NOT NULL CHECK (year >= 2000 AND year <= 2026),
    license_plate VARCHAR(20) NOT NULL UNIQUE,
    transmission VARCHAR(20) NOT NULL,
    fuel_type VARCHAR(20) NOT NULL,
    daily_rate NUMERIC(10, 2) NOT NULL CHECK (daily_rate > 0),
    status car_status DEFAULT 'available' NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (category_id) REFERENCES Categories (id) ON DELETE RESTRICT
);

-- 5. Таблиця договорів прокату (оренди)
CREATE TABLE Rentals (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    car_id INTEGER NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    total_price NUMERIC(10, 2) NOT NULL CHECK (total_price >= 0),
    status rental_status DEFAULT 'active' NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_rental_dates CHECK (end_date >= start_date),
    FOREIGN KEY (user_id) REFERENCES Users (id) ON DELETE CASCADE,
    FOREIGN KEY (car_id) REFERENCES Cars (id) ON DELETE RESTRICT
);

-- 6. Таблиця системних сповіщень
CREATE TABLE Notifications (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL,
    rental_id INTEGER,
    type notification_type NOT NULL,
    message VARCHAR(255) NOT NULL,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES Users (id) ON DELETE CASCADE,
    FOREIGN KEY (rental_id) REFERENCES Rentals (id) ON DELETE SET NULL
);

-- Індекси для оптимізації інформаційно-пошукових запитів
CREATE INDEX idx_cars_status ON Cars(status);
CREATE INDEX idx_cars_category ON Cars(category_id);
CREATE INDEX idx_rentals_user ON Rentals(user_id);
CREATE INDEX idx_rentals_status ON Rentals(status);

-- Початкове наповнення довідника категорій
INSERT INTO Categories (name, description) VALUES
('Економ', 'Компактні та економічні міські автомобілі'),
('Комфорт', 'Седани та універсали середнього класу для щоденних поїздок'),
('Бізнес', 'Автомобілі підвищеного комфорту та представницького класу'),
('Позашляховик', 'Кросовери та повнопривідні авто для будь-яких доріг'),
('Мінівен', 'Місткі автомобілі для сімейних подорожей та груп')
ON CONFLICT (name) DO NOTHING;

-- Початкове наповнення автопарку
INSERT INTO Cars (category_id, brand, model, year, license_plate, transmission, fuel_type, 
                    daily_rate, status) VALUES
(1, 'Renault', 'Logan', 2021, 'AA 1045 KB', 'Механіка', 'Газ/Бензин', 1100.00, 'available'),
(1, 'Hyundai', 'Accent', 2022, 'AA 2389 CH', 'Автомат', 'Бензин', 1300.00, 'available'),
(2, 'Skoda', 'Octavia A8', 2023, 'AA 4512 EI', 'Автомат', 'Дизель', 1800.00, 'available'),
(2, 'Volkswagen', 'Passat B8', 2021, 'AA 7731 KO', 'Автомат', 'Дизель', 1950.00, 'available'),
(3, 'Toyota', 'Camry', 2024, 'AA 9001 AA', 'Автомат', 'Гібрид', 2800.00, 'available'),
(4, 'Toyota', 'RAV4', 2023, 'AA 5540 II', 'Автомат', 'Гібрид', 3100.00, 'available'),
(5, 'Volkswagen', 'Multivan', 2022, 'AA 6188 MB', 'Автомат', 'Дизель', 3500.00, 'available')
ON CONFLICT (license_plate) DO NOTHING;