import pg from 'pg';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';

dotenv.config();

const ADMIN_NAME = process.env.ADMIN_NAME || 'Admin';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin123!';

const { Client } = pg;

async function migrate() {
    const useSSL = process.env.NODE_ENV === 'production' || process.env.DATABASE_URL?.includes('sslmode=require') || process.env.DB_SSL === 'true';
    const connectionString = process.env.DATABASE_URL || (
        process.env.DB_HOST && process.env.DB_PORT && process.env.DB_USERNAME && process.env.DB_PASSWORD && process.env.DB_NAME
            ? `postgresql://${encodeURIComponent(process.env.DB_USERNAME)}:${encodeURIComponent(process.env.DB_PASSWORD)}@${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`
            : undefined
    );

    if (!connectionString) {
        throw new Error('Database configuration is missing. Set DATABASE_URL or DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_NAME.');
    }

    const client = new Client({
        connectionString,
        ssl: useSSL ? { rejectUnauthorized: false } : false
    });

    try {
        await client.connect();
        console.log('Connected to database');

        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                name VARCHAR(255) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                password VARCHAR(255) NOT NULL,
                role VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'recruiter', 'interviewer', 'candidate')),
                status VARCHAR(50) DEFAULT 'active',
                company_name VARCHAR(255),
                profile_picture TEXT,
                recruiter_id INTEGER REFERENCES users(id),
                freeze_reason TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Created users table');

        await client.query(`
            DO $$ BEGIN
                ALTER TABLE users ADD COLUMN IF NOT EXISTS recruiter_id INTEGER REFERENCES users(id);
            EXCEPTION WHEN others THEN NULL;
            END $$;
        `);

        await client.query(`
            DO $$ BEGIN
                ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_picture TEXT;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        `);

        await client.query(`
            DO $$ BEGIN
                ALTER TABLE users ADD COLUMN IF NOT EXISTS freeze_reason TEXT;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS jobs (
                id SERIAL PRIMARY KEY,
                title VARCHAR(255) NOT NULL,
                description TEXT,
                location VARCHAR(255),
                required_skills TEXT,
                skills TEXT,
                recruiter_id INTEGER REFERENCES users(id),
                department VARCHAR(255),
                deadline DATE,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Created jobs table');

        await client.query(`
            DO $$ BEGIN
                ALTER TABLE jobs ADD COLUMN IF NOT EXISTS discription TEXT;
            EXCEPTION WHEN others THEN NULL;
            END $$;
        `);

        await client.query(`
            CREATE TABLE IF NOT EXISTS applications (
                id SERIAL PRIMARY KEY,
                job_id INTEGER REFERENCES jobs(id),
                candidate_id INTEGER REFERENCES users(id),
                resume_url TEXT NOT NULL,
                status VARCHAR(50) DEFAULT 'applied',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Created applications table');

        await client.query(`
            CREATE TABLE IF NOT EXISTS interviews (
                id SERIAL PRIMARY KEY,
                application_id INTEGER REFERENCES applications(id),
                interviewer_id INTEGER REFERENCES users(id),
                interview_date DATE NOT NULL,
                interview_time TIME NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Created interviews table');

        await client.query(`
            CREATE TABLE IF NOT EXISTS feedback (
                id SERIAL PRIMARY KEY,
                interview_id INTEGER REFERENCES interviews(id),
                comments TEXT,
                rating INTEGER CHECK (rating >= 1 AND rating <= 5),
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
        console.log('Created feedback table');

        await createAdminIfMissing(client);

        console.log('\n✅ All migrations completed successfully!');
    } catch (err) {
        console.error('Migration failed:', err.message);
        throw err;
    } finally {
        await client.end();
    }
}

async function createAdminIfMissing(client) {
    const existingAdmin = await client.query(
        'SELECT id, name, email, role, status FROM users WHERE role = $1 OR email = $2',
        ['admin', ADMIN_EMAIL]
    );

    if (existingAdmin.rows.length > 0) {
        console.log('Admin account already exists:');
        console.table(existingAdmin.rows.map(({ id, name, email, role, status }) => ({ id, name, email, role, status })));
        return;
    }

    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 10);
    const result = await client.query(
        'INSERT INTO users (name, email, password, role, status) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, role, status',
        [ADMIN_NAME, ADMIN_EMAIL, hashedPassword, 'admin', 'active']
    );

    console.log('Admin account created successfully:');
    console.table(result.rows);
}

migrate();