import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const useSSL = process.env.NODE_ENV === 'production' || process.env.DATABASE_URL?.includes('sslmode=require') || process.env.DB_SSL === 'true';
const connectionString = process.env.DATABASE_URL || (
    process.env.DB_HOST && process.env.DB_PORT && process.env.DB_USERNAME && process.env.DB_PASSWORD && process.env.DB_NAME
        ? `postgresql://${encodeURIComponent(process.env.DB_USERNAME)}:${encodeURIComponent(process.env.DB_PASSWORD)}@${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`
        : undefined
);

if (!connectionString) {
    throw new Error('Database configuration is missing. Set DATABASE_URL or DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_NAME.');
}

const pool = new Pool({
    connectionString,
    ssl: useSSL ? { rejectUnauthorized: false } : false
});

// Test the connection
pool.on('connect', () => {
    console.log('✅ Connected to the PostgreSQL database');
});

export const query = (text, params) => pool.query(text, params);