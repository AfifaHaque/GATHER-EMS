
const bcrypt = require('bcrypt');
const db = require('../db');

async function createAdmin() {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;

    if (!email || !password || password.length < 12) {
        throw new Error(
            'Provide ADMIN_EMAIL and an ADMIN_PASSWORD of at least 12 characters.'
        );
    }

    let connection;

    try {
        connection = await db.getConnection();
        await connection.beginTransaction();

        // Check whether this email already exists
        const [existing] = await connection.execute(
            'SELECT user_id FROM users WHERE email = ?',
            [email]
        );

        if (existing.length > 0) {
            throw new Error(
                'This email already exists. Choose a new email for the initial admin.'
            );
        }

        // Find the admin role
        const [roles] = await connection.execute(
            "SELECT role_id FROM roles WHERE role_name = 'admin'"
        );

        if (roles.length === 0) {
            throw new Error('Admin role was not found in the roles table.');
        }

        // Hash the password
        const passwordHash = await bcrypt.hash(password, 12);

        // Create admin account
        const [userResult] = await connection.execute(
            `INSERT INTO users
             (full_name, email, password_hash, status)
             VALUES (?, ?, ?, 'active')`,
            ['Gather Administrator', email, passwordHash]
        );

        // Assign admin role
        await connection.execute(
            `INSERT INTO user_roles (user_id, role_id)
             VALUES (?, ?)`,
            [userResult.insertId, roles[0].role_id]
        );

        await connection.commit();

        console.log('Initial admin account created successfully!');
        console.log('Admin email:', email);

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }
        throw error;

    } finally {
        if (connection) connection.release();
        await db.end();
    }
}

createAdmin().catch(error => {
    console.error('Admin setup failed:', error.message);
    process.exitCode = 1;
});
